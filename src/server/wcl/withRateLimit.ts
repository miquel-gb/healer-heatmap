export const RATE_LIMIT_SELECTION = "rateLimitData { limitPerHour pointsSpentThisHour pointsResetIn }";

/**
 * Adds `rateLimitData {...}` to the root selection of a GraphQL operation
 * unless it already asks for it. Pure: only manipulates the text.
 */
export function withRateLimit(query: string): string {
  if (/\brateLimitData\b/.test(query)) return query;
  // First brace that is not inside the variable definitions "( ... )"
  let depth = 0;
  for (let i = 0; i < query.length; i++) {
    const c = query[i];
    if (c === "#") {
      // comment until end of line
      const nl = query.indexOf("\n", i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "{" && depth === 0) {
      return query.slice(0, i + 1) + `\n  ${RATE_LIMIT_SELECTION}` + query.slice(i + 1);
    }
  }
  throw new Error("withRateLimit: root selection not found");
}
