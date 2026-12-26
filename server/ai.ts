import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { query, withClient } from './db.ts';
import { cosineSimilarity, scoreChunkRelevance } from './documents.ts';
import {
  ALLOWED_LLM_MODELS,
  BoundedSemaphore,
  QueueOverloadedError,
  StreamCitationStripper,
  TtlLruCache,
  enrichFollowUpQuery,
  fuseHybridScores,
  isRetryableGeminiError,
  normalizeSpeedMode,
  resolveModel,
  retryWithBackoff,
  selectThinkingLevel,
  withTimeout,
  extractHttpStatus,
  type SpeedMode,
  type ThinkingLevel,
} from './aiConcurrency.ts';

export { ALLOWED_LLM_MODELS, normalizeSpeedMode, type SpeedMode, type ThinkingLevel };

export const EMBEDDING_MODEL = 'gemini-embedding-2';
export const EMBEDDING_DIMENSIONS = 768;

const AI_MAX_CONCURRENCY = Math.max(1, Number(process.env.AI_MAX_CONCURRENCY) || 8);
const AI_MAX_QUEUE = Math.max(1, Number(process.env.AI_MAX_QUEUE) || 32);
const AI_QUEUE_TIMEOUT_MS = Math.max(1000, Number(process.env.AI_QUEUE_TIMEOUT_MS) || 15_000);
const AI_CALL_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_CALL_TIMEOUT_MS) || 28_000);
const EMBED_TIMEOUT_MS = Math.max(2000, Number(process.env.AI_EMBED_TIMEOUT_MS) || 6_000);

const aiSemaphore = new BoundedSemaphore(AI_MAX_CONCURRENCY, AI_MAX_QUEUE, AI_QUEUE_TIMEOUT_MS);

// Non-sensitive, reusable caches only. NEVER cache user/private LLM answers or cross-institution records.
interface InstitutionAiConfig {
  name: string;
  assistant_name: string;
  response_tone: string;
  llm_model: string;
  require_grounding: boolean;
  enable_citations: boolean;
  human_escalation: boolean;
  contact_email: string;
  phone: string;
  academic_year: string;
  admission_status: string;
  available_programs: string;
  application_deadline: string;
  language_preference: string;
  grounding_strictness: number;
}

const instConfigCache = new TtlLruCache<string, InstitutionAiConfig>(200, 60_000);
const hasVectorsCache = new TtlLruCache<string, boolean>(500, 60_000);
const queryEmbeddingCache = new TtlLruCache<string, number[]>(300, 15 * 60_000);

interface CachedChunkRow {
  chunk_id: string;
  source_id: string;
  source_title: string;
  category: string;
  page_number: number;
  content: string;
  embedding: number[] | null;
}

// Per-institution bounded cache of public/reference indexed knowledge chunks only (no private/CRM/user data).
const chunkSnapshotCache = new TtlLruCache<string, CachedChunkRow[]>(20, 120_000);

// Circuit breaker for optional query embeddings: if embedContent fails repeatedly, skip it briefly
// and serve instant lexical retrieval instead of stalling every user request.
let embedConsecutiveFailures = 0;
let embedOpenUntil = 0;
let lastEmbedError: string | null = null;

export function invalidateInstitutionAiCache(institutionId: string): void {
  instConfigCache.delete(institutionId);
}

export function invalidateVectorCache(institutionId: string): void {
  hasVectorsCache.deleteByPrefix(`${institutionId}:`);
  chunkSnapshotCache.delete(institutionId);
}

export function getAiRuntimeStats() {
  return {
    concurrency: aiSemaphore.getStats(),
    caches: {
      institutionConfigs: instConfigCache.size(),
      vectorPresenceFlags: hasVectorsCache.size(),
      queryEmbeddings: queryEmbeddingCache.size(),
      chunkSnapshots: chunkSnapshotCache.size(),
    },
    embeddingCircuitBreaker: {
      open: Date.now() < embedOpenUntil,
      consecutiveFailures: embedConsecutiveFailures,
      lastError: lastEmbedError,
    },
    allowedModels: Array.from(ALLOWED_LLM_MODELS),
  };
}

let cachedClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new AiServiceError(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.',
      503
    );
  }
  if (!cachedClient || cachedClient.apiKey !== apiKey) {
    cachedClient = {
      apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      }),
    };
  }
  return cachedClient.client;
}

export class AiServiceError extends Error {
  statusCode: number;
  retryable: boolean;
  constructor(message: string, statusCode = 500, retryable = false) {
    super(message);
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

export function mapGeminiError(err: unknown): AiServiceError {
  if (err instanceof AiServiceError) return err;
  if (err instanceof QueueOverloadedError) {
    return new AiServiceError(err.message, err.statusCode, true);
  }
  const status = extractHttpStatus(err);
  const msg = err instanceof Error ? err.message : 'Gemini API call failed.';
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
    return new AiServiceError(
      'AI is receiving a lot of requests right now. Please wait a few seconds and try again.',
      429,
      true
    );
  }
  if (status === 401 || status === 403 || /API_KEY|PERMISSION_DENIED/i.test(msg)) {
    return new AiServiceError(
      'The Gemini API key is invalid or missing permissions in Settings > Secrets.',
      403,
      false
    );
  }
  if (status === 503 || status === 502 || status === 500 || status === 504 || /UNAVAILABLE|DEADLINE_EXCEEDED/i.test(msg)) {
    return new AiServiceError(
      'The AI service is temporarily busy. Please try again in a moment.',
      503,
      true
    );
  }
  return new AiServiceError(`AI service error: ${msg}`, 502, isRetryableGeminiError(err));
}

export interface RetrievedChunk {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  category: string;
  pageNumber: number;
  content: string;
  score: number;
}

async function getInstitutionAiConfig(institutionId: string): Promise<InstitutionAiConfig> {
  const cached = instConfigCache.get(institutionId);
  if (cached) return cached;

  const instRes = await query<InstitutionAiConfig>(
    `SELECT name, assistant_name, response_tone, llm_model, require_grounding,
            enable_citations, human_escalation, contact_email, phone,
            academic_year, admission_status, available_programs,
            application_deadline, language_preference, grounding_strictness
     FROM institutions WHERE id = $1`,
    [institutionId]
  );

  const inst = instRes.rows[0];
  if (!inst) {
    throw new AiServiceError('Institution not found.', 404, false);
  }

  instConfigCache.set(institutionId, {
    ...inst,
    grounding_strictness: Number(inst.grounding_strictness ?? 0.5),
  });
  return instConfigCache.get(institutionId)!;
}

function buildInstitutionalContextLine(inst: InstitutionAiConfig): string {
  const parts: string[] = [];
  if (inst.academic_year) parts.push(`Academic Year: ${inst.academic_year}`);
  if (inst.admission_status) parts.push(`Admissions: ${inst.admission_status}`);
  if (inst.application_deadline) parts.push(`Application Deadline: ${inst.application_deadline}`);
  if (inst.available_programs) parts.push(`Programs: ${inst.available_programs}`);
  if (inst.language_preference) parts.push(`Language Preference: ${inst.language_preference}`);
  if (inst.contact_email) parts.push(`Admissions Email: ${inst.contact_email}`);
  if (inst.phone) parts.push(`Phone: ${inst.phone}`);
  return parts.join(' | ');
}

function compactChunkText(text: string, maxChars = 750): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > maxChars ? `${normalized.slice(0, maxChars)}…` : normalized;
}

function parsePgVectorText(raw: unknown): number[] | null {
  if (Array.isArray(raw)) {
    const nums = raw.map(Number);
    return nums.length === EMBEDDING_DIMENSIONS && nums.every(Number.isFinite) ? nums : null;
  }
  if (typeof raw !== 'string' || !raw.startsWith('[')) return null;
  const nums = raw.slice(1, -1).split(',').map(Number);
  return nums.length === EMBEDDING_DIMENSIONS && nums.every(Number.isFinite) ? nums : null;
}

