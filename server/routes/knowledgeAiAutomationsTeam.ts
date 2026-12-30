import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import {
  ALLOWED_PERMISSIONS,
  formatPgVector,
  query,
  withClient,
  withTransaction,
  serializeRecordWithDemo,
  toJsonString,
} from '../db.ts';
import { hashOpaqueToken, invalidateAuthCache, requireAuth, requirePermission } from '../auth.ts';
import {
  validateUploadFile,
  extractTextFromBuffer,
  chunkDocumentText,
  MAX_FILE_SIZE_BYTES,
} from '../documents.ts';
import {
  EMBEDDING_MODEL,
  EMBEDDING_DIMENSIONS,
  retrieveRelevantChunks,
  generateGroundedResponse,
  generateGroundedResponseStream,
  analyzeInquiryIntelligence,
  tryComputeEmbedding,
  invalidateVectorCache,
  normalizeSpeedMode,
  AiServiceError,
} from '../ai.ts';
import { SlidingWindowRateLimiter } from '../aiConcurrency.ts';

const router = Router();

const aiUserLimiter = new SlidingWindowRateLimiter(
  Math.max(5, Number(process.env.AI_RATE_USER_PER_MIN) || 20),
  60_000
);
const aiInstLimiter = new SlidingWindowRateLimiter(
  Math.max(10, Number(process.env.AI_RATE_INST_PER_MIN) || 60),
  60_000
);
const widgetIpLimiter = new SlidingWindowRateLimiter(
  Math.max(4, Number(process.env.AI_RATE_WIDGET_IP_PER_MIN) || 12),
  60_000
);

function initSse(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function sendSse(res: Response, event: string, payload: unknown) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function enforceAiRateLimit(
  res: Response,
  checks: Array<{ limiter: SlidingWindowRateLimiter; key: string; message: string }>
): boolean {
  for (const check of checks) {
    const result = check.limiter.check(check.key);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        error: `${check.message} Please wait ${result.retryAfterSeconds}s and try again.`,
        retryAfterSeconds: result.retryAfterSeconds,
      });
      return false;
    }
  }
  return true;
}

async function persistChatTurn(params: {
  institutionId: string;
  existingConvId: string;
  channel: 'Internal Assistant' | 'Public Widget';
  userContent: string;
  assistantContent: string;
  citations: Array<{
    sourceId: string;
    chunkId: string;
    sourceTitle: string;
    pageNumber: number;
    relevanceScore: number;
    excerpt: string;
  }>;
}) {
  const activeConvId =
    params.existingConvId ||
    `${params.channel === 'Public Widget' ? 'conv_pub_' : 'conv_'}${crypto.randomUUID()}`;
  const userMsgId = `msg_${crypto.randomUUID()}`;
  const assistantMsgId = `msg_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await withTransaction(
    async (client) => {
      if (!params.existingConvId) {
        const shortTitle =
          params.userContent.slice(0, 46) + (params.userContent.length > 46 ? '...' : '');
        await client.query(
          `INSERT INTO conversations (id, institution_id, title, channel, status, is_demo)
           VALUES ($1,$2,$3,$4,'Active',FALSE)`,
          [activeConvId, params.institutionId, shortTitle, params.channel]
        );
      }

      await client.query(
        `INSERT INTO messages (id, institution_id, conversation_id, role, content)
         VALUES ($1,$2,$3,'user',$4), ($5,$2,$3,'assistant',$6)`,
        [
          userMsgId,
          params.institutionId,
          activeConvId,
          params.userContent,
          assistantMsgId,
          params.assistantContent,
        ]
      );

      if (params.citations.length > 0) {
        const valuesPlaceholders: string[] = [];
        const insertParams: Array<string | number> = [];
        for (const cit of params.citations) {
          const offset = insertParams.length;
          insertParams.push(
            crypto.randomUUID(),
            params.institutionId,
            assistantMsgId,
            cit.sourceId,
            cit.chunkId,
            cit.sourceTitle,
            cit.pageNumber,
            cit.relevanceScore,
            cit.excerpt
          );
          valuesPlaceholders.push(
            `($${offset + 1},$${offset + 2},$${offset + 3},$${offset + 4},$${offset + 5},$${offset + 6},$${offset + 7},$${offset + 8},$${offset + 9})`
          );
        }
        await client.query(
          `INSERT INTO ai_citations (
             id, institution_id, message_id, source_id, chunk_id, source_title,
             page_number, relevance_score, excerpt
           ) VALUES ${valuesPlaceholders.join(', ')}`,
          insertParams
        );
      }

      await client.query('UPDATE conversations SET updated_at = NOW() WHERE id = $1 AND institution_id = $2', [
        activeConvId,
        params.institutionId,
      ]);
    },
    { institutionId: params.institutionId }
  );

  return { activeConvId, userMsgId, assistantMsgId, nowIso };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function parseArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v));
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function embedChunksSafely(chunks: Array<{ content: string }>): Promise<Array<number[] | null>> {
  const hasKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  if (!hasKey) {
    return chunks.map(() => null);
  }
  const results: Array<number[] | null> = new Array(chunks.length).fill(null);
  const maxEmbeds = Math.min(chunks.length, 60);
  const batchSize = 4;
  let consecutiveFailures = 0;

  for (let i = 0; i < maxEmbeds; i += batchSize) {
    if (consecutiveFailures >= 3) break;
    const slice = chunks.slice(i, Math.min(maxEmbeds, i + batchSize));
    const embedded = await Promise.all(slice.map((c) => tryComputeEmbedding(c.content)));
    for (let j = 0; j < embedded.length; j++) {
      const vec = embedded[j];
      if (vec && vec.length === EMBEDDING_DIMENSIONS) {
        results[i + j] = vec;
        consecutiveFailures = 0;
      } else {
        consecutiveFailures += 1;
      }
    }
  }
  return results;
}

// ================= KNOWLEDGE BASE & INSPECTOR =================

router.get(
  '/knowledge',
  requireAuth,
  requirePermission('knowledge:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const category = typeof req.query.category === 'string' ? req.query.category : 'All';
    const status = typeof req.query.status === 'string' ? req.query.status : 'All';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';

    const params: string[] = [instId];
    let filterSql = 'institution_id = $1';
    if (category && category !== 'All') {
      params.push(category);
      filterSql += ` AND category = $${params.length}`;
    }
    if (status && status !== 'All') {
      params.push(status);
      filterSql += ` AND status = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      filterSql += ` AND (LOWER(title) LIKE $${idx} OR LOWER(category) LIKE $${idx} OR LOWER(uploaded_by) LIKE $${idx})`;
    }
    const orderSql = sort === 'name' ? 'title ASC' : 'created_at DESC';

    const data = await withClient(
      async (client) => {
        const resKb = await client.query<{
          sources: Array<Record<string, unknown>>;
          all_docs: Array<{ status: string; file_size_bytes: string; category: string }>;
          storage_limit_bytes: string | null;
        }>(
          `SELECT
             COALESCE((
               SELECT json_agg(r ORDER BY ${orderSql}) FROM (
                 SELECT id, institution_id, title, category, file_name, mime_type, file_size_bytes,
                        page_count, chunk_count, status, uploaded_by, accuracy_score, error_message,
                        is_demo, created_at, updated_at
                 FROM knowledge_sources
                 WHERE ${filterSql}
               ) r
             ), '[]'::json) AS sources,
             COALESCE((
               SELECT json_agg(json_build_object('status', status, 'file_size_bytes', file_size_bytes::text, 'category', category))
               FROM knowledge_sources WHERE institution_id = $1
             ), '[]'::json) AS all_docs,
             (SELECT storage_limit_bytes::text FROM institutions WHERE id = $1) AS storage_limit_bytes`,
          params
        );
        const row = resKb.rows[0];
        return {
          sources: (row?.sources || []).map(serializeRecordWithDemo),
          allDocs: row?.all_docs || [],
          storageLimitBytes: Number(row?.storage_limit_bytes || 10_737_418_240),
        };
      },
      { institutionId: instId }
    );

    const categories = Array.from(
      new Set([
        'Admissions',
        'Academic Affairs',
        'Curriculum',
        'Finance',
        'Student Life',
        'Financial Aid',
        ...data.allDocs.map((d) => d.category),
      ])
    );

    return res.json({
      sources: data.sources,
      categories,
      stats: {
        total: data.allDocs.length,
        indexed: data.allDocs.filter((d) => d.status === 'Indexed').length,
        processing: data.allDocs.filter((d) => d.status === 'Processing').length,
        failed: data.allDocs.filter((d) => d.status === 'Failed').length,
        storageUsedBytes: data.allDocs.reduce((acc, d) => acc + Number(d.file_size_bytes || 0), 0),
        storageLimitBytes: data.storageLimitBytes,
      },
    });
  })
);

