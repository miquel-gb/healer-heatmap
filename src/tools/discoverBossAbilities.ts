/**
 * pnpm tools discover-boss-abilities --encounter 3470 --difficulty 5 [--kills 8] [--metric speed]
 *   [--out config/bosses/3470.yaml | --print] [--save fixture-name] [--dump file.json] [--from file.json]
 *
 * For the top kills of a boss: fight details (3 points), enemy casts + ability
 * names (2) and the DamageTaken table (1) → candidate abilities for the boss
 * timeline (src/tools/bossCandidates.ts), written as config/bosses/<id>.yaml.
 * The file is a proposal: review names, kind and show.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { RankingMetric } from "../shared/schema";
import { parseFight } from "../server/steps/fight";
import { fetchRankings } from "../server/steps/rankings";
import { clientFromEnv } from "../server/wcl/client";
import { BOSS_CASTS_QUERY, CLASSES_QUERY, DAMAGE_TAKEN_TABLE_QUERY, FIGHT_QUERY } from "../server/wcl/queries";
import { WclClassesData, WclFightReport, WclPlayerDetails } from "../server/wcl/schemas";
import { argNumber, argString, requireNumber } from "./args";
import { bossCandidates, bossCandidatesYaml, type BossSample } from "./bossCandidates";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

interface DumpFile {
  encounter: { id: number; name: string; difficulty: number };
  samples: BossSample[];
  abilityNames: Array<[number, string]>;
}

type BossCastsData = {
  reportData: {
    report: {
      events: { data: unknown[]; nextPageTimestamp: number | null } | null;
      masterData: { abilities: Array<{ gameID: number; name: string }> | null } | null;
    } | null;
  };
};

/** Pure: DamageTaken table JSON → per ability and player damage. */
export function damageRows(table: unknown): BossSample["damage"] {
  const entries = (table as { data?: { entries?: unknown[] } } | null)?.data?.entries ?? [];
  const out: BossSample["damage"] = [];
  for (const raw of entries) {
    const e = raw as { id?: number; abilities?: Array<{ guid?: number; name?: string; total?: number }> };
    if (typeof e.id !== "number") continue;
    for (const a of e.abilities ?? []) {
      if (typeof a.guid !== "number" || typeof a.total !== "number") continue;
      out.push({ abilityId: a.guid, name: a.name ?? `#${a.guid}`, playerId: e.id, total: a.total });
    }
  }
  return out;
}

export async function discoverBossAbilities(args: string[]): Promise<void> {
  const from = argString(args, "--from");
  let dump: DumpFile;
  const client = clientFromEnv(loadDevVars());

  if (from) {
    dump = JSON.parse(readFileSync(from, "utf8")) as DumpFile;
  } else {
    const encounterId = requireNumber(args, "--encounter");
    const difficulty = requireNumber(args, "--difficulty");
    const metric = RankingMetric.parse(argString(args, "--metric") ?? "speed");
    const want = argNumber(args, "--kills") ?? 8;
    const classes = WclClassesData.parse((await client.query(CLASSES_QUERY)).data).gameData.classes;
    const { entries, encounterName: rankedName } = await fetchRankings(client, { encounterId, difficulty, metric, filter: "", top: want, maxPages: 2 });
    const samples: BossSample[] = [];
    const names = new Map<number, string>();
    const encounterName = rankedName ?? `Encounter ${encounterId}`;
    const save = argString(args, "--save");

    for (const e of entries) {
      const fightRaw = (await client.query(FIGHT_QUERY, { code: e.code, fid: e.fightId }, { estimatedCost: 3 })).data;
      const { detail } = parseFight(fightRaw, { code: e.code, fightId: e.fightId }, classes, Date.now());
      const report = WclFightReport.parse(fightRaw).reportData.report!;
      const pd = WclPlayerDetails.parse(report.playerDetails).data.playerDetails;
      const range = { code: e.code, fid: e.fightId, start: detail.fightStartMs, end: detail.fightStartMs + detail.durationMs };
      const bc = (await client.query<BossCastsData>(BOSS_CASTS_QUERY, range, { estimatedCost: 2 })).data;
      const dt = (await client.query<{ reportData: { report: { table: unknown } | null } }>(DAMAGE_TAKEN_TABLE_QUERY, { code: e.code, fid: e.fightId }, { estimatedCost: 1 })).data;
      for (const a of bc.reportData.report?.masterData?.abilities ?? []) names.set(a.gameID, a.name);
      const sample: BossSample = {
        code: e.code,
        fightId: e.fightId,
        fightStartMs: detail.fightStartMs,
        durationMs: detail.durationMs,
        players: [...pd.tanks, ...pd.healers, ...pd.dps].map((p) => p.id),
        tanks: pd.tanks.map((p) => p.id),
        casts: (bc.reportData.report?.events?.data ?? []).filter((x) => (x as { type?: string }).type === "cast"),
        damage: damageRows(dt.reportData.report?.table),
      };
      if (bc.reportData.report?.events?.nextPageTimestamp) console.log(`  ⚠ ${e.code}#${e.fightId}: enemy casts truncated at 10000 events`);
      samples.push(sample);
      console.log(`  ${e.code}#${e.fightId} · ${sample.casts.length} enemy casts · ${sample.damage.length} damage rows`);
      if (save && samples.length === 1) {
        // Trimmed real responses: enemy casts only (no begincast) and the table rows we read
        const used = new Set([...sample.casts.map((x) => (x as { abilityGameID: number }).abilityGameID), ...sample.damage.map((d) => d.abilityId)]);
        console.log(`  Saved ${saveFixture(save, { sample, abilities: [...names].filter(([id]) => used.has(id)) })}`);
      }
    }
    dump = { encounter: { id: encounterId, name: encounterName, difficulty }, samples, abilityNames: [...names] };
  }

  const dumpPath = argString(args, "--dump");
  if (dumpPath) writeFileSync(dumpPath, JSON.stringify(dump));
  const cands = bossCandidates(dump.samples, { abilityNames: new Map(dump.abilityNames) });
  console.table(
    cands.map((c) => ({
      id: c.id,
      name: c.name,
      source: c.source,
      kind: c.kind,
      show: c.show,
      kills: `${Math.round(c.presence * 100)}%`,
      "dmg %": (c.damageShare * 100).toFixed(1),
      "raid hit": `${Math.round(c.raidHit * 100)}%`,
      "uses/kill": c.usesPerKill ? c.usesPerKill.toFixed(1) : "",
    })),
  );
  const yaml = bossCandidatesYaml(dump.encounter, cands, [
    `Generated ${new Date().toISOString().slice(0, 10)} by \`pnpm tools discover-boss-abilities\` from ${dump.samples.length} kills.`,
  ]);
  if (args.includes("--print")) console.log(yaml);
  else {
    const out = argString(args, "--out") ?? resolve(process.cwd(), `config/bosses/${dump.encounter.id}.yaml`);
    if (existsSync(out) && !args.includes("--force")) throw new Error(`${out} exists (reviewed by hand?): use --force or --out`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, yaml);
    console.log(`Written ${out}`);
  }
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
}
