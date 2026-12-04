import { CustomChart } from "echarts/charts";
import { AxisPointerComponent, DataZoomComponent, GridComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildChartOption, chartLayout, labelTips, type ChartInput } from "../chartOption";

echarts.use([CustomChart, GridComponent, TooltipComponent, DataZoomComponent, VisualMapComponent, AxisPointerComponent, CanvasRenderer]);

/** Charts in this group share zoom and the time cursor. */
const GROUP = "boss-time";
echarts.connect(GROUP);

interface EChartProps {
  option: Record<string, unknown>;
  height: number;
  onClick?: (p: { componentType: string; value?: unknown }) => void;
  /** Hover text (HTML) for a y-axis label, by its category value. */
  labelTip?: (value: string) => string | undefined;
}

type AxisEvent = { componentType: string; value?: unknown; event?: { offsetX: number; offsetY: number } };

/** ECharts instance bound to a div; joins the shared zoom group. */
export function EChart({ option, height, onClick, labelTip }: EChartProps) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const click = useRef(onClick);
  click.current = onClick;
  const tipFor = useRef(labelTip);
  tipFor.current = labelTip;
  const [tip, setTip] = useState<{ html: string; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current);
    c.group = GROUP;
    c.on("click", (p) => click.current?.(p as unknown as { componentType: string; value?: unknown }));
    c.on("mouseover", (raw) => {
      const p = raw as unknown as AxisEvent;
      if (p.componentType !== "yAxis" || !p.event) return;
      const html = tipFor.current?.(String(p.value));
      setTip(html ? { html, x: p.event.offsetX, y: p.event.offsetY } : null);
    });
    c.on("mouseout", (raw) => {
      if ((raw as unknown as AxisEvent).componentType === "yAxis") setTip(null);
    });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.resize();
    chart.current?.setOption(option, { notMerge: true });
  }, [option, height]);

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

/** Phase bands + boss abilities + CD heatmap, sharing the time axis and the zoom. */
export function TimelineChart(props: ChartInput) {
  const height = chartLayout(props).height;
  const option = useMemo(() => buildChartOption(props), [props]);
  const tips = useMemo(() => labelTips(props), [props]);
  return <EChart option={option} height={height} labelTip={(v) => tips.get(v)} />;
}
