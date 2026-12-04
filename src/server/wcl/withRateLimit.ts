export const RATE_LIMIT_SELECTION = "rateLimitData { limitPerHour pointsSpentThisHour pointsResetIn }";

/**
 * Añade `rateLimitData {...}` a la selección raíz de una operación GraphQL
 * si no lo pide ya. Pura: solo manipula el texto.
 */
export function withRateLimit(query: string): string {
  if (/\brateLimitData\b/.test(query)) return query;
  // Primera llave que no está dentro de la definición de variables "( ... )"
  let depth = 0;
  for (let i = 0; i < query.length; i++) {
    const c = query[i];
    if (c === "#") {
      // comentario hasta fin de línea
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
  throw new Error("withRateLimit: no se encontró la selección raíz");
}
