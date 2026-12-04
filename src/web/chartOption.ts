/**
 * ECharts option for the boss view (SPEC §8): three stacked grids sharing the
 * time axis and the zoom — phase bands, boss abilities (n-th use at its median
 * with a p25–p75 bar), the raid damage-taken curve (optional) and the CD
 * heatmap (one row per CD, grouped by spec). The damage grid is the 4th grid
 * (index 3) but sits between the boss abilities and the heatmap.
 */
import { damagePeaks, fmtDps, type DamageBin } from "../shared/damage";
import type { BossResponse } from "../shared/schema";
import { abilityIconUrl, classIconUrl } from "./iconUrls";
import { abilityColor, alpha, heatColor, specColor } from "./specColors";
import {
  fmtTime,
  killUrl,
  ordinal,
  usesNear,
  type AbilityTrack,
  type Heatmap,
  type PhaseBand,
} from "../shared/timeline";

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export const LABEL_WIDTH = 230;
/** Left strip of the heatmap labels used by the class indicator. */
const CLASS_W = 30;
const CLASS_ICON = 16;
/** Spell icon size in the heatmap labels. */
const ICON = 18;
const PHASE_H = 26;
const ROW_H = 20;
const ABILITY_H = 26;
const DAMAGE_H = 64;
const GAP = 14;
const TOP = 54;
const BOTTOM = 56;


/** Dark palette shared by the charts (matches the Mantine dark theme). */
export const C = {
  text: "#c9cdd3",
  muted: "#8b919a",
  grid: "#2c2f36",
  axis: "#3a3e46",
  boss: "#ff6b6b",
  damage: "#ffa94d",
  cast: "#74c0fc",
  link: "#74c0fc",
  phaseA: "#1f3b2b",
  phaseB: "#25472f",
  intermission: "#4a3519",
  phaseText: "#e3e6ea",
  bg: "#1a1b1e",
};

/** Common dark tooltip / axis styling. */
export const darkTooltip = {
  backgroundColor: "#25262b",
  borderColor: "#3a3e46",
  textStyle: { color: "#e9ecef", fontSize: 12 },
};

export const darkCategoryAxis = {
  axisLine: { lineStyle: { color: C.axis } },
  axisLabel: { color: C.text },
};

export interface ChartInput {
  r: BossResponse;
  heatmap: Heatmap;
  phases: PhaseBand[];
  tracks: AbilityTrack[];
  /** Raid damage taken per bin; absent or empty = no damage grid. */
  damage?: DamageBin[];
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
  if (!x.damage?.length) {
    const g2 = { top: g1.top + g1.height + GAP, height: rows * ROW_H };
    return { height: g2.top + g2.height + BOTTOM, grids: [g0, g1, g2] };
  }
  const g3 = { top: g1.top + g1.height + GAP, height: DAMAGE_H };
  const g2 = { top: g3.top + g3.height + GAP, height: rows * ROW_H };
  return { height: g2.top + g2.height + BOTTOM, grids: [g0, g1, g2, g3] };
}

export type RenderApi = {
  value: (dim: number) => number;
  coord: (p: [number, number]) => [number, number];
  size: (p: [number, number]) => [number, number];
  visual: (k: string) => string;
};
export type RenderParams = { coordSys: { x: number; y: number; width: number; height: number } };

/** Clips a rectangle to the grid (custom series are not clipped while zooming). */
export function clip(x: number, y: number, w: number, h: number, cs: RenderParams["coordSys"]) {
  const x0 = Math.max(x, cs.x);
  const x1 = Math.min(x + w, cs.x + cs.width);
  return x1 > x0 ? { x: x0, y, width: x1 - x0, height: h } : null;
}