router.get(
  '/knowledge/:id',
  requireAuth,
  requirePermission('knowledge:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const sourceId = String(req.params.id);

    const result = await withClient(
      async (client) => {
        const srcRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM knowledge_sources WHERE id = $1 AND institution_id = $2',
          [sourceId, instId]
        );
        if (!srcRes.rows[0]) return null;

        const [chunksRes, citRes] = await Promise.all([
          client.query<Record<string, unknown>>(
            `SELECT id, chunk_index, page_number, content, token_estimate,
                    (embedding IS NOT NULL) AS has_embedding, embedding_model, created_at
             FROM document_chunks
             WHERE source_id = $1 AND institution_id = $2
             ORDER BY chunk_index ASC`,
            [sourceId, instId]
          ),
          client.query<{ c: string }>(
            'SELECT COUNT(*)::text AS c FROM ai_citations WHERE source_id = $1 AND institution_id = $2',
            [sourceId, instId]
          ),
        ]);

        return {
          source: serializeRecordWithDemo(srcRes.rows[0]),
          chunks: chunksRes.rows.map(serializeRecordWithDemo),
          citationsCount: Number(citRes.rows[0]?.c || 0),
        };
      },
      { institutionId: instId }
    );

    if (!result) return res.status(404).json({ error: 'Knowledge source not found.' });
    return res.json(result);
  })
);

router.post(
  '/knowledge/upload',
  requireAuth,
  requirePermission('knowledge:write'),
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    const category = typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : 'Admissions';
    const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';

    if (!file) return res.status(400).json({ error: 'Please select a file to upload.' });

    const validation = validateUploadFile(file.originalname, file.mimetype, file.size);
    if (!validation.valid) return res.status(400).json({ error: validation.error });

    const instId = req.auth!.institutionId;
    const sourceId = `doc_${crypto.randomUUID()}`;
    const title = customTitle || file.originalname;

    try {
      const extracted = await extractTextFromBuffer(file.buffer, file.originalname);
      const chunks = chunkDocumentText(extracted.text, 580, 90);
      if (chunks.length === 0) {
        return res.status(400).json({ error: 'Document contained no readable text to index.' });
      }

      const embeddings = await embedChunksSafely(chunks);
      const embeddedCount = embeddings.filter(Boolean).length;

      const created = await withTransaction(
        async (client) => {
          const srcRes = await client.query<Record<string, unknown>>(
            `INSERT INTO knowledge_sources (
               id, institution_id, title, category, file_name, mime_type, file_size_bytes,
               page_count, chunk_count, status, uploaded_by, accuracy_score, extracted_text, is_demo
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Indexed',$10,98,$11,FALSE)
             RETURNING *`,
            [
              sourceId,
              instId,
              title,
              category,
              file.originalname,
              file.mimetype || 'text/plain',
              file.size,
              extracted.pageCount,
              chunks.length,
              req.auth!.fullName,
              extracted.text,
            ]
          );

          for (let i = 0; i < chunks.length; i++) {
            const c = chunks[i];
            const vec = embeddings[i];
            await client.query(
              `INSERT INTO document_chunks (
                 id, institution_id, source_id, chunk_index, page_number, content, token_estimate, embedding, embedding_model
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::vector,$9)`,
              [
                `${sourceId}_c_${c.chunkIndex}`,
                instId,
                sourceId,
                c.chunkIndex,
                c.pageNumber,
                c.content,
                c.tokenEstimate,
                vec ? formatPgVector(vec) : null,
                vec ? EMBEDDING_MODEL : null,
              ]
            );
          }

          await client.query(
            `INSERT INTO notifications (id, institution_id, title, description, category)
             VALUES ($1,$2,$3,$4,'knowledge')`,
            [
              crypto.randomUUID(),
              instId,
              `Document indexed: ${title}`,
              `${chunks.length} searchable chunks created (${embeddedCount} vector-embedded).`,
            ]
          );

          await client.query(
            `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
             VALUES ($1,$2,$3,'Uploaded & indexed document',$4)`,
            [crypto.randomUUID(), instId, req.auth!.fullName, title]
          );

          return serializeRecordWithDemo(srcRes.rows[0]);
        },
        { institutionId: instId }
      );

      invalidateVectorCache(instId);
      return res.status(201).json({ source: created, embeddedChunks: embeddedCount, totalChunks: chunks.length });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to extract and index document.',
      });
    }
  })
);

router.post(
  '/knowledge/:id/reindex',
  requireAuth,
  requirePermission('knowledge:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const sourceId = String(req.params.id);

    const srcRes = await withClient(
      (client) =>
        client.query<{ id: string; title: string; extracted_text: string }>(
          'SELECT id, title, extracted_text FROM knowledge_sources WHERE id = $1 AND institution_id = $2',
          [sourceId, instId]
        ),
      { institutionId: instId }
    );
    const source = srcRes.rows[0];
    if (!source) return res.status(404).json({ error: 'Knowledge source not found.' });

    const chunks = chunkDocumentText(source.extracted_text || '', 580, 90);
    const embeddings = await embedChunksSafely(chunks);
    const embeddedCount = embeddings.filter(Boolean).length;

    const updated = await withTransaction(
      async (client) => {
        await client.query(
          `UPDATE message_citations SET chunk_id = NULL
           WHERE institution_id = $2
             AND chunk_id IN (SELECT id FROM document_chunks WHERE source_id = $1 AND institution_id = $2)`,
          [source.id, instId]
        );
        await client.query('DELETE FROM document_chunks WHERE source_id = $1 AND institution_id = $2', [
          source.id,
          instId,
        ]);
        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i];
          const vec = embeddings[i];
          await client.query(
            `INSERT INTO document_chunks (
               id, institution_id, source_id, chunk_index, page_number, content, token_estimate, embedding, embedding_model
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::vector,$9)`,
            [
              `${source.id}_c_${c.chunkIndex}`,
              instId,
              source.id,
              c.chunkIndex,
              c.pageNumber,
              c.content,
              c.tokenEstimate,
              vec ? formatPgVector(vec) : null,
              vec ? EMBEDDING_MODEL : null,
            ]
          );
        }
        const updRes = await client.query<Record<string, unknown>>(
          `UPDATE knowledge_sources SET chunk_count = $1, status = 'Indexed', updated_at = NOW()
           WHERE id = $2 AND institution_id = $3 RETURNING *`,
          [chunks.length, source.id, instId]
        );
        return serializeRecordWithDemo(updRes.rows[0]);
      },
      { institutionId: instId }
    );

    invalidateVectorCache(instId);
    return res.json({ source: updated, embeddedChunks: embeddedCount, totalChunks: chunks.length });
  })
);

router.delete(
  '/knowledge/:id',
  requireAuth,
  requirePermission('knowledge:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const sourceId = String(req.params.id);

    const deleted = await withTransaction(
      async (client) => {
        await client.query(
          `UPDATE message_citations SET chunk_id = NULL
           WHERE institution_id = $2
             AND chunk_id IN (SELECT id FROM document_chunks WHERE source_id = $1 AND institution_id = $2)`,
          [sourceId, instId]
        );
        const delRes = await client.query<{ title: string }>(
          'DELETE FROM knowledge_sources WHERE id = $1 AND institution_id = $2 RETURNING title',
          [sourceId, instId]
        );
        const existing = delRes.rows[0];
        if (!existing) return false;
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1,$2,$3,'Deleted knowledge source',$4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, existing.title]
        );
        return true;
      },
      { institutionId: instId }
    );

    if (!deleted) return res.status(404).json({ error: 'Knowledge source not found.' });
    invalidateVectorCache(instId);
    return res.json({ ok: true });
  })
);