export async function retrieveRelevantChunks(
  institutionId: string,
  searchQuery: string,
  topK = 6,
  sourceIdFilter?: string
): Promise<RetrievedChunk[]> {
  const cleanQuery = searchQuery.trim();
  if (!cleanQuery) return [];

  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );

  // Fast path: load bounded per-institution snapshot of indexed reference chunks (120s TTL)
  // Eliminates cross-region DB round-trips on every question while preserving strict tenant isolation.
  let snapshot = chunkSnapshotCache.get(institutionId);
  if (!snapshot) {
    const fetched = await withClient(
      (client) =>
        client.query<{
          chunk_id: string;
          source_id: string;
          source_title: string;
          category: string;
          page_number: number;
          content: string;
          embedding_text: string | null;
        }>(
          `SELECT
             c.id AS chunk_id,
             c.source_id,
             s.title AS source_title,
             s.category,
             c.page_number,
             c.content,
             CASE WHEN c.embedding IS NOT NULL THEN c.embedding::text ELSE NULL END AS embedding_text
           FROM document_chunks c
           JOIN knowledge_sources s ON s.id = c.source_id
           WHERE c.institution_id = $1
             AND s.institution_id = $1
             AND s.status = 'Indexed'
           LIMIT 250`,
          [institutionId]
        ),
      { institutionId }
    );

    const parsed: CachedChunkRow[] = fetched.rows.map((r) => ({
      chunk_id: r.chunk_id,
      source_id: r.source_id,
      source_title: r.source_title,
      category: r.category,
      page_number: r.page_number,
      content: r.content,
      embedding: parsePgVectorText(r.embedding_text),
    }));

    // Only cache snapshots <= 250 rows to keep memory strictly bounded
    if (fetched.rows.length < 250) {
      chunkSnapshotCache.set(institutionId, parsed);
    }
    const anyVec = parsed.some((r) => r.embedding !== null);
    hasVectorsCache.set(`${institutionId}:*`, anyVec);
    snapshot = parsed;
  }

  const scoped = sourceIdFilter
    ? snapshot.filter((r) => r.source_id === sourceIdFilter)
    : snapshot;

  if (!scoped.length) return [];

  const hasVectors = scoped.some((r) => r.embedding !== null);
  let queryEmbedding: number[] | null = null;
  if (geminiConfigured && hasVectors) {
    queryEmbedding = await tryComputeEmbedding(cleanQuery);
  }

  const candidates = scoped.map((row) => ({
    chunkId: row.chunk_id,
    sourceId: row.source_id,
    sourceTitle: row.source_title,
    category: row.category,
    pageNumber: row.page_number,
    content: row.content,
    semanticScore:
      queryEmbedding && row.embedding ? Math.max(0, cosineSimilarity(queryEmbedding, row.embedding)) : null,
    lexicalScore: scoreChunkRelevance(cleanQuery, row.content, row.source_title),
  }));

  return fuseHybridScores(candidates, topK);
}

export async function tryComputeEmbedding(text: string): Promise<number[] | null> {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 1500);
  if (!normalized) return null;

  const cached = queryEmbeddingCache.get(normalized);
  if (cached) return cached;

  if (Date.now() < embedOpenUntil) {
    return null;
  }

  try {
    const values = await withTimeout(
      (async () => {
        const ai = getAiClient();
        const res = await ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: text.slice(0, 4000),
          config: {
            outputDimensionality: EMBEDDING_DIMENSIONS,
          },
        });
        return res.embeddings?.[0]?.values ?? null;
      })(),
      Math.min(EMBED_TIMEOUT_MS, 2_800),
      'Embedding request'
    );
    if (Array.isArray(values) && values.length === EMBEDDING_DIMENSIONS) {
      embedConsecutiveFailures = 0;
      lastEmbedError = null;
      queryEmbeddingCache.set(normalized, values);
      return values;
    }
    return null;
  } catch (err) {
    embedConsecutiveFailures += 1;
    lastEmbedError = (err instanceof Error ? err.message : String(err)).slice(0, 140);
    if (embedConsecutiveFailures >= 2) {
      embedOpenUntil = Date.now() + 60_000;
      console.warn('Embedding circuit breaker opened for 60s; falling back to lexical RAG:', lastEmbedError);
    }
    return null;
  }
}

