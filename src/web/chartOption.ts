/**
 * ECharts option for the boss view (SPEC §8): three stacked grids sharing the
 * time axis and the zoom — phase bands, boss abilities (n-th use at its median
 * with a p25–p75 bar) and the CD heatmap (one row per CD, grouped by spec).
 */
import type { BossResponse } from "../shared/schema";
import {
  fmtTime,
  killUrl,
  ordinal,
  usesNear,
  type AbilityTrack,
  type Heatmap,
  type PhaseBand,
} from "../shared/timeline";

export const LABEL_WIDTH = 230;
const PHASE_H = 26;
const ROW_H = 20;
const ABILITY_H = 20;
const GAP = 14;
const TOP = 34;
const BOTTOM = 56;

/** Sequential single-hue scale (light → dark blue), readable with colour-vision deficiencies. */
export const HEAT_COLORS = ["#e3eef9", "#9ecae1", "#4292c6", "#08519c", "#08306b"];

export interface ChartInput {
  r: BossResponse;
  heatmap: Heatmap;
  phases: PhaseBand[];
  tracks: AbilityTrack[];
}

export interface ChartLayout {
  height: number;
  grids: Array<{ top: number; height: number }>;
}

export function chartLayout(x: ChartInput): ChartLayout {
  const abilities = Math.max(1, x.tracks.length);
  const rows = Math.max(1, x.heatmap.rows.length);
  const g0 = { top: TOP, height: PHASE_H };
  const g1 = { top: g0.top + g0.height + GAP, height: abilities * ABILITY_H };
  const g2 = { top: g1.top + g1.height + GAP, height: rows * ROW_H };
  return { height: g2.top + g2.height + BOTTOM, grids: [g0, g1, g2] };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

type RenderApi = {
  value: (dim: number) => number;
  coord: (p: [number, number]) => [number, number];
  size: (p: [number, number]) => [number, number];
  visual: (k: string) => string;
};
type RenderParams = { coordSys: { x: number; y: number; width: number; height: number } };

/** Clips a rectangle to the grid (custom series are not clipped while zooming). */
function clip(x: number, y: number, w: number, h: number, cs: RenderParams["coordSys"]) {
  const x0 = Math.max(x, cs.x);
  const x1 = Math.min(x + w, cs.x + cs.width);
  return x1 > x0 ? { x: x0, y, width: x1 - x0, height: h } : null;
}

export function buildChartOption(x: ChartInput): Record<string, unknown> {
  const { r, heatmap, phases, tracks } = x;
  const layout = chartLayout(x);
  const maxS = (heatmap.bins * heatmap.binMs) / 1000;
  const rowLabels = heatmap.rows.map((row) => `${row.spec.replace("-", " ")} · ${row.name}`);
  const grids = layout.grids.map((g) => ({ left: LABEL_WIDTH, right: 24, top: g.top, height: g.height }));
  const xAxis = [0, 1, 2].map((i) => ({
    type: "value",
    gridIndex: i,
    min: 0,
    max: maxS,
    axisLabel: { show: i === 2, formatter: (v: number) => fmtTime(v * 1000) },
    axisTick: { show: i === 2 },
    splitLine: { show: i === 2, lineStyle: { color: "#eef1f5" } },
    axisPointer: { show: true, type: "line", label: { show: i === 2, formatter: (p: { value: number }) => fmtTime(p.value * 1000) } },
  }));
  const yAxis = [
    { type: "category", gridIndex: 0, data: ["Phases"], axisTick: { show: false } },
    { type: "category", gridIndex: 1, data: tracks.length ? tracks.map((t) => t.name) : ["(no boss abilities)"], inverse: true, axisTick: { show: false } },
    { type: "category", gridIndex: 2, data: rowLabels, inverse: true, axisTick: { show: false }, axisLabel: { width: LABEL_WIDTH - 12, overflow: "truncate" } },
  ];

  const phaseData = phases.map((p, i) => [p.median / 1000, i, p.end / 1000, p.p25 / 1000, p.p75 / 1000]);
  const bossData = tracks.flatMap((t, row) => t.uses.map((u) => [u.median / 1000, row, u.p25 / 1000, u.p75 / 1000, u.nth, u.n]));
  const heatData = heatmap.rows.flatMap((row, ri) =>
    row.cells.map((c) => [(c.bin * heatmap.binMs) / 1000, ri, Math.round(c.pct * 100), ((c.bin + 1) * heatmap.binMs) / 1000, c.bin]),
  );

  return {
    animation: false,
    grid: grids,
    xAxis,
    yAxis,
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    dataZoom: [
      { type: "inside", xAxisIndex: [0, 1, 2], filterMode: "none" },
      { type: "slider", xAxisIndex: [0, 1, 2], filterMode: "none", bottom: 8, height: 18, labelFormatter: (v: number) => fmtTime(v * 1000) },
    ],
    visualMap: {
      type: "continuous",
      seriesIndex: 2,
      dimension: 2,
      min: 0,
      max: 100,
      inRange: { color: HEAT_COLORS },
      orient: "horizontal",
      right: 24,
      top: 0,
      itemHeight: 140,
      itemWidth: 10,
      text: ["100% of kills", "0%"],
      calculable: false,
    },
    tooltip: {
      trigger: "item",
      enterable: true,
      confine: true,
      extraCssText: "max-width: 380px; white-space: normal;",
      formatter: (p: { seriesIndex: number; value: number[] }) => tooltip(x, p.seriesIndex, p.value),
    },
    series: [
      {
        type: "custom",
        name: "phases",
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: phaseData,
        encode: { x: [0, 2], y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const i = api.value(1);
          const band = phases[i]!;
          const [x0, yc] = api.coord([api.value(0), 0]);
          const [x1] = api.coord([api.value(2), 0]);
          const h = api.size([0, 1])[1] * 0.8;
          const rect = clip(x0, yc - h / 2, x1 - x0, h, params.coordSys);
          if (!rect) return null;
          const [q0] = api.coord([api.value(3), 0]);
          const [q1] = api.coord([api.value(4), 0]);
          const iqr = clip(q0, yc - h / 2, Math.max(2, q1 - q0), h, params.coordSys);
          return {
            type: "group",
            children: [
              {
                type: "rect",
                shape: rect,
                style: { fill: band.intermission ? "#fdebd0" : i % 2 ? "#e8f0e3" : "#dbe9d2", stroke: "#fff" },
              },
              ...(iqr && i > 0 ? [{ type: "rect", shape: iqr, style: { fill: "rgba(0,0,0,0.18)" } }] : []),
              {
                type: "text",
                style: { text: band.name, x: rect.x + 6, y: yc, verticalAlign: "middle", fill: "#333", fontSize: 11, width: Math.max(0, rect.width - 10), overflow: "truncate" },
              },
            ],
          };
        },
      },
      {
        type: "custom",
        name: "boss",
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: bossData,
        encode: { x: [0, 2, 3], y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [xm, yc] = api.coord([api.value(0), api.value(1)]);
          const [x25] = api.coord([api.value(2), api.value(1)]);
          const [x75] = api.coord([api.value(3), api.value(1)]);
          const cs = params.coordSys;
          if (xm < cs.x || xm > cs.x + cs.width) return null;
          return {
            type: "group",
            children: [
              { type: "line", shape: { x1: Math.max(cs.x, x25), y1: yc, x2: Math.min(cs.x + cs.width, x75), y2: yc }, style: { stroke: "#c0392b", lineWidth: 3, opacity: 0.35 } },
              { type: "circle", shape: { cx: xm, cy: yc, r: 7 }, style: { fill: "#c0392b" } },
              { type: "text", style: { text: String(api.value(4)), x: xm, y: yc, align: "center", verticalAlign: "middle", fill: "#fff", fontSize: 9, fontWeight: "bold" } },
            ],
          };
        },
      },
      {
        type: "custom",
        name: "heatmap",
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: heatData,
        encode: { x: [0, 3], y: 1, tooltip: 2 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [x0, yc] = api.coord([api.value(0), api.value(1)]);
          const [x1] = api.coord([api.value(3), api.value(1)]);
          const h = api.size([0, 1])[1];
          const rect = clip(x0, yc - h / 2 + 1, x1 - x0 - 1, h - 2, params.coordSys);
          return rect ? { type: "rect", shape: rect, style: { fill: api.visual("color") } } : null;
        },
      },
    ],
  };
}

function tooltip(x: ChartInput, series: number, v: number[]): string {
  const { r, heatmap, phases, tracks } = x;
  if (series === 0) {
    const p = phases[v[1]!]!;
    const iqr = p.n > 1 ? ` (p25–p75 ${fmtTime(p.p25)}–${fmtTime(p.p75)})` : "";
    return `<b>${esc(p.name)}</b><br/>Starts ≈ ${fmtTime(p.median)}${iqr}<br/>${p.n} kills`;
  }
  if (series === 1) {
    const t = tracks[v[1]!]!;
    const u = t.uses.find((x) => x.nth === v[4])!;
    return `<b>${ordinal(u.nth)} ${esc(t.name)}</b> ≈ ${fmtTime(u.median)}<br/>p25–p75 ${fmtTime(u.p25)}–${fmtTime(u.p75)} · ${u.n} kills`;
  }
  const row = heatmap.rows[v[1]!]!;
  const bin = v[4]!;
  const cell = row.cells.find((c) => c.bin === bin)!;
  const from = bin * heatmap.binMs;
  const to = from + heatmap.binMs;
  const kills = cell.kills
    .map((k) => r.kills[k]!)
    .sort((a, b) => a.rank - b.rank)
    .map((k) => `<a href="${killUrl(k.code, k.fid)}" target="_blank" rel="noopener">#${k.rank} ${esc(k.guild ?? "?")}</a>`)
    .join(", ");
  const near = usesNear(tracks, from, to)
    .map((u) => `${ordinal(u.nth)} ${esc(u.name)} ≈ ${fmtTime(u.median)}`)
    .join("<br/>");
  return (
    `<b>${esc(row.name)}</b> <span style="color:#666">${esc(row.spec)}</span><br/>` +
    `${fmtTime(from)}–${fmtTime(to)}: <b>${Math.round(cell.pct * 100)}%</b> of kills (${cell.kills.length}/${row.n})<br/>` +
    `<div style="margin-top:4px">${kills}</div>` +
    (near ? `<div style="margin-top:6px;color:#c0392b">Boss (±5 s):<br/>${near}</div>` : "")
  );
}
