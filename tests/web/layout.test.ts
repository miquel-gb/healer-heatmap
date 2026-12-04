import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, moveBlock, normalizeLayout, toggleBlock } from "../../src/web/layout";

describe("boss view layout", () => {
  it("default: every block, visible, in the original order", () => {
    expect(DEFAULT_LAYOUT.map((b) => b.id)).toEqual(["timeline", "assoc", "strip", "kills"]);
    expect(DEFAULT_LAYOUT.every((b) => b.visible)).toBe(true);
  });
  it("normalizes saved layouts", () => {
    expect(normalizeLayout(undefined)).toEqual(DEFAULT_LAYOUT);
    expect(
      normalizeLayout([
        { id: "kills", visible: false },
        { id: "nope", visible: true },
        { id: "kills", visible: true },
        { id: "timeline" },
      ]),
    ).toEqual([
      { id: "kills", visible: false },
      { id: "timeline", visible: true },
      { id: "assoc", visible: true },
      { id: "strip", visible: true },
    ]);
  });
  it("moves and toggles blocks", () => {
    expect(moveBlock(DEFAULT_LAYOUT, 3, 0).map((b) => b.id)).toEqual(["kills", "timeline", "assoc", "strip"]);
    expect(moveBlock(DEFAULT_LAYOUT, 0, 2).map((b) => b.id)).toEqual(["assoc", "strip", "timeline", "kills"]);
    expect(moveBlock(DEFAULT_LAYOUT, 1, 1)).toBe(DEFAULT_LAYOUT);
    expect(toggleBlock(DEFAULT_LAYOUT, "strip").find((b) => b.id === "strip")!.visible).toBe(false);
  });
});