function extractTokenCounts(interaction: unknown, promptChars: number, completionChars: number) {
  const usage = (interaction as {
    usage?: {
      total_input_tokens?: number;
      total_output_tokens?: number;
      input_tokens?: number;
      output_tokens?: number;
    };
  })?.usage;
  const promptTokens =
    usage?.total_input_tokens ?? usage?.input_tokens ?? Math.max(1, Math.ceil(promptChars / 4));
  const completionTokens =
    usage?.total_output_tokens ?? usage?.output_tokens ?? Math.max(0, Math.ceil(completionChars / 4));
  return { promptTokens, completionTokens };
}

export function logAiUsageFireAndForget(params: {
  institutionId: string;
  model: string;
  operation: string;
  promptChars: number;
  completionChars: number;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs: number;
  status: 'success' | 'error';
}): void {
  void logAiUsage(params);
}

export async function logAiUsage(params: {
  institutionId: string;
  model: string;
  operation: string;
  promptChars: number;
  completionChars: number;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs: number;
  status: 'success' | 'error';
}): Promise<void> {
  const promptTokens = params.promptTokens ?? Math.max(1, Math.ceil(params.promptChars / 4));
  const completionTokens = params.completionTokens ?? Math.max(0, Math.ceil(params.completionChars / 4));
  const estimatedCostUsd = Number((promptTokens * 0.0000001 + completionTokens * 0.0000004).toFixed(6));

  try {
    await withClient(
      (client) =>
        client.query(
          `INSERT INTO ai_usage_logs (
             id, institution_id, model, operation, prompt_tokens, completion_tokens,
             estimated_cost_usd, latency_ms, status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            crypto.randomUUID(),
            params.institutionId,
            params.model,
            params.operation,
            promptTokens,
            completionTokens,
            estimatedCostUsd,
            params.latencyMs,
            params.status,
          ]
        ),
      { institutionId: params.institutionId }
    );
  } catch (err) {
    console.error('Failed to log AI usage:', err instanceof Error ? err.message : err);
  }
}

export interface CitationResult {
  sourceId: string;
  chunkId: string;
  sourceTitle: string;
  pageNumber: number;
  relevanceScore: number;
  excerpt: string;
}

export interface GroundedChatResult {
  answer: string;
  citations: CitationResult[];
  suggestedFollowups: string[];
  needsHumanEscalation: boolean;
  modelUsed: string;
  thinkingLevel: ThinkingLevel;
  ttftMs: number;
  latencyMs: number;
}

function buildFallbackResponse(inst: InstitutionAiConfig, model: string, thinkingLevel: ThinkingLevel, elapsed: number): GroundedChatResult {
  return {
    answer: `I couldn't find verified information about that in ${inst.name}'s uploaded documents. Please contact Admissions directly at ${inst.contact_email || 'our admissions office'}${inst.phone ? ` (${inst.phone})` : ''} or request human staff escalation.`,
    citations: [],
    suggestedFollowups: [
      'What documents are required for admission?',
      'What is the tuition fee structure?',
      'Are scholarships available?',
    ],
    needsHumanEscalation: Boolean(inst.human_escalation),
    modelUsed: model,
    thinkingLevel,
    ttftMs: elapsed,
    latencyMs: elapsed,
  };
}

function buildVerifiedCitations(
  inst: InstitutionAiConfig,
  retrieved: RetrievedChunk[],
  citedIds: string[]
): CitationResult[] {
  if (!inst.enable_citations) return [];
  const retrievedById = new Map(retrieved.map((r) => [r.chunkId, r]));
  const uniqueVerified = new Map<string, RetrievedChunk>();
  for (const id of citedIds) {
    const match = retrievedById.get(id);
    if (match) uniqueVerified.set(match.chunkId, match);
  }
  return Array.from(uniqueVerified.values()).map((c) => ({
    sourceId: c.sourceId,
    chunkId: c.chunkId,
    sourceTitle: c.sourceTitle,
    pageNumber: c.pageNumber,
    relevanceScore: c.score,
    excerpt: c.content.slice(0, 220),
  }));
}

function buildContextPrompt(
  inst: InstitutionAiConfig,
  retrieved: RetrievedChunk[],
  history: Array<{ role: string; content: string }>,
  question: string,
  maxCharsPerChunk: number
) {
  const contextBlock = retrieved
    .map(
      (c) =>
        `[ID:${c.chunkId}|${c.sourceTitle}|p.${c.pageNumber}]\n${compactChunkText(c.content, maxCharsPerChunk)}`
    )
    .join('\n\n');

  const recentHistory = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 500)}`)
    .join('\n');

  const metaLine = buildInstitutionalContextLine(inst);
  return {
    contextBlock,
    metaLine,
    userPrompt: `${recentHistory ? `Recent Conversation:\n${recentHistory}\n\n` : ''}Verified Knowledge Chunks:\n${contextBlock || 'None matched.'}\n\nQuestion: ${question}`,
  };
}

export async function generateGroundedResponse(params: {
  institutionId: string;
  question: string;
  history: Array<{ role: string; content: string }>;
  speedMode?: SpeedMode;
}): Promise<GroundedChatResult> {
  const overallStart = Date.now();
  const speedMode = normalizeSpeedMode(params.speedMode);
  const retrievalQuery = enrichFollowUpQuery(params.question, params.history);
  const topK = speedMode === 'deep' ? 7 : speedMode === 'fast' ? 4 : 6;
  const maxChunkChars = speedMode === 'deep' ? 950 : speedMode === 'fast' ? 620 : 780;

  // Parallelize institution config lookup and hybrid retrieval
  const [inst, retrieved] = await Promise.all([
    getInstitutionAiConfig(params.institutionId),
    retrieveRelevantChunks(params.institutionId, retrievalQuery, topK),
  ]);

  const model = resolveModel(inst.llm_model, speedMode);
  const thinkingLevel = selectThinkingLevel(model, params.question, speedMode);

  if (inst.require_grounding && retrieved.length === 0) {
    return buildFallbackResponse(inst, model, thinkingLevel, Date.now() - overallStart);
  }

  const { metaLine, userPrompt } = buildContextPrompt(inst, retrieved, params.history, params.question, maxChunkChars);

  const strictNote =
    inst.grounding_strictness >= 0.7
      ? 'Be extra conservative: if a fact is not explicitly stated in the chunks, refuse to guess.'
      : 'Stay strictly faithful to the chunks without extrapolating undocumented policies.';

  const systemInstruction = `You are ${inst.assistant_name}, the official AI Assistant for ${inst.name}.
Tone: ${inst.response_tone}.${metaLine ? `\nInstitution Info: ${metaLine}.` : ''}
Rules:
1. Answer ONLY using facts explicitly stated in Verified Knowledge Chunks below (or Institution Info above).
2. NEVER invent fees, deadlines, scholarships, policies, or contact details.
3. If the answer isn't in the chunks, clearly say so and suggest contacting ${inst.contact_email || 'Admissions'}.
4. In "citedChunkIds", ONLY include exact ID values from [ID:...|...] that directly support your answer.
5. Keep answers concise, clear, and well-structured with short paragraphs or "• " bullets.
6. Match the user's language when they write in Nepali/Hindi/other languages if supported by Language Preference.
7. ${strictNote}`;

  const startedAt = Date.now();
  try {
    const interaction = await aiSemaphore.run(() =>
      retryWithBackoff(
        () =>
          withTimeout(
            getAiClient().interactions.create({
              model,
              input: userPrompt,
              system_instruction: systemInstruction,
              generation_config: { thinking_level: thinkingLevel },
              store: false,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'object',
                  properties: {
                    answer: { type: 'string', description: 'Concise grounded answer.' },
                    citedChunkIds: {
                      type: 'array',
                      items: { type: 'string' },
                      description: 'Exact ID values from [ID:...|...] supporting the answer.',
                    },
                    suggestedFollowups: {
                      type: 'array',
                      items: { type: 'string' },
                      description: '2-3 concise follow-up questions.',
                    },
                    needsHumanEscalation: {
                      type: 'boolean',
                      description: 'True if unavailable in documents or user asks for human staff.',
                    },
                  },
                  required: ['answer', 'citedChunkIds', 'suggestedFollowups', 'needsHumanEscalation'],
                },
              },
            }),
            AI_CALL_TIMEOUT_MS,
            'AI response'
          ),
        { maxRetries: 2, baseDelayMs: 350, maxDelayMs: 3500 }
      )
    );

    const latencyMs = Date.now() - overallStart;
    const rawOutput = interaction.output_text?.trim() || '{}';
    const { promptTokens, completionTokens } = extractTokenCounts(
      interaction,
      systemInstruction.length + userPrompt.length,
      rawOutput.length
    );

    logAiUsageFireAndForget({
      institutionId: params.institutionId,
      model,
      operation: 'rag_chat',
      promptChars: systemInstruction.length + userPrompt.length,
      completionChars: rawOutput.length,
      promptTokens,
      completionTokens,
      latencyMs: Date.now() - startedAt,
      status: 'success',
    });

    const parsed = JSON.parse(rawOutput) as {
      answer?: string;
      citedChunkIds?: string[];
      suggestedFollowups?: string[];
      needsHumanEscalation?: boolean;
    };

    const citations = buildVerifiedCitations(inst, retrieved, parsed.citedChunkIds || []);
    return {
      answer: parsed.answer || 'Unable to generate a response.',
      citations,
      suggestedFollowups: (parsed.suggestedFollowups || []).slice(0, 3),
      needsHumanEscalation: Boolean(parsed.needsHumanEscalation),
      modelUsed: model,
      thinkingLevel,
      ttftMs: latencyMs,
      latencyMs,
    };
  } catch (err) {
    logAiUsageFireAndForget({
      institutionId: params.institutionId,
      model,
      operation: 'rag_chat',
      promptChars: systemInstruction.length + userPrompt.length,
      completionChars: 0,
      latencyMs: Date.now() - startedAt,
      status: 'error',
    });
    throw mapGeminiError(err);
  }
}

