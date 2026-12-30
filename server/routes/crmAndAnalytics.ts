import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { withClient, withTransaction, serializeRecordWithDemo } from '../db.ts';
import { requireAuth, requirePermission } from '../auth.ts';
import { analyzeInquiryIntelligence, AiServiceError } from '../ai.ts';

const router = Router();

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function formatInquirySeries(
  days: number,
  totalConv: number,
  escalations: number,
  dailyInqRows: Array<{ day: string; c: string | number }>,
  dailyConvRows: Array<{ day: string; total: string | number; resolved: string | number }>
) {
  const inqMap = new Map(dailyInqRows.map((r) => [r.day, Number(r.c)]));
  const convMap = new Map(
    dailyConvRows.map((r) => [r.day, { total: Number(r.total), resolved: Number(r.resolved) }])
  );
  const baselineRate = totalConv > 0 ? Math.max(0, Math.min(100, ((totalConv - escalations) / totalConv) * 100)) : 100;

  const points: Array<{ date: string; total: number; aiResolved: number; resolutionRate: number }> = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const isoDay = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const total = inqMap.get(isoDay) || 0;
    const dayConv = convMap.get(isoDay) || { total: 0, resolved: 0 };
    const aiResolved = dayConv.resolved;
    const resolutionRate = dayConv.total > 0
      ? Number(((dayConv.resolved / dayConv.total) * 100).toFixed(1))
      : Number(baselineRate.toFixed(1));
    points.push({ date: label, total, aiResolved, resolutionRate });
  }
  return points;
}

router.get(
  '/overview',
  requireAuth,
  requirePermission('overview:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const rangeDays = Math.min(90, Math.max(7, Number(req.query.days) || 30));

    // Single round-trip CTE query replaces 12 sequential queries across 2 transactions
    const row = await withClient(
      async (client) => {
        const result = await client.query<{
          inquiries: Array<{ status: string; source: string; course_interest: string; is_demo: boolean }>;
          conv_total: string;
          conv_resolved: string;
          popular_questions: Array<{ id: string; title: string; question: string; updated_at: string }>;
          recent_audit: Array<Record<string, unknown>>;
          recent_notifs: Array<Record<string, unknown>>;
          doc_count: string;
          conv_titles: string[];
          daily_inq: Array<{ day: string; c: string }>;
          daily_conv: Array<{ day: string; total: string; resolved: string }>;
        }>(
          `SELECT
             COALESCE((
               SELECT json_agg(json_build_object('status', status, 'source', source, 'course_interest', course_interest, 'is_demo', is_demo))
               FROM inquiries WHERE institution_id = $1
             ), '[]'::json) AS inquiries,
             (SELECT COUNT(*)::text FROM conversations WHERE institution_id = $1) AS conv_total,
             COALESCE((SELECT SUM(CASE WHEN escalated = FALSE THEN 1 ELSE 0 END)::text FROM conversations WHERE institution_id = $1), '0') AS conv_resolved,
             COALESCE((
               SELECT json_agg(pq) FROM (
                 SELECT id, title, question, updated_at FROM (
                   SELECT DISTINCT ON (c.id) c.id, c.title, m.content AS question, c.updated_at
                   FROM conversations c
                   JOIN messages m ON m.conversation_id = c.id AND m.institution_id = c.institution_id AND m.role = 'user'
                   WHERE c.institution_id = $1
                   ORDER BY c.id, m.created_at DESC
                 ) latest
                 ORDER BY updated_at DESC
                 LIMIT 5
               ) pq
             ), '[]'::json) AS popular_questions,
             COALESCE((
               SELECT json_agg(a) FROM (
                 SELECT id, actor_name, action, target, created_at
                 FROM audit_logs WHERE institution_id = $1 ORDER BY created_at DESC LIMIT 5
               ) a
             ), '[]'::json) AS recent_audit,
             COALESCE((
               SELECT json_agg(n) FROM (
                 SELECT id, title, description, category, created_at
                 FROM notifications WHERE institution_id = $1 ORDER BY created_at DESC LIMIT 5
               ) n
             ), '[]'::json) AS recent_notifs,
             (SELECT COUNT(*)::text FROM knowledge_sources WHERE institution_id = $1 AND status = 'Indexed') AS doc_count,
             COALESCE((SELECT json_agg(title) FROM conversations WHERE institution_id = $1), '[]'::json) AS conv_titles,
             COALESCE((
               SELECT json_agg(di) FROM (
                 SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::text AS c
                 FROM inquiries
                 WHERE institution_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval
                 GROUP BY day
               ) di
             ), '[]'::json) AS daily_inq,
             COALESCE((
               SELECT json_agg(dc) FROM (
                 SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
                        COUNT(*)::text AS total,
                        SUM(CASE WHEN escalated = FALSE THEN 1 ELSE 0 END)::text AS resolved
                 FROM conversations
                 WHERE institution_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval
                 GROUP BY day
               ) dc
             ), '[]'::json) AS daily_conv`,
          [instId, String(rangeDays)]
        );
        return result.rows[0];
      },
      { institutionId: instId }
    );

    const inquiries = row?.inquiries || [];
    const totalInquiries = inquiries.length;
    const newCount = inquiries.filter((i) => i.status === 'New').length;
    const contactedCount = inquiries.filter((i) => i.status === 'Contacted').length;
    const interestedCount = inquiries.filter((i) => i.status === 'Interested').length;
    const appliedCount = inquiries.filter((i) => i.status === 'Applied').length;
    const enrolledCount = inquiries.filter((i) => i.status === 'Enrolled').length;

    const activeChats = Number(row?.conv_total || 0);
    const resolvedChats = Number(row?.conv_resolved || 0);
    const escalations = Math.max(0, activeChats - resolvedChats);
    const aiResolutionRate = activeChats > 0 ? Math.round((resolvedChats / activeChats) * 100) : 100;
    const conversionRate = totalInquiries > 0 ? Math.round(((appliedCount + enrolledCount) / totalInquiries) * 100) : 0;

    let admissionsCount = 0;
    let generalCount = 0;
    let otherCount = 0;
    for (const title of row?.conv_titles || []) {
      const t = String(title || '').toLowerCase();
      if (t.includes('admis') || t.includes('fee') || t.includes('scholar') || t.includes('apply')) admissionsCount++;
      else if (t.includes('course') || t.includes('hostel') || t.includes('calendar')) generalCount++;
      else otherCount++;
    }
    const totalUsageCats = Math.max(1, admissionsCount + generalCount + otherCount);
    const admPct = Math.round((admissionsCount / totalUsageCats) * 100);
    const genPct = Math.round((generalCount / totalUsageCats) * 100);

    const recentNotifs = (row?.recent_notifs || []).map(serializeRecordWithDemo);
    const recentAudit = (row?.recent_audit || []).map(serializeRecordWithDemo);
    const popularQuestions = (row?.popular_questions || []).map((r) =>
      serializeRecordWithDemo(r as unknown as Record<string, unknown>)
    );

    return res.json({
      kpis: {
        totalInquiries,
        newInquiriesCount: newCount,
        activeChats,
        conversionRate,
        aiResolutionRate,
        indexedDocs: Number(row?.doc_count || 0),
        hasDemoData: inquiries.some((i) => i.is_demo === true),
      },
      inquirySeries: formatInquirySeries(rangeDays, activeChats, escalations, row?.daily_inq || [], row?.daily_conv || []),
      funnel: {
        total: totalInquiries,
        engaged: totalInquiries - newCount,
        applied: appliedCount + enrolledCount,
        enrolled: enrolledCount,
        engagementRate: totalInquiries > 0 ? Number((((totalInquiries - newCount) / totalInquiries) * 100).toFixed(1)) : 0,
        applicationRate: totalInquiries > 0 ? Number((((appliedCount + enrolledCount) / Math.max(1, totalInquiries - newCount)) * 100).toFixed(1)) : 0,
        enrollmentRate: appliedCount + enrolledCount > 0 ? Number(((enrolledCount / (appliedCount + enrolledCount)) * 100).toFixed(1)) : 0,
      },
      aiUsageBreakdown: [
        { name: 'Admissions', value: admPct, color: '#B7F357' },
        { name: 'General Info', value: genPct, color: '#8B7CF6' },
        { name: 'Others', value: Math.max(0, 100 - admPct - genPct), color: '#D4D6D2' },
      ],
      popularQuestions,
      recentActivity: recentNotifs.length > 0 ? recentNotifs : recentAudit,
      statusCounts: {
        all: totalInquiries,
        New: newCount,
        Contacted: contactedCount,
        Interested: interestedCount,
        Applied: appliedCount,
        Enrolled: enrolledCount,
      },
    });
  })
);

