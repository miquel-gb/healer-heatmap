import { describe, expect, it } from "vitest";
import { RATE_LIMIT_SELECTION, withRateLimit } from "../../src/server/wcl/withRateLimit";
import { RANKINGS_QUERY, ZONES_QUERY } from "../../src/server/wcl/queries";

describe("withRateLimit", () => {
  it("injects rateLimitData into the root selection, not the variables", () => {
    const q = withRateLimit(RANKINGS_QUERY);
    const idx = q.indexOf(RATE_LIMIT_SELECTION);
    expect(idx).toBeGreaterThan(q.indexOf(") {"));
    expect(idx).toBeLessThan(q.indexOf("worldData"));
  });
  it("works without variables", () => {
    expect(withRateLimit("query Q { a }")).toBe(`query Q {\n  ${RATE_LIMIT_SELECTION} a }`);
    expect(withRateLimit(ZONES_QUERY)).toContain(RATE_LIMIT_SELECTION);
  });
  it("does not duplicate it if already present", () => {
    const q = "query Q { rateLimitData { limitPerHour } }";
    expect(withRateLimit(q)).toBe(q);
  });
  it("ignores braces inside comments", () => {
    expect(withRateLimit("# {nope}\nquery Q { a }")).toContain(`Q {\n  ${RATE_LIMIT_SELECTION}`);
  });
});