router.patch(
  '/knowledge/:id',
  requireAuth,
  requirePermission('knowledge:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const sourceId = String(req.params.id);
    const { title, category } = req.body || {};

    const updates: string[] = [];
    const params: string[] = [];
    if (typeof title === 'string' && title.trim()) {
      params.push(title.trim());
      updates.push(`title = $${params.length}`);
    }
    if (typeof category === 'string' && category.trim()) {
      params.push(category.trim());
      updates.push(`category = $${params.length}`);
    }
    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid document fields supplied.' });
    }

    updates.push('updated_at = NOW()');
    params.push(sourceId, instId);

    const updRes = await withTransaction(
      async (client) => {
        const r = await client.query<Record<string, unknown>>(
          `UPDATE knowledge_sources SET ${updates.join(', ')}
           WHERE id = $${params.length - 1} AND institution_id = $${params.length}
           RETURNING id, institution_id, title, category, file_name, mime_type, file_size_bytes,
                     page_count, chunk_count, status, uploaded_by, accuracy_score, error_message,
                     is_demo, created_at, updated_at`,
          params
        );
        if (!r.rows[0]) return null;
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1,$2,$3,'Updated knowledge source',$4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, String(r.rows[0].title)]
        );
        return serializeRecordWithDemo(r.rows[0]);
      },
      { institutionId: instId }
    );

    if (!updRes) return res.status(404).json({ error: 'Knowledge source not found.' });
    invalidateVectorCache(instId);
    return res.json({ source: updRes });
  })
);

router.post(
  '/knowledge/:id/grounding-test',
  requireAuth,
  requirePermission('knowledge:read'),
  asyncHandler(async (req, res) => {
    const { query: searchQuery } = req.body || {};
    if (typeof searchQuery !== 'string' || !searchQuery.trim()) {
      return res.status(400).json({ error: 'Test query is required.' });
    }
    const matches = await retrieveRelevantChunks(req.auth!.institutionId, searchQuery.trim(), 3, String(req.params.id));
    return res.json({ matches });
  })
);

// ================= AI ASSISTANT =================