export async function generateGroundedResponseStream(params: {
  institutionId: string;
  question: string;
  history: Array<{ role: string; content: string }>;
  speedMode?: SpeedMode;
  signal?: AbortSignal;
  onMeta?: (meta: { modelUsed: string; thinkingLevel: ThinkingLevel; retrievedCount: number }) => void;
  onDelta: (text: string) => void;
}): Promise<GroundedChatResult> {
  const overallStart = Date.now();
  const speedMode = normalizeSpeedMode(params.speedMode);
  const retrievalQuery = enrichFollowUpQuery(params.question, params.history);
  const topK = speedMode === 'deep' ? 7 : speedMode === 'fast' ? 4 : 6;
  const maxChunkChars = speedMode === 'deep' ? 950 : speedMode === 'fast' ? 620 : 780;

  const [inst, retrieved] = await Promise.all([
    getInstitutionAiConfig(params.institutionId),
    retrieveRelevantChunks(params.institutionId, retrievalQuery, topK),
  ]);

  const model = resolveModel(inst.llm_model, speedMode);
  const thinkingLevel = selectThinkingLevel(model, params.question, speedMode);

  params.onMeta?.({ modelUsed: model, thinkingLevel, retrievedCount: retrieved.length });

  if (inst.require_grounding && retrieved.length === 0) {
    const fallback = buildFallbackResponse(inst, model, thinkingLevel, Date.now() - overallStart);
    params.onDelta(fallback.answer);
    return fallback;
  }

  const { metaLine, userPrompt } = buildContextPrompt(inst, retrieved, params.history, params.question, maxChunkChars);

  const systemInstruction = `You are ${inst.assistant_name}, the official AI Assistant for ${inst.name}.
Tone: ${inst.response_tone}.${metaLine ? `\nInstitution Info: ${metaLine}.` : ''}
Rules:
1. Answer ONLY using facts explicitly stated in Verified Knowledge Chunks below (or Institution Info above). NEVER invent fees, deadlines, scholarships, or policies.
2. If the answer isn't in the chunks, clearly state it is not in the uploaded documents and suggest contacting ${inst.contact_email || 'Admissions'}.
3. Write a clean, concise, well-formatted answer directly in plain text (short paragraphs or "• " bullets). Do NOT output JSON or markdown code fences.
4. Immediately after each key factual sentence or bullet, place an inline citation tag using the exact chunk ID like [CITE:chunk_id] (these are stripped automatically for display). Only cite IDs that appear in [ID:...|...].
5. At the very end on a new line, output [[FOLLOWUPS]] followed by 3 short suggested follow-up questions separated by | (e.g. [[FOLLOWUPS]] What about scholarships? | How do I apply? | Is hostel available?).
6. Match the user's language if supported by Language Preference.`;

  const startedAt = Date.now();
  let ttftMs = 0;
  let fullVisible = '';
  let rawCompletionChars = 0;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  const stripper = new StreamCitationStripper();

  try {
    await aiSemaphore.run(async () => {
      await withTimeout(
        (async () => {
          // Retry ONLY stream creation before any visible delta is sent
          const stream = await retryWithBackoff(
            () =>
              withTimeout(
                getAiClient().interactions.create({
                  model,
                  input: userPrompt,
                  system_instruction: systemInstruction,
                  generation_config: { thinking_level: thinkingLevel },
                  stream: true,
                  store: false,
                }),
                Math.min(AI_CALL_TIMEOUT_MS, 20_000),
                'AI stream connection'
              ),
            { maxRetries: 2, baseDelayMs: 350, maxDelayMs: 3000 }
          );

          for await (const event of stream) {
            if (params.signal?.aborted) break;

            if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
              rawCompletionChars += event.delta.text.length;
              const visible = stripper.push(event.delta.text);
              if (visible) {
                if (!ttftMs) ttftMs = Date.now() - overallStart;
                fullVisible += visible;
                params.onDelta(visible);
              }
            } else if (event.event_type === 'interaction.completed') {
              const usage = (event.interaction as {
                usage?: { total_input_tokens?: number; total_output_tokens?: number; input_tokens?: number; output_tokens?: number };
              })?.usage;
              promptTokens = usage?.total_input_tokens ?? usage?.input_tokens;
              completionTokens = usage?.total_output_tokens ?? usage?.output_tokens;
            }
          }
        })(),
        AI_CALL_TIMEOUT_MS + 10_000,
        'AI response stream'
      );
    });

    const flushed = stripper.flush();
    if (flushed.remainingVisible) {
      if (!ttftMs) ttftMs = Date.now() - overallStart;
      fullVisible += flushed.remainingVisible;
      params.onDelta(flushed.remainingVisible);
    }

    const latencyMs = Date.now() - overallStart;
    if (!ttftMs) ttftMs = latencyMs;
    const cleanAnswer = fullVisible.replace(/[ \t]+\n/g, '\n').trim() || 'Unable to generate a response.';

    const citations = buildVerifiedCitations(inst, retrieved, flushed.citedChunkIds);
    const needsHumanEscalation =
      Boolean(inst.human_escalation) &&
      (citations.length === 0 || /not available|couldn't find|contact admissions|human staff/i.test(cleanAnswer));

    logAiUsageFireAndForget({
      institutionId: params.institutionId,
      model,
      operation: 'rag_chat_stream',
      promptChars: systemInstruction.length + userPrompt.length,
      completionChars: rawCompletionChars,
      promptTokens,
      completionTokens,
      latencyMs: Date.now() - startedAt,
      status: 'success',
    });

    return {
      answer: cleanAnswer,
      citations,
      suggestedFollowups: flushed.suggestedFollowups.length
        ? flushed.suggestedFollowups
        : [
            'What documents are required for admission?',
            'What is the tuition fee structure?',
            'Are scholarships available?',
          ],
      needsHumanEscalation,
      modelUsed: model,
      thinkingLevel,
      ttftMs,
      latencyMs,
    };
  } catch (err) {
    logAiUsageFireAndForget({
      institutionId: params.institutionId,
      model,
      operation: 'rag_chat_stream',
      promptChars: systemInstruction.length + userPrompt.length,
      completionChars: rawCompletionChars,
      latencyMs: Date.now() - startedAt,
      status: 'error',
    });
    throw mapGeminiError(err);
  }
}