router.get(
  '/inquiries',
  requireAuth,
  requirePermission('inquiries:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const status = typeof req.query.status === 'string' ? req.query.status : 'All';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const source = typeof req.query.source === 'string' ? req.query.source : 'All';

    const params: string[] = [instId];
    let filterSql = 'institution_id = $1';

    if (status && status !== 'All') {
      params.push(status);
      filterSql += ` AND status = $${params.length}`;
    }
    if (source && source !== 'All') {
      params.push(source);
      filterSql += ` AND source = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      filterSql += ` AND (LOWER(student_name) LIKE $${idx} OR LOWER(email) LIKE $${idx} OR LOWER(course_interest) LIKE $${idx})`;
    }

    const row = await withClient(
      async (client) => {
        const result = await client.query<{
          filtered: Array<Record<string, unknown>>;
          statuses: string[];
        }>(
          `SELECT
             COALESCE((
               SELECT json_agg(r ORDER BY r.created_at DESC)
               FROM (SELECT * FROM inquiries WHERE ${filterSql}) r
             ), '[]'::json) AS filtered,
             COALESCE((
               SELECT json_agg(status) FROM inquiries WHERE institution_id = $1
             ), '[]'::json) AS statuses`,
          params
        );
        return result.rows[0];
      },
      { institutionId: instId }
    );

    const rows = (row?.filtered || []).map(serializeRecordWithDemo);
    const allStatuses = row?.statuses || [];
    const counts = {
      All: allStatuses.length,
      New: allStatuses.filter((s) => s === 'New').length,
      Contacted: allStatuses.filter((s) => s === 'Contacted').length,
      Interested: allStatuses.filter((s) => s === 'Interested').length,
      Applied: allStatuses.filter((s) => s === 'Applied').length,
      Enrolled: allStatuses.filter((s) => s === 'Enrolled').length,
    };

    return res.json({ inquiries: rows, counts });
  })
);

router.get(
  '/inquiries/:id',
  requireAuth,
  requirePermission('inquiries:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const inquiryId = String(req.params.id);

    const result = await withClient(
      async (client) => {
        const inqRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM inquiries WHERE id = $1 AND institution_id = $2',
          [inquiryId, instId]
        );
        if (!inqRes.rows[0]) return null;
        const notesRes = await client.query<Record<string, unknown>>(
          'SELECT * FROM inquiry_notes WHERE inquiry_id = $1 AND institution_id = $2 ORDER BY created_at DESC',
          [inquiryId, instId]
        );
        return {
          inquiry: serializeRecordWithDemo(inqRes.rows[0]),
          notes: notesRes.rows.map(serializeRecordWithDemo),
        };
      },
      { institutionId: instId }
    );

    if (!result) {
      return res.status(404).json({ error: 'Inquiry not found.' });
    }
    return res.json(result);
  })
);

router.post(
  '/inquiries',
  requireAuth,
  requirePermission('inquiries:write'),
  asyncHandler(async (req, res) => {
    const { studentName, email, phone, location, courseInterest, source, status } = req.body || {};
    if (typeof studentName !== 'string' || !studentName.trim()) {
      return res.status(400).json({ error: 'Student name is required.' });
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'Valid student email is required.' });
    }

    const instId = req.auth!.institutionId;
    const studentId = `stu_${crypto.randomUUID()}`;
    const inquiryId = `inq_${crypto.randomUUID()}`;
    const cleanCourse = typeof courseInterest === 'string' && courseInterest.trim() ? courseInterest.trim() : 'General Admissions';
    const cleanStatus = ['New', 'Contacted', 'Interested', 'Applied', 'Enrolled'].includes(status) ? status : 'New';
    const cleanSource = typeof source === 'string' && source.trim() ? source.trim() : 'Website';

    const created = await withTransaction(
      async (client) => {
        await client.query(
          `INSERT INTO students (id, institution_id, full_name, email, phone, location, program_interest, stage)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            studentId,
            instId,
            studentName.trim(),
            email.trim().toLowerCase(),
            typeof phone === 'string' ? phone.trim() : '',
            typeof location === 'string' ? location.trim() : '',
            cleanCourse,
            cleanStatus,
          ]
        );

        const inqRes = await client.query<Record<string, unknown>>(
          `INSERT INTO inquiries (
             id, institution_id, student_id, student_name, email, phone, location,
             course_interest, source, status, ai_category, ai_intent
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Admissions', $11)
           RETURNING *`,
          [
            inquiryId,
            instId,
            studentId,
            studentName.trim(),
            email.trim().toLowerCase(),
            typeof phone === 'string' ? phone.trim() : '',
            typeof location === 'string' ? location.trim() : '',
            cleanCourse,
            cleanSource,
            cleanStatus,
            `Inquiring about ${cleanCourse}`,
          ]
        );

        await client.query(
          `INSERT INTO notifications (id, institution_id, title, description, category)
           VALUES ($1, $2, $3, $4, 'inquiry')`,
          [crypto.randomUUID(), instId, `New inquiry from ${studentName.trim()}`, `${cleanCourse} · ${cleanSource}`]
        );

        return serializeRecordWithDemo(inqRes.rows[0]);
      },
      { institutionId: instId }
    );

    return res.status(201).json({ inquiry: created });
  })
);

