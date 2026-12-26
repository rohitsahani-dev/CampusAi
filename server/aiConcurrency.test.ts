import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BoundedSemaphore,
  QueueOverloadedError,
  SlidingWindowRateLimiter,
  StreamCitationStripper,
  TtlLruCache,
  enrichFollowUpQuery,
  fuseHybridScores,
  isRetryableGeminiError,
  parseRetryAfterMs,
  resolveModel,
  retryWithBackoff,
  selectThinkingLevel,
} from './aiConcurrency.ts';

test('resolveModel and selectThinkingLevel enforce safe Gemini capabilities', () => {
  assert.equal(resolveModel('gemini-2.0-flash', 'balanced'), 'gemini-helium');
  assert.equal(resolveModel('gemini-4-hydrogen', 'balanced'), 'gemini-4-hydrogen');
  assert.equal(resolveModel('gemini-helium', 'deep'), 'gemini-4-hydrogen');
  assert.equal(resolveModel('gemini-helium', 'fast'), 'gemini-3.5-flash-lite');
  assert.equal(resolveModel('gemini-3.5-flash-lite', 'fast'), 'gemini-3.5-flash-lite');

  // CRITICAL: gemini-4-hydrogen does NOT support "minimal"
  assert.notEqual(selectThinkingLevel('gemini-4-hydrogen', 'Hi', 'fast'), 'minimal');
  assert.equal(selectThinkingLevel('gemini-4-hydrogen', 'Hi', 'fast'), 'low');
  assert.equal(selectThinkingLevel('gemini-4-hydrogen', 'Compare BSc CS vs BIT fees and eligibility requirements', 'deep'), 'high');

  assert.equal(selectThinkingLevel('gemini-helium', 'What is the fee?', 'fast'), 'minimal');
  assert.equal(selectThinkingLevel('gemini-3.5-flash-lite', 'Hello', 'fast'), 'minimal');
});

test('enrichFollowUpQuery anchors short follow-up questions with prior user topic', () => {
  const history = [
    { role: 'user', content: 'Tell me about BSc Computer Science tuition and scholarship deadlines' },
    { role: 'assistant', content: 'Here are the details...' },
  ];
  const enriched = enrichFollowUpQuery('What about hostel?', history);
  assert.ok(enriched.includes('BSc'));
  assert.ok(enriched.includes('Computer'));
  assert.ok(enriched.startsWith('What about hostel?'));

  const standalone = 'List all master degree programs offered in the autumn 2026 academic session';
  assert.equal(enrichFollowUpQuery(standalone, history), standalone);
});

test('fuseHybridScores combines semantic and lexical rank with source diversity', () => {
  const chunks = [
    { chunkId: 'a1', sourceId: 'docA', sourceTitle: 'Fees', category: 'Fees', pageNumber: 1, content: 'A1', semanticScore: 0.9, lexicalScore: 0.2 },
    { chunkId: 'a2', sourceId: 'docA', sourceTitle: 'Fees', category: 'Fees', pageNumber: 2, content: 'A2', semanticScore: 0.85, lexicalScore: 0.15 },
    { chunkId: 'a3', sourceId: 'docA', sourceTitle: 'Fees', category: 'Fees', pageNumber: 3, content: 'A3', semanticScore: 0.8, lexicalScore: 0.1 },
    { chunkId: 'b1', sourceId: 'docB', sourceTitle: 'Admissions', category: 'Admissions', pageNumber: 1, content: 'B1', semanticScore: 0.72, lexicalScore: 0.85 },
    { chunkId: 'c1', sourceId: 'docC', sourceTitle: 'Noise', category: 'Other', pageNumber: 1, content: 'C1', semanticScore: 0.02, lexicalScore: 0.01 },
  ];
  const ranked = fuseHybridScores(chunks, 3);
  assert.equal(ranked.length, 3);
  assert.ok(ranked.some((r) => r.chunkId === 'b1'), 'High lexical match from docB should be promoted');
  assert.ok(!ranked.some((r) => r.chunkId === 'c1'), 'Low-signal noise chunk must be excluded');
  const docACount = ranked.filter((r) => r.sourceId === 'docA').length;
  assert.ok(docACount <= 2, `Expected source diversity cap <= 2 for docA, got ${docACount}`);
});

