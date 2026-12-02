/* Offline support, kept free of React so it can be unit-tested.
   - cache:  the last plan seen, per user, so the app opens without a connection.
   - queue:  changes made while the server was unreachable, replayed in order when it comes back.
   Everything lives in localStorage on this device only. */

export type Op =
  | { k: 'add'; tmp: string; body: Record<string, unknown> }
  | { k: 'patch'; id: string; body: Record<string, unknown> }
  | { k: 'del'; id: string }
  | { k: 'plan'; body: Record<string, unknown> };
export type Queue = { ops: Op[]; map: Record<string, string> };
export const emptyQueue = (): Queue => ({ ops: [], map: {} });

const key = (kind: 'cache' | 'queue', uid: number | string) => `wct-${kind}-${uid}`;
const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked: the app still works online */ } };

export const loadCache = <T,>(uid: number | string) => read<T>(key('cache', uid));
export const saveCache = (uid: number | string, data: unknown) => write(key('cache', uid), data);
export function loadQueue(uid: number | string): Queue {
  const q = read<Queue>(key('queue', uid));
  return q && Array.isArray(q.ops) && q.map && typeof q.map === 'object' ? q : emptyQueue();
}
export function saveQueue(uid: number | string, q: Queue) {
  if (!q.ops.length) { try { localStorage.removeItem(key('queue', uid)); } catch { /* ignore */ } } else write(key('queue', uid), q);
}
export const pendingCount = (uid: number | string) => loadQueue(uid).ops.length;
export function clearUserData(uid: number | string) { try { localStorage.removeItem(key('cache', uid)); localStorage.removeItem(key('queue', uid)); } catch { /* ignore */ } }

export const tmpId = (() => { let n = 0; const s = Date.now().toString(36); return () => `tmp${s}${++n}`; })();
export const isTmp = (id: string) => id.startsWith('tmp');

export type Call = (method: string, path: string, body?: unknown) => Promise<any>;
export type FlushResult = {
  queue: Queue;
  /** ops the server refused (e.g. the entry no longer exists); they are removed so one bad change cannot block the rest */
  dropped: { op: Op; message: string }[];
  /** true when it stopped because the server could not be reached */
  offline: boolean;
  /** temp id -> real entry returned by the server, so the UI can swap them in */
  created: { tmp: string; entry: any }[];
};

/** Replays queued ops in order. Stops at the first network failure and keeps that op (and everything after it). */
export async function flushQueue(q: Queue, call: Call, onProgress?: (q: Queue) => void): Promise<FlushResult> {
  const queue: Queue = { ops: [...q.ops], map: { ...q.map } };
  const res: FlushResult = { queue, dropped: [], offline: false, created: [] };
  const real = (id: string) => queue.map[id] ?? id;
  while (queue.ops.length) {
    const op = queue.ops[0];
    try {
      if (op.k === 'add') { const r = await call('POST', '/entries', op.body); queue.map[op.tmp] = r.entry.id; res.created.push({ tmp: op.tmp, entry: r.entry }); }
      else if (op.k === 'patch') { const id = real(op.id); if (isTmp(id)) throw Object.assign(new Error('missing'), { status: 404 }); await call('PATCH', `/entries/${id}`, op.body); }
      else if (op.k === 'del') { const id = real(op.id); if (isTmp(id)) throw Object.assign(new Error('missing'), { status: 404 }); await call('DELETE', `/entries/${id}`); }
      else await call('PATCH', '/plan', op.body);
      queue.ops.shift();
    } catch (e: any) {
      if (e?.status === 0) { res.offline = true; break; }
      if (e?.status === 401 || e?.status === 429 || (e?.status >= 500)) { res.offline = true; break; } // not the op's fault: try again later
      res.dropped.push({ op, message: e?.message || 'رفض الخادم هذا التغيير.' });
      queue.ops.shift();
    }
    onProgress?.(queue);
  }
  return res;
}
