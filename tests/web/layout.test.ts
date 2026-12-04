import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, moveBlock, normalizeLayout, toggleBlock } from "../../src/web/layout";

describe("boss view layout", () => {
  it("default: every block, visible, in the original order", () => {
    expect(DEFAULT_LAYOUT.map((b) => b.id)).toEqual(["timeline", "kills", "assoc", "plan", "strip"]);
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
      { id: "assoc", visible: true },
      { id: "plan", visible: true },
      { id: "strip", visible: true },
      { id: "timeline", visible: true },
    ]);
    // A block added later lands where it goes by default, not at the end
    const saved = [
      { id: "timeline", visible: true },
      { id: "kills", visible: true },
      { id: "assoc", visible: false },
      { id: "strip", visible: true },
    ];
    expect(normalizeLayout(saved).map((b) => b.id)).toEqual(["timeline", "kills", "assoc", "plan", "strip"]);
  });
  it("moves and toggles blocks", () => {
    expect(moveBlock(DEFAULT_LAYOUT, 4, 0).map((b) => b.id)).toEqual(["strip", "timeline", "kills", "assoc", "plan"]);
    expect(moveBlock(DEFAULT_LAYOUT, 0, 2).map((b) => b.id)).toEqual(["kills", "assoc", "timeline", "plan", "strip"]);
    expect(moveBlock(DEFAULT_LAYOUT, 1, 1)).toBe(DEFAULT_LAYOUT);
    expect(toggleBlock(DEFAULT_LAYOUT, "strip").find((b) => b.id === "strip")!.visible).toBe(false);
  });
});