export async function analyzeInquiryIntelligence(params: {
  institutionId: string;
  studentName: string;
  courseInterest: string;
  source: string;
  notes: string[];
  customPrompt?: string;
}): Promise<{
  category: string;
  intent: string;
  urgency: string;
  summary: string;
  suggestedReply: string;
}> {
  const [inst, chunks] = await Promise.all([
    getInstitutionAiConfig(params.institutionId),
    retrieveRelevantChunks(params.institutionId, `${params.courseInterest} admission requirements fees`, 3),
  ]);

  const contextText = chunks.map((c) => `[${c.sourceTitle}] ${compactChunkText(c.content, 550)}`).join('\n\n');

  const prompt = `Analyze this student inquiry for ${inst.name}.
Student: ${params.studentName}
Course Interest: ${params.courseInterest}
Source: ${params.source}
Staff Notes: ${params.notes.join(' | ') || 'None yet'}
${params.customPrompt ? `Extra Instructions: ${params.customPrompt}` : ''}

Institution Info: ${buildInstitutionalContextLine(inst)}
Knowledge Context:
${contextText || 'No additional documents retrieved.'}`;

  const startedAt = Date.now();
  const model = resolveModel(inst.llm_model, 'fast');
  const thinkingLevel = selectThinkingLevel(model, params.courseInterest, 'fast');
  try {
    const interaction = await aiSemaphore.run(() =>
      retryWithBackoff(
        () =>
          withTimeout(
            getAiClient().interactions.create({
              model,
              input: prompt,
              system_instruction:
                'You are an admissions CRM intelligence analyst. Classify the inquiry, summarize it concisely, and draft a polite, accurate suggested email reply for staff review.',
              generation_config: { thinking_level: thinkingLevel },
              store: false,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'object',
                  properties: {
                    category: { type: 'string' },
                    intent: { type: 'string' },
                    urgency: { type: 'string' },
                    summary: { type: 'string' },
                    suggestedReply: { type: 'string' },
                  },
                  required: ['category', 'intent', 'urgency', 'summary', 'suggestedReply'],
                },
              },
            }),
            AI_CALL_TIMEOUT_MS,
            'Inquiry analysis'
          ),
        { maxRetries: 2, baseDelayMs: 350, maxDelayMs: 3000 }
      )
    );

    const raw = interaction.output_text?.trim() || '{}';
    const { promptTokens, completionTokens } = extractTokenCounts(interaction, prompt.length, raw.length);
    logAiUsageFireAndForget({
      institutionId: params.institutionId,
      model,
      operation: 'inquiry_intelligence',
      promptChars: prompt.length,
      completionChars: raw.length,
      promptTokens,
      completionTokens,
      latencyMs: Date.now() - startedAt,
      status: 'success',
    });

    const parsed = JSON.parse(raw);
    return {
      category: parsed.category || 'Admissions & Eligibility',
      intent: parsed.intent || `Program inquiry for ${params.courseInterest}`,
      urgency: parsed.urgency || 'Medium',
      summary: parsed.summary || 'Prospective student requesting admissions details.',
      suggestedReply: parsed.suggestedReply || '',
    };
  } catch (err) {
    logAiUsageFireAndForget({
      institutionId: params.institutionId,
      model,
      operation: 'inquiry_intelligence',
      promptChars: prompt.length,
      completionChars: 0,
      latencyMs: Date.now() - startedAt,
      status: 'error',
    });
    throw mapGeminiError(err);
  }
}
