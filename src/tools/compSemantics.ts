/**
 * pnpm tools comp-semantics --encounter N --difficulty N [--class Paladin --spec Holy]
 *   [--metric speed] [--pages 3] [--verify 3]
 *
 * Answers SPEC §3 "does count N mean exactly N or at least N?" cheaply:
 *  1. Fetch the same unfiltered pages with filters X.Y.-1, X.Y.1 and X.Y.2.
 *     - minimum semantics → X.Y.1 equals X.Y.-1 and X.Y.2 ⊆ X.Y.1
 *     - exact semantics   → X.Y.1 and X.Y.2 are disjoint
 *  2. Confirm with playerDetails of a few kills of each set (count the spec).
 */
import { buildCompFilter, resolveSpec } from "../shared/compFilter";
import { RankingMetric, type RankingEntry } from "../shared/schema";
import { countSpec } from "../server/steps/composition";
import { fetchRankings } from "../server/steps/rankings";
import { clientFromEnv, type WclClient } from "../server/wcl/client";
import { CLASSES_QUERY, PLAYER_DETAILS_QUERY } from "../server/wcl/queries";
import { WclClassesData } from "../server/wcl/schemas";
import { argNumber, argString, requireNumber } from "./args";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

const key = (e: RankingEntry) => `${e.code}#${e.fightId}`;

async function specCount(client: WclClient, e: RankingEntry, cls: string, spec: string, fixture?: string) {
  type Data = { reportData: { report: { playerDetails: unknown } | null } };
  const { data } = await client.query<Data>(PLAYER_DETAILS_QUERY, { code: e.code, fid: e.fightId });
  const pd = data.reportData.report?.playerDetails;
  if (fixture) saveFixture(fixture, pd);
  return countSpec(pd, cls, spec);
}

export async function compSemantics(args: string[]): Promise<void> {
  const encounterId = requireNumber(args, "--encounter");
  const difficulty = requireNumber(args, "--difficulty");
  const metric = RankingMetric.parse(argString(args, "--metric") ?? "speed");
  const clsSlug = argString(args, "--class") ?? "Paladin";
  const specSlug = argString(args, "--spec") ?? "Holy";
  const pages = argNumber(args, "--pages") ?? 3;
  const verify = argNumber(args, "--verify") ?? 3;
  const client = clientFromEnv(loadDevVars());

  const classes = WclClassesData.parse((await client.query(CLASSES_QUERY)).data).gameData.classes;
  const ids = resolveSpec(classes, clsSlug, specSlug);
  const f = (count: number) => buildCompFilter([{ ...ids, count }], count === -1 ? "include" : "exact");
  const run = async (filter: string) =>
    (await fetchRankings(client, { encounterId, difficulty, metric, filter, top: 10_000, maxPages: pages })).entries;

  const [any, one, two] = [await run(f(-1)), await run(f(1)), await run(f(2))];
  const sAny = new Set(any.map(key));
  const sOne = new Set(one.map(key));
  const oneEqualsAny = one.length === any.length && one.every((e) => sAny.has(key(e)));
  const twoInOne = two.filter((e) => sOne.has(key(e))).length;
  console.log(`${clsSlug} ${specSlug} = ${ids.classId}.${ids.specId} · first ${pages} unfiltered page(s)`);
  console.table([
    { filter: f(-1), kills: any.length },
    { filter: f(1), kills: one.length, "same set as -1": oneEqualsAny },
    { filter: f(2), kills: two.length, [`also in ${f(1)}`]: twoInOne },
  ]);

  const checks: Array<{ filter: string; guild: string | null; [k: string]: unknown }> = [];
  for (const [filter, list, n] of [
    [f(1), one, 1],
    [f(2), two, 2],
  ] as const) {
    for (const [i, e] of list.slice(0, verify).entries()) {
      const fixture = i === 0 ? `player-details-${n}x-${clsSlug}-${specSlug}`.toLowerCase() : undefined;
      checks.push({ filter, guild: e.guild, [`${specSlug} ${clsSlug} in fight`]: await specCount(client, e, clsSlug, specSlug, fixture) });
    }
  }
  console.table(checks);

  const col = `${specSlug} ${clsSlug} in fight`;
  const oneCounts = checks.filter((c) => c.filter === f(1)).map((c) => c[col] as number);
  const twoCounts = checks.filter((c) => c.filter === f(2)).map((c) => c[col] as number);
  let verdict: string;
  if (twoInOne === 0 && !oneEqualsAny && oneCounts.every((c) => c === 1) && twoCounts.every((c) => c === 2)) {
    verdict = "EXACT: count N means exactly N players of that spec";
  } else if (oneEqualsAny && twoInOne === two.length && twoCounts.every((c) => c >= 2)) {
    verdict = "MINIMUM: count N means at least N players of that spec";
  } else {
    verdict = "INCONCLUSIVE: inspect the tables above (try more --pages or --verify)";
  }
  console.log(`Verdict: ${verdict}`);
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
}
