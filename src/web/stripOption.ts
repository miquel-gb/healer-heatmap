/**
 * Strip plot (SPEC §8): one row per kill with a dot on each cast of the chosen
 * CD, a red tick on each use of the chosen boss ability and the kill's own
 * phases behind, on the same time axis (and zoom) as the timeline.
 */
import type { StripRow } from "../shared/analysis";
import type { BossResponse } from "../shared/schema";
import type { TimeAxis } from "../shared/timeAxis";
import { fmtTime, killUrl, ordinal, type PhaseBand } from "../shared/timeline";
import { C, clip, darkCategoryAxis, darkTooltip, esc, LABEL_WIDTH, phaseFill, timeDataZoom, timeXAxis, type RenderApi, type RenderParams } from "./chartOption";

const ROW_H = 16;
const TOP = 8;
const BOTTOM = 56;

export interface StripInput {
  r: BossResponse;
  axis: TimeAxis;
  rows: StripRow[];
  phases: PhaseBand[];
  spellName: string;
  abilityName: string | null;
}

export const stripHeight = (rows: number) => TOP + Math.max(1, rows) * ROW_H + BOTTOM;

export const killLabel = (k: BossResponse["kills"][number]) => `#${k.rank} ${k.guild ?? "?"}`;

export function buildStripOption(x: StripInput): Record<string, unknown> {
  const { r, axis, rows, phases } = x;
  const phaseIdx = new Map(phases.map((p, i) => [p.id, i]));
  const intermission = new Map(r.phases.map((p) => [p.id, p.intermission]));
  const phaseData = rows.flatMap((row, ri) => row.phases.map((p) => [p.from, ri, p.to, phaseIdx.get(p.id) ?? 0, intermission.get(p.id) ? 1 : 0]));
  const bossData = rows.flatMap((row, ri) => row.boss.map((b, i) => [b.x, ri, b.t, i + 1]));
  const castData = rows.flatMap((row, ri) => row.casts.map((c) => [c.x, ri, c.t, c.slot]));

  return {
    animation: false,
    grid: { left: LABEL_WIDTH, right: 24, top: TOP, height: Math.max(1, rows.length) * ROW_H },
    xAxis: timeXAxis(axis, 0, true),
    yAxis: {
      type: "category",
      data: rows.map((row) => killLabel(r.kills[row.kill]!)),
      inverse: true,
      axisTick: { show: false },
      triggerEvent: true,
      ...darkCategoryAxis,
      axisLabel: { width: LABEL_WIDTH - 12, overflow: "truncate", fontSize: 11, color: C.link },
    },
    dataZoom: timeDataZoom(axis, [0]),
    tooltip: {
      trigger: "item",
      enterable: true,
      confine: true,
      ...darkTooltip,
      extraCssText: "max-width: 340px; white-space: normal;",
      // axis-triggered calls (shared cursor between connected charts) carry an array: no tooltip
      formatter: (p: { seriesIndex: number; value?: number[] } | unknown[]) =>
        Array.isArray(p) || !Array.isArray(p.value) ? "" : tooltip(x, p.seriesIndex, p.value),
    },
    series: [
      {
        type: "custom",
        name: "phases",
        silent: true,
        data: phaseData,
        encode: { x: [0, 2], y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [x0, yc] = api.coord([api.value(0), api.value(1)]);
          const [x1] = api.coord([api.value(2), api.value(1)]);
          const h = api.size([0, 1])[1];
          const rect = clip(x0, yc - h / 2, x1 - x0, h, params.coordSys);
          return rect ? { type: "rect", shape: rect, style: { fill: phaseFill(api.value(4) === 1, api.value(3)), opacity: 0.35 } } : null;
        },
      },
      {
        type: "custom",
        name: "boss",
        data: bossData,
        encode: { x: 0, y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [xm, yc] = api.coord([api.value(0), api.value(1)]);
          const cs = params.coordSys;
          if (xm < cs.x || xm > cs.x + cs.width) return null;
          const h = api.size([0, 1])[1] * 0.8;
          return { type: "rect", shape: { x: xm - 1.5, y: yc - h / 2, width: 3, height: h }, style: { fill: C.boss, opacity: 0.8 } };
        },
      },
      {
        type: "custom",
        name: "casts",
        data: castData,
        encode: { x: 0, y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [xm, yc] = api.coord([api.value(0), api.value(1)]);
          const cs = params.coordSys;
          if (xm < cs.x || xm > cs.x + cs.width) return null;
          return { type: "circle", shape: { cx: xm, cy: yc, r: 4.5 }, style: { fill: C.cast, stroke: C.bg, lineWidth: 1 } };
        },
      },
    ],
  };
}

function tooltip(x: StripInput, series: number, v: number[]): string {
  const row = x.rows[v[1]!]!;
  const k = x.r.kills[row.kill]!;
  const where = x.axis.mode === "absolute" ? "" : ` (${esc(x.axis.fmtLong(v[0]!))})`;
  const link = `<a href="${killUrl(k.code, k.fid)}" target="_blank" rel="noopener" style="color:${C.link}">${esc(killLabel(k))} on WCL</a>`;
  if (series === 1) return `<b>${ordinal(v[3]!)} ${esc(x.abilityName ?? "")}</b> at ${fmtTime(v[2]!)}${where}<br/>${link}`;
  const name = k.names[v[3]!] ?? "?";
  return `<b>${esc(x.spellName)}</b> by ${esc(name)} at ${fmtTime(v[2]!)}${where}<br/>${link}`;
}