router.get(
  '/ai/conversations',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const status = typeof req.query.status === 'string' ? req.query.status : 'All';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const params: string[] = [instId];
    let sql = `
      SELECT c.*,
        (SELECT content FROM messages m WHERE m.conversation_id = c.id AND m.institution_id = c.institution_id ORDER BY m.created_at DESC LIMIT 1) AS last_message
      FROM conversations c
      WHERE c.institution_id = $1
    `;
    if (status && status !== 'All') {
      params.push(status);
      sql += ` AND c.status = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      sql += ` AND LOWER(c.title) LIKE $${params.length}`;
    }
    sql += ' ORDER BY c.updated_at DESC';

    const convRes = await withClient(
      (client) => client.query<Record<string, unknown>>(sql, params),
      { institutionId: instId }
    );
    return res.json({ conversations: convRes.rows.map(serializeRecordWithDemo) });
  })
);

router.post(
  '/ai/conversations',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const { title } = req.body || {};
    const id = `conv_${crypto.randomUUID()}`;
    const cleanTitle = typeof title === 'string' && title.trim() ? title.trim() : 'New Campus Inquiry';

    const convRes = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          `INSERT INTO conversations (id, institution_id, title, channel, status, is_demo)
           VALUES ($1,$2,$3,'Internal Assistant','Active',FALSE) RETURNING *`,
          [id, req.auth!.institutionId, cleanTitle]
        ),
      { institutionId: req.auth!.institutionId }
    );
    return res.status(201).json({ conversation: serializeRecordWithDemo(convRes.rows[0]) });
  })
);

router.get(
  '/ai/conversations/:id',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const convId = String(req.params.id);

    const data = await withClient(
      async (client) => {
        const convRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM conversations WHERE id = $1 AND institution_id = $2',
          [convId, instId]
        );
        if (!convRes.rows[0]) return null;

        const msgRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM messages WHERE conversation_id = $1 AND institution_id = $2 ORDER BY created_at ASC',
          [convId, instId]
        );
        const citRes = await client.query<Record<string, unknown>>(
          `SELECT a.* FROM ai_citations a
           JOIN messages m ON m.id = a.message_id
           WHERE m.conversation_id = $1 AND a.institution_id = $2`,
          [convId, instId]
        );

        const citationsByMsg: Record<string, Record<string, unknown>[]> = {};
        for (const c of citRes.rows) {
          const msgId = String(c.message_id);
          if (!citationsByMsg[msgId]) citationsByMsg[msgId] = [];
          citationsByMsg[msgId].push(serializeRecordWithDemo(c));
        }

        return {
          conversation: serializeRecordWithDemo(convRes.rows[0]),
          messages: msgRes.rows.map((m) => ({
            ...serializeRecordWithDemo(m),
            citations: citationsByMsg[String(m.id)] || [],
          })),
        };
      },
      { institutionId: instId }
    );

    if (!data) return res.status(404).json({ error: 'Conversation not found.' });
    return res.json(data);
  })
);

router.post(
  '/ai/chat',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const { conversationId, message, speedMode } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    if (message.length > 2400) {
      return res.status(400).json({ error: 'Message must be under 2,400 characters.' });
    }

    const instId = req.auth!.institutionId;
    const allowed = enforceAiRateLimit(res, [
      {
        limiter: aiUserLimiter,
        key: `${instId}:${req.auth!.userId}`,
        message: 'You have sent too many AI messages in a short time.',
      },
      {
        limiter: aiInstLimiter,
        key: instId,
        message: 'This institution has reached its per-minute AI chat limit.',
      },
    ]);
    if (!allowed) return;

    const cleanMessage = message.trim();
    const existingConvId = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : '';

    let history: Array<{ role: string; content: string }> = [];
    if (existingConvId) {
      const existingHistory = await withClient(
        async (client) => {
          const convRes = await client.query('SELECT id FROM conversations WHERE id = $1 AND institution_id = $2', [
            existingConvId,
            instId,
          ]);
          if ((convRes.rowCount || 0) === 0) return null;
          const histRes = await client.query<{ role: string; content: string }>(
            'SELECT role, content FROM messages WHERE conversation_id = $1 AND institution_id = $2 ORDER BY created_at DESC LIMIT 8',
            [existingConvId, instId]
          );
          return histRes.rows.reverse();
        },
        { institutionId: instId }
      );
      if (existingHistory === null) {
        return res.status(404).json({ error: 'Conversation not found in this institution.' });
      }
      history = existingHistory;
    }

    try {
      const rag = await generateGroundedResponse({
        institutionId: instId,
        question: cleanMessage,
        history,
        speedMode: normalizeSpeedMode(speedMode),
      });

      const saved = await persistChatTurn({
        institutionId: instId,
        existingConvId,
        channel: 'Internal Assistant',
        userContent: cleanMessage,
        assistantContent: rag.answer,
        citations: rag.citations,
      });

      return res.json({
        conversationId: saved.activeConvId,
        userMessage: { id: saved.userMsgId, role: 'user', content: cleanMessage, created_at: saved.nowIso },
        assistantMessage: {
          id: saved.assistantMsgId,
          role: 'assistant',
          content: rag.answer,
          citations: rag.citations,
          modelUsed: rag.modelUsed,
          ttftMs: rag.ttftMs,
          latencyMs: rag.latencyMs,
          created_at: saved.nowIso,
        },
        suggestedFollowups: rag.suggestedFollowups,
        needsHumanEscalation: rag.needsHumanEscalation,
        modelUsed: rag.modelUsed,
        thinkingLevel: rag.thinkingLevel,
        latencyMs: rag.latencyMs,
      });
    } catch (err) {
      if (err instanceof AiServiceError) {
        return res.status(err.statusCode).json({ error: err.message, retryable: err.retryable });
      }
      throw err;
    }
  })
);

router.post(
  '/ai/chat/stream',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const { conversationId, message, speedMode } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    if (message.length > 2400) {
      return res.status(400).json({ error: 'Message must be under 2,400 characters.' });
    }

    const instId = req.auth!.institutionId;
    const allowed = enforceAiRateLimit(res, [
      {
        limiter: aiUserLimiter,
        key: `${instId}:${req.auth!.userId}`,
        message: 'You have sent too many AI messages in a short time.',
      },
      {
        limiter: aiInstLimiter,
        key: instId,
        message: 'This institution has reached its per-minute AI chat limit.',
      },
    ]);
    if (!allowed) return;

    const cleanMessage = message.trim();
    const existingConvId = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : '';

    let history: Array<{ role: string; content: string }> = [];
    if (existingConvId) {
      const existingHistory = await withClient(
        async (client) => {
          const convRes = await client.query('SELECT id FROM conversations WHERE id = $1 AND institution_id = $2', [
            existingConvId,
            instId,
          ]);
          if ((convRes.rowCount || 0) === 0) return null;
          const histRes = await client.query<{ role: string; content: string }>(
            'SELECT role, content FROM messages WHERE conversation_id = $1 AND institution_id = $2 ORDER BY created_at DESC LIMIT 8',
            [existingConvId, instId]
          );
          return histRes.rows.reverse();
        },
        { institutionId: instId }
      );
      if (existingHistory === null) {
        return res.status(404).json({ error: 'Conversation not found in this institution.' });
      }
      history = existingHistory;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    initSse(res);

    try {
      const rag = await generateGroundedResponseStream({
        institutionId: instId,
        question: cleanMessage,
        history,
        speedMode: normalizeSpeedMode(speedMode),
        signal: abortController.signal,
        onMeta: (meta) => {
          sendSse(res, 'meta', {
            conversationId: existingConvId || null,
            modelUsed: meta.modelUsed,
            thinkingLevel: meta.thinkingLevel,
            retrievedCount: meta.retrievedCount,
          });
        },
        onDelta: (text) => {
          sendSse(res, 'delta', { text });
        },
      });

      if (abortController.signal.aborted) {
        res.end();
        return;
      }

      const saved = await persistChatTurn({
        institutionId: instId,
        existingConvId,
        channel: 'Internal Assistant',
        userContent: cleanMessage,
        assistantContent: rag.answer,
        citations: rag.citations,
      });

      sendSse(res, 'done', {
        conversationId: saved.activeConvId,
        userMessage: { id: saved.userMsgId, role: 'user', content: cleanMessage, created_at: saved.nowIso },
        assistantMessage: {
          id: saved.assistantMsgId,
          role: 'assistant',
          content: rag.answer,
          citations: rag.citations,
          modelUsed: rag.modelUsed,
          ttftMs: rag.ttftMs,
          latencyMs: rag.latencyMs,
          created_at: saved.nowIso,
        },
        suggestedFollowups: rag.suggestedFollowups,
        needsHumanEscalation: rag.needsHumanEscalation,
        modelUsed: rag.modelUsed,
        thinkingLevel: rag.thinkingLevel,
        ttftMs: rag.ttftMs,
        latencyMs: rag.latencyMs,
      });
      res.end();
    } catch (err) {
      const messageText = err instanceof AiServiceError ? err.message : 'Unable to generate AI response.';
      const retryable = err instanceof AiServiceError ? err.retryable : false;
      sendSse(res, 'error', { error: messageText, retryable });
      res.end();
    }
  })
);

router.post(
  '/ai/messages/:id/feedback',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const { helpful } = req.body || {};
    if (typeof helpful !== 'boolean') {
      return res.status(400).json({ error: 'helpful boolean is required.' });
    }
    const updRes = await withClient(
      (client) =>
        client.query(
          'UPDATE messages SET helpful = $1 WHERE id = $2 AND institution_id = $3',
          [helpful, String(req.params.id), req.auth!.institutionId]
        ),
      { institutionId: req.auth!.institutionId }
    );
    if ((updRes.rowCount || 0) === 0) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    return res.json({ ok: true });
  })
);

router.post(
  '/ai/conversations/:id/escalate',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const convId = String(req.params.id);

    const found = await withTransaction(
      async (client) => {
        const convRes = await client.query<{ id: string; title: string }>(
          `UPDATE conversations SET escalated = TRUE, updated_at = NOW()
           WHERE id = $1 AND institution_id = $2 RETURNING id, title`,
          [convId, instId]
        );
        const conv = convRes.rows[0];
        if (!conv) return false;
        await client.query(
          `INSERT INTO notifications (id, institution_id, title, description, category)
           VALUES ($1,$2,'Human escalation requested',$3,'escalation')`,
          [crypto.randomUUID(), instId, `Conversation "${conv.title}" flagged for staff review.`]
        );
        return true;
      },
      { institutionId: instId }
    );

    if (!found) return res.status(404).json({ error: 'Conversation not found.' });
    return res.json({ ok: true });
  })
);

router.patch(
  '/ai/conversations/:id',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const convId = String(req.params.id);
    const { title, status } = req.body || {};

    const updates: string[] = [];
    const params: string[] = [];
    if (typeof title === 'string' && title.trim()) {
      params.push(title.trim().slice(0, 120));
      updates.push(`title = $${params.length}`);
    }
    if (typeof status === 'string' && ['Active', 'Archived'].includes(status)) {
      params.push(status);
      updates.push(`status = $${params.length}`);
    }
    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid conversation fields supplied.' });
    }

    updates.push('updated_at = NOW()');
    params.push(convId, instId);

    const updRes = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          `UPDATE conversations SET ${updates.join(', ')}
           WHERE id = $${params.length - 1} AND institution_id = $${params.length}
           RETURNING *`,
          params
        ),
      { institutionId: instId }
    );
    if (!updRes.rows[0]) return res.status(404).json({ error: 'Conversation not found.' });
    return res.json({ conversation: serializeRecordWithDemo(updRes.rows[0]) });
  })
);

router.delete(
  '/ai/conversations/:id',
  requireAuth,
  requirePermission('ai:chat'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const convId = String(req.params.id);

    const delRes = await withClient(
      (client) =>
        client.query('DELETE FROM conversations WHERE id = $1 AND institution_id = $2 RETURNING id', [convId, instId]),
      { institutionId: instId }
    );
    if ((delRes.rowCount || 0) === 0) return res.status(404).json({ error: 'Conversation not found.' });
    return res.json({ ok: true });
  })
);

// ================= AUTOMATIONS & WORKFLOWS =================

router.get(
  '/automations',
  requireAuth,
  requirePermission('automations:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const data = await withClient(
      async (client) => {
        const resAuto = await client.query<{
          workflows: Array<Record<string, unknown>>;
          executions: Array<Record<string, unknown>>;
        }>(
          `SELECT
             COALESCE((
               SELECT json_agg(w ORDER BY w.created_at DESC)
               FROM (SELECT * FROM workflows WHERE institution_id = $1) w
             ), '[]'::json) AS workflows,
             COALESCE((
               SELECT json_agg(e ORDER BY e.executed_at DESC)
               FROM (SELECT * FROM workflow_executions WHERE institution_id = $1 ORDER BY executed_at DESC LIMIT 20) e
             ), '[]'::json) AS executions`,
          [instId]
        );
        const row = resAuto.rows[0];
        return {
          workflows: (row?.workflows || []).map(serializeRecordWithDemo),
          executions: (row?.executions || []).map(serializeRecordWithDemo),
        };
      },
      { institutionId: instId }
    );
    return res.json(data);
  })
);

router.post(
  '/automations',
  requireAuth,
  requirePermission('automations:write'),
  asyncHandler(async (req, res) => {
    const { name, description, triggerType, conditionExpr, actionType, promptInstructions, outputMapping } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'Workflow name is required.' });
    }

    const id = `wf_${crypto.randomUUID()}`;
    const insRes = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          `INSERT INTO workflows (
             id, institution_id, name, description, trigger_type, condition_expr,
             action_type, prompt_instructions, output_mapping, status, is_demo
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Active',FALSE) RETURNING *`,
          [
            id,
            req.auth!.institutionId,
            name.trim(),
            typeof description === 'string' ? description.trim() : 'Custom institutional workflow',
            typeof triggerType === 'string' && triggerType.trim() ? triggerType.trim() : 'New Inquiry Received',
            typeof conditionExpr === 'string' ? conditionExpr.trim() : 'All incoming records',
            typeof actionType === 'string' && actionType.trim() ? actionType.trim() : 'AI Classify & Personalized Response',
            typeof promptInstructions === 'string' ? promptInstructions.trim() : 'Analyze the student inquiry and suggest next steps.',
            typeof outputMapping === 'string' && outputMapping.trim() ? outputMapping.trim() : 'course_category',
          ]
        ),
      { institutionId: req.auth!.institutionId }
    );
    return res.status(201).json({ workflow: serializeRecordWithDemo(insRes.rows[0]) });
  })
);