/** Shared by the timeline and the strip plot so their zooms stay connected. */
/** labels: true = labels under the grid, "top" = labels above it (no grid lines), false = none. */
export function timeXAxis(axis: Heatmap["axis"], gridIndex: number, labels: boolean | "top") {
  const custom = axis.ticks ? { customValues: axis.ticks } : {};
  const top = labels === "top";
  return {
    type: "value",
    gridIndex,
    ...(top ? { position: "top" } : {}),
    min: 0,
    max: axis.max,
    axisLabel: { show: labels, formatter: (v: number) => axis.fmt(v), hideOverlap: true, color: C.muted, ...custom },
    axisTick: { show: labels, lineStyle: { color: C.axis }, ...custom },
    axisLine: { lineStyle: { color: C.axis } },
    splitLine: { show: labels === true, lineStyle: { color: C.grid } },
    axisPointer: { show: true, type: "line", lineStyle: { color: "#6b7280" }, label: { show: !!labels, backgroundColor: "#3a3e46", color: "#e9ecef", formatter: (p: { value: number }) => axis.fmtLong(p.value) } },
  };
}

export function timeDataZoom(axis: Heatmap["axis"], xAxisIndex: number[]) {
  return [
    { id: "zoomInside", type: "inside", xAxisIndex, filterMode: "none" },
    {
      id: "zoomSlider",
      type: "slider",
      xAxisIndex,
      filterMode: "none",
      bottom: 8,
      height: 18,
      labelFormatter: (v: number) => axis.fmtLong(v),
      borderColor: C.axis,
      backgroundColor: "rgba(255,255,255,0.03)",
      fillerColor: "rgba(116,192,252,0.15)",
      dataBackground: { lineStyle: { color: C.axis }, areaStyle: { color: "rgba(255,255,255,0.05)" } },
      handleStyle: { color: "#5c6370", borderColor: "#8b919a" },
      moveHandleStyle: { color: "#5c6370" },
      textStyle: { color: C.muted },
    },
  ];
}

/** Phase band fill (by position in the phase order). */
export function phaseFill(intermission: boolean, i: number): string {
  return intermission ? C.intermission : i % 2 ? C.phaseB : C.phaseA;
}

