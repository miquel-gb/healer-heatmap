/**
 * pnpm tools discover-cds --encounter 3470[,3471...] --difficulty 5 [--per-spec 3]
 *   [--max-kills 20] [--metric speed] [--min-presence 0.4] [--min-interval 60]
 *   [--out file.yaml] [--save fixture-name] [--show-rejected]
 *   [--dump sample.json] [--from sample.json]   (cache the sample locally / re-analyse it for free)
 *
 * Samples kills that include each healer spec (spec-filtered rankings), pulls
 * ALL their friendly casts (~3 points per kill + 3 for the fight details) and
 * proposes cooldown candidates per spec (src/tools/cdCandidates.ts).
 * Target specs = the keys of config/cds.yaml plus any healer spec seen.
 * The output is a proposal: review it and copy what makes sense to cds.yaml.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildCompFilter, resolveSpec } from "../shared/compFilter";
import { specLabel } from "../shared/composition";
import { RankingMetric } from "../shared/schema";
import { fetchEventPages } from "../server/steps/casts";
import { parseFight } from "../server/steps/fight";
import { fetchRankings } from "../server/steps/rankings";
import { clientFromEnv } from "../server/wcl/client";
import { ALL_CASTS_QUERY, CLASSES_QUERY, FIGHT_QUERY } from "../server/wcl/queries";
import { WclClassesData, WclFightReport } from "../server/wcl/schemas";
import { argNumber, argString, requireNumber } from "./args";
import { loadCdCatalog } from "./catalog";
import { candidatesYaml, cdCandidates, type SampledKill } from "./cdCandidates";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

interface DumpFile {
  kills: Array<Omit<SampledKill, "actorClass"> & { actorClass: Array<[number, string]> }>;
  abilities: Array<[number, { name: string; icon?: string | null }]>;
}

type Abilities = { reportData: { report: { masterData?: { abilities?: Array<{ gameID: number; name: string; icon?: string }> } } | null } };

export async function discoverCds(args: string[]): Promise<void> {
  const encounters = (argString(args, "--encounter") ?? "").split(",").map(Number).filter((n) => n > 0);
  if (!encounters.length && !argString(args, "--from")) throw new Error("Missing --encounter <id[,id...]>");
  const difficulty = argString(args, "--from") ? 0 : requireNumber(args, "--difficulty");
  const metric = RankingMetric.parse(argString(args, "--metric") ?? "speed");
  const perSpec = argNumber(args, "--per-spec") ?? 3;
  const maxKills = argNumber(args, "--max-kills") ?? 20;
  const catalog = loadCdCatalog();
  const client = clientFromEnv(loadDevVars());

  const classes = WclClassesData.parse((await client.query(CLASSES_QUERY)).data).gameData.classes;
  const targets = [...new Set(catalog.spells.map((s) => s.spec))];
  const seen = new Map<string, number>(); // spec label → healer-kills sampled
  const sampled = new Set<string>();
  const kills: SampledKill[] = [];
  const abilities = new Map<number, { name: string; icon?: string | null }>();
  const save = argString(args, "--save");

  const from = argString(args, "--from");
  if (from) {
    const dump = JSON.parse(readFileSync(from, "utf8")) as DumpFile;
    for (const k of dump.kills) {
      kills.push({ ...k, actorClass: new Map(k.actorClass) });
      for (const h of k.healers) seen.set(specLabel(h), (seen.get(specLabel(h)) ?? 0) + 1);
    }
    for (const [id, a] of dump.abilities) abilities.set(id, a);
  }

  for (const spec of from ? [] : targets) {
    for (const enc of encounters) {
      if ((seen.get(spec) ?? 0) >= perSpec || kills.length >= maxKills) break;
      const [cls, sp] = spec.split("-") as [string, string];
      const filter = buildCompFilter([resolveSpec(classes, cls, sp)], "include");
      const { entries } = await fetchRankings(client, { encounterId: enc, difficulty, metric, filter, top: perSpec * 2, maxPages: 3 });
      for (const e of entries) {
        if ((seen.get(spec) ?? 0) >= perSpec || kills.length >= maxKills) break;
        const key = `${e.code}#${e.fightId}`;
        if (sampled.has(key)) continue;
        sampled.add(key);
        const fightRaw = (await client.query(FIGHT_QUERY, { code: e.code, fid: e.fightId }, { estimatedCost: 3 })).data;
        const { detail } = parseFight(fightRaw, { code: e.code, fightId: e.fightId }, classes, Date.now());
        const actors = WclFightReport.parse(fightRaw).reportData.report?.masterData?.actors ?? [];
        const { events, rawPages } = await fetchEventPages(
          client,
          ALL_CASTS_QUERY,
          { code: e.code, fid: e.fightId },
          { start: detail.fightStartMs, end: detail.fightStartMs + detail.durationMs, label: key },
          { estimatedCost: 3 },
        );
        for (const p of rawPages) {
          for (const a of (p as Abilities).reportData.report?.masterData?.abilities ?? []) abilities.set(a.gameID, { name: a.name, icon: a.icon });
        }
        kills.push({
          code: e.code,
          fightId: e.fightId,
          fightStartMs: detail.fightStartMs,
          durationMs: detail.durationMs,
          healers: detail.healers,
          actorClass: new Map(actors.filter((a) => a.subType).map((a) => [a.id, a.subType!])),
          events,
        });
        for (const h of detail.healers) seen.set(specLabel(h), (seen.get(specLabel(h)) ?? 0) + 1);
        console.log(`  ${key} · ${detail.compSignature}`);
        if (save && kills.length === 1) {
          // Trimmed real response: only the healers' events and the abilities they cast (the full one is ~900 KB)
          const healerIds = new Set(detail.healers.map((h) => h.actorId));
          const ev = events.filter((x) => healerIds.has((x as { sourceID?: number }).sourceID ?? -1));
          const used = new Set(ev.map((x) => (x as { abilityGameID?: number }).abilityGameID));
          const ab = [...abilities].filter(([id]) => used.has(id)).map(([gameID, a]) => ({ gameID, ...a }));
          console.log(`  Saved ${saveFixture(save, { fight: fightRaw, events: ev, abilities: ab })}`);
        }
      }
    }
  }

  const dumpPath = argString(args, "--dump");
  if (dumpPath) {
    const dump: DumpFile = { kills: kills.map((k) => ({ ...k, actorClass: [...k.actorClass] })), abilities: [...abilities] };
    writeFileSync(dumpPath, JSON.stringify(dump));
    console.log(`Sample written to ${dumpPath}`);
  }

  const showRejected = args.includes("--show-rejected");
  const cands = cdCandidates(kills, {
    abilities,
    catalogIds: new Set(catalog.ids),
    minPresence: argNumber(args, "--min-presence"),
    minIntervalS: argNumber(args, "--min-interval"),
  });
  console.log(`\n${kills.length} kills · healer-kills per spec: ${[...seen].map(([s, n]) => `${s} ${n}`).join(", ")}`);
  for (const t of targets) if (!seen.has(t)) console.log(`⚠ no kill sampled with ${t}`);
  console.table(
    cands
      .filter((c) => c.rejected.length === 0 || c.inCatalog || (showRejected && c.presence >= 0.2))
      .map((c) => ({
        spec: c.spec,
        id: c.spellId,
        name: c.name,
        presence: `${Math.round(c.presence * 100)}%`,
        "uses/kill": c.usesPerKill.toFixed(1),
        "min gap s": c.minIntervalS ?? "-",
        kind: c.kind,
        catalog: c.inCatalog ? "yes" : "",
        rejected: c.rejected.join("; "),
      })),
  );
  const yaml = candidatesYaml(cands);
  const out = argString(args, "--out");
  if (out) {
    writeFileSync(out, yaml);
    console.log(`Proposal written to ${out}`);
  } else console.log(yaml);
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
}
