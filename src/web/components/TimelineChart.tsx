import { CustomChart } from "echarts/charts";
import { AxisPointerComponent, DataZoomComponent, GridComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useMemo, useRef } from "react";
import { buildChartOption, chartLayout, type ChartInput } from "../chartOption";

echarts.use([CustomChart, GridComponent, TooltipComponent, DataZoomComponent, VisualMapComponent, AxisPointerComponent, CanvasRenderer]);

/** Charts in this group share zoom and the time cursor. */
const GROUP = "boss-time";
echarts.connect(GROUP);

interface EChartProps {
  option: Record<string, unknown>;
  height: number;
  onClick?: (p: { componentType: string; value?: unknown }) => void;
}

/** ECharts instance bound to a div; joins the shared zoom group. */
export function EChart({ option, height, onClick }: EChartProps) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current);
    c.group = GROUP;
    c.on("click", (p) => click.current?.(p as unknown as { componentType: string; value?: unknown }));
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

  return <div ref={el} className="chart" style={{ height }} />;
}

/** Phase bands + boss abilities + CD heatmap, sharing the time axis and the zoom. */
export function TimelineChart(props: ChartInput) {
  const height = chartLayout(props).height;
  const option = useMemo(() => buildChartOption(props), [props]);
  return <EChart option={option} height={height} />;
}
