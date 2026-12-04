/**
 * WCL GraphQL queries (SPEC.md §3). Stored as TS strings so that the
 * Pages Functions bundler and tsx load them without extra loaders.
 * The client adds rateLimitData automatically.
 */

/** a) Raids, bosses and difficulties. */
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

/** Classes and specs (IDs used by the composition filter). */
export const CLASSES_QUERY = /* GraphQL */ `
query Classes {
  gameData {
    classes { id name slug specs { id name slug } }
  }
}`;

/** fightRankings metric enum values (introspection). */
export const FIGHT_METRIC_ENUM_QUERY = /* GraphQL */ `
query FightMetricEnum {
  __type(name: "FightRankingMetricType") { name enumValues { name description } }
}`;

/** b) Top kills of a boss, filtered by composition. */
export const RANKINGS_QUERY = /* GraphQL */ `
query Rankings($enc: Int!, $diff: Int!, $metric: FightRankingMetricType!, $page: Int!, $filter: String, $region: String) {
  worldData { encounter(id: $enc) {
    name
    fightRankings(difficulty: $diff, metric: $metric, page: $page, filter: $filter, serverRegion: $region)
  } }
}`;

/** c) Fight details + composition (report startTime + fight startTime = kill date). */
export const FIGHT_QUERY = /* GraphQL */ `
query Fight($code: String!, $fid: Int!) {
  reportData { report(code: $code) {
    startTime
    zone { id }
    fights(fightIDs: [$fid]) {
      id encounterID difficulty kill startTime endTime
      phaseTransitions { id startTime }
    }
    phases { encounterID separatesWipes phases { id name isIntermission } }
    playerDetails(fightIDs: [$fid])
    masterData { actors(type: "Player") { id name server subType } }
  } }
}`;

/** d) Healer cooldown casts (filtered by ability.id). */
export const CASTS_QUERY = /* GraphQL */ `
query Casts($code: String!, $fid: Int!, $start: Float!, $end: Float!, $filter: String!, $limit: Int = 10000) {
  reportData { report(code: $code) {
    events(fightIDs: [$fid], dataType: Casts, startTime: $start, endTime: $end,
           filterExpression: $filter, limit: $limit) {
      data
      nextPageTimestamp
    }
  } }
}`;

/**
 * All friendly casts of a fight (no ability filter) + ability names.
 * Only for `pnpm tools discover-cds`: expensive compared with CASTS_QUERY.
 */
export const ALL_CASTS_QUERY = /* GraphQL */ `
query AllCasts($code: String!, $fid: Int!, $start: Float!, $end: Float!, $limit: Int = 10000) {
  reportData { report(code: $code) {
    events(fightIDs: [$fid], dataType: Casts, hostilityType: Friendlies,
           startTime: $start, endTime: $end, limit: $limit) {
      data
      nextPageTimestamp
    }
    masterData { abilities { gameID name icon type } }
  } }
}`;

/** f) Boss abilities (enemy side). */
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

/**
 * Boss timeline events of one source, filtered by ability.id (milestone 6).
 * cast → Casts/Enemies, debuff → Debuffs/Friendlies, damage → DamageTaken/Friendlies.
 */
export const BOSS_EVENTS_QUERY = /* GraphQL */ `
query BossEvents($code: String!, $fid: Int!, $start: Float!, $end: Float!, $filter: String!,
                 $dataType: EventDataType!, $hostility: HostilityType!, $limit: Int = 10000) {
  reportData { report(code: $code) {
    events(fightIDs: [$fid], dataType: $dataType, hostilityType: $hostility,
           startTime: $start, endTime: $end, filterExpression: $filter, limit: $limit) {
      data
      nextPageTimestamp
    }
  } }
}`;

/** Damage taken by ability (candidates for the boss timeline). */
export const DAMAGE_TAKEN_TABLE_QUERY = /* GraphQL */ `
query DamageTaken($code: String!, $fid: Int!) {
  reportData { report(code: $code) {
    table(fightIDs: [$fid], dataType: DamageTaken)
  } }
}`;

/** Minimal query: only rateLimitData (added by the client). */
export const RATE_LIMIT_ONLY_QUERY = /* GraphQL */ `query RateLimit { __typename }`;

/** Zones + classes in a single request (used by /api/zones). */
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

/** Only playerDetails of one fight (composition checks). */
export const PLAYER_DETAILS_QUERY = /* GraphQL */ `
query PlayerDetails($code: String!, $fid: Int!) {
  reportData { report(code: $code) {
    playerDetails(fightIDs: [$fid])
  } }
}`;

/** Ability icons by id, one aliased field per ability (gameData.ability). */
export function abilityIconsQuery(ids: readonly number[]): string {
  const fields = ids.map((id) => `a${id}: ability(id: ${Math.trunc(id)}) { id icon }`).join("\n    ");
  return `query AbilityIcons {\n  gameData {\n    ${fields}\n  }\n}`;
}

/**
 * Raid damage taken over the fight (milestone 11 extra: damage-taken curve).
 * graph() returns a JSON scalar; see tests/fixtures/damage-graph.json.
 */
export const DAMAGE_GRAPH_QUERY = /* GraphQL */ `
query DamageGraph($code: String!, $fid: Int!, $start: Float!, $end: Float!) {
  reportData { report(code: $code) {
    graph(fightIDs: [$fid], dataType: DamageTaken, hostilityType: Friendlies, startTime: $start, endTime: $end)
  } }
}`;