export function buildChartOption(x: ChartInput): Record<string, unknown> {
  const { r, heatmap, phases, tracks } = x;
  const axis = heatmap.axis;
  const layout = chartLayout(x);
  const rowLabels = heatmap.rows.map(rowLabel);
  const groups = specGroups(heatmap);
  // Heatmap rows show the spell icon (name on hover); boss tracks an icon + the name
  const spellRich: Record<string, object> = { n: { color: C.text, padding: [0, 6, 0, 0] } };
  heatmap.rows.forEach((row, i) => {
    const url = abilityIconUrl(r.spells[row.spellIdx]?.icon);
    if (url) spellRich[`s${i}`] = { backgroundColor: { image: url }, width: ICON, height: ICON, borderRadius: 3 };
  });
  const bossRich: Record<string, object> = {};
  tracks.forEach((t, i) => {
    bossRich[`t${i}`] = { color: abilityColor(i), padding: [0, 0, 0, 6] };
    const url = abilityIconUrl(r.bossAbilities[t.abilityIdx]?.icon);
    if (url) bossRich[`b${i}`] = { backgroundColor: { image: url }, width: 16, height: 16, borderRadius: 3 };
  });
  const grids = layout.grids.map((g) => ({ left: LABEL_WIDTH, right: 24, top: g.top, height: g.height }));
  const damage = x.damage ?? [];
  const hasDamage = layout.grids.length > 3;
  const gridIdx = layout.grids.map((_, i) => i);
  // Time labels under the heatmap and above the phases, so a tall heatmap always shows one
  const xAxis = gridIdx.map((i) => timeXAxis(axis, i, i === 2 ? true : i === 0 ? "top" : false));
  const dmgMax = Math.max(1, ...damage.map((d) => d.p75));
  const yAxis = [
    { type: "category", gridIndex: 0, data: ["Phases"], axisTick: { show: false }, ...darkCategoryAxis },
    {
      type: "category",
      gridIndex: 1,
      data: tracks.length ? tracks.map((t) => t.name) : ["(no boss abilities)"],
      inverse: true,
      axisTick: { show: false },
      triggerEvent: true,
      ...darkCategoryAxis,
      axisLabel: {
        color: C.boss,
        width: LABEL_WIDTH - 12,
        overflow: "truncate",
        rich: bossRich,
        formatter: (v: string, i: number) => {
          const name = richSafe(shorten(v, 24));
          return bossRich[`b${i}`] ? `{b${i}|}{t${i}|${name}}` : `{t${i}|${name}}`;
        },
      },
    },
    {
      type: "category",
      gridIndex: 2,
      data: rowLabels,
      inverse: true,
      axisTick: { show: false },
      triggerEvent: true,
      ...darkCategoryAxis,
      axisLabel: {
        color: C.text,
        rich: spellRich,
        // Name, then the icon next to the axis (full name and spec on hover)
        formatter: (v: string, i: number) => {
          const name = richSafe(shorten(heatmap.rows[i]?.name ?? v, 24));
          return spellRich[`s${i}`] ? `{n|${name}}{s${i}|}` : `{n|${name}}`;
        },
      },
    },
    ...(hasDamage
      ? [
          {
            type: "value",
            gridIndex: 3,
            min: 0,
            max: dmgMax,
            splitNumber: 2,
            name: "Raid damage taken",
            nameLocation: "middle",
            nameRotate: 0,
            nameGap: 62,
            nameTextStyle: { color: C.damage, align: "right", width: LABEL_WIDTH - 80, overflow: "break" },
            axisLine: { show: false },
            axisTick: { show: false },
            axisLabel: { color: C.muted, fontSize: 10, formatter: (v: number) => (v ? fmtDps(v) : "") },
            splitLine: { lineStyle: { color: C.grid } },
          },
        ]
      : []),
  ];

  const phaseData = phases.map((p, i) => [p.median, i, p.end, p.p25, p.p75]);
  const bossData = tracks.flatMap((t, row) => t.uses.map((u, ui) => [u.median, row, u.p25, u.p75, u.nth, ui]));
  const heatData = heatmap.rows.flatMap((row, ri) =>
    row.cells.map((c) => [axis.bins[c.bin]!.from, ri, Math.round(c.pct * 100), axis.bins[c.bin]!.to, c.bin]),
  );

  return {
    animation: false,
    grid: grids,
    xAxis,
    yAxis,
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    dataZoom: timeDataZoom(axis, gridIdx),
    tooltip: {
      trigger: "item",
      enterable: true,
      confine: true,
      ...darkTooltip,
      extraCssText: "max-width: 380px; white-space: normal;",
      // axis-triggered calls (shared cursor between connected charts) carry an array: no tooltip
      formatter: (p: { seriesIndex: number; seriesName?: string; value?: number[] } | unknown[]) =>
        Array.isArray(p) || !Array.isArray(p.value)
          ? ""
          : p.seriesName === "damage"
            ? damageTooltip(x, p.value)
            : tooltip(x, p.seriesIndex, p.value),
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
                style: { fill: phaseFill(band.intermission, i), stroke: C.bg },
              },
              ...(iqr && i > 0 && q1 > q0 ? [{ type: "rect", shape: iqr, style: { fill: "rgba(255,255,255,0.12)" } }] : []),
              {
                type: "text",
                style: { text: band.name, x: rect.x + 6, y: yc, verticalAlign: "middle", fill: C.phaseText, fontSize: 11, width: Math.max(0, rect.width - 10), overflow: "truncate" },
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
        // Each use: a capsule over its p25–p75 spread and the ability's icon at the median (n-th use on a badge)
        renderItem: (params: RenderParams, api: RenderApi) => {
          const row = api.value(1);
          const [xm, yc] = api.coord([api.value(0), row]);
          const [x25] = api.coord([api.value(2), row]);
          const [x75] = api.coord([api.value(3), row]);
          const cs = params.coordSys;
          const color = abilityColor(row);
          const w = Math.max(12, x75 - x25);
          const capsule = clip(Math.min(x25, xm - 6), yc - 5, w, 10, cs);
          const inside = xm >= cs.x && xm <= cs.x + cs.width;
          const url = abilityIconUrl(r.bossAbilities[tracks[row]?.abilityIdx ?? -1]?.icon);
          const nth = String(api.value(4));
          const S = 18;
          return {
            type: "group",
            children: [
              ...(capsule ? [{ type: "rect", shape: { ...capsule, r: 5 }, style: { fill: alpha(color, 0.2), stroke: alpha(color, 0.5), lineWidth: 1 } }] : []),
              ...(!inside
                ? []
                : url
                  ? [
                      { type: "image", style: { image: url, x: xm - S / 2, y: yc - S / 2, width: S, height: S } },
                      { type: "rect", shape: { x: xm - S / 2, y: yc - S / 2, width: S, height: S, r: 3 }, style: { fill: "none", stroke: color, lineWidth: 1.5 } },
                      {
                        type: "text",
                        z2: 10,
                        style: {
                          text: nth,
                          x: xm + S / 2 + 1,
                          y: yc - S / 2 - 2,
                          align: "center",
                          verticalAlign: "middle",
                          fill: "#1a1b1e",
                          fontSize: 8,
                          fontWeight: "bold",
                          backgroundColor: color,
                          padding: [1, 3],
                          borderRadius: 6,
                        },
                      },
                    ]
                  : [
                      { type: "circle", shape: { cx: xm, cy: yc, r: 8 }, style: { fill: color, stroke: C.bg, lineWidth: 1.5 } },
                      { type: "text", style: { text: nth, x: xm, y: yc, align: "center", verticalAlign: "middle", fill: "#1a1b1e", fontSize: 9, fontWeight: "bold" } },
                    ]),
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
          const spec = heatmap.rows[api.value(1)]?.spec ?? "";
          return rect ? { type: "rect", shape: { ...rect, r: 1.5 }, style: { fill: heatColor(spec, api.value(2) / 100) } } : null;
        },
      },
      {
        // Spec indicator at the far left (bar + spec icon) and a faint band behind every other spec
        type: "custom",
        name: "specs",
        silent: true,
        z: 0,
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: groups.map((g, i) => [0, g.from, g.to, i]),
        encode: { y: [1, 2] },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const g = groups[api.value(3)]!;
          const cs = params.coordSys;
          const h = api.size([0, 1])[1];
          const y0 = api.coord([0, api.value(1)])[1] - h / 2;
          const y1 = api.coord([0, api.value(2)])[1] + h / 2;
          const left = cs.x - LABEL_WIDTH + 2;
          return {
            type: "group",
            children: [
              ...(api.value(3) % 2
                ? []
                : [{ type: "rect", shape: { x: left, y: y0, width: cs.x + cs.width - left, height: y1 - y0 }, style: { fill: "rgba(255,255,255,0.035)" } }]),
              { type: "rect", shape: { x: left + 2, y: y0 + 2, width: 3, height: y1 - y0 - 4, r: 1.5 }, style: { fill: specColor(g.spec) } },
              {
                type: "image",
                style: { image: classIconUrl(g.spec), x: left + 9, y: (y0 + y1) / 2 - CLASS_ICON / 2, width: CLASS_ICON, height: CLASS_ICON },
              },
            ],
          };
        },
      },
      {
        // Hovered heatmap row (patched in with rowHighlightPatch)
        id: "rowHighlight",
        type: "custom",
        silent: true,
        z: 1,
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: [],
        encode: { y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const cs = params.coordSys;
          const h = api.size([0, 1])[1];
          const yc = api.coord([0, api.value(1)])[1];
          const left = cs.x - LABEL_WIDTH + CLASS_W;
          return {
            type: "rect",
            shape: { x: left, y: yc - h / 2, width: cs.x + cs.width - left, height: h, r: 3 },
            style: { fill: "rgba(255,255,255,0.07)", stroke: "rgba(255,255,255,0.35)", lineWidth: 1 },
          };
        },
      },
      {
        // Veil over the heatmap while a kill is hovered, so its marks stand out (patched in with killMarksPatch)
        id: "veil",
        type: "custom",
        silent: true,
        z: 5,
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: [],
        encode: { y: 1 },
        renderItem: (params: RenderParams) => {
          const cs = params.coordSys;
          return { type: "rect", shape: { x: cs.x, y: cs.y, width: cs.width, height: cs.height }, style: { fill: "rgba(26,27,30,0.62)" } };
        },
      },
      {
        // Casts of the kill hovered in the kills table (patched in with killMarksPatch)
        id: "killMarks",
        type: "custom",
        silent: true,
        z: 10,
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: [],
        encode: { x: 0, y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [xm, yc] = api.coord([api.value(0), api.value(1)]);
          const cs = params.coordSys;
          if (xm < cs.x || xm > cs.x + cs.width) return null;
          return { type: "circle", shape: { cx: xm, cy: yc, r: 5 }, style: { fill: "#1a1b1e", stroke: "#ffffff", lineWidth: 2 } };
        },
      },
      {
        // Uses of the hovered boss ability, across the boss, damage and heatmap tracks (guidesPatch)
        id: "guides",
        type: "custom",
        silent: true,
        z: 9,
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: [],
        encode: { x: 0 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [xm] = api.coord([api.value(0), 0]);
          const cs = params.coordSys;
          if (xm < cs.x || xm > cs.x + cs.width) return null;
          const y1 = layout.grids[1]!.top;
          const y2 = layout.grids[2]!.top + layout.grids[2]!.height;
          return {
            type: "line",
            shape: { x1: xm, y1, x2: xm, y2 },
            style: { stroke: abilityColor(api.value(1)), lineWidth: 1.5, lineDash: [4, 3], opacity: 0.9 },
          };
        },
      },
      {
        // Clicked heatmap cell (selectionPatch)
        id: "selCell",
        type: "custom",
        silent: true,
        z: 8,
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: [],
        encode: { x: [0, 2], y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const [x0, yc] = api.coord([api.value(0), api.value(1)]);
          const [x1] = api.coord([api.value(2), api.value(1)]);
          const h = api.size([0, 1])[1];
          const rect = clip(x0 - 1, yc - h / 2, x1 - x0 + 1, h, params.coordSys);
          return rect ? { type: "rect", shape: rect, style: { fill: "none", stroke: "#ffd43b", lineWidth: 2 } } : null;
        },
      },
      {
        // Faint band behind every other boss ability row
        type: "custom",
        name: "bossRows",
        silent: true,
        z: 0,
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: tracks.map((_, i) => [0, i]).filter(([, i]) => i! % 2 === 0),
        encode: { y: 1 },
        renderItem: (params: RenderParams, api: RenderApi) => {
          const cs = params.coordSys;
          const h = api.size([0, 1])[1];
          const yc = api.coord([0, api.value(1)])[1];
          return { type: "rect", shape: { x: cs.x, y: yc - h / 2, width: cs.width, height: h }, style: { fill: "rgba(255,255,255,0.025)" } };
        },
      },
      ...(hasDamage ? [damageAreaSeries(damage), damageSeries(damage)] : []),
    ],
  };
}

