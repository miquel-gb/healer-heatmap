import { CustomChart } from "echarts/charts";
import { AxisPointerComponent, DataZoomComponent, GridComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useMemo, useRef, useState } from "react";
import { getZoom, setZoom, subscribeZoom, withZoom } from "../zoom";
import {
  buildChartOption,
  chartLayout,
  guidesPatch,
  heatmapRowAt,
  killMarksPatch,
  labelTips,
  rowHighlightPatch,
  selectionAt,
  selectionPatch,
  trackAt,
  type ChartInput,
  type ChartSelection,
} from "../chartOption";

echarts.use([CustomChart, GridComponent, TooltipComponent, DataZoomComponent, VisualMapComponent, AxisPointerComponent, CanvasRenderer]);

/** Charts in this group share zoom and the time cursor. */
const GROUP = "boss-time";
echarts.connect(GROUP);

interface EChartProps {
  option: Record<string, unknown>;
  height: number;
  onClick?: (p: ChartEvent) => void;
  /** Element under the pointer (series item or axis label), or null when it leaves it. */
  onHover?: (p: ChartEvent | null) => void;
  /** Hover text (HTML) for a y-axis label, by its category value. */
  labelTip?: (value: string) => string | undefined;
  /** Partial options merged on top of `option` (highlights), re-applied after every full update. */
  patches?: ReadonlyArray<Record<string, unknown>>;
  /** Pointer position over the chart (px), or null when it leaves. */
  onPointer?: (p: { x: number; y: number } | null) => void;
}

export type ChartEvent = { componentType: string; seriesName?: string; yAxisIndex?: number; value?: unknown };
type AxisEvent = ChartEvent & { event?: { offsetX: number; offsetY: number } };

/** ECharts instance bound to a div; joins the shared zoom group. */
export function EChart({ option, height, onClick, onHover, labelTip, patches, onPointer }: EChartProps) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const click = useRef(onClick);
  click.current = onClick;
  const tipFor = useRef(labelTip);
  tipFor.current = labelTip;
  const pointer = useRef(onPointer);
  pointer.current = onPointer;
  const hover = useRef(onHover);
  hover.current = onHover;
  const [tip, setTip] = useState<{ html: string; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current);
    c.group = GROUP;
    c.on("click", (p) => click.current?.(p as unknown as ChartEvent));
    c.on("mouseover", (raw) => {
      const p = raw as unknown as AxisEvent;
      hover.current?.(p);
      if (p.componentType !== "yAxis" || !p.event) return;
      const html = tipFor.current?.(String(p.value));
      setTip(html ? { html, x: p.event.offsetX, y: p.event.offsetY } : null);
    });
    c.on("mouseout", (raw) => {
      hover.current?.(null);
      if ((raw as unknown as AxisEvent).componentType === "yAxis") setTip(null);
    });
    // Remember the zoom (shared store), and follow it when it changes elsewhere (reset button)
    const zoomOf = () => {
      const dz = (c.getOption() as { dataZoom?: Array<{ start?: number; end?: number }> }).dataZoom?.[0];
      return dz && dz.start != null && dz.end != null ? { start: dz.start, end: dz.end } : null;
    };
    c.on("datazoom", () => {
      const z = zoomOf();
      if (z) setZoom(z);
    });
    const unsubscribe = subscribeZoom(() => {
      const want = getZoom();
      const z = zoomOf();
      if (z && (Math.abs(z.start - want.start) > 1e-6 || Math.abs(z.end - want.end) > 1e-6)) {
        c.dispatchAction({ type: "dataZoom", start: want.start, end: want.end });
      }
    });
    c.getZr().on("mousemove", (e: { offsetX: number; offsetY: number }) => pointer.current?.({ x: e.offsetX, y: e.offsetY }));
    c.getZr().on("globalout", () => pointer.current?.(null));
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      unsubscribe();
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.resize();
    chart.current?.setOption(withZoom(option, getZoom()), { notMerge: true });
  }, [option, height]);

  // Declared after the full update so a new option gets the current highlights again
  useEffect(() => {
    for (const p of patches ?? []) chart.current?.setOption(p);
  }, [patches, option]);

  return (
    <div className="chart-wrap">
      <div ref={el} className="chart" style={{ height }} />
      {tip && (
        // Content is built from escaped strings (chartOption.labelTips)
        <div className="label-tip" style={{ left: tip.x + 14, top: tip.y - 8 }} dangerouslySetInnerHTML={{ __html: tip.html }} />
      )}
    </div>
  );
}

interface TimelineProps {
  input: ChartInput;
  /** Kill (index) hovered in the kills table: its casts are marked on the heatmap. */
  hoverKill: number | null;
  /** Clicked heatmap cell or label (outlined), and the click handler (null = click outside the heatmap). */
  selection: ChartSelection | null;
  onSelect: (sel: ChartSelection | null) => void;
}

/** Phase bands + boss abilities + CD heatmap, sharing the time axis and the zoom. */
export function TimelineChart({ input, hoverKill, selection, onSelect }: TimelineProps) {
  const height = chartLayout(input).height;
  const option = useMemo(() => buildChartOption(input), [input]);
  const tips = useMemo(() => labelTips(input), [input]);
  const [row, setRow] = useState<number | null>(null);
  const [track, setTrack] = useState<number | null>(null);
  const patches = useMemo(
    () => [rowHighlightPatch(row), killMarksPatch(input, hoverKill), guidesPatch(input, track), selectionPatch(input, selection)],
    [row, input, hoverKill, track, selection],
  );

  // Any point of a heatmap row (label, cells or gaps) highlights the whole row
  const onPointer = (p: { x: number; y: number } | null) => {
    const next = p ? heatmapRowAt(chartLayout(input), input.heatmap.rows.length, p.y) : null;
    setRow((r) => (r === next ? r : next));
    // Guides belong to the boss abilities track: leaving its band clears them even without a mouseout
    const g1 = chartLayout(input).grids[1]!;
    if (!p || p.y < g1.top - 4 || p.y > g1.top + g1.height + 4) setTrack((t) => (t === null ? t : null));
  };

  return (
    <EChart
      option={option}
      height={height}
      labelTip={(v) => tips.get(v)}
      patches={patches}
      onPointer={onPointer}
      onHover={(p) => setTrack(p ? trackAt(input, p) : null)}
      onClick={(p) => {
        setTrack(trackAt(input, p));
        const sel = selectionAt(input, p);
        if (sel) onSelect(sel);
      }}
    />
  );
}