router.patch(
  '/inquiries/:id',
  requireAuth,
  requirePermission('inquiries:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const inquiryId = String(req.params.id);
    const { status, assignedTo, followUpAt, courseInterest, studentName, email, phone, location, source } = req.body || {};

    const updated = await withTransaction(
      async (client) => {
        const existRes = await client.query<{ id: string; student_id: string | null; student_name: string }>(
          'SELECT id, student_id, student_name FROM inquiries WHERE id = $1 AND institution_id = $2',
          [inquiryId, instId]
        );
        const existing = existRes.rows[0];
        if (!existing) return 'NOT_FOUND' as const;

        const updates: string[] = [];
        const params: string[] = [];
        const studentUpdates: string[] = [];
        const studentParams: string[] = [];

        if (typeof status === 'string' && ['New', 'Contacted', 'Interested', 'Applied', 'Enrolled'].includes(status)) {
          params.push(status);
          updates.push(`status = $${params.length}`);
          studentParams.push(status);
          studentUpdates.push(`stage = $${studentParams.length}`);
        }
        if (typeof studentName === 'string' && studentName.trim()) {
          params.push(studentName.trim());
          updates.push(`student_name = $${params.length}`);
          studentParams.push(studentName.trim());
          studentUpdates.push(`full_name = $${studentParams.length}`);
        }
        if (typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
          params.push(email.trim().toLowerCase());
          updates.push(`email = $${params.length}`);
          studentParams.push(email.trim().toLowerCase());
          studentUpdates.push(`email = $${studentParams.length}`);
        }
        if (typeof phone === 'string') {
          params.push(phone.trim());
          updates.push(`phone = $${params.length}`);
          studentParams.push(phone.trim());
          studentUpdates.push(`phone = $${studentParams.length}`);
        }
        if (typeof location === 'string') {
          params.push(location.trim());
          updates.push(`location = $${params.length}`);
          studentParams.push(location.trim());
          studentUpdates.push(`location = $${studentParams.length}`);
        }
        if (typeof source === 'string' && source.trim()) {
          params.push(source.trim());
          updates.push(`source = $${params.length}`);
        }
        if (typeof assignedTo === 'string') {
          params.push(assignedTo.trim());
          updates.push(`assigned_to = $${params.length}`);
        }
        if (typeof followUpAt === 'string') {
          params.push(followUpAt.trim());
          updates.push(`follow_up_at = $${params.length}`);
        }
        if (typeof courseInterest === 'string' && courseInterest.trim()) {
          params.push(courseInterest.trim());
          updates.push(`course_interest = $${params.length}`);
          studentParams.push(courseInterest.trim());
          studentUpdates.push(`program_interest = $${studentParams.length}`);
        }

        if (updates.length === 0) return 'NO_FIELDS' as const;

        if (existing.student_id && studentUpdates.length > 0) {
          studentUpdates.push('updated_at = NOW()');
          studentParams.push(existing.student_id, instId);
          await client.query(
            `UPDATE students SET ${studentUpdates.join(', ')}
             WHERE id = $${studentParams.length - 1} AND institution_id = $${studentParams.length}`,
            studentParams
          );
        }

        updates.push('updated_at = NOW()');
        params.push(inquiryId, instId);

        const updRes = await client.query<Record<string, unknown>>(
          `UPDATE inquiries SET ${updates.join(', ')}
           WHERE id = $${params.length - 1} AND institution_id = $${params.length}
           RETURNING *`,
          params
        );

        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1, $2, $3, 'Updated inquiry', $4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, `${(typeof studentName === 'string' && studentName.trim()) || existing.student_name}${status ? ` -> ${status}` : ''}`]
        );

        return serializeRecordWithDemo(updRes.rows[0]);
      },
      { institutionId: instId }
    );

    if (updated === 'NOT_FOUND') return res.status(404).json({ error: 'Inquiry not found.' });
    if (updated === 'NO_FIELDS') return res.status(400).json({ error: 'No valid update fields supplied.' });
    return res.json({ inquiry: updated });
  })
);