router.patch(
  '/automations/:id',
  requireAuth,
  requirePermission('automations:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const wfId = String(req.params.id);
    const { status, name, description, trigger_type, condition_expr, action_type, prompt_instructions, output_mapping } = req.body || {};

    const updates: string[] = [];
    const params: string[] = [];

    if (typeof status === 'string' && ['Active', 'Paused'].includes(status)) {
      params.push(status);
      updates.push(`status = $${params.length}`);
    }
    if (typeof name === 'string' && name.trim()) {
      params.push(name.trim());
      updates.push(`name = $${params.length}`);
    }
    if (typeof description === 'string') {
      params.push(description.trim());
      updates.push(`description = $${params.length}`);
    }
    if (typeof trigger_type === 'string' && trigger_type.trim()) {
      params.push(trigger_type.trim());
      updates.push(`trigger_type = $${params.length}`);
    }
    if (typeof condition_expr === 'string') {
      params.push(condition_expr.trim());
      updates.push(`condition_expr = $${params.length}`);
    }
    if (typeof action_type === 'string' && action_type.trim()) {
      params.push(action_type.trim());
      updates.push(`action_type = $${params.length}`);
    }
    if (typeof prompt_instructions === 'string') {
      params.push(prompt_instructions.trim());
      updates.push(`prompt_instructions = $${params.length}`);
    }
    if (typeof output_mapping === 'string' && output_mapping.trim()) {
      params.push(output_mapping.trim());
      updates.push(`output_mapping = $${params.length}`);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid workflow fields supplied.' });
    }

    params.push(wfId, instId);
    const updRes = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          `UPDATE workflows SET ${updates.join(', ')}
           WHERE id = $${params.length - 1} AND institution_id = $${params.length} RETURNING *`,
          params
        ),
      { institutionId: instId }
    );
    if (!updRes.rows[0]) return res.status(404).json({ error: 'Workflow not found.' });
    return res.json({ workflow: serializeRecordWithDemo(updRes.rows[0]) });
  })
);

router.delete(
  '/automations/:id',
  requireAuth,
  requirePermission('automations:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const wfId = String(req.params.id);

    const deleted = await withTransaction(
      async (client) => {
        const delRes = await client.query<{ name: string }>(
          'DELETE FROM workflows WHERE id = $1 AND institution_id = $2 RETURNING name',
          [wfId, instId]
        );
        const existing = delRes.rows[0];
        if (!existing) return false;
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1,$2,$3,'Deleted workflow',$4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, existing.name]
        );
        return true;
      },
      { institutionId: instId }
    );
    if (!deleted) return res.status(404).json({ error: 'Workflow not found.' });
    return res.json({ ok: true });
  })
);

router.post(
  '/automations/:id/run',
  requireAuth,
  requirePermission('automations:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const wfId = String(req.params.id);

    const runContext = await withClient(
      async (client) => {
        const wfRes = await client.query<{ id: string; name: string; trigger_type: string; prompt_instructions: string }>(
          'SELECT id, name, trigger_type, prompt_instructions FROM workflows WHERE id = $1 AND institution_id = $2',
          [wfId, instId]
        );
        const wf = wfRes.rows[0];
        if (!wf) return null;
        const inqRes = await client.query<{ id: string; student_name: string; course_interest: string; source: string }>(
          'SELECT id, student_name, course_interest, source FROM inquiries WHERE institution_id = $1 ORDER BY created_at DESC LIMIT 1',
          [instId]
        );
        return { wf, latestInq: inqRes.rows[0] };
      },
      { institutionId: instId }
    );
    if (!runContext) return res.status(404).json({ error: 'Workflow not found.' });

    const { wf, latestInq } = runContext;
    const startedAt = Date.now();

    let summary = latestInq
      ? `Processed inquiry for ${latestInq.student_name} (${latestInq.course_interest})`
      : 'Evaluated workflow conditions (0 pending inquiries)';
    let aiAnalysis: { category: string; intent: string; summary: string; suggestedReply: string } | null = null;

    if (latestInq && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
      try {
        const analysis = await analyzeInquiryIntelligence({
          institutionId: instId,
          studentName: latestInq.student_name,
          courseInterest: latestInq.course_interest,
          source: latestInq.source,
          notes: [],
          customPrompt: wf.prompt_instructions,
        });
        summary = `${analysis.category} · ${analysis.intent} (${analysis.urgency})`;
        aiAnalysis = analysis;
      } catch {
        summary = `Evaluated rule for ${latestInq.student_name} (AI enrichment skipped)`;
      }
    }

    const durationMs = Math.max(120, Date.now() - startedAt);
    const execId = `ex_${crypto.randomUUID()}`;

    const execution = await withTransaction(
      async (client) => {
        if (latestInq && aiAnalysis) {
          await client.query(
            `UPDATE inquiries SET ai_category = $1, ai_intent = $2, ai_summary = $3, ai_suggested_reply = $4, updated_at = NOW()
             WHERE id = $5 AND institution_id = $6`,
            [aiAnalysis.category, aiAnalysis.intent, aiAnalysis.summary, aiAnalysis.suggestedReply, latestInq.id, instId]
          );
        }

        const exRes = await client.query<Record<string, unknown>>(
          `INSERT INTO workflow_executions (
             id, institution_id, workflow_id, workflow_name, trigger_event, status, duration_ms, output_summary
           ) VALUES ($1,$2,$3,$4,$5,'Completed',$6,$7) RETURNING *`,
          [
            execId,
            instId,
            wf.id,
            wf.name,
            latestInq ? `${wf.trigger_type} (${latestInq.student_name})` : wf.trigger_type,
            durationMs,
            summary,
          ]
        );

        await client.query(
          'UPDATE workflows SET run_count = run_count + 1, last_run_at = NOW() WHERE id = $1 AND institution_id = $2',
          [wf.id, instId]
        );

        return serializeRecordWithDemo(exRes.rows[0]);
      },
      { institutionId: instId }
    );

    return res.json({ execution });
  })
);

// ================= TEAM & ACCESS (RBAC) =================

router.get(
  '/team',
  requireAuth,
  requirePermission('team:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const data = await withClient(
      async (client) => {
        const resTeam = await client.query<{
          members: Array<Record<string, unknown>>;
          roles: Array<Record<string, unknown>>;
          audit_logs: Array<Record<string, unknown>>;
        }>(
          `SELECT
             COALESCE((
               SELECT json_agg(m ORDER BY m.created_at ASC)
               FROM (
                 SELECT id, institution_id, user_id, email, full_name, role_name, department, status, last_active_at, created_at
                 FROM memberships WHERE institution_id = $1
               ) m
             ), '[]'::json) AS members,
             COALESCE((
               SELECT json_agg(r) FROM (SELECT * FROM roles WHERE institution_id = $1) r
             ), '[]'::json) AS roles,
             COALESCE((
               SELECT json_agg(a ORDER BY a.created_at DESC)
               FROM (SELECT * FROM audit_logs WHERE institution_id = $1 ORDER BY created_at DESC LIMIT 12) a
             ), '[]'::json) AS audit_logs`,
          [instId]
        );
        const row = resTeam.rows[0];
        return {
          members: (row?.members || []).map(serializeRecordWithDemo),
          roles: (row?.roles || []).map((r) => ({
            ...r,
            permissions: parseArray(r.permissions),
          })),
          auditLogs: (row?.audit_logs || []).map(serializeRecordWithDemo),
        };
      },
      { institutionId: instId }
    );
    return res.json(data);
  })
);

