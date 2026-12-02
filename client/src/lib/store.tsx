import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { miToYm, type Category, type Entry, type Settings } from './plan';
import { useAuth } from './auth';
import { emptyQueue, flushQueue, loadCache, loadQueue, saveCache, saveQueue, tmpId, type Op, type Queue } from './offline';

export type EntryInput = Omit<Entry, 'id' | 'created'>;
type Loaded = { settings: Settings; categories: Category[]; entries: Entry[] };
type Ctx = {
  ready: boolean; loadError: string | null;
  /** true while the server cannot be reached (the app keeps working from this device's copy) */
  offline: boolean;
  /** changes made here that the server has not confirmed yet */
  pending: number;
  settings: Settings; startMonthSaved: boolean; categories: Category[]; entries: Entry[];
  toast: { msg: string; undo?: () => void; n: number } | null;
  say: (msg: string, undo?: () => void) => void;
  reload: () => Promise<void>;
  addEntry: (e: EntryInput) => Promise<void>;
  patchEntry: (id: string, patch: Partial<EntryInput>) => void;
  removeEntry: (id: string) => Entry | undefined;
  saveSettings: (patch: Partial<Settings>) => void;
  addCategory: (label: string, color: number) => Promise<Category>;
  removeCategory: (id: string) => Promise<void>;
  importBackup: (data: unknown) => Promise<{ skipped: number }>;
};
const PlanCtx = createContext<Ctx>(null as unknown as Ctx);
export const usePlan = () => useContext(PlanCtx);

const now = () => { const d = new Date(); return d.getFullYear() * 12 + d.getMonth(); };
const normalise = (r: any): Loaded => ({
  settings: { startBalance: r.plan.startBalance, startMonth: r.plan.startMonth ?? miToYm(now()), months: r.plan.months, buffer: r.plan.buffer },
  categories: r.categories, entries: r.entries,
});

