export type SpeedMode = 'fast' | 'balanced' | 'deep';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export const DEFAULT_LLM_MODEL = 'gemini-helium';
export const ALLOWED_LLM_MODELS = new Set<string>([
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
]);

const COMPLEX_QUERY_RE =
  /\b(compare|difference|versus|vs\.?|explain|eligibility|requirement|criteria|breakdown|step[- ]by[- ]step|calculate|scholarship|deadline|schedule|syllabus|curriculum|policy|multiple|both|all programs|detailed|summarize|analysis|refund|transfer)\b/i;

const SHORT_FOLLOWUP_RE =
  /^(and|also|what about|how about|tell me more|more details|elaborate|is it|are they|does it|can i|what is the|how much|when is|where is|which one|for that|that one|it)\b/i;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'has', 'have', 'this', 'that', 'with', 'from', 'they', 'been',
  'more', 'will', 'what', 'when', 'where', 'which', 'about', 'tell', 'please', 'does',
  'how', 'much', 'many', 'your', 'college', 'university', 'campus', 'student', 'students',
]);

export function normalizeSpeedMode(value?: unknown): SpeedMode {
  if (value === 'fast' || value === 'balanced' || value === 'deep') return value;
  return 'balanced';
}

export function resolveModel(requested?: string | null, speedMode: SpeedMode = 'balanced'): string {
  const validRequested = requested && ALLOWED_LLM_MODELS.has(requested) ? requested : DEFAULT_LLM_MODEL;
  if (speedMode === 'deep') {
    return 'gemini-4-hydrogen';
  }
  if (speedMode === 'fast') {
    // Empirically fastest & highest concurrency in live benchmark (sub-second TTFT, minimal thinking)
    return 'gemini-3.5-flash-lite';
  }
  return validRequested;
}

/**
 * Picks a safe thinking_level for the given model and query complexity.
 * Never returns "minimal" for gemini-4-hydrogen (returns 400).
 */
export function selectThinkingLevel(
  model: string,
  question: string,
  speedMode: SpeedMode = 'balanced'
): ThinkingLevel {
  const isComplex = question.length > 120 || COMPLEX_QUERY_RE.test(question);

  if (model === 'gemini-3.5-flash-lite') {
    if (speedMode === 'deep') return 'low';
    return 'minimal';
  }

  if (model === 'gemini-4-hydrogen') {
    if (speedMode === 'fast') return 'low';
    if (speedMode === 'deep') return isComplex ? 'high' : 'medium';
    return isComplex ? 'medium' : 'low';
  }

  // gemini-helium (supports minimal | low | medium | high)
  if (speedMode === 'fast') return 'minimal';
  if (speedMode === 'deep') return isComplex ? 'high' : 'medium';
  return isComplex ? 'low' : 'minimal';
}

/**
 * Enriches short follow-up questions with key terms from the prior user turn
 * so vector + lexical retrieval stays anchored without an extra LLM round-trip.
 */
export function enrichFollowUpQuery(
  question: string,
  history: Array<{ role: string; content: string }>
): string {
  const trimmed = question.trim();
  if (!history.length) return trimmed;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const needsContext = wordCount <= 7 || SHORT_FOLLOWUP_RE.test(trimmed);
  if (!needsContext) return trimmed;

  const lastUser = [...history].reverse().find((m) => m.role === 'user' && m.content?.trim());
  if (!lastUser) return trimmed;

  const terms = lastUser.content
    .replace(/[^\p{L}\p{N}\s+-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w.toLowerCase()))
    .slice(0, 8);

  if (!terms.length) return trimmed;
  return `${trimmed} (${terms.join(' ')})`;
}

export interface HybridCandidate {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  category: string;
  pageNumber: number;
  content: string;
  semanticScore: number | null;
  lexicalScore: number;
}

export interface FusedChunk {
  chunkId: string;
  sourceId: string;
  sourceTitle: string;
  category: string;
  pageNumber: number;
  content: string;
  score: number;
}

/**
 * Reciprocal Rank Fusion (RRF) combining semantic vector rank and lexical rank,
 * plus mild source diversity so answers draw from complementary documents.
 */
