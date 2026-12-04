/**
 * pnpm tools boss-events --code ABC --fight N [--save name]
 *
 * Fetches one kill's details and the occurrences of its boss abilities
 * (config/bosses/<encounterId>.yaml). --save stores the raw responses as a fixture.
 */
import { fetchKillBossEvents } from "../server/steps/bossEvents";
import { parseFight } from "../server/steps/fight";
import { clientFromEnv } from "../server/wcl/client";
import { CLASSES_QUERY, FIGHT_QUERY } from "../server/wcl/queries";
import { WclClassesData } from "../server/wcl/schemas";
import { argString, formatDuration, requireNumber } from "./args";
import { loadBossCatalogs } from "./catalog";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

export async function bossEvents(args: string[]): Promise<void> {
  const code = argString(args, "--code");
  if (!code) throw new Error("Missing --code <report code>");
  const fightId = requireNumber(args, "--fight");
  const catalogs = loadBossCatalogs();
  const client = clientFromEnv(loadDevVars());

  const classes = WclClassesData.parse((await client.query(CLASSES_QUERY)).data).gameData.classes;
  const fightRaw = (await client.query(FIGHT_QUERY, { code, fid: fightId })).data;
  const { detail } = parseFight(fightRaw, { code, fightId }, classes, Date.now());
  const catalog = catalogs.get(detail.encounterId);
  if (!catalog) throw new Error(`No config/bosses/${detail.encounterId}.yaml`);
  const r = await fetchKillBossEvents(client, detail, catalog);

  const ab = new Map(catalog.abilities.map((a) => [a.id, a]));
  console.log(`${code}#${fightId} · encounter ${detail.encounterId} · ${formatDuration(detail.durationMs)} · ${r.events.length} events in ${r.pages} page(s) · catalog ${catalog.version}`);
  console.table(
    r.events.map((e) => ({ t: formatDuration(e.tMs), ability: ab.get(e.abilityId)?.name, kind: ab.get(e.abilityId)?.kind, show: ab.get(e.abilityId)?.show, source: e.kind })),
  );
  const save = argString(args, "--save");
  if (save) {
    // Trimmed real responses: only the event fields the step reads (damage events carry ~15 more)
    const keep = ["timestamp", "type", "sourceID", "targetID", "abilityGameID", "fight"];
    const trim = (page: unknown) => {
      const ev = (page as { reportData: { report: { events: { data: Record<string, unknown>[]; nextPageTimestamp: unknown } } } }).reportData.report.events;
      return { reportData: { report: { events: { data: ev.data.map((e) => Object.fromEntries(keep.filter((k) => k in e).map((k) => [k, e[k]]))), nextPageTimestamp: ev.nextPageTimestamp } } } };
    };
    const pages = Object.fromEntries(Object.entries(r.rawPages).map(([k, v]) => [k, (v ?? []).map(trim)]));
    console.log(`Saved ${saveFixture(save, { fight: fightRaw, pages })}`);
  }
  const s = client.budget.snapshot();
  if (s) console.log(`Points spent this hour: ${Math.round(s.pointsSpentThisHour * 100) / 100}/${s.limitPerHour}`);
}
