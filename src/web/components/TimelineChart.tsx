import { CustomChart } from "echarts/charts";
import { AxisPointerComponent, DataZoomComponent, GridComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useMemo, useRef } from "react";
import { buildChartOption, chartLayout, type ChartInput } from "../chartOption";

echarts.use([CustomChart, GridComponent, TooltipComponent, DataZoomComponent, VisualMapComponent, AxisPointerComponent, CanvasRenderer]);

/** Phase bands + boss abilities + CD heatmap, sharing the time axis and the zoom. */
export function TimelineChart(props: ChartInput) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const height = chartLayout(props).height;
  const option = useMemo(() => buildChartOption(props), [props]);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current);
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