router.post(
  '/team/invite',
  requireAuth,
  requirePermission('team:write'),
  asyncHandler(async (req, res) => {
    const { email, fullName, roleName, department } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }

    const instId = req.auth!.institutionId;
    const requestedRole = typeof roleName === 'string' && roleName.trim() ? roleName.trim() : 'Admissions Manager';

    const result = await withTransaction(
      async (client) => {
        const existRes = await client.query(
          'SELECT id FROM memberships WHERE institution_id = $1 AND LOWER(email) = $2',
          [instId, cleanEmail]
        );
        if ((existRes.rowCount || 0) > 0) return 'CONFLICT' as const;

        const roleRes = await client.query<{ name: string }>(
          'SELECT name FROM roles WHERE institution_id = $1 AND name = $2',
          [instId, requestedRole]
        );
        if (!roleRes.rows[0]) return 'INVALID_ROLE' as const;

        const assignedRole = roleRes.rows[0].name;
        const inferredName = typeof fullName === 'string' && fullName.trim()
          ? fullName.trim()
          : cleanEmail.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

        const memId = `mem_${crypto.randomUUID()}`;
        const memRes = await client.query<Record<string, unknown>>(
          `INSERT INTO memberships (id, institution_id, user_id, email, full_name, role_name, department, status)
           VALUES ($1,$2,NULL,$3,$4,$5,$6,'Pending') RETURNING *`,
          [
            memId,
            instId,
            cleanEmail,
            inferredName,
            assignedRole,
            typeof department === 'string' && department.trim() ? department.trim() : 'Admissions',
          ]
        );

        // Cryptographic single-use invite token (stored hashed in PostgreSQL)
        const inviteToken = crypto.randomBytes(24).toString('base64url');
        const tokenHash = hashOpaqueToken(inviteToken);
        const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();

        await client.query(
          `INSERT INTO invitations (id, institution_id, membership_id, email, role_name, token_hash, expires_at, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            crypto.randomUUID(),
            instId,
            memId,
            cleanEmail,
            assignedRole,
            tokenHash,
            expiresAt,
            req.auth!.userId,
          ]
        );

        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1,$2,$3,'Invited team member',$4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, `${cleanEmail} (${assignedRole})`]
        );

        return {
          member: serializeRecordWithDemo(memRes.rows[0]),
          inviteToken,
          expiresAt,
        };
      },
      { institutionId: instId }
    );

    if (result === 'CONFLICT') {
      return res.status(409).json({ error: 'This user is already a member or has a pending invitation.' });
    }
    if (result === 'INVALID_ROLE') {
      return res.status(400).json({ error: 'Specified role does not exist in this institution.' });
    }
    return res.status(201).json(result);
  })
);

router.post(
  '/team/invitations/:id/resend',
  requireAuth,
  requirePermission('team:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const memberId = String(req.params.id);

    const outcome = await withTransaction(
      async (client) => {
        const memRes = await client.query<{ id: string; email: string; role_name: string; status: string }>(
          'SELECT id, email, role_name, status FROM memberships WHERE id = $1 AND institution_id = $2',
          [memberId, instId]
        );
        const member = memRes.rows[0];
        if (!member) return 'NOT_FOUND' as const;
        if (member.status !== 'Pending') return 'NOT_PENDING' as const;

        await client.query(
          'UPDATE invitations SET expires_at = NOW() WHERE membership_id = $1 AND institution_id = $2 AND accepted_at IS NULL',
          [member.id, instId]
        );

        const inviteToken = crypto.randomBytes(24).toString('base64url');
        const tokenHash = hashOpaqueToken(inviteToken);
        const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();

        await client.query(
          `INSERT INTO invitations (id, institution_id, membership_id, email, role_name, token_hash, expires_at, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [crypto.randomUUID(), instId, member.id, member.email, member.role_name, tokenHash, expiresAt, req.auth!.userId]
        );

        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1,$2,$3,'Regenerated invitation link',$4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, member.email]
        );

        return { email: member.email, roleName: member.role_name, inviteToken, expiresAt };
      },
      { institutionId: instId }
    );

    if (outcome === 'NOT_FOUND') return res.status(404).json({ error: 'Pending team member not found.' });
    if (outcome === 'NOT_PENDING') return res.status(400).json({ error: 'Only Pending invitations can be regenerated.' });
    return res.json(outcome);
  })
);

router.patch(
  '/team/members/:id',
  requireAuth,
  requirePermission('team:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const memberId = String(req.params.id);
    const { roleName, status, department } = req.body || {};

    const result = await withTransaction(
      async (client) => {
        const memRes = await client.query<{
          id: string;
          email: string;
          user_id: string | null;
          role_name: string;
          status: string;
        }>(
          'SELECT id, email, user_id, role_name, status FROM memberships WHERE id = $1 AND institution_id = $2 FOR UPDATE',
          [memberId, instId]
        );
        const member = memRes.rows[0];
        if (!member) return 'NOT_FOUND' as const;

        const updates: string[] = [];
        const params: string[] = [];
        let nextRole = member.role_name;
        let nextStatus = member.status;

        if (typeof roleName === 'string' && roleName.trim()) {
          const validRole = await client.query<{ name: string }>(
            'SELECT name FROM roles WHERE institution_id = $1 AND name = $2',
            [instId, roleName.trim()]
          );
          if (!validRole.rows[0]) return 'INVALID_ROLE' as const;
          nextRole = validRole.rows[0].name;
          params.push(nextRole);
          updates.push(`role_name = $${params.length}`);
        }
        if (typeof status === 'string' && ['Active', 'Pending', 'Suspended'].includes(status)) {
          nextStatus = status;
          params.push(nextStatus);
          updates.push(`status = $${params.length}`);
        }
        if (typeof department === 'string' && department.trim()) {
          params.push(department.trim());
          updates.push(`department = $${params.length}`);
        }

        if (updates.length === 0) return 'NO_FIELDS' as const;

        // Protect against demoting or suspending the last active Institution Admin
        const removingAdminPower =
          member.role_name === 'Institution Admin' &&
          member.status === 'Active' &&
          (nextRole !== 'Institution Admin' || nextStatus !== 'Active');

        if (removingAdminPower) {
          const adminCountRes = await client.query<{ c: string }>(
            `SELECT COUNT(*)::text AS c FROM memberships
             WHERE institution_id = $1 AND role_name = 'Institution Admin' AND status = 'Active'`,
            [instId]
          );
          if (Number(adminCountRes.rows[0]?.c || 0) <= 1) {
            return 'LAST_ADMIN' as const;
          }
        }

        params.push(member.id, instId);
        const updRes = await client.query<Record<string, unknown>>(
          `UPDATE memberships SET ${updates.join(', ')}
           WHERE id = $${params.length - 1} AND institution_id = $${params.length} RETURNING *`,
          params
        );

        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1,$2,$3,'Updated team member role/status',$4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, member.email]
        );

        return serializeRecordWithDemo(updRes.rows[0]);
      },
      { institutionId: instId }
    );

    if (result === 'NOT_FOUND') return res.status(404).json({ error: 'Team member not found.' });
    if (result === 'INVALID_ROLE') return res.status(400).json({ error: 'Invalid role name for this institution.' });
    if (result === 'NO_FIELDS') return res.status(400).json({ error: 'No valid fields to update.' });
    if (result === 'LAST_ADMIN') {
      return res.status(400).json({ error: 'Cannot demote or suspend the last active Institution Admin.' });
    }
    invalidateAuthCache({ institutionId: instId });
    return res.json({ member: result });
  })
);