type Pt = [number, number];

/** Contiguous runs of bins (phase columns break the line). */
function damageRuns(damage: DamageBin[]): DamageBin[][] {
  const runs: DamageBin[][] = [];
  for (const d of damage) {
    const last = runs.at(-1)?.at(-1);
    if (last && d.bin === last.bin + 1 && Math.abs(d.from - last.to) < 1e-6) runs.at(-1)!.push(d);
    else runs.push([d]);
  }
  return runs;
}

/**
 * Raid damage taken as a smooth line (mean) over a filled area and a faint
 * p25–p75 band; one shape for the whole curve, clipped to the grid.
 */
function damageAreaSeries(damage: DamageBin[]) {
  const runs = damageRuns(damage);
  // Points at bin centres, plus the run's edges so the line covers the whole run
  const pts = (run: DamageBin[], v: (d: DamageBin) => number): Array<[number, number]> => [
    [run[0]!.from, v(run[0]!)],
    ...run.map((d) => [(d.from + d.to) / 2, v(d)] as [number, number]),
    [run.at(-1)!.to, v(run.at(-1)!)],
  ];
  return {
    id: "damageArea",
    type: "custom",
    silent: true,
    clip: true,
    xAxisIndex: 3,
    yAxisIndex: 3,
    data: [[0, 0]],
    encode: { x: 0, y: 1 },
    renderItem: (_params: RenderParams, api: RenderApi) => {
      const px = (p: [number, number]) => api.coord(p) as Pt;
      const children = runs.flatMap((run) => {
        const mean = pts(run, (d) => d.mean).map(px);
        const hi = pts(run, (d) => d.p75).map(px);
        const lo = pts(run, (d) => d.p25).map(px).reverse();
        const base = [px([run.at(-1)!.to, 0]), px([run[0]!.from, 0])];
        return [
          { type: "polygon", shape: { points: [...hi, ...lo], smooth: 0.3 }, style: { fill: "rgba(255,169,77,0.13)" } },
          {
            type: "polygon",
            shape: { points: [...mean, ...base], smooth: 0.3 },
            style: {
              fill: {
                type: "linear",
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: [
                  { offset: 0, color: "rgba(255,169,77,0.42)" },
                  { offset: 1, color: "rgba(255,169,77,0.04)" },
                ],
              },
            },
          },
          { type: "polyline", shape: { points: mean, smooth: 0.3 }, style: { fill: "none", stroke: C.damage, lineWidth: 1.8 } },
        ];
      });
      return { type: "group", children };
    },
  };
}

