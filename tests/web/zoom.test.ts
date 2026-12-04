import { describe, expect, it } from "vitest";
import { FULL, getZoom, isZoomed, resetZoom, setZoom, subscribeZoom, withZoom } from "../../src/web/zoom";

describe("zoom store", () => {
  it("keeps the window, notifies on change only, resets", () => {
    let n = 0;
    const off = subscribeZoom(() => n++);
    setZoom({ start: 20, end: 60 });
    setZoom({ start: 20, end: 60 });
    expect([getZoom(), n, isZoomed(getZoom())]).toEqual([{ start: 20, end: 60 }, 1, true]);
    resetZoom();
    expect([getZoom(), n, isZoomed(getZoom())]).toEqual([FULL, 2, false]);
    setZoom({ start: -5, end: 140 });
    expect(getZoom()).toEqual(FULL);
    off();
  });
  it("injects the window into every dataZoom of an option", () => {
    const opt = { dataZoom: [{ id: "a", type: "inside" }, { id: "b" }], series: [] };
    expect(withZoom(opt, { start: 10, end: 30 }).dataZoom).toEqual([
      { id: "a", type: "inside", start: 10, end: 30 },
      { id: "b", start: 10, end: 30 },
    ]);
    expect(withZoom({ series: [] }, { start: 10, end: 30 })).toEqual({ series: [] });
  });
});
