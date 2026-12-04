/**
 * OAuth2 client credentials contra Warcraft Logs.
 * El token se cachea en memoria del proceso/isolate hasta poco antes de caducar.
 * Nunca se registra ni el secreto ni el token.
 */
export const WCL_TOKEN_URL = "https://www.warcraftlogs.com/oauth/token";

export interface WclCredentials {
  clientId: string;
  clientSecret: string;
}

interface CachedToken {
  key: string;
  token: string;
  expiresAt: number; // epoch ms
}

let cached: CachedToken | null = null;
const SAFETY_MARGIN_MS = 60_000;

export class WclAuthError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "WclAuthError";
  }
}

function basicAuth(creds: WclCredentials): string {
  const raw = `${creds.clientId}:${creds.clientSecret}`;
  // btoa existe en Workers y en Node >= 16
  return "Basic " + btoa(raw);
}

export async function getAccessToken(
  creds: WclCredentials,
  opts: { fetchImpl?: typeof fetch; now?: () => number; forceRefresh?: boolean } = {},
): Promise<{ token: string; expiresAt: number; fromCache: boolean }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now;
  if (!creds.clientId || !creds.clientSecret) {
    throw new WclAuthError("Faltan WCL_CLIENT_ID / WCL_CLIENT_SECRET");
  }
  const key = creds.clientId;
  if (!opts.forceRefresh && cached && cached.key === key && cached.expiresAt - SAFETY_MARGIN_MS > now()) {
    return { token: cached.token, expiresAt: cached.expiresAt, fromCache: true };
  }
  const res = await fetchImpl(WCL_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuth(creds),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) {
    // No incluimos el cuerpo: podría reflejar datos de la petición
    throw new WclAuthError(`Token request failed: HTTP ${res.status}`, res.status);
  }
  const json = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
  if (typeof json.access_token !== "string" || typeof json.expires_in !== "number") {
    throw new WclAuthError("Respuesta de token inesperada");
  }
  cached = { key, token: json.access_token, expiresAt: now() + json.expires_in * 1000 };
  return { token: cached.token, expiresAt: cached.expiresAt, fromCache: false };
}

/** Solo para tests. */
export function _resetTokenCache(): void {
  cached = null;
}
