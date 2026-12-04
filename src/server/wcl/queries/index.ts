/**
 * Consultas GraphQL de WCL (SPEC.md §3). Se guardan como strings TS para que
 * el bundler de Pages Functions y tsx las carguen sin loaders extra.
 * El cliente añade rateLimitData automáticamente.
 */

/** a) Raids, bosses y dificultades. */
export const ZONES_QUERY = /* GraphQL */ `
query Zones {
  worldData {
    expansions {
      id
      name
      zones {
        id
        name
        frozen
        difficulties { id name sizes }
        encounters { id name journalID }
      }
    }
  }
}`;

/** Clases y specs (IDs que usa el filtro de composición). */
export const CLASSES_QUERY = /* GraphQL */ `
query Classes {
  gameData {
    classes { id name slug specs { id name slug } }
  }
}`;

/** Valores del enum de métricas de fightRankings (introspección). */
export const FIGHT_METRIC_ENUM_QUERY = /* GraphQL */ `
query FightMetricEnum {
  __type(name: "FightRankingMetricType") { name enumValues { name description } }
}`;

/** b) Top kills de un boss, filtrados por composición. */
export const RANKINGS_QUERY = /* GraphQL */ `
query Rankings($enc: Int!, $diff: Int!, $metric: FightRankingMetricType!, $page: Int!, $filter: String) {
  worldData { encounter(id: $enc) {
    name
    fightRankings(difficulty: $diff, metric: $metric, page: $page, filter: $filter)
  } }
}`;

/** c) Detalle del combate + composición. */
export const FIGHT_QUERY = /* GraphQL */ `
query Fight($code: String!, $fid: Int!) {
  reportData { report(code: $code) {
    fights(fightIDs: [$fid]) {
      id encounterID difficulty kill startTime endTime
      phaseTransitions { id startTime }
    }
    phases { encounterID separatesWipes phases { id name isIntermission } }
    playerDetails(fightIDs: [$fid])
    masterData { actors(type: "Player") { id name server subType } }
  } }
}`;

/** d) Casts de CDs de los healers (filtrados por ability.id). */
export const CASTS_QUERY = /* GraphQL */ `
query Casts($code: String!, $fid: Int!, $start: Float!, $end: Float!, $filter: String!) {
  reportData { report(code: $code) {
    events(fightIDs: [$fid], dataType: Casts, startTime: $start, endTime: $end,
           filterExpression: $filter, limit: 10000) {
      data
      nextPageTimestamp
    }
  } }
}`;

/** f) Habilidades del boss (lado enemigo). */
export const BOSS_CASTS_QUERY = /* GraphQL */ `
query BossCasts($code: String!, $fid: Int!, $start: Float!, $end: Float!, $filter: String) {
  reportData { report(code: $code) {
    events(fightIDs: [$fid], dataType: Casts, hostilityType: Enemies,
           startTime: $start, endTime: $end, filterExpression: $filter, limit: 10000) {
      data
      nextPageTimestamp
    }
    masterData { abilities { gameID name icon } }
  } }
}`;

/** Daño recibido por habilidad (candidatas para la timeline del boss). */
export const DAMAGE_TAKEN_TABLE_QUERY = /* GraphQL */ `
query DamageTaken($code: String!, $fid: Int!) {
  reportData { report(code: $code) {
    table(fightIDs: [$fid], dataType: DamageTaken)
  } }
}`;

/** Consulta mínima: solo rateLimitData (lo añade el cliente). */
export const RATE_LIMIT_ONLY_QUERY = /* GraphQL */ `query RateLimit { __typename }`;

/** Zonas + clases en una sola petición (lo que usa /api/zones). */
export const ZONES_AND_CLASSES_QUERY = /* GraphQL */ `
query ZonesAndClasses {
  worldData {
    expansions {
      id
      name
      zones {
        id
        name
        frozen
        difficulties { id name sizes }
        encounters { id name journalID }
      }
    }
  }
  gameData {
    classes { id name slug specs { id name slug } }
  }
}`;