router.delete(
  '/inquiries/:id',
  requireAuth,
  requirePermission('inquiries:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const inquiryId = String(req.params.id);

    const deleted = await withTransaction(
      async (client) => {
        const delRes = await client.query<{ student_name: string }>(
          'DELETE FROM inquiries WHERE id = $1 AND institution_id = $2 RETURNING student_name',
          [inquiryId, instId]
        );
        const existing = delRes.rows[0];
        if (!existing) return false;
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1, $2, $3, 'Deleted inquiry', $4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, existing.student_name]
        );
        return true;
      },
      { institutionId: instId }
    );

    if (!deleted) return res.status(404).json({ error: 'Inquiry not found.' });
    return res.json({ ok: true });
  })
);

router.post(
  '/inquiries/:id/notes',
  requireAuth,
  requirePermission('inquiries:write'),
  asyncHandler(async (req, res) => {
    const { content } = req.body || {};
    if (typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Note content cannot be empty.' });
    }

    const instId = req.auth!.institutionId;
    const inquiryId = String(req.params.id);

    const note = await withTransaction(
      async (client) => {
        const inqRes = await client.query(
          'SELECT id FROM inquiries WHERE id = $1 AND institution_id = $2',
          [inquiryId, instId]
        );
        if ((inqRes.rowCount || 0) === 0) return null;

        const noteId = `note_${crypto.randomUUID()}`;
        const insRes = await client.query<Record<string, unknown>>(
          `INSERT INTO inquiry_notes (id, institution_id, inquiry_id, author_name, content)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [noteId, instId, inquiryId, req.auth!.fullName, content.trim()]
        );
        await client.query('UPDATE inquiries SET updated_at = NOW() WHERE id = $1 AND institution_id = $2', [
          inquiryId,
          instId,
        ]);
        return serializeRecordWithDemo(insRes.rows[0]);
      },
      { institutionId: instId }
    );

    if (!note) return res.status(404).json({ error: 'Inquiry not found.' });
    return res.status(201).json({ note });
  })
);

router.post(
  '/inquiries/:id/analyze',
  requireAuth,
  requirePermission('inquiries:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const inquiryId = String(req.params.id);

    const context = await withClient(
      async (client) => {
        const inqRes = await client.query<{ id: string; student_name: string; course_interest: string; source: string }>(
          'SELECT id, student_name, course_interest, source FROM inquiries WHERE id = $1 AND institution_id = $2',
          [inquiryId, instId]
        );
        const inquiry = inqRes.rows[0];
        if (!inquiry) return null;
        const notesRes = await client.query<{ content: string }>(
          'SELECT content FROM inquiry_notes WHERE inquiry_id = $1 AND institution_id = $2',
          [inquiry.id, instId]
        );
        return { inquiry, notes: notesRes.rows.map((n) => n.content) };
      },
      { institutionId: instId }
    );
    if (!context) return res.status(404).json({ error: 'Inquiry not found.' });

    try {
      const analysis = await analyzeInquiryIntelligence({
        institutionId: instId,
        studentName: context.inquiry.student_name,
        courseInterest: context.inquiry.course_interest,
        source: context.inquiry.source,
        notes: context.notes,
      });

      const updRes = await withClient(
        (client) =>
          client.query<Record<string, unknown>>(
            `UPDATE inquiries
             SET ai_category = $1, ai_intent = $2, ai_summary = $3, ai_suggested_reply = $4, updated_at = NOW()
             WHERE id = $5 AND institution_id = $6
             RETURNING *`,
            [analysis.category, analysis.intent, analysis.summary, analysis.suggestedReply, context.inquiry.id, instId]
          ),
        { institutionId: instId }
      );

      return res.json({ inquiry: serializeRecordWithDemo(updRes.rows[0]), analysis });
    } catch (err) {
      if (err instanceof AiServiceError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      throw err;
    }
  })
);

router.get(
  '/students',
  requireAuth,
  requirePermission('students:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const stage = typeof req.query.stage === 'string' ? req.query.stage : 'All';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const params: string[] = [instId];
    let sql = 'SELECT * FROM students WHERE institution_id = $1';

    if (stage && stage !== 'All') {
      params.push(stage);
      sql += ` AND stage = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      sql += ` AND (LOWER(full_name) LIKE $${idx} OR LOWER(email) LIKE $${idx} OR LOWER(program_interest) LIKE $${idx})`;
    }
    sql += ' ORDER BY created_at DESC';

    const stuRes = await withClient(
      (client) => client.query<Record<string, unknown>>(sql, params),
      { institutionId: instId }
    );
    return res.json({ students: stuRes.rows.map(serializeRecordWithDemo) });
  })
);

router.post(
  '/students',
  requireAuth,
  requirePermission('students:write'),
  asyncHandler(async (req, res) => {
    const { fullName, email, phone, location, programInterest, stage, gpa } = req.body || {};
    if (typeof fullName !== 'string' || !fullName.trim()) {
      return res.status(400).json({ error: 'Student full name is required.' });
    }
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'Valid student email is required.' });
    }

    const instId = req.auth!.institutionId;
    const studentId = `stu_${crypto.randomUUID()}`;
    const validStage = ['New', 'Contacted', 'Interested', 'Applied', 'Enrolled'].includes(stage) ? stage : 'New';

    const insRes = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          `INSERT INTO students (id, institution_id, full_name, email, phone, location, program_interest, stage, gpa)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
          [
            studentId,
            instId,
            fullName.trim(),
            email.trim().toLowerCase(),
            typeof phone === 'string' ? phone.trim() : '',
            typeof location === 'string' ? location.trim() : '',
            typeof programInterest === 'string' && programInterest.trim() ? programInterest.trim() : 'General Admissions',
            validStage,
            typeof gpa === 'string' ? gpa.trim() : '',
          ]
        ),
      { institutionId: instId }
    );
    return res.status(201).json({ student: serializeRecordWithDemo(insRes.rows[0]) });
  })
);

router.patch(
  '/students/:id',
  requireAuth,
  requirePermission('students:write'),
  asyncHandler(async (req, res) => {
    const { stage, fullName, email, phone, location, programInterest, gpa, intakeTerm } = req.body || {};
    const instId = req.auth!.institutionId;
    const studentId = String(req.params.id);

    const updates: string[] = [];
    const params: string[] = [];
    const inqUpdates: string[] = [];
    const inqParams: string[] = [];

    if (stage !== undefined) {
      if (!['New', 'Contacted', 'Interested', 'Applied', 'Enrolled'].includes(stage)) {
        return res.status(400).json({ error: 'Invalid admission pipeline stage.' });
      }
      params.push(stage);
      updates.push(`stage = $${params.length}`);
      inqParams.push(stage);
      inqUpdates.push(`status = $${inqParams.length}`);
    }
    if (typeof fullName === 'string' && fullName.trim()) {
      params.push(fullName.trim());
      updates.push(`full_name = $${params.length}`);
      inqParams.push(fullName.trim());
      inqUpdates.push(`student_name = $${inqParams.length}`);
    }
    if (typeof email === 'string' && email.trim()) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({ error: 'Valid student email is required.' });
      }
      params.push(email.trim().toLowerCase());
      updates.push(`email = $${params.length}`);
      inqParams.push(email.trim().toLowerCase());
      inqUpdates.push(`email = $${inqParams.length}`);
    }
    if (typeof phone === 'string') {
      params.push(phone.trim());
      updates.push(`phone = $${params.length}`);
      inqParams.push(phone.trim());
      inqUpdates.push(`phone = $${inqParams.length}`);
    }
    if (typeof location === 'string') {
      params.push(location.trim());
      updates.push(`location = $${params.length}`);
      inqParams.push(location.trim());
      inqUpdates.push(`location = $${inqParams.length}`);
    }
    if (typeof programInterest === 'string' && programInterest.trim()) {
      params.push(programInterest.trim());
      updates.push(`program_interest = $${params.length}`);
      inqParams.push(programInterest.trim());
      inqUpdates.push(`course_interest = $${inqParams.length}`);
    }
    if (typeof gpa === 'string') {
      params.push(gpa.trim());
      updates.push(`gpa = $${params.length}`);
    }
    if (typeof intakeTerm === 'string') {
      params.push(intakeTerm.trim());
      updates.push(`intake_term = $${params.length}`);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No valid student update fields supplied.' });
    }

    const updated = await withTransaction(
      async (client) => {
        updates.push('updated_at = NOW()');
        params.push(studentId, instId);
        const resStu = await client.query<Record<string, unknown>>(
          `UPDATE students SET ${updates.join(', ')}
           WHERE id = $${params.length - 1} AND institution_id = $${params.length} RETURNING *`,
          params
        );
        if ((resStu.rowCount || 0) === 0) return null;

        if (inqUpdates.length > 0) {
          inqUpdates.push('updated_at = NOW()');
          inqParams.push(studentId, instId);
          await client.query(
            `UPDATE inquiries SET ${inqUpdates.join(', ')}
             WHERE student_id = $${inqParams.length - 1} AND institution_id = $${inqParams.length}`,
            inqParams
          );
        }
        return serializeRecordWithDemo(resStu.rows[0]);
      },
      { institutionId: instId }
    );

    if (!updated) return res.status(404).json({ error: 'Student record not found.' });
    return res.json({ student: updated });
  })
);

router.delete(
  '/students/:id',
  requireAuth,
  requirePermission('students:write'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const studentId = String(req.params.id);

    const deleted = await withTransaction(
      async (client) => {
        await client.query(
          'UPDATE inquiries SET student_id = NULL WHERE student_id = $1 AND institution_id = $2',
          [studentId, instId]
        );
        const delRes = await client.query<{ full_name: string }>(
          'DELETE FROM students WHERE id = $1 AND institution_id = $2 RETURNING full_name',
          [studentId, instId]
        );
        const existing = delRes.rows[0];
        if (!existing) return false;
        await client.query(
          `INSERT INTO audit_logs (id, institution_id, actor_name, action, target)
           VALUES ($1, $2, $3, 'Deleted student record', $4)`,
          [crypto.randomUUID(), instId, req.auth!.fullName, existing.full_name]
        );
        return true;
      },
      { institutionId: instId }
    );

    if (!deleted) return res.status(404).json({ error: 'Student record not found.' });
    return res.json({ ok: true });
  })
);

router.get(
  '/analytics',
  requireAuth,
  requirePermission('analytics:read'),
  asyncHandler(async (req, res) => {
    const instId = req.auth!.institutionId;
    const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));

    // Single round-trip query replaces 11 sequential queries across 2 transactions
    const row = await withClient(
      async (client) => {
        const result = await client.query<{
          inquiries: Array<{ status: string; source: string; course_interest: string }>;
          conv_total: string;
          conv_escalations: string;
          msg_count: string;
          usage_requests: string;
          usage_avg_latency_ms: string;
          usage_total_tokens: string;
          usage_estimated_cost_usd: string;
          conv_titles: string[];
          curr_inq: string;
          prev_inq: string;
          curr_conv: string;
          prev_conv: string;
          daily_inq: Array<{ day: string; c: string }>;
          daily_conv: Array<{ day: string; total: string; resolved: string }>;
        }>(
          `SELECT
             COALESCE((
               SELECT json_agg(json_build_object('status', status, 'source', source, 'course_interest', course_interest))
               FROM inquiries WHERE institution_id = $1
             ), '[]'::json) AS inquiries,
             (SELECT COUNT(*)::text FROM conversations WHERE institution_id = $1) AS conv_total,
             COALESCE((SELECT SUM(CASE WHEN escalated = TRUE THEN 1 ELSE 0 END)::text FROM conversations WHERE institution_id = $1), '0') AS conv_escalations,
             (SELECT COUNT(*)::text FROM messages WHERE institution_id = $1 AND role = 'assistant') AS msg_count,
             (SELECT COUNT(*)::text FROM ai_usage_logs WHERE institution_id = $1) AS usage_requests,
             COALESCE((SELECT AVG(latency_ms)::text FROM ai_usage_logs WHERE institution_id = $1), '950') AS usage_avg_latency_ms,
             COALESCE((SELECT SUM(prompt_tokens + completion_tokens)::text FROM ai_usage_logs WHERE institution_id = $1), '0') AS usage_total_tokens,
             COALESCE((SELECT SUM(estimated_cost_usd)::text FROM ai_usage_logs WHERE institution_id = $1), '0') AS usage_estimated_cost_usd,
             COALESCE((SELECT json_agg(title) FROM conversations WHERE institution_id = $1), '[]'::json) AS conv_titles,
             (SELECT COUNT(*)::text FROM inquiries WHERE institution_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval) AS curr_inq,
             (SELECT COUNT(*)::text FROM inquiries WHERE institution_id = $1 AND created_at < NOW() - ($2::text || ' days')::interval AND created_at >= NOW() - ($3::text || ' days')::interval) AS prev_inq,
             (SELECT COUNT(*)::text FROM conversations WHERE institution_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval) AS curr_conv,
             (SELECT COUNT(*)::text FROM conversations WHERE institution_id = $1 AND created_at < NOW() - ($2::text || ' days')::interval AND created_at >= NOW() - ($3::text || ' days')::interval) AS prev_conv,
             COALESCE((
               SELECT json_agg(di) FROM (
                 SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::text AS c
                 FROM inquiries
                 WHERE institution_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval
                 GROUP BY day
               ) di
             ), '[]'::json) AS daily_inq,
             COALESCE((
               SELECT json_agg(dc) FROM (
                 SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
                        COUNT(*)::text AS total,
                        SUM(CASE WHEN escalated = FALSE THEN 1 ELSE 0 END)::text AS resolved
                 FROM conversations
                 WHERE institution_id = $1 AND created_at >= NOW() - ($2::text || ' days')::interval
                 GROUP BY day
               ) dc
             ), '[]'::json) AS daily_conv`,
          [instId, String(days), String(days * 2)]
        );
        return result.rows[0];
      },
      { institutionId: instId }
    );

    const inquiries = row?.inquiries || [];
    const convStats = {
      total: Number(row?.conv_total || 0),
      escalations: Number(row?.conv_escalations || 0),
    };
    const msgCount = Number(row?.msg_count || 0);
    const usageStats = {
      requests: Number(row?.usage_requests || 0),
      avg_latency_ms: Number(row?.usage_avg_latency_ms || 950),
      total_tokens: Number(row?.usage_total_tokens || 0),
      estimated_cost_usd: Number(row?.usage_estimated_cost_usd || 0),
    };
    const convTitles = row?.conv_titles || [];
    const period = {
      currInq: Number(row?.curr_inq || 0),
      prevInq: Number(row?.prev_inq || 0),
      currConv: Number(row?.curr_conv || 0),
      prevConv: Number(row?.prev_conv || 0),
    };

    const totalInq = inquiries.length;
    const contactedOrAbove = inquiries.filter((i) => ['Contacted', 'Interested', 'Applied', 'Enrolled'].includes(i.status)).length;
    const interestedOrAbove = inquiries.filter((i) => ['Interested', 'Applied', 'Enrolled'].includes(i.status)).length;
    const appliedOrAbove = inquiries.filter((i) => ['Applied', 'Enrolled'].includes(i.status)).length;
    const enrolled = inquiries.filter((i) => i.status === 'Enrolled').length;

    const formatDelta = (curr: number, prev: number) => {
      if (prev <= 0) {
        return curr > 0 ? `+${curr} new` : '0% vs prev';
      }
      const pct = ((curr - prev) / prev) * 100;
      const sign = pct > 0 ? '+' : '';
      return `${sign}${pct.toFixed(1)}% vs prev`;
    };

    const sourceMap: Record<string, number> = {};
    for (const r of inquiries) {
      const src = r.source || 'Website';
      sourceMap[src] = (sourceMap[src] || 0) + 1;
    }
    const sourcePalette = ['#4E46B4', '#B7F357', '#8B7CF6', '#E5DC94', '#777B78'];
    const sources = Object.entries(sourceMap)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count], idx) => ({
        name,
        count,
        percent: totalInq > 0 ? Math.round((count / totalInq) * 100) : 0,
        color: sourcePalette[idx % sourcePalette.length],
      }));

    const topicCounts: Record<string, number> = {};
    for (const title of convTitles) {
      topicCounts[title] = (topicCounts[title] || 0) + 1;
    }
    const totalTopics = Math.max(1, convTitles.length);
    const topTopics = Object.entries(topicCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([topic, count]) => ({
        topic,
        count,
        percent: Math.round((count / totalTopics) * 100),
      }));

    const aiResolutionRate = convStats.total > 0
      ? Number((((convStats.total - convStats.escalations) / convStats.total) * 100).toFixed(1))
      : 100;

    const newRemaining = inquiries.filter((i) => i.status === 'New').length;
    const insights = [
      `${totalInq} active inquiries tracked; ${appliedOrAbove} have reached Applied or Enrolled stages (${totalInq > 0 ? Math.round((appliedOrAbove / totalInq) * 100) : 0}% progression).`,
      sources[0]
        ? `${sources[0].name} is your leading inbound inquiry channel at ${sources[0].percent}% of total volume.`
        : 'Connect your Public Chat Widget to capture inbound website inquiries.',
      `AI Assistant answered ${msgCount} questions with a ${aiResolutionRate}% resolution rate and ${(usageStats.avg_latency_ms / 1000).toFixed(1)}s average latency.`,
      newRemaining > 0
        ? `${newRemaining} New inquiries are awaiting initial outreach — automated follow-up workflows recommended.`
        : 'All incoming inquiries have been contacted or progressed.',
    ];

    return res.json({
      kpis: {
        totalInquiries: totalInq,
        aiConversations: convStats.total,
        aiResolutionRate,
        admissionConversion: totalInq > 0 ? Number(((enrolled / totalInq) * 100).toFixed(1)) : 0,
        questionsAnswered: msgCount,
        humanEscalations: convStats.escalations,
        avgResponseSeconds: Number((usageStats.avg_latency_ms / 1000).toFixed(1)),
        totalTokens: usageStats.total_tokens,
        estimatedCostUsd: usageStats.estimated_cost_usd,
      },
      deltas: {
        inquiries: formatDelta(period.currInq, period.prevInq),
        conversations: formatDelta(period.currConv, period.prevConv),
        currInquiries: period.currInq,
        prevInquiries: period.prevInq,
        currConversations: period.currConv,
        prevConversations: period.prevConv,
      },
      series: formatInquirySeries(days, convStats.total, convStats.escalations, row?.daily_inq || [], row?.daily_conv || []),
      sources,
      funnel: [
        { stage: 'New Inquiries', count: totalInq, percent: 100 },
        { stage: 'Contacted', count: contactedOrAbove, percent: totalInq > 0 ? Math.round((contactedOrAbove / totalInq) * 100) : 0 },
        { stage: 'Interested', count: interestedOrAbove, percent: totalInq > 0 ? Math.round((interestedOrAbove / totalInq) * 100) : 0 },
        { stage: 'Applications', count: appliedOrAbove, percent: totalInq > 0 ? Math.round((appliedOrAbove / totalInq) * 100) : 0 },
        { stage: 'Enrolled', count: enrolled, percent: totalInq > 0 ? Math.round((enrolled / totalInq) * 100) : 0 },
      ],
      topTopics,
      insights,
    });
  })
);

router.get(
  '/analytics/export',
  requireAuth,
  requirePermission('analytics:read'),
  asyncHandler(async (req, res) => {
    const resRows = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          `SELECT student_name, email, phone, course_interest, source, status, created_at
           FROM inquiries WHERE institution_id = $1 ORDER BY created_at DESC`,
          [req.auth!.institutionId]
        ),
      { institutionId: req.auth!.institutionId }
    );

    const escapeCsv = (v: unknown) => {
      const str = v instanceof Date ? v.toISOString() : String(v ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const header = ['Student Name', 'Email', 'Phone', 'Course Interest', 'Source', 'Status', 'Created At'].join(',');
    const lines = resRows.rows.map((r) =>
      [r.student_name, r.email, r.phone, r.course_interest, r.source, r.status, r.created_at].map(escapeCsv).join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="campus-ai-analytics-report.csv"');
    return res.send([header, ...lines].join('\n'));
  })
);

router.get(
  '/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const nRes = await withClient(
      (client) =>
        client.query<Record<string, unknown>>(
          'SELECT * FROM notifications WHERE institution_id = $1 ORDER BY created_at DESC LIMIT 20',
          [req.auth!.institutionId]
        ),
      { institutionId: req.auth!.institutionId }
    );
    return res.json({ notifications: nRes.rows.map(serializeRecordWithDemo) });
  })
);

router.post(
  '/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    await withClient(
      (client) =>
        client.query('UPDATE notifications SET is_read = TRUE WHERE institution_id = $1', [
          req.auth!.institutionId,
        ]),
      { institutionId: req.auth!.institutionId }
    );
    return res.json({ ok: true });
  })
);

router.patch(
  '/notifications/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updRes = await withClient(
      (client) =>
        client.query('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND institution_id = $2', [
          String(req.params.id),
          req.auth!.institutionId,
        ]),
      { institutionId: req.auth!.institutionId }
    );
    if ((updRes.rowCount || 0) === 0) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    return res.json({ ok: true });
  })
);

router.get(
  '/search',
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const instId = req.auth!.institutionId;
    if (!q) {
      return res.json({ inquiries: [], documents: [], workflows: [], conversations: [] });
    }

    const pattern = `%${q}%`;
    const result = await withClient(
      async (client) => {
        const resSearch = await client.query<{
          inquiries: Array<Record<string, unknown>>;
          documents: Array<Record<string, unknown>>;
          workflows: Array<Record<string, unknown>>;
          conversations: Array<Record<string, unknown>>;
        }>(
          `SELECT
             COALESCE((
               SELECT json_agg(r) FROM (
                 SELECT id, student_name, email, course_interest, status FROM inquiries
                 WHERE institution_id = $1 AND (LOWER(student_name) LIKE $2 OR LOWER(course_interest) LIKE $2 OR LOWER(email) LIKE $2)
                 LIMIT 5
               ) r
             ), '[]'::json) AS inquiries,
             COALESCE((
               SELECT json_agg(r) FROM (
                 SELECT id, title, category, status FROM knowledge_sources
                 WHERE institution_id = $1 AND (LOWER(title) LIKE $2 OR LOWER(category) LIKE $2)
                 LIMIT 5
               ) r
             ), '[]'::json) AS documents,
             COALESCE((
               SELECT json_agg(r) FROM (
                 SELECT id, name, status, trigger_type FROM workflows
                 WHERE institution_id = $1 AND (LOWER(name) LIKE $2 OR LOWER(description) LIKE $2)
                 LIMIT 5
               ) r
             ), '[]'::json) AS workflows,
             COALESCE((
               SELECT json_agg(r) FROM (
                 SELECT id, title, channel FROM conversations
                 WHERE institution_id = $1 AND LOWER(title) LIKE $2
                 LIMIT 5
               ) r
             ), '[]'::json) AS conversations`,
          [instId, pattern]
        );
        return resSearch.rows[0] || { inquiries: [], documents: [], workflows: [], conversations: [] };
      },
      { institutionId: instId }
    );

    return res.json(result);
  })
);

export default router;
