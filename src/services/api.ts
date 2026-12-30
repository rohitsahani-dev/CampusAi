let memoryToken: string | null = null;
let memoryInstitutionId: string | null = (() => {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem('campus_ai_inst_id') : null;
  } catch {
    return null;
  }
})();

export function setApiAuth(token: string | null, institutionId: string | null) {
  memoryToken = token;
  memoryInstitutionId = institutionId;
  try {
    if (typeof window !== 'undefined') {
      if (institutionId) {
        window.sessionStorage.setItem('campus_ai_inst_id', institutionId);
      } else {
        window.sessionStorage.removeItem('campus_ai_inst_id');
      }
    }
  } catch {
    // ignore storage restrictions
  }
}

export function getApiToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const inFlightGets = new Map<string, Promise<unknown>>();

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const canDedup = method === 'GET' && !options.signal;
  const dedupKey = canDedup ? `${memoryInstitutionId || 'anon'}:${path}` : '';
  if (canDedup) {
    const existing = inFlightGets.get(dedupKey);
    if (existing) return existing as Promise<T>;
  }

  const run = async (): Promise<T> => {
    const headers = new Headers(options.headers || {});
    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (memoryToken) {
      headers.set('Authorization', `Bearer ${memoryToken}`);
    }
    if (memoryInstitutionId) {
      headers.set('X-Institution-Id', memoryInstitutionId);
    }

    const res = await fetch(`/api${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      let errMessage = `Request failed (${res.status})`;
      if (contentType.includes('application/json')) {
        const data = await res.json().catch(() => null);
        if (data?.error) errMessage = data.error;
      }
      throw new ApiError(errMessage, res.status);
    }

    if (contentType.includes('text/csv')) {
      return (await res.text()) as unknown as T;
    }

    return res.json() as Promise<T>;
  };

  if (!canDedup) return run();
  const promise = run().finally(() => {
    inFlightGets.delete(dedupKey);
  });
  inFlightGets.set(dedupKey, promise);
  return promise;
}

export interface SseStreamHandlers<TDone> {
  onMeta?: (meta: Record<string, unknown>) => void;
  onDelta?: (text: string) => void;
  onDone?: (payload: TDone) => void;
  signal?: AbortSignal;
}

export async function streamSsePost<TDone>(
  path: string,
  body: Record<string, unknown>,
  handlers: SseStreamHandlers<TDone>
): Promise<TDone> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  });
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (memoryInstitutionId) {
    headers.set('X-Institution-Id', memoryInstitutionId);
  }

  const res = await fetch(`/api${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    credentials: 'include',
    signal: handlers.signal,
  });

  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    let errMessage = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      const data = await res.json().catch(() => null);
      if (data?.error) errMessage = data.error;
    }
    throw new ApiError(errMessage, res.status);
  }

  if (!res.body) {
    throw new ApiError('Streaming is not supported in this browser.', 500);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let donePayload: TDone | null = null;

  const processEventBlock = (block: string) => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (!dataLines.length) return;
    const raw = dataLines.join('\n');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'meta') {
      handlers.onMeta?.(parsed);
    } else if (eventName === 'delta') {
      if (typeof parsed.text === 'string' && parsed.text) {
        handlers.onDelta?.(parsed.text);
      }
    } else if (eventName === 'done') {
      donePayload = parsed as unknown as TDone;
      handlers.onDone?.(donePayload);
    } else if (eventName === 'error') {
      const msg = typeof parsed.error === 'string' ? parsed.error : 'AI stream interrupted.';
      throw new ApiError(msg, parsed.retryable ? 503 : 502);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: true });
      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        if (block.trim()) processEventBlock(block);
        sepIdx = buffer.indexOf('\n\n');
      }
    }
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) processEventBlock(buffer);
      break;
    }
  }

  if (!donePayload) {
    throw new ApiError('The AI stream ended unexpectedly. Please try again.', 502);
  }
  return donePayload;
}