test('StreamCitationStripper strips split [CITE:...] and [[FOLLOWUPS]] tags cleanly across chunk boundaries', () => {
  const stripper = new StreamCitationStripper();
  const pieces = [
    'Tuition is NPR 950,000',
    ' [CIT',
    'E:chunk_123] per program. ',
    'Scholarships cover 50% [CITE:c_2, c_3].\n[[FOL',
    'LOWUPS]] How to apply? | Are',
    ' hostels available? | Contact email?',
  ];
  let visible = '';
  for (const p of pieces) visible += stripper.push(p);
  const flushed = stripper.flush();
  visible += flushed.remainingVisible;

  assert.ok(!visible.includes('[CITE:'), `Raw cite tag leaked: ${visible}`);
  assert.ok(!visible.includes('FOLLOWUPS'), `Followups delimiter leaked: ${visible}`);
  assert.ok(visible.includes('Tuition is NPR 950,000'));
  assert.deepEqual(flushed.citedChunkIds.sort(), ['c_2', 'c_3', 'chunk_123']);
  assert.equal(flushed.suggestedFollowups.length, 3);

  const s2 = new StreamCitationStripper();
  const v2 = s2.push('Fee is listed [cite: src_doc_abc_chunk_00001].\n[followups] Q1? | Q2?') + s2.flush().remainingVisible;
  assert.ok(!/cite:|followups/i.test(v2), `Lowercase/single-bracket tag leaked: ${v2}`);
});

test('BoundedSemaphore enforces concurrency cap and rejects overflow', async () => {
  const sem = new BoundedSemaphore(2, 1, 500);
  let active = 0;
  let maxSeen = 0;

  const work = async (ms: number) =>
    sem.run(async () => {
      active += 1;
      maxSeen = Math.max(maxSeen, active);
      await new Promise((r) => setTimeout(r, ms));
      active -= 1;
      return 'ok';
    });

  const p1 = work(60);
  const p2 = work(60);
  const p3 = work(20); // queued (slot 1 of 1)
  const p4 = work(20); // overflows queue -> rejected

  await assert.rejects(p4, QueueOverloadedError);
  const results = await Promise.all([p1, p2, p3]);
  assert.deepEqual(results, ['ok', 'ok', 'ok']);
  assert.equal(maxSeen, 2);
});

test('SlidingWindowRateLimiter enforces per-key quota and recovers after window', () => {
  const limiter = new SlidingWindowRateLimiter(2, 1000);
  assert.equal(limiter.check('u1', 100).allowed, true);
  assert.equal(limiter.check('u1', 200).allowed, true);
  const blocked = limiter.check('u1', 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  // Independent user unaffected
  assert.equal(limiter.check('u2', 300).allowed, true);
  // Recovers after sliding window
  assert.equal(limiter.check('u1', 1200).allowed, true);
});

test('TtlLruCache evicts oldest entry and expires stale keys', async () => {
  const cache = new TtlLruCache<string, number>(2, 40);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a'); // refresh a
  cache.set('c', 3); // evicts b
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  await new Promise((r) => setTimeout(r, 55));
  assert.equal(cache.get('a'), undefined);
});

test('retryWithBackoff respects Retry-After and skips non-retryable 400/403 errors', async () => {
  const delays: number[] = [];
  let calls = 0;
  const result = await retryWithBackoff(
    async () => {
      calls += 1;
      if (calls === 1) {
        const err = Object.assign(new Error('429 RESOURCE_EXHAUSTED'), {
          status: 429,
          headers: { 'retry-after': '1' },
        });
        throw err;
      }
      return 'success';
    },
    { maxRetries: 2, sleepFn: async (ms) => { delays.push(ms); } }
  );
  assert.equal(result, 'success');
  assert.equal(calls, 2);
  assert.equal(delays[0], 1000);
  assert.equal(parseRetryAfterMs({ headers: { 'retry-after': '2' } }), 2000);
  assert.equal(isRetryableGeminiError({ status: 400, message: 'Bad request' }), false);
  assert.equal(isRetryableGeminiError({ status: 403, message: 'Forbidden' }), false);
  assert.equal(isRetryableGeminiError({ status: 503, message: 'Unavailable' }), true);

  let badCalls = 0;
  await assert.rejects(
    retryWithBackoff(async () => {
      badCalls += 1;
      throw Object.assign(new Error('403 Forbidden'), { status: 403 });
    })
  );
  assert.equal(badCalls, 1);
});
