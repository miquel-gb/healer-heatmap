/**
 * pnpm tools damage-graph --code ABC --fight N [--save name]
 *
 * Fetches one kill's raid damage-taken graph (report.graph, DamageTaken,
 * Friendlies). --save stores the raw response as a fixture.
 */
import { parseFight } from "../server/steps/fight";
import { clientFromEnv } from "../server/wcl/client";
import { CLASSES_QUERY, DAMAGE_GRAPH_QUERY, FIGHT_QUERY } from "../server/wcl/queries";
import { WclClassesData } from "../server/wcl/schemas";
import { argString, formatDuration, requireNumber } from "./args";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

export async function damageGraph(args: string[]): Promise<void> {
  const code = argString(args, "--code");
  if (!code) throw new Error("Missing --code <report code>");
  const fightId = requireNumber(args, "--fight");
  const client = clientFromEnv(loadDevVars());

  const classes = WclClassesData.parse((await client.query(CLASSES_QUERY)).data).gameData.classes;
  const fightRaw = (await client.query(FIGHT_QUERY, { code, fid: fightId })).data;
  const { detail } = parseFight(fightRaw, { code, fightId }, classes, Date.now());
  const before = client.budget.snapshot()?.pointsSpentThisHour ?? 0;
  const { data } = await client.query(DAMAGE_GRAPH_QUERY, {
    code,
    fid: fightId,
    start: detail.fightStartMs,
    end: detail.fightStartMs + detail.durationMs,
  });
  const after = client.budget.snapshot()?.pointsSpentThisHour ?? 0;
  console.log(`${code}#${fightId} · ${formatDuration(detail.durationMs)} · graph cost ≈ ${Math.round((after - before) * 100) / 100} points`);
  const graph = (data as { reportData: { report: { graph: unknown } } }).reportData.report.graph;
  const text = JSON.stringify(graph);
  console.log(`graph JSON: ${text.length} chars; start: ${text.slice(0, 600)}`);
  const save = argString(args, "--save");
  if (save) console.log(`Saved ${saveFixture(save, { fight: fightRaw, graph: data })}`);
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
}