export function fuseHybridScores(candidates: HybridCandidate[], topK = 6): FusedChunk[] {
  if (!candidates.length) return [];

  const RRF_K = 40;
  const semSorted = candidates
    .filter((c) => typeof c.semanticScore === 'number' && Number.isFinite(c.semanticScore) && c.semanticScore > 0)
    .sort((a, b) => (b.semanticScore ?? 0) - (a.semanticScore ?? 0));
  const lexSorted = [...candidates]
    .filter((c) => c.lexicalScore > 0)
    .sort((a, b) => b.lexicalScore - a.lexicalScore);

  const semRank = new Map<string, number>();
  semSorted.forEach((c, i) => semRank.set(c.chunkId, i + 1));

  const lexRank = new Map<string, number>();
  lexSorted.forEach((c, i) => lexRank.set(c.chunkId, i + 1));

  const maxRrf = (1 / (RRF_K + 1)) * 2;
  const scored = candidates
    .map((c) => {
      const hasSemantic = typeof c.semanticScore === 'number' && Number.isFinite(c.semanticScore);
      const sRank = semRank.get(c.chunkId);
      const lRank = lexRank.get(c.chunkId);
      const rrf = (sRank ? 1 / (RRF_K + sRank) : 0) + (lRank ? 1 / (RRF_K + lRank) : 0);
      const normalizedRrf = rrf / maxRrf;
      const directScore = hasSemantic
        ? c.lexicalScore * 0.42 + Math.max(0, c.semanticScore!) * 0.58
        : c.lexicalScore;
      const combined = hasSemantic
        ? directScore * 0.65 + normalizedRrf * 0.35
        : directScore;

      return {
        chunkId: c.chunkId,
        sourceId: c.sourceId,
        sourceTitle: c.sourceTitle,
        category: c.category,
        pageNumber: c.pageNumber,
        content: c.content,
        score: Number(Math.max(0, Math.min(1, combined)).toFixed(4)),
        rawSignal: Math.max(c.lexicalScore, hasSemantic ? Math.max(0, c.semanticScore!) : 0),
      };
    })
    .filter((c) => c.rawSignal >= 0.08 && c.score > 0.05)
    .sort((a, b) => b.score - a.score);

  // Soft source diversity: avoid returning 6 chunks all from the same doc when others are strong
  const picked: FusedChunk[] = [];
  const perSource = new Map<string, number>();
  const deferred: FusedChunk[] = [];

  for (const item of scored) {
    if (picked.length >= topK) break;
    const count = perSource.get(item.sourceId) || 0;
    if (count >= 2 && scored.length > topK) {
      deferred.push({
        chunkId: item.chunkId,
        sourceId: item.sourceId,
        sourceTitle: item.sourceTitle,
        category: item.category,
        pageNumber: item.pageNumber,
        content: item.content,
        score: item.score,
      });
      continue;
    }
    perSource.set(item.sourceId, count + 1);
    picked.push({
      chunkId: item.chunkId,
      sourceId: item.sourceId,
      sourceTitle: item.sourceTitle,
      category: item.category,
      pageNumber: item.pageNumber,
      content: item.content,
      score: item.score,
    });
  }

  for (const d of deferred) {
    if (picked.length >= topK) break;
    picked.push(d);
  }

  return picked;
}

/**
 * Strips inline [CITE:chunkId] markers and trailing [FOLLOWUPS:...] metadata across
 * arbitrary SSE chunk boundaries so raw control tags never flash in the UI.
 */
export class StreamCitationStripper {
  private buffer = '';
  private readonly citedIds = new Set<string>();
  private inFollowups = false;
  private followupsRaw = '';