/**
 * Hover targets of the damage curve (one transparent column per bin, for the
 * tooltip) and the peaks: a faint column and a numbered marker on the line.
 */
function damageSeries(damage: DamageBin[]) {
  const peaks = new Map(damagePeaks(damage).map((d, i) => [d.bin, i + 1]));
  return {
    id: "damage",
    type: "custom",
    name: "damage",
    z: 3,
    xAxisIndex: 3,
    yAxisIndex: 3,
    data: damage.map((d) => [d.from, d.mean, d.to, d.p25, d.p75, d.kills, d.bin]),
    encode: { x: [0, 2], y: [1, 4] },
    renderItem: (params: RenderParams, api: RenderApi) => {
      const cs = params.coordSys;
      const [x0, yMean] = api.coord([api.value(0), api.value(1)]);
      const [x1] = api.coord([api.value(2), 0]);
      const col = clip(x0, cs.y, x1 - x0, cs.height, cs);
      if (!col) return null;
      const peak = peaks.get(api.value(6));
      const xc = (x0 + x1) / 2;
      const inside = xc >= cs.x && xc <= cs.x + cs.width;
      return {
        type: "group",
        children: [
          { type: "rect", shape: col, style: { fill: peak ? "rgba(255,169,77,0.10)" : "rgba(0,0,0,0)" } },
          ...(peak && inside
            ? [
                { type: "circle", shape: { cx: xc, cy: yMean, r: 6.5 }, style: { fill: C.damage, stroke: C.bg, lineWidth: 1.5 } },
                {
                  type: "text",
                  style: { text: String(peak), x: xc, y: yMean, align: "center", verticalAlign: "middle", fill: C.bg, fontSize: 9, fontWeight: "bold" },
                },
              ]
            : []),
        ],
      };
    },
  };
}

