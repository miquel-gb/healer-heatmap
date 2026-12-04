/**
 * pnpm tools kill --code ABC --fight N [--filter "6.1.1,7.1.1"] [--mode exact|include] [--save name]
 *
 * Fetches one kill's details (duration, phases, healers, composition signature)
 * and, with --filter, checks it locally against the composition.
 * --save stores the raw FIGHT_QUERY response as a fixture.
 */
import { parseCompFilter } from "../shared/compFilter";
import { inferCompMode, matchComposition } from "../shared/composition";
import { parseFight } from "../server/steps/fight";
import { clientFromEnv } from "../server/wcl/client";
import { CLASSES_QUERY, FIGHT_QUERY } from "../server/wcl/queries";
import { WclClassesData } from "../server/wcl/schemas";
import { argString, formatDuration, requireNumber } from "./args";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

export async function kill(args: string[]): Promise<void> {
  const code = argString(args, "--code");
  if (!code) throw new Error("Missing --code <report code>");
  const fightId = requireNumber(args, "--fight");
  const client = clientFromEnv(loadDevVars());

  const classes = WclClassesData.parse((await client.query(CLASSES_QUERY)).data).gameData.classes;
  const { data } = await client.query(FIGHT_QUERY, { code, fid: fightId });
  const save = argString(args, "--save");
  if (save) console.log(`Saved ${saveFixture(save, data)}`);

  const { detail, phaseInfo } = parseFight(data, { code, fightId }, classes, Date.now());
  const names = new Map(phaseInfo.map((p) => [p.id, p.name]));
  console.log(
    `${code}#${fightId} · zone ${detail.zoneId} · encounter ${detail.encounterId} · difficulty ${detail.difficulty}` +
      ` · ${formatDuration(detail.durationMs)} · ${new Date(detail.killDate).toISOString()}`,
  );
  console.table(detail.phases.map((p) => ({ phase: p.id, name: names.get(p.id) ?? "?", start: formatDuration(p.startMs) })));
  console.table(detail.healers.map((h) => ({ actor: h.actorId, name: h.name, spec: `${h.classSlug}-${h.specSlug}`, ids: `${h.classId}.${h.specId}` })));
  console.log(`Signature: ${detail.compSignature}`);

  const filter = argString(args, "--filter");
  if (filter) {
    const terms = parseCompFilter(filter);
    const mode = (argString(args, "--mode") as "exact" | "include" | undefined) ?? inferCompMode(terms);
    const m = matchComposition(detail.healers, terms, mode);
    console.log(`Composition "${filter}" (${mode}): ${m.ok ? "OK" : `NO — ${m.reasons.join("; ")}`}`);
  }
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
}
