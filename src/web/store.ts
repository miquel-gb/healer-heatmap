/**
 * Browser cache (IndexedDB): the last /api/boss response per combination and
 * small preferences (guild composition preset, last controls). Every call is
 * wrapped in try/catch: without IndexedDB (private mode…) the app still works,
 * it just does not remember anything.
 */
import type { BossResponse } from "../shared/schema";

const DB_NAME = "wcl-cd-heatmap";
const VERSION = 1;
const BOSS = "boss";
const PREFS = "prefs";

export interface StoredBoss {
  key: string;
  response: BossResponse;
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BOSS)) db.createObjectStore(BOSS, { keyPath: "key" });
      if (!db.objectStoreNames.contains(PREFS)) db.createObjectStore(PREFS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(store, mode).objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

async function safe<T>(p: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await p();
  } catch {
    return fallback;
  }
}

/** Cache key of a load: everything that changes the response except `refresh`. */
export function bossKey(p: { encounter: number; difficulty: number; metric: string; comp: string; mode: string; top: number }): string {
  return [p.encounter, p.difficulty, p.metric, p.comp || "-", p.mode, p.top].join("|");
}

export const getBoss = (key: string) => safe(() => run<StoredBoss | undefined>(BOSS, "readonly", (s) => s.get(key)), undefined);
export const putBoss = (v: StoredBoss) => safe(() => run(BOSS, "readwrite", (s) => s.put(v)).then(() => true), false);
export const listBoss = () => safe(() => run<StoredBoss[]>(BOSS, "readonly", (s) => s.getAll()), [] as StoredBoss[]);
export const clearBoss = () => safe(() => run(BOSS, "readwrite", (s) => s.clear()).then(() => true), false);
export const getPref = <T>(key: string) => safe(() => run<T | undefined>(PREFS, "readonly", (s) => s.get(key)), undefined);
export const setPref = (key: string, value: unknown) => safe(() => run(PREFS, "readwrite", (s) => s.put(value, key)).then(() => true), false);

/** "just now", "5 min ago", "2 h ago", "3 d ago" */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86_400)} d ago`;
}