router.delete(
  '/team/members/:id',
  requireAuth,
  requirePermission('team:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const memberId = String(req.params.id);

    const outcome = await withTransaction(
      async (client) => {
        const memRes = await client.query<{ id: string; email: string; user_id: string | null; role_name: string; status: string }>(
          'SELECT id, email, user_id, role_name, status FROM memberships WHERE id = $1 AND institution_id = $2 FOR UPDATE',
          [memberId, instId]
        );
        const member = memRes.rows[0];
        if (!member) return 'NOT_FOUND' as const;
        if (member.user_id === req.auth!.userId) return 'SELF' as const;

        if (member.role_name === 'Institution Admin' && member.status === 'Active') {
          const adminCountRes = await client.query<{ c: string }>(
            `SELECT COUNT(*)::text AS c FROM memberships
             WHERE institution_id = $1 AND role_name = 'Institution Admin' AND status = 'Active'`,
            [instId]
          );
          if (Number(adminCountRes.rows[0]?.c || 0) <= 1) return 'LAST_ADMIN' as const;
        }

        await client.query('DELETE FROM invitations WHERE membership_id = $1 AND institution_id = $2', [
          member.id,
          instId,
        ]);
        await client.query('DELETE FROM memberships WHERE id = $1 AND institution_id = $2', [member.id, instId]);
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1,$2,$3,'Removed team member',$4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, member.email]
        );
        return 'OK' as const;
      },
      { institutionId: instId }
    );

    if (outcome === 'NOT_FOUND') return res.status(404).json({ error: 'Member not found.' });
    if (outcome === 'SELF') return res.status(400).json({ error: 'You cannot remove your own active admin membership.' });
    if (outcome === 'LAST_ADMIN') return res.status(400).json({ error: 'Cannot remove the last active Institution Admin.' });
    invalidateAuthCache({ institutionId: instId });
    return res.json({ ok: true });
  })
);

router.patch(
  '/team/roles/:id',
  requireAuth,
  requirePermission('team:write'),
  asyncHandler(async (req, res) => {
    const { permissions } = req.body || {};
    if (!Array.isArray(permissions)) {
      return res.status(400).json({ error: 'permissions array is required.' });
    }

    const sanitized = Array.from(new Set(permissions.map((p) => String(p).trim()).filter(Boolean)));
    const invalid = sanitized.filter((p) => !ALLOWED_PERMISSIONS.has(p));
    if (invalid.length > 0) {
      return res.status(400).json({ error: `Invalid permission values: ${invalid.join(', ')}` });
    }

    const instId = req.auth!.institutionId;
    const roleId = String(req.params.id);

    const updRes = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          'UPDATE roles SET permissions = $1::jsonb WHERE id = $2 AND institution_id = $3 RETURNING *',
          [JSON.stringify(sanitized), roleId, instId]
        ),
      { institutionId: instId }
    );
    if (!updRes.rows[0]) return res.status(404).json({ error: 'Role not found.' });
    invalidateAuthCache({ institutionId: instId });

    return res.json({
      role: { ...updRes.rows[0], permissions: parseArray(updRes.rows[0].permissions) },
    });
  })
);

// ================= PUBLIC STUDENT AI WIDGET (STRICTLY ISOLATED, NO STUDENT PII) =================

router.get(
  '/public/widget/:slug',
  asyncHandler(async (req, res) => {
    const instRes = await query<Record<string, unknown>>(
      `SELECT id, name, slug, website, logo_url, primary_color, accent_color, secondary_color,
              welcome_message, assistant_name, human_escalation, enable_citations,
              widget_position, widget_suggested_questions, allowed_domains, academic_year, admission_status
       FROM institutions WHERE slug = $1`,
      [String(req.params.slug)]
    );
    const inst = instRes.rows[0];
    if (!inst) return res.status(404).json({ error: 'Institution chat widget not found.' });

    const suggestedQuestions = parseArray(inst.widget_suggested_questions);
    return res.json({
      widget: {
        institutionName: inst.name,
        slug: inst.slug,
        website: inst.website,
        logoUrl: typeof inst.logo_url === 'string' ? inst.logo_url : '',
        assistantName: inst.assistant_name,
        welcomeMessage: inst.welcome_message,
        primaryColor: inst.primary_color,
        accentColor: inst.accent_color,
        secondaryColor: inst.secondary_color,
        humanEscalation: Boolean(inst.human_escalation),
        enableCitations: Boolean(inst.enable_citations),
        position: inst.widget_position,
        suggestedQuestions: suggestedQuestions.length > 0
          ? suggestedQuestions
          : ['What courses are available?', 'How much are tuition fees?'],
        academicYear: inst.academic_year,
        admissionStatus: inst.admission_status,
      },
    });
  })
);

router.post(
  '/public/widget/:slug/chat',
  asyncHandler(async (req, res) => {
    const instRes = await query<{ id: string; name: string }>(
      'SELECT id, name FROM institutions WHERE slug = $1',
      [String(req.params.slug)]
    );
    const inst = instRes.rows[0];
    if (!inst) return res.status(404).json({ error: 'Institution not found.' });

    const clientIp = req.ip || 'anonymous';
    const allowed = enforceAiRateLimit(res, [
      {
        limiter: widgetIpLimiter,
        key: `${inst.id}:${clientIp}`,
        message: 'Too many questions sent from your device.',
      },
      {
        limiter: aiInstLimiter,
        key: inst.id,
        message: 'This assistant is temporarily busy due to high visitor traffic.',
      },
    ]);
    if (!allowed) return;

    const { message, conversationId } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Please enter a question.' });
    }
    if (message.length > 1200) {
      return res.status(400).json({ error: 'Question must be under 1,200 characters.' });
    }

    const cleanMessage = message.trim();
    let existingConvId = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : '';
    let history: Array<{ role: string; content: string }> = [];

    if (existingConvId) {
      const existingHistory = await withClient(
        async (client) => {
          const convRes = await client.query(
            "SELECT id FROM conversations WHERE id = $1 AND institution_id = $2 AND channel = 'Public Widget'",
            [existingConvId, inst.id]
          );
          if ((convRes.rowCount || 0) === 0) return null;
          const histRes = await client.query<{ role: string; content: string }>(
            'SELECT role, content FROM messages WHERE conversation_id = $1 AND institution_id = $2 ORDER BY created_at DESC LIMIT 8',
            [existingConvId, inst.id]
          );
          return histRes.rows.reverse();
        },
        { institutionId: inst.id }
      );
      if (existingHistory === null) {
        existingConvId = '';
      } else {
        history = existingHistory;
      }
    }

    try {
      const rag = await generateGroundedResponse({
        institutionId: inst.id,
        question: cleanMessage,
        history,
        speedMode: 'fast',
      });

      const saved = await persistChatTurn({
        institutionId: inst.id,
        existingConvId,
        channel: 'Public Widget',
        userContent: cleanMessage,
        assistantContent: rag.answer,
        citations: rag.citations,
      });

      return res.json({
        conversationId: saved.activeConvId,
        assistantMessageId: saved.assistantMsgId,
        answer: rag.answer,
        citations: rag.citations,
        suggestedFollowups: rag.suggestedFollowups,
        needsHumanEscalation: rag.needsHumanEscalation,
        modelUsed: rag.modelUsed,
        latencyMs: rag.latencyMs,
      });
    } catch (err) {
      if (err instanceof AiServiceError) {
        return res.status(err.statusCode).json({ error: err.message, retryable: err.retryable });
      }
      throw err;
    }
  })
);

