/**
 * pnpm tools measure-cost [--encounter N --difficulty N] [--no-save]
 * Sin argumentos: primer boss de la raid más reciente no congelada (ni PTR/Beta) en Mítico.
 *
 * Mide los puntos de cada tipo de consulta con el método "sonda":
 *   sonda → consulta → sonda; coste = Δ(pointsSpentThisHour) − coste de una sonda.
 * Guarda cada respuesta real en tests/fixtures (salvo --no-save).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { clientFromEnv, type WclClient } from "../server/wcl/client";
import {
  BOSS_CASTS_QUERY,
  CASTS_QUERY,
  CLASSES_QUERY,
  DAMAGE_TAKEN_TABLE_QUERY,
  FIGHT_METRIC_ENUM_QUERY,
  FIGHT_QUERY,
  RANKINGS_QUERY,
  RATE_LIMIT_ONLY_QUERY,
  ZONES_QUERY,
} from "../server/wcl/queries";
import { loadDevVars } from "./env";
import { saveFixture } from "./fixtures";

interface Row {
  step: string;
  points: number | string;
  note: string;
}

function argValue(args: string[], name: string): number | undefined {
  const i = args.indexOf(name);
  const v = i >= 0 ? Number(args[i + 1]) : NaN;
  return Number.isFinite(v) ? v : undefined;
}

async function spent(client: WclClient): Promise<number> {
  const { rateLimit } = await client.query(RATE_LIMIT_ONLY_QUERY);
  if (!rateLimit) throw new Error("Sin rateLimitData");
  return rateLimit.pointsSpentThisHour;
}

const round = (n: number) => Math.round(n * 100) / 100;

export async function measureCost(args: string[]): Promise<void> {
  const save = !args.includes("--no-save");
  const client = clientFromEnv(loadDevVars());
  const rows: Row[] = [];

  // Coste de la sonda: dos sondas seguidas
  const p0 = await spent(client);
  const p1 = await spent(client);
  const probe = p1 - p0;
  rows.push({ step: "sonda (solo rateLimitData)", points: round(probe), note: "se descuenta de cada medida" });

  async function measure<T>(step: string, query: string, vars: Record<string, unknown>, fixture?: string): Promise<T> {
    const before = await spent(client);
    const { data } = await client.query<T>(query, vars);
    const after = await spent(client);
    const cost = after - before - probe;
    rows.push({ step, points: cost < 0 ? "?" : round(cost), note: cost < 0 ? "reinicio horario a mitad" : "" });
    if (save && fixture) saveFixture(fixture, data);
    return data;
  }

  // a) Zonas y metadatos
  type ZonesData = {
    worldData: {
      expansions: Array<{
        id: number;
        name: string;
        zones: Array<{
          id: number;
          name: string;
          frozen: boolean;
          difficulties: Array<{ id: number; name: string }> | null;
          encounters: Array<{ id: number; name: string }> | null;
        }>;
      }>;
    };
  };
  const zones = await measure<ZonesData>("zonas (worldData.expansions)", ZONES_QUERY, {}, "zones");
  type ClassesData = {
    gameData: { classes: Array<{ id: number; name: string; slug: string; specs: Array<{ id: number; name: string; slug: string }> }> };
  };
  const classes = await measure<ClassesData>("clases/specs (gameData.classes)", CLASSES_QUERY, {}, "classes");
  type EnumData = { __type: { enumValues: Array<{ name: string }> } | null };
  const metricEnum = await measure<EnumData>("introspección FightRankingMetricType", FIGHT_METRIC_ENUM_QUERY, {}, "fight-ranking-metric-enum");
  const metrics = metricEnum.__type?.enumValues.map((v) => v.name) ?? [];
  const speed = metrics.find((m) => m.toLowerCase() === "speed");
  if (!speed) throw new Error(`No hay métrica "speed" en el enum: ${metrics.join(", ")}`);

  // Elegir boss: argumentos o la raid más reciente con Mythic
  let encounterId = argValue(args, "--encounter");
  let difficulty = argValue(args, "--difficulty");
  let encounterLabel = String(encounterId ?? "");
  if (encounterId === undefined || difficulty === undefined) {
    const raids = zones.worldData.expansions
      .flatMap((e) => e.zones)
      .filter(
        (z) =>
          !z.frozen &&
          !/\b(PTR|Beta)\b/i.test(z.name) &&
          (z.encounters?.length ?? 0) > 1 &&
          z.difficulties?.some((d) => d.name === "Mythic"),
      )
      .sort((a, b) => b.id - a.id);
    const raid = raids[0];
    if (!raid) throw new Error("No se encontró ninguna raid");
    const enc = raid.encounters![0]!;
    encounterId ??= enc.id;
    difficulty ??= raid.difficulties!.find((d) => d.name === "Mythic")!.id;
    encounterLabel = `${raid.name} › ${enc.name}`;
  }
  console.log(`Boss de prueba: ${encounterLabel} (encounter ${encounterId}, difficulty ${difficulty}, metric ${speed})`);

  // b) Rankings: sin filtro y con un filtro de composición construido desde gameData
  type RankingsData = { worldData: { encounter: { name: string; fightRankings: unknown } | null } };
  const rk = await measure<RankingsData>(
    "ranking página 1 sin filtro",
    RANKINGS_QUERY,
    { enc: encounterId, diff: difficulty, metric: speed, page: 1 },
    "rankings-speed-nofilter",
  );
  const paladin = classes.gameData.classes.find((c) => c.slug === "Paladin");
  const holy = paladin?.specs.find((s) => s.slug === "Holy");
  if (paladin && holy) {
    const filter = `${paladin.id}.${holy.id}.-1`;
    await measure(
      `ranking página 1 con filtro ${filter}`,
      RANKINGS_QUERY,
      { enc: encounterId, diff: difficulty, metric: speed, page: 1, filter },
      "rankings-speed-holypaladin",
    );
  }

  const fr = rk.worldData.encounter?.fightRankings as { error?: string } | undefined;
  const first = extractFirstKill(fr);
  if (!first) {
    rows.push({ step: "detalle/casts/boss", points: "-", note: fr?.error ? `WCL: ${fr.error}` : "ranking vacío" });
    return printRows(rows, client);
  }
  console.log(`Kill de prueba: report ${first.code} fight ${first.fightID}`);

  // c) Detalle del combate
  type FightData = {
    reportData: { report: { fights: Array<{ startTime: number; endTime: number }> } | null };
  };
  const fight = await measure<FightData>(
    "detalle del combate (fights+phases+playerDetails+actors)",
    FIGHT_QUERY,
    { code: first.code, fid: first.fightID },
    "fight",
  );
  const f = fight.reportData.report?.fights[0];
  if (!f) throw new Error("El report no devolvió el combate");

  // d) Casts de CDs (catálogo borrador)
  const catalog = parseYaml(readFileSync(resolve(process.cwd(), "config/cds.yaml"), "utf8")) as Record<string, Array<{ id: number }>>;
  const ids = Object.values(catalog).flat().map((s) => s.id);
  const castFilter = `ability.id IN (${ids.join(", ")})`;
  await measure(
    `casts de CDs (${ids.length} hechizos)`,
    CASTS_QUERY,
    { code: first.code, fid: first.fightID, start: f.startTime, end: f.endTime, filter: castFilter },
    "casts-cds",
  );

  // f) Eventos del boss, sin filtro (peor caso hasta tener el catálogo del boss)
  await measure(
    "casts enemigos sin filtro + masterData.abilities",
    BOSS_CASTS_QUERY,
    { code: first.code, fid: first.fightID, start: f.startTime, end: f.endTime },
    "boss-casts",
  );
  await measure("tabla DamageTaken", DAMAGE_TAKEN_TABLE_QUERY, { code: first.code, fid: first.fightID }, "damage-taken");

  printRows(rows, client);
}

/** Extrae report code + fightID de la primera entrada de fightRankings (JSON sin tipar). */
export function extractFirstKill(fr: unknown): { code: string; fightID: number } | null {
  const list = (fr as { rankings?: unknown[] } | null)?.rankings;
  const r = list?.[0] as { report?: { code?: unknown; fightID?: unknown } } | undefined;
  if (typeof r?.report?.code === "string" && typeof r.report.fightID === "number") {
    return { code: r.report.code, fightID: r.report.fightID };
  }
  return null;
}

function printRows(rows: Row[], client: WclClient): void {
  console.log("");
  console.table(rows.map((r) => ({ consulta: r.step, puntos: r.points, nota: r.note })));
  const s = client.budget.snapshot();
  if (s) console.log(`Puntos gastados esta hora: ${round(s.pointsSpentThisHour)}/${s.limitPerHour} · reinicio en ${s.pointsResetIn}s`);
}