  push(chunk: string): string {
    if (!chunk) return '';
    if (this.inFollowups) {
      this.followupsRaw += chunk;
      return '';
    }

    this.buffer += chunk;
    let visible = '';

    while (this.buffer.length > 0) {
      const followMatch = /\[\[?\s*FOLLOWUPS\s*\]?\]/i.exec(this.buffer);
      if (followMatch && followMatch.index !== undefined) {
        visible += this.extractCiteTags(this.buffer.slice(0, followMatch.index));
        this.followupsRaw = this.buffer.slice(followMatch.index + followMatch[0].length);
        this.buffer = '';
        this.inFollowups = true;
        break;
      }

      const openIdx = this.buffer.indexOf('[');
      if (openIdx === -1) {
        visible += this.buffer;
        this.buffer = '';
        break;
      }

      visible += this.buffer.slice(0, openIdx);
      this.buffer = this.buffer.slice(openIdx);

      // Potential [[FOLLOWUPS]] or [FOLLOWUPS] split across chunks (case-insensitive)
      const lowerBuf = this.buffer.toLowerCase();
      if (
        ('[[followups]]'.startsWith(lowerBuf) && lowerBuf.length < '[[followups]]'.length) ||
        ('[followups]'.startsWith(lowerBuf) && lowerBuf.length < '[followups]'.length)
      ) {
        break;
      }

      // Potential [CITE:...] tag
      const closeIdx = this.buffer.indexOf(']');
      if (closeIdx === -1) {
        const isCitePrefix = '[cite:'.startsWith(lowerBuf) || lowerBuf.startsWith('[cite:');
        if (this.buffer.length > 240 || !isCitePrefix) {
          visible += this.buffer[0];
          this.buffer = this.buffer.slice(1);
          continue;
        }
        break;
      }

      const candidate = this.buffer.slice(0, closeIdx + 1);
      const citeMatch = /^\[CITE:\s*([^\]]+?)\s*\]$/i.exec(candidate);
      if (citeMatch) {
        const ids = citeMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
        for (const id of ids) this.citedIds.add(id);
        this.buffer = this.buffer.slice(closeIdx + 1);
        continue;
      }

      visible += candidate;
      this.buffer = this.buffer.slice(closeIdx + 1);
    }

    return visible;
  }

  private extractCiteTags(text: string): string {
    return text.replace(/\[CITE:\s*([^\]]+?)\s*\]/gi, (_m, inner: string) => {
      inner.split(',').map((s) => s.trim()).filter(Boolean).forEach((id) => this.citedIds.add(id));
      return '';
    });
  }

  flush(): { remainingVisible: string; citedChunkIds: string[]; suggestedFollowups: string[] } {
    let remainingVisible = '';
    if (!this.inFollowups && this.buffer) {
      remainingVisible = this.extractCiteTags(this.buffer);
      this.buffer = '';
    }

    const followups = this.followupsRaw
      .split(/\r?\n|\|/)
      .map((line) => line.replace(/^[-•*\d.)\s]+/, '').trim())
      .filter((line) => line.length >= 6 && line.length <= 120)
      .slice(0, 3);

    return {
      remainingVisible,
      citedChunkIds: Array.from(this.citedIds),
      suggestedFollowups: followups,
    };
  }
}

export class TtlLruCache<K, V> {
  private readonly store = new Map<K, { value: V; expiresAt: number }>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  constructor(maxEntries: number, defaultTtlMs: number) {
    this.maxEntries = maxEntries;
    this.defaultTtlMs = defaultTtlMs;
  }

  get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttlMs = this.defaultTtlMs): void {
    if (this.store.has(key)) this.store.delete(key);
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  delete(key: K): void {
    this.store.delete(key);
  }

  deleteByPrefix(prefix: string): void {
    for (const k of this.store.keys()) {
      if (typeof k === 'string' && k.startsWith(prefix)) {
        this.store.delete(k);
      }
    }
  }

  size(): number {
    return this.store.size;
  }
}

export class RateLimitResultError extends Error {
  statusCode = 429;
  retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.timer = setInterval(() => this.evictStale(), Math.max(30_000, windowMs));
    this.timer.unref?.();
  }

  check(key: string, now = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
    limit: number;
  } {
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key);
    const active = prev ? prev.filter((ts) => ts > cutoff) : [];

    if (active.length >= this.maxRequests) {
      this.buckets.set(key, active);
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
        limit: this.maxRequests,
      };
    }

    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
      limit: this.maxRequests,
    };
  }

  private evictStale(): void {
    const cutoff = Date.now() - this.windowMs;
    for (const [key, list] of this.buckets.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) this.buckets.delete(key);
      else this.buckets.set(key, kept);
    }
  }
}

