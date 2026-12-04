import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, moveBlock, normalizeLayout, toggleBlock } from "../../src/web/layout";

describe("boss view layout", () => {
  it("default: every block in order, the MRT plan last and hidden", () => {
    expect(DEFAULT_LAYOUT.map((b) => b.id)).toEqual(["timeline", "kills", "assoc", "strip", "plan"]);
    expect(DEFAULT_LAYOUT.filter((b) => !b.visible).map((b) => b.id)).toEqual(["plan"]);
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
      { id: "strip", visible: true },
      { id: "plan", visible: false },
      { id: "timeline", visible: true },
    ]);
    // A block added later lands where it goes by default, not at the end
    const saved = [
      { id: "timeline", visible: true },
      { id: "kills", visible: true },
      { id: "strip", visible: true },
      { id: "assoc", visible: false },
    ];
    expect(normalizeLayout(saved).map((b) => b.id)).toEqual(["timeline", "kills", "strip", "plan", "assoc"]);
  });
  it("moves and toggles blocks", () => {
    expect(moveBlock(DEFAULT_LAYOUT, 4, 0).map((b) => b.id)).toEqual(["plan", "timeline", "kills", "assoc", "strip"]);
    expect(moveBlock(DEFAULT_LAYOUT, 0, 2).map((b) => b.id)).toEqual(["kills", "assoc", "timeline", "strip", "plan"]);
    expect(moveBlock(DEFAULT_LAYOUT, 1, 1)).toBe(DEFAULT_LAYOUT);
    expect(toggleBlock(DEFAULT_LAYOUT, "strip").find((b) => b.id === "strip")!.visible).toBe(false);
  });
});