export function PlanProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [data, setData] = useState<Loaded | null>(null);
  const [startMonthSaved, setSaved] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<Ctx['toast']>(null);
  const [offline, setOffline] = useState(false);
  const [pending, setPending] = useState(0);
  const queueRef = useRef<Queue>(emptyQueue());
  const toastN = useRef(0), toastTimer = useRef<number>();
  const dataRef = useRef<Loaded | null>(null); dataRef.current = data;
  const startMonthSavedRef = useRef(false); startMonthSavedRef.current = startMonthSaved;

  const say = useCallback((msg: string, undo?: () => void) => {
    const n = ++toastN.current;
    setToast({ msg, undo, n });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast((t) => (t && t.n === n ? null : t)), undo ? 7000 : 4500);
  }, []);

  const uid = user?.id;
  const apply = useCallback((r: any) => { setData(normalise(r)); setSaved(r.plan.startMonth != null); }, []);

  // keep a copy on this device so the app opens without a connection
  useEffect(() => { if (uid && data) saveCache(uid, { plan: { ...data.settings, startMonth: startMonthSaved ? data.settings.startMonth : null }, categories: data.categories, entries: data.entries }); }, [uid, data, startMonthSaved]);

  const setQueue = useCallback((q: Queue) => { queueRef.current = q; setPending(q.ops.length); if (uid) saveQueue(uid, q); }, [uid]);
  const flushing = useRef(false);
  const realId = useRef(new Map<string, string>()); // temporary id -> server id (this session)

  /** Sends queued changes in order, one at a time, so changes made while it runs are picked up too. Only one run at a time.
   *  Returns true when nothing is left waiting. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (flushing.current) return false;
    flushing.current = true;
    let dropped = 0, sentAny = false, stopped = false;
    try {
      while (queueRef.current.ops.length) {
        const head = queueRef.current.ops[0];
        const r = await flushQueue({ ops: [head], map: queueRef.current.map }, (method, path, body) => api(method, path, body));
        const rest = queueRef.current.ops[0] === head ? queueRef.current.ops.slice(1) : queueRef.current.ops;
        if (r.offline) { setOffline(true); stopped = true; break; }
        setQueue({ ops: rest, map: { ...queueRef.current.map, ...r.queue.map } });
        sentAny = true;
        for (const c of r.created) setData((d) => d && { ...d, entries: d.entries.map((x) => (x.id === c.tmp ? { ...x, id: c.entry.id, created: c.entry.created } : x)) });
        if (r.dropped.length) { dropped += r.dropped.length; say(`لم يُقبل أحد التغييرات: ${r.dropped[0].message}`); }
      }
      if (sentAny) setOffline(false);
      if (dropped) await pullFresh();
      return !stopped && queueRef.current.ops.length === 0;
    } finally { flushing.current = false; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [say, setQueue]);

  async function pullFresh() { try { apply(await api('GET', '/plan')); setOffline(false); } catch { /* keep what is on screen */ } }

  const reload = useCallback(async () => {
    try {
      if (queueRef.current.ops.length) { await flush(); if (queueRef.current.ops.length) throw new ApiError(0, 'offline', 'network'); }
      apply(await api('GET', '/plan')); setLoadError(null); setOffline(false);
    } catch (e) {
      const cached = uid ? loadCache<any>(uid) : null;
      if (e instanceof ApiError && e.status === 0 && cached) { apply(cached); setLoadError(null); setOffline(true); }
      else setLoadError(e instanceof ApiError ? e.message : 'تعذّر تحميل خطتك.');
    }
  }, [apply, flush, uid]);
  useEffect(() => {
    if (!user) return;
    setData(null);
    const q = loadQueue(user.id); queueRef.current = q; setPending(q.ops.length);
    reload();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // try again when the connection returns, when the tab is shown again, and every half minute while something is waiting
  useEffect(() => {
    const go = () => { if (queueRef.current.ops.length) { const had = queueRef.current.ops.length; flush().then((ok) => { if (ok && had) say('تمت مزامنة تعديلاتك.'); }); } else if (offline) pullFresh().then(() => {}); };
    const vis = () => { if (document.visibilityState === 'visible') go(); };
    window.addEventListener('online', go); document.addEventListener('visibilitychange', vis);
    const t = window.setInterval(() => { if (offline || queueRef.current.ops.length) go(); }, 30000);
    return () => { window.removeEventListener('online', go); document.removeEventListener('visibilitychange', vis); window.clearInterval(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, flush, say]);

  const rid = (id: string) => realId.current.get(id) ?? queueRef.current.map[id] ?? id;
  const submit = useCallback((op: Op) => { setQueue({ ...queueRef.current, ops: [...queueRef.current.ops, op] }); return flush(); }, [flush, setQueue]);

  const addEntry = useCallback(async (e: EntryInput) => {
    const tmp = tmpId();
    setData((d) => d && { ...d, entries: [...d.entries, { ...e, id: tmp, created: Date.now() }] });
    await submit({ k: 'add', tmp, body: { ...e } });
  }, [submit]);

  const patchEntry = useCallback((id: string, patch: Partial<EntryInput>) => {
    setData((d) => d && { ...d, entries: d.entries.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    submit({ k: 'patch', id: rid(id), body: { ...patch } });
  }, [submit]);

  const removeEntry = useCallback((id: string) => {
    const removed = dataRef.current?.entries.find((x) => x.id === id);
    setData((d) => d && { ...d, entries: d.entries.filter((x) => x.id !== id) });
    submit({ k: 'del', id: rid(id) });
    return removed;
  }, [submit]);

  const saveSettings = useCallback((patch: Partial<Settings>) => {
    // the first save also pins the start month, so what is on screen is what gets stored
    const body = startMonthSavedRef.current ? patch : { ...patch, startMonth: patch.startMonth ?? dataRef.current?.settings.startMonth };
    startMonthSavedRef.current = true;
    setData((d) => d && { ...d, settings: { ...d.settings, ...patch } });
    setSaved(true);
    submit({ k: 'plan', body: { ...body } });
  }, [submit]);

  const addCategory = useCallback(async (label: string, color: number) => {
    const r = await api<{ category: Category }>('POST', '/categories', { label, color });
    setData((d) => d && { ...d, categories: [...d.categories, r.category] });
    return r.category;
  }, []);
  const removeCategory = useCallback(async (id: string) => {
    await api('DELETE', `/categories/${id}`);
    setData((d) => d && { ...d, categories: d.categories.filter((c) => c.id !== id), entries: d.entries.map((e) => (e.cat === id ? { ...e, cat: 'other' } : e)) });
  }, []);
  const importBackup = useCallback(async (file: unknown) => {
    if (queueRef.current.ops.length && !(await flush())) throw new ApiError(0, 'لديك تعديلات لم تُرسل بعد. اتصل بالإنترنت وانتظر مزامنتها ثم أعد الاستيراد.', 'pending');
    const r = await api<any>('POST', '/import', file);
    realId.current.clear(); apply(r);
    return { skipped: r.skipped ?? 0 };
  }, [apply]);

  const value = useMemo<Ctx>(() => ({
    ready: !!data, loadError, offline, pending,
    settings: data?.settings ?? { startBalance: 0, startMonth: miToYm(now()), months: 12, buffer: 0 },
    startMonthSaved, categories: data?.categories ?? [], entries: data?.entries ?? [],
    toast, say, reload, addEntry, patchEntry, removeEntry, saveSettings, addCategory, removeCategory, importBackup,
  }), [data, loadError, offline, pending, startMonthSaved, toast, say, reload, addEntry, patchEntry, removeEntry, saveSettings, addCategory, removeCategory, importBackup]);
  return <PlanCtx.Provider value={value}>{children}</PlanCtx.Provider>;
}