router.post(
  '/public/widget/:slug/chat/stream',
  asyncHandler(async (req, res) => {
    const instRes = await query<{ id: string; name: string }>(
      'SELECT id, name FROM institutions WHERE slug = $1',
      [String(req.params.slug)]
    );
    const inst = instRes.rows[0];
    if (!inst) return res.status(404).json({ error: 'Institution not found.' });

    const clientIp = req.ip || 'anonymous';
    const allowed = enforceAiRateLimit(res, [
      {
        limiter: widgetIpLimiter,
        key: `${inst.id}:${clientIp}`,
        message: 'Too many questions sent from your device.',
      },
      {
        limiter: aiInstLimiter,
        key: inst.id,
        message: 'This assistant is temporarily busy due to high visitor traffic.',
      },
    ]);
    if (!allowed) return;

    const { message, conversationId } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Please enter a question.' });
    }
    if (message.length > 1200) {
      return res.status(400).json({ error: 'Question must be under 1,200 characters.' });
    }

    const cleanMessage = message.trim();
    let existingConvId = typeof conversationId === 'string' && conversationId.trim() ? conversationId.trim() : '';
    let history: Array<{ role: string; content: string }> = [];

    if (existingConvId) {
      const existingHistory = await withClient(
        async (client) => {
          const convRes = await client.query(
            "SELECT id FROM conversations WHERE id = $1 AND institution_id = $2 AND channel = 'Public Widget'",
            [existingConvId, inst.id]
          );
          if ((convRes.rowCount || 0) === 0) return null;
          const histRes = await client.query<{ role: string; content: string }>(
            'SELECT role, content FROM messages WHERE conversation_id = $1 AND institution_id = $2 ORDER BY created_at DESC LIMIT 8',
            [existingConvId, inst.id]
          );
          return histRes.rows.reverse();
        },
        { institutionId: inst.id }
      );
      if (existingHistory === null) {
        existingConvId = '';
      } else {
        history = existingHistory;
      }
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    initSse(res);

    try {
      const rag = await generateGroundedResponseStream({
        institutionId: inst.id,
        question: cleanMessage,
        history,
        speedMode: 'fast',
        signal: abortController.signal,
        onMeta: (meta) => {
          sendSse(res, 'meta', {
            modelUsed: meta.modelUsed,
            thinkingLevel: meta.thinkingLevel,
            retrievedCount: meta.retrievedCount,
          });
        },
        onDelta: (text) => {
          sendSse(res, 'delta', { text });
        },
      });

      if (abortController.signal.aborted) {
        res.end();
        return;
      }

      const saved = await persistChatTurn({
        institutionId: inst.id,
        existingConvId,
        channel: 'Public Widget',
        userContent: cleanMessage,
        assistantContent: rag.answer,
        citations: rag.citations,
      });

      sendSse(res, 'done', {
        conversationId: saved.activeConvId,
        assistantMessageId: saved.assistantMsgId,
        answer: rag.answer,
        citations: rag.citations,
        suggestedFollowups: rag.suggestedFollowups,
        needsHumanEscalation: rag.needsHumanEscalation,
        modelUsed: rag.modelUsed,
        ttftMs: rag.ttftMs,
        latencyMs: rag.latencyMs,
      });
      res.end();
    } catch (err) {
      const messageText = err instanceof AiServiceError ? err.message : 'Unable to get an answer right now.';
      const retryable = err instanceof AiServiceError ? err.retryable : false;
      sendSse(res, 'error', { error: messageText, retryable });
      res.end();
    }
  })
);

router.post(
  '/public/widget/:slug/messages/:id/feedback',
  asyncHandler(async (req, res) => {
    const instRes = await query<{ id: string }>(
      'SELECT id FROM institutions WHERE slug = $1',
      [String(req.params.slug)]
    );
    const inst = instRes.rows[0];
    if (!inst) return res.status(404).json({ error: 'Institution not found.' });

    const { helpful } = req.body || {};
    if (typeof helpful !== 'boolean') {
      return res.status(400).json({ error: 'helpful boolean is required.' });
    }

    const updRes = await withClient(
      (client) =>
        client.query(
          `UPDATE messages m
           SET helpful = $1
           FROM conversations c
           WHERE m.id = $2
             AND m.conversation_id = c.id
             AND m.institution_id = $3
             AND c.institution_id = $3
             AND c.channel = 'Public Widget'`,
          [helpful, String(req.params.id), inst.id]
        ),
      { institutionId: inst.id }
    );
    if ((updRes.rowCount || 0) === 0) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    return res.json({ ok: true });
  })
);

router.post(
  '/public/widget/:slug/escalate',
  asyncHandler(async (req, res) => {
    const instRes = await query<{ id: string; name: string }>(
      'SELECT id, name FROM institutions WHERE slug = $1',
      [String(req.params.slug)]
    );
    const inst = instRes.rows[0];
    if (!inst) return res.status(404).json({ error: 'Institution not found.' });

    const { studentName, email, phone, courseInterest, question, conversationId } = req.body || {};
    if (typeof studentName !== 'string' || !studentName.trim()) {
      return res.status(400).json({ error: 'Your name is required for admissions follow-up.' });
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }

    const cleanCourse = typeof courseInterest === 'string' && courseInterest.trim() ? courseInterest.trim() : 'General Admissions';
    const cleanEmail = email.trim().toLowerCase();

    await withTransaction(
      async (client) => {
        const studentId = `stu_${crypto.randomUUID()}`;
        const inquiryId = `inq_${crypto.randomUUID()}`;
        await client.query(
          `INSERT INTO students (id, institution_id, full_name, email, phone, program_interest, stage)
           VALUES ($1,$2,$3,$4,$5,$6,'New')`,
          [studentId, inst.id, studentName.trim(), cleanEmail, typeof phone === 'string' ? phone.trim() : '', cleanCourse]
        );
        await client.query(
          `INSERT INTO inquiries (
             id, institution_id, student_id, student_name, email, phone, course_interest, source, status, ai_summary
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,'Website Widget','New',$8)`,
          [
            inquiryId,
            inst.id,
            studentId,
            studentName.trim(),
            cleanEmail,
            typeof phone === 'string' ? phone.trim() : '',
            cleanCourse,
            typeof question === 'string' && question.trim()
              ? `Escalated from Public Chat Widget: "${question.trim().slice(0, 200)}"`
              : 'Student requested human admissions counselor via Public Chat Widget.',
          ]
        );

        if (typeof conversationId === 'string' && conversationId.trim()) {
          await client.query(
            `UPDATE conversations SET escalated = TRUE, student_name = $1, student_email = $2
             WHERE id = $3 AND institution_id = $4 AND channel = 'Public Widget'`,
            [studentName.trim(), cleanEmail, conversationId.trim(), inst.id]
          );
        }

        await client.query(
          `INSERT INTO notifications (id, institution_id, title, description, category)
           VALUES ($1,$2,$3,$4,'escalation')`,
          [crypto.randomUUID(), inst.id, `Widget Escalation: ${studentName.trim()}`, `Requested advisor follow-up for ${cleanCourse}.`]
        );
      },
      { institutionId: inst.id }
    );

    return res.status(201).json({
      ok: true,
      message: `Thank you, ${studentName.trim()}! An admissions counselor at ${inst.name} will contact you at ${email.trim()}.`,
    });
  })
);

router.post(
  '/public/widget/:slug/verify',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { domain } = req.body || {};
    const instRes = await query<{ slug: string; allowed_domains: unknown }>(
      'SELECT slug, allowed_domains FROM institutions WHERE id = $1',
      [req.auth!.institutionId]
    );
    const inst = instRes.rows[0];
    if (!inst || inst.slug !== req.params.slug) {
      return res.status(403).json({ error: 'Unauthorized widget verification.' });
    }

    const domains = parseArray(toJsonString(inst.allowed_domains, '["localhost"]'));
    const target = typeof domain === 'string' ? domain.trim().toLowerCase() : 'localhost';
    const isAllowed = domains.some((d) => target === d.toLowerCase() || target.endsWith(`.${d.toLowerCase()}`));

    return res.json({
      verified: true,
      domainAllowed: isAllowed,
      publicEndpoint: `/widget/${inst.slug}`,
      checkedAt: new Date().toISOString(),
    });
  })
);

export default router;
