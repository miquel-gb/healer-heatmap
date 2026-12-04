/**
 * Único punto de salida hacia la API GraphQL de Warcraft Logs.
 * - Obtiene/cachea el token (auth.ts).
 * - Inyecta rateLimitData en cada consulta y actualiza el Budget.
 * - Rechaza la consulta si los puntos están por debajo de la reserva.
 */
import { Budget, type BudgetSnapshot, type RateLimitData } from "../budget";
import { getAccessToken, type WclCredentials } from "./auth";
import { withRateLimit } from "./withRateLimit";

export const WCL_API_URL = "https://www.warcraftlogs.com/api/v2/client";
const USER_AGENT = "wcl-cd-heatmap/0.1 (guild tool)";

export class WclGraphQLError extends Error {
  constructor(message: string, readonly errors?: unknown, readonly status?: number) {
    super(message);
    this.name = "WclGraphQLError";
  }
}

export interface QueryResult<T> {
  data: T;
  rateLimit: BudgetSnapshot | null;
}

export interface WclClientOptions {
  fetchImpl?: typeof fetch;
  budget?: Budget;
}

export class WclClient {
  readonly budget: Budget;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly creds: WclCredentials, opts: WclClientOptions = {}) {
    this.fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a));
    this.budget = opts.budget ?? new Budget();
  }

  async query<T = unknown>(
    query: string,
    variables: Record<string, unknown> = {},
    opts: { estimatedCost?: number } = {},
  ): Promise<QueryResult<T>> {
    this.budget.assertCanSpend(opts.estimatedCost ?? 0);
    const { token } = await getAccessToken(this.creds, { fetchImpl: this.fetchImpl });
    const res = await this.fetchImpl(WCL_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify({ query: withRateLimit(query), variables }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new WclGraphQLError(`WCL HTTP ${res.status}: ${text.slice(0, 300)}`, undefined, res.status);
    }
    const body = (await res.json()) as {
      data?: (T & { rateLimitData?: RateLimitData }) | null;
      errors?: Array<{ message?: string }>;
    };
    const rl = body.data?.rateLimitData;
    const rateLimit = rl ? this.budget.update(rl) : this.budget.snapshot();
    if (body.errors?.length) {
      const msg = body.errors.map((e) => e.message ?? "?").join("; ");
      throw new WclGraphQLError(`WCL GraphQL: ${msg}`, body.errors);
    }
    if (!body.data) throw new WclGraphQLError("WCL: respuesta sin data");
    const { rateLimitData: _omit, ...data } = body.data;
    return { data: data as T, rateLimit };
  }
}

export interface WclEnv {
  WCL_CLIENT_ID?: string;
  WCL_CLIENT_SECRET?: string;
}

export function clientFromEnv(env: WclEnv, opts?: WclClientOptions): WclClient {
  return new WclClient(
    { clientId: env.WCL_CLIENT_ID ?? "", clientSecret: env.WCL_CLIENT_SECRET ?? "" },
    opts,
  );
}
