import { beforeEach, describe, expect, it, vi } from "vitest";
import { _resetTokenCache, WCL_TOKEN_URL } from "../../src/server/wcl/auth";
import { WclClient, WclGraphQLError, WCL_API_URL } from "../../src/server/wcl/client";
import { BudgetExhaustedError } from "../../src/server/budget";

const creds = { clientId: "id", clientSecret: "secret" };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function fakeFetch(apiBodies: unknown[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url) === WCL_TOKEN_URL) return json({ access_token: "tok", expires_in: 3600 });
    return json(apiBodies.shift());
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

beforeEach(() => _resetTokenCache());

describe("WclClient", () => {
  it("requests the token once, injects rateLimitData and updates the budget", async () => {
    const rl = { limitPerHour: 3600, pointsSpentThisHour: 10, pointsResetIn: 100 };
    const { fn, calls } = fakeFetch([{ data: { a: 1, rateLimitData: rl } }, { data: { a: 2, rateLimitData: rl } }]);
    const c = new WclClient(creds, { fetchImpl: fn });
    const r1 = await c.query<{ a: number }>("query Q { a }");
    await c.query("query Q { a }");
    expect(r1.data).toEqual({ a: 1 });
    expect(r1.rateLimit?.pointsLeft).toBe(3590);
    expect(calls.filter((x) => x.url === WCL_TOKEN_URL)).toHaveLength(1);
    const tokenCall = calls[0]!;
    expect((tokenCall.init?.headers as Record<string, string>).Authorization).toBe("Basic " + btoa("id:secret"));
    const apiCall = calls[1]!;
    expect(apiCall.url).toBe(WCL_API_URL);
    expect(JSON.parse(String(apiCall.init?.body)).query).toContain("rateLimitData");
  });

  it("throws on GraphQL errors", async () => {
    const { fn } = fakeFetch([{ data: null, errors: [{ message: "boom" }] }]);
    await expect(new WclClient(creds, { fetchImpl: fn }).query("query Q { a }")).rejects.toThrow(WclGraphQLError);
  });

  it("does not call the API when no points are left", async () => {
    const rl = { limitPerHour: 100, pointsSpentThisHour: 99, pointsResetIn: 1000 };
    const { fn, calls } = fakeFetch([{ data: { a: 1, rateLimitData: rl } }]);
    const c = new WclClient(creds, { fetchImpl: fn });
    await c.query("query Q { a }");
    const before = calls.length;
    await expect(c.query("query Q { a }")).rejects.toThrow(BudgetExhaustedError);
    expect(calls.length).toBe(before);
  });
});
