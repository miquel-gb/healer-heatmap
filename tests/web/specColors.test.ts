import { describe, expect, it } from "vitest";
import { abilityColor, alpha, HEAT_BG, heatColor, mix, specColor } from "../../src/web/specColors";

describe("spec colours", () => {
  it("one colour per healer spec; class colour as fallback", () => {
    expect(specColor("Shaman-Restoration")).toBe("#3b9dff");
    expect(specColor("Priest-Holy")).not.toBe(specColor("Priest-Discipline"));
    expect(specColor("Warrior-Protection")).toBe("#c69b6d");
    expect(specColor("Unknown-Spec")).toBe("#74c0fc");
  });
  it("heat fades into the background for low shares", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(heatColor("Shaman-Restoration", 1)).toBe("#3b9dff");
    expect(heatColor("Shaman-Restoration", 0)).toBe(mix(HEAT_BG, "#3b9dff", 0.18));
    expect(heatColor("Shaman-Restoration", 2)).toBe("#3b9dff");
  });
  it("ability palette cycles; rgba helper", () => {
    expect(abilityColor(0)).toBe(abilityColor(10));
    expect(alpha("#ff0000", 0.5)).toBe("rgba(255,0,0,0.5)");
  });
});