function damageTooltip(x: ChartInput, v: number[]): string {
  const axis = x.heatmap.axis;
  const [from, mean, to, p25, p75, kills, bin] = v as [number, number, number, number, number, number, number];
  const peak = damagePeaks(x.damage ?? []).findIndex((d) => d.bin === bin) + 1;
  const near = usesNear(x.tracks, from, to, axis.nearWindow)
    .map((u) => `${ordinal(u.nth)} ${esc(u.name)} ≈ ${axis.fmtLong(u.median)}`)
    .join("<br/>");
  return (
    `<b style="color:${C.damage}">Raid damage taken</b>${peak ? ` · <b>peak ${peak}</b>` : ""}<br/>` +
    `${axis.fmtLong(from)} – ${axis.fmt(to)}: <b>${fmtDps(mean)}/s</b> on average<br/>` +
    `<span style="color:${C.muted}">p25–p75 ${fmtDps(p25)}–${fmtDps(p75)}/s · ${kills} kills</span>` +
    (near ? `<div style="margin-top:6px;color:${C.boss}">Boss (±5 s):<br/>${near}</div>` : "")
  );
}

/** "Invoke Yu'lon, the Jade Serpent" → "Invoke Yu'lon, the Jade…" */
export function shorten(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** ECharts rich text uses {style|text}: drop the characters that would break it. */
const richSafe = (s: string) => s.replace(/[{}|]/g, "");

/** Category value of a heatmap row (also the hover key for its icon). */
export function rowLabel(row: Heatmap["rows"][number]): string {
  return `${row.spec.replace("-", " ")} · ${row.name}`;
}

/** "Druid-Restoration" → "Druid" */
export const classOf = (spec: string): string => spec.split("-")[0] ?? spec;

/** Consecutive heatmap rows of the same spec ("Priest-Holy"): [from, to] row indices. */
export function specGroups(h: Heatmap): Array<{ spec: string; from: number; to: number }> {
  const out: Array<{ spec: string; from: number; to: number }> = [];
  h.rows.forEach((row, i) => {
    const last = out.at(-1);
    if (last && last.spec === row.spec) last.to = i;
    else out.push({ spec: row.spec, from: i, to: i });
  });
  return out;
}

/** Heatmap row under a vertical pixel position (rows are ROW_H tall from the top of the heatmap grid), or null. */
export function heatmapRowAt(layout: ChartLayout, rows: number, y: number): number | null {
  const g = layout.grids[2];
  if (!g || y < g.top || y >= g.top + g.height) return null;
  const row = Math.floor((y - g.top) / ROW_H);
  return row < rows ? row : null;
}

/** Option patch (merge mode) that highlights one heatmap row, or none. */
export function rowHighlightPatch(row: number | null) {
  return { series: [{ id: "rowHighlight", data: row == null ? [] : [[0, row]] }] };
}

/** Option patch (merge mode) marking where one kill cast each CD of the heatmap, or nothing. */
export function killMarksPatch(x: ChartInput, kill: number | null) {
  const rowOf = new Map(x.heatmap.rows.map((row, i) => [row.spellIdx, i]));
  const data =
    kill == null
      ? []
      : x.r.casts.filter(([k, , s]) => k === kill && rowOf.has(s)).map(([k, , s, t]) => [x.heatmap.axis.toX(k, t), rowOf.get(s)!]);
  return {
    series: [
      { id: "veil", data: kill == null ? [] : [[0, 0]] },
      { id: "killMarks", data },
    ],
  };
}

/** Option patch (merge mode): dashed guides at every use of one boss ability track, or none. */
export function guidesPatch(x: ChartInput, track: number | null) {
  const t = track == null ? null : x.tracks[track];
  return { series: [{ id: "guides", data: t ? t.uses.map((u) => [u.median, track]) : [] }] };
}

/** What the user clicked in the heatmap: a CD (label) or a CD in one bin (cell, with the kills that used it there). */
export interface ChartSelection {
  spellIdx: number;
  bin: number | null;
  kills: number[] | null;
}

/** Option patch (merge mode): outline of the selected heatmap cell, or none. */
export function selectionPatch(x: ChartInput, sel: ChartSelection | null) {
  const row = sel ? x.heatmap.rows.findIndex((r) => r.spellIdx === sel.spellIdx) : -1;
  const bin = sel?.bin != null ? x.heatmap.axis.bins[sel.bin] : undefined;
  return { series: [{ id: "selCell", data: row >= 0 && bin ? [[bin.from, row, bin.to]] : [] }] };
}

/** Selection for a click on the chart (heatmap cell or heatmap label), or undefined when the click is elsewhere. */
export function selectionAt(x: ChartInput, p: { componentType: string; seriesName?: string; yAxisIndex?: number; value?: unknown }): ChartSelection | undefined {
  if (p.componentType === "series" && p.seriesName === "heatmap" && Array.isArray(p.value)) {
    const [, ri, , , bin] = p.value as number[];
    const row = x.heatmap.rows[ri!];
    const cell = row?.cells.find((c) => c.bin === bin);
    return row && cell ? { spellIdx: row.spellIdx, bin: bin!, kills: cell.kills } : undefined;
  }
  if (p.componentType === "yAxis" && p.yAxisIndex === 2) {
    const row = x.heatmap.rows.find((r) => rowLabel(r) === String(p.value));
    return row ? { spellIdx: row.spellIdx, bin: null, kills: null } : undefined;
  }
  return undefined;
}

/** Boss track under the pointer (its dots or its label), or null. */
export function trackAt(x: ChartInput, p: { componentType: string; seriesName?: string; yAxisIndex?: number; value?: unknown }): number | null {
  if (p.componentType === "series" && p.seriesName === "boss" && Array.isArray(p.value)) return (p.value as number[])[1] ?? null;
  if (p.componentType === "yAxis" && p.yAxisIndex === 1) {
    const i = x.tracks.findIndex((t) => t.name === String(p.value));
    return i >= 0 ? i : null;
  }
  return null;
}

/** Hover text for the y-axis labels (heatmap icons and boss abilities), keyed by category value. */
export function labelTips(x: ChartInput): Map<string, string> {
  const m = new Map<string, string>();
  for (const row of x.heatmap.rows) {
    m.set(
      rowLabel(row),
      `<b>${esc(row.name)}</b><br/><span style="color:${C.muted}">${esc(row.spec.replace("-", " "))}</span><br/>${row.casts} casts · ${row.n} kills with this spec`,
    );
  }
  for (const t of x.tracks) {
    m.set(t.name, `<b style="color:${abilityColor(x.tracks.indexOf(t))}">${esc(t.name)}</b><br/><span style="color:${C.muted}">${esc(t.kind)}</span><br/>in ${t.kills} kills`);
  }
  return m;
}

function tooltip(x: ChartInput, series: number, v: number[]): string {
  const { r, heatmap, phases, tracks } = x;
  const axis = heatmap.axis;
  if (series === 0) {
    const p = phases[v[1]!]!;
    if (axis.mode === "phase") return `<b>${esc(p.name)}</b><br/>${p.n} kills reached it · longest ${fmtTime(p.end - p.median)}`;
    const iqr = p.n > 1 && p.p75 > p.p25 ? ` (p25–p75 ${axis.fmt(p.p25)}–${axis.fmt(p.p75)})` : "";
    return `<b>${esc(p.name)}</b><br/>Starts ≈ ${axis.fmtLong(p.median)}${iqr}<br/>${p.n} kills`;
  }
  if (series === 1) {
    const t = tracks[v[1]!]!;
    const u = t.uses[v[5]!]!;
    const inPhase = axis.mode === "phase" ? ` in ${esc(axis.segments[u.segment]?.name ?? "")}` : "";
    return `<b>${ordinal(u.nth)} ${esc(t.name)}</b>${inPhase} ≈ ${axis.fmtLong(u.median)}<br/>p25–p75 ${axis.fmt(u.p25)}–${axis.fmt(u.p75)} · ${u.n} kills`;
  }
  const row = heatmap.rows[v[1]!]!;
  const bin = v[4]!;
  const cell = row.cells.find((c) => c.bin === bin)!;
  const { from, to } = axis.bins[bin]!;
  const kills = cell.kills
    .map((k) => r.kills[k]!)
    .sort((a, b) => a.rank - b.rank)
    .map((k) => `<a href="${killUrl(k.code, k.fid)}" target="_blank" rel="noopener" style="color:${C.link}">#${k.rank} ${esc(k.guild ?? "?")}</a>`)
    .join(", ");
  const near = usesNear(tracks, from, to, axis.nearWindow)
    .map((u) => `${ordinal(u.nth)} ${esc(u.name)} ≈ ${axis.fmtLong(u.median)}`)
    .join("<br/>");
  return (
    `<b>${esc(row.name)}</b> <span style="color:${C.muted}">${esc(row.spec)}</span><br/>` +
    `${axis.fmtLong(from)} – ${axis.fmt(to)}: <b>${Math.round(cell.pct * 100)}%</b> of kills (${cell.kills.length}/${row.n})<br/>` +
    `<div style="margin-top:4px">${kills}</div>` +
    (near ? `<div style="margin-top:6px;color:${C.boss}">Boss (±5 s):<br/>${near}</div>` : "")
  );
}
