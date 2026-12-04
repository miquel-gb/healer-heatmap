import { Budget } from "./budget";
import { clientFromEnv, type WclClient } from "./wcl/client";

export interface Env {
  DB: D1Database;
  WCL_CLIENT_ID: string;
  WCL_CLIENT_SECRET: string;
  GAME_META_TTL_HOURS?: string;
  RANKINGS_TTL_HOURS?: string;
}

// One client (and its Budget) per isolate, so rateLimitData is remembered across requests
let shared: { key: string; client: WclClient } | null = null;

export function wclClient(env: Env): WclClient {
  if (!shared || shared.key !== env.WCL_CLIENT_ID) {
    shared = { key: env.WCL_CLIENT_ID, client: clientFromEnv(env, { budget: new Budget() }) };
  }
  return shared.client;
}

export function numberVar(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "Content-Type": "application/json; charset=utf-8", ...(init.headers ?? {}) },
  });
}