export class QueueOverloadedError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class BoundedSemaphore {
  private active = 0;
  private completed = 0;
  private rejected = 0;
  private queue: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  private readonly maxConcurrency: number;
  private readonly maxQueue: number;
  private readonly waitTimeoutMs: number;

  constructor(maxConcurrency: number, maxQueue: number, waitTimeoutMs: number) {
    this.maxConcurrency = maxConcurrency;
    this.maxQueue = maxQueue;
    this.waitTimeoutMs = waitTimeoutMs;
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      const result = await fn();
      this.completed += 1;
      return result;
    } finally {
      this.release();
    }
  }

  acquire(): Promise<void> {
    if (this.active < this.maxConcurrency) {
      this.active += 1;
      return Promise.resolve();
    }

    if (this.queue.length >= this.maxQueue) {
      this.rejected += 1;
      return Promise.reject(
        new QueueOverloadedError(
          'AI Assistant is handling high traffic right now. Please wait a few seconds and try again.',
          503
        )
      );
    }

    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.queue.findIndex((item) => item.timer === timer);
        if (idx !== -1) this.queue.splice(idx, 1);
        this.rejected += 1;
        reject(
          new QueueOverloadedError(
            'The AI request timed out waiting in queue. Please retry in a moment.',
            503
          )
        );
      }, this.waitTimeoutMs);

      this.queue.push({ resolve, reject, timer });
    });
  }

  release(): void {
    const next = this.queue.shift();
    if (next) {
      clearTimeout(next.timer);
      next.resolve();
      return;
    }
    this.active = Math.max(0, this.active - 1);
  }

  getStats() {
    return {
      active: this.active,
      queued: this.queue.length,
      maxConcurrency: this.maxConcurrency,
      maxQueue: this.maxQueue,
      completed: this.completed,
      rejected: this.rejected,
    };
  }
}

export function extractHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.statusCode === 'number') return e.statusCode;
  if (e.response && typeof e.response.status === 'number') return e.response.status;
  const msg = err instanceof Error ? err.message : '';
  const m = /\b(400|401|403|404|408|429|500|502|503|504)\b/.exec(msg);
  return m ? Number(m[1]) : null;
}

export function parseRetryAfterMs(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as {
    headers?: { get?: (k: string) => string | null; [k: string]: unknown };
    response?: { headers?: { get?: (k: string) => string | null; [k: string]: unknown } };
  };
  const headers = e.headers || e.response?.headers;
  let raw: string | null = null;
  if (headers) {
    if (typeof headers.get === 'function') {
      raw = headers.get('retry-after') || headers.get('Retry-After');
    } else {
      const val = headers['retry-after'] ?? headers['Retry-After'];
      if (typeof val === 'string' || typeof val === 'number') raw = String(val);
    }
  }
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(5000, Math.max(250, Math.round(seconds * 1000)));
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(5000, Math.max(250, delta));
  }
  return null;
}

export function isRetryableGeminiError(err: unknown): boolean {
  if (err instanceof QueueOverloadedError) return false;
  const status = extractHttpStatus(err);
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 504) return false;
  if (status === 408 || status === 429 || status === 500 || status === 502 || status === 503) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|INTERNAL|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|overloaded|temporarily/i.test(
    msg
  );
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label = 'AI request'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new QueueOverloadedError(`${label} timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`, 504));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function retryWithBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options: {
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    totalBudgetMs?: number;
    sleepFn?: (ms: number) => Promise<void>;
    randomFn?: () => number;
  } = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 350;
  const maxDelayMs = options.maxDelayMs ?? 4000;
  const totalBudgetMs = options.totalBudgetMs ?? 25_000;
  const sleep = options.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const rand = options.randomFn ?? Math.random;
  const startedAt = Date.now();

  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isRetryableGeminiError(err)) {
        throw err;
      }
      const retryAfter = parseRetryAfterMs(err);
      const exp = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
      const delayMs = retryAfter ?? Math.round(exp * (0.5 + rand() * 0.5));
      if (Date.now() - startedAt + delayMs >= totalBudgetMs) {
        throw err;
      }
      await sleep(delayMs);
    }
  }
  throw lastErr;
}
