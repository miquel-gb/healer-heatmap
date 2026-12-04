/**
 * pnpm tools casts --code ABC --fight N [--limit N] [--save name]
 *
 * Fetches one kill's details and its healer cooldown casts (config/cds.yaml),
 * paging through events. --limit forces small pages (to test/record paging);
 * --save stores the raw pages as a fixture { fight, pages: [...] }.
 */
import { parseFight } from "../server/steps/fight";
import { fetchKillCasts } from "../server/steps/casts";
import { clientFromEnv } from "../server/wcl/client";
import { CLASSES_QUERY, FIGHT_QUERY } from "../server/wcl/queries";
import { WclClassesData } from "../server/wcl/schemas";
import { argNumber, argString, formatDuration, requireNumber } from "./args";
import { loadCdCatalog } from "./catalog";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

export async function casts(args: string[]): Promise<void> {
  const code = argString(args, "--code");
  if (!code) throw new Error("Missing --code <report code>");
  const fightId = requireNumber(args, "--fight");
  const catalog = loadCdCatalog();
  const client = clientFromEnv(loadDevVars());

  const classes = WclClassesData.parse((await client.query(CLASSES_QUERY)).data).gameData.classes;
  const fightRaw = (await client.query(FIGHT_QUERY, { code, fid: fightId })).data;
  const { detail } = parseFight(fightRaw, { code, fightId }, classes, Date.now());
  const r = await fetchKillCasts(client, detail, catalog, {
    limit: argNumber(args, "--limit"),
  });

  const spell = new Map(catalog.spells.map((s) => [s.id, s.name]));
  const healer = new Map(detail.healers.map((h) => [h.actorId, `${h.name} (${h.classSlug}-${h.specSlug})`]));
  console.log(`${code}#${fightId} · ${formatDuration(detail.durationMs)} · ${r.casts.length} casts in ${r.pages} page(s) · catalog ${catalog.version}`);
  console.table(
    r.casts.map((c) => ({ t: formatDuration(c.tMs), ms: c.tMs, healer: healer.get(c.actorId), spell: spell.get(c.spellId) ?? c.spellId, target: c.targetId })),
  );
  const save = argString(args, "--save");
  if (save) console.log(`Saved ${saveFixture(save, { fight: fightRaw, pages: r.rawPages })}`);
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
}
