# Warcraft Logs API findings

Facts verified against the live API (v2 client endpoint). Dates are when they were checked.

## Points cost (2026-12-04, `pnpm tools measure-cost`)

| Query | Points |
| --- | --- |
| Any query (minimum, e.g. only `rateLimitData`) | 1 |
| Zones (`worldData.expansions`) | ~4.5 |
| Classes/specs (`gameData.classes`) | 1 |
| `fightRankings`, one page (50 entries), with or without `filter` | ~1 |
| Fight details (fights + phases + playerDetails + actors) | 3 |
| Healer CD casts (filtered by `ability.id`) | 1 |
| Enemy casts, unfiltered + `masterData.abilities` | 2 |
| `table(dataType: DamageTaken)` | 1 |

Limit: 3600 points/hour (no subscription).

## Class/spec IDs (2026-12-04)

`gameData.classes` matches the website examples: Monk 5 (Mistweaver 2), Paladin 6 (Holy 1),
Priest 7 (Holy 2), Evoker 13 (Preservation 2). IDs are still always read from the API.

## `FightRankingMetricType` (2026-12-04)

Values are lowercase: `default`, `execution`, `feats`, `score`, `speed`, … We use `speed` and `execution`.

## `fightRankings` behaviour (2026-12-04)

- On errors WCL answers HTTP 200 with `fightRankings: { "error": "..." }`
  (e.g. `Invalid raid zone specified.` for PTR zones).
- `filter` is applied **after** paging: each API page contains the matches among 50 unfiltered
  entries (`count` is 50, `hasMorePages` stays true). To reach 25 kills with a rare composition
  we must request several pages (e.g. `6.1.2` on boss 3470 Mythic: 21 kills in 10 pages).
- The website applies the same filter over 500 unfiltered entries per page (10 API pages).
  Its "Rank" column is the global unfiltered rank.
- **API `filter` = website `search=`**: `6.1.2` on zone 53 / boss 3470 / Mythic / Speed returned
  the same 21 kills in the same order on both (`pnpm tools rankings ... --filter 6.1.2`).
- Durations: the website truncates to whole seconds.

## Composition count semantics (2026-12-04, `pnpm tools comp-semantics`)

A count `N` in `<classId>.<specId>.<N>` means **exactly N** players of that spec:
on boss 3470 Mythic (first 3 pages) `6.1.-1` → 71 kills, `6.1.1` → 64, `6.1.2` → 7;
`6.1.1` and `6.1.2` are disjoint and add up to `6.1.-1`. playerDetails of sampled kills
showed exactly 1 and 2 Holy Paladins respectively.

The filter does not restrict specs that are not listed, so an exact composition
(no additional healers) still requires the local composition-signature check.

## Fight details (2026-12-04, `pnpm tools kill`)

- Fight `startTime`/`endTime` and `phaseTransitions[].startTime` are relative to the report start;
  `report.startTime` (epoch ms) + `fight.startTime` equals the ranking's `startTime` (pull time),
  and `endTime - startTime` equals the ranking's `duration`.
- The first phase transition is at the pull (phase 1 → 0 ms after normalising).
- `report.phases` lists phase names for **every encounter in the report**: pick by `encounterID`.
- `playerDetails.healers` follows WCL's role split, which can differ from the ranking's
  `healers` count on some logs (e.g. tests/fixtures/fight.json lists 2 healers).
- A filter such as `6.1.1` does not exclude other healers: yH78wTQRhYxZzM3C#3 matches it with
  Holy Priest + Restoration Shaman as well, so exact compositions rely on the local signature check.

## Cast events (2026-12-04, `pnpm tools casts`)

- Event `timestamp`s are report-relative (same clock as `fight.startTime`): `t_ms = timestamp - fight.startTime`.
  The kill row stores `fight_start_ms` for this.
- Paging works as documented: with `limit: 2` the 4 catalog casts of yH78wTQRhYxZzM3C#3 came in
  2 pages; page 1 had `nextPageTimestamp: 850555`, which is the timestamp of the first event of page 2;
  the last page has `nextPageTimestamp: null`. Each page costs ~1 point.
- `filterExpression: "ability.id IN (...) AND source.id IN (<healer actor ids>)"` returned **no events**
  (same kill, 4 events without the `source.id` part). Healers are therefore filtered locally by `sourceID`.
- Raid cooldowns come with `targetID: -1` (no target); stored as NULL.

## Cooldown discovery (2026-12-04, `pnpm tools discover-cds`)

- All friendly casts of a Mythic kill without an ability filter: ~6,600 events (incl. `begincast`),
  one page with `limit: 10000`, ~900 KB, **3 points**; `masterData.abilities` lists ~2,300 abilities.
- Some spells log the cast and the periodic heal under different IDs (Tranquility 740 vs 157982,
  Divine Hymn 64843 vs 64844): the catalog uses the cast ID, the tick IDs are rejected as "recast".
- Stasis logs two casts: 370537 (store) and 370564 (release).
- Sample: 13 kills on bosses 3470/3445/3429 Mythic (`--per-spec 4`, ~150 points). Power Word: Barrier,
  Rapture, Dream Flight, Emerald Communion, Tree of Life and Flourish were not cast in any of them;
  Healing Tide Totem (13%) and Revival (20%) are rare next to Ascendance and Restoral.

## Boss abilities (2026-12-04, `pnpm tools discover-boss-abilities`, `pnpm tools boss-events`)

- **Debuffs on players need `hostilityType: Friendlies`** (`dataType: Debuffs`); `Enemies` returns the debuffs
  on enemy units (10,000+ events, mostly player DoTs). SPEC §3 f said Enemies: corrected in the code.
- `dataType: DamageTaken, hostilityType: Friendlies` with `ability.id IN (...)` gives the damage events on players
  (~1 point). Raid-wide damage is often a DoT ticking every 1–2 s with no same-named enemy cast; merging hits
  closer than 3 s turns it into a few "waves" (e.g. Soulcoil Rite: 1,622 hits → 3 waves), so it can be timed
  from damage (`source: damage`).
- `table(dataType: DamageTaken)` lists only the **top 5 abilities per player** (20 players → 100 rows);
  `viewBy: Ability` lists every ability but only the top 5 targets. Big raid damage is never cut off.
- Enemy cast IDs often differ from the damage IDs of the same ability (Abyssal Rain cast 1260837, damage 1260843):
  discovery links them by name. Several enemy casts share a name (one ID per caster or step).
- Discovery cost: ~6 points per kill (fight 3 + enemy casts with abilities 2 + table 1); 8 kills per boss ≈ 50 points.
- Timing a kill from the reviewed catalog: one query per source used (cast, damage, debuff), ~1 point each.

## `/api/boss` end to end (2026-12-04, local `wrangler pages dev` against the live API)

Boss 3470 Mythic, `comp=6.1.-1`, `top=10`:

| Load | WCL requests | Time |
| --- | --- | --- |
| First (nothing in D1) | 42 (ranking 2 pages + 10 × fight, casts, boss casts, boss damage) | 8.9 s |
| Second, identical | **0** | 17 ms |
| `refresh=1` | 2 (ranking pages only; no new kills) | — |

Response: ~19 KB for 10 kills (106 casts, 818 boss events).
