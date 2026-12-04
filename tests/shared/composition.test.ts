import { describe, expect, it } from "vitest";
import { compSignature, inferCompMode, matchComposition, sortHealers } from "../../src/shared/composition";
import { parseCompFilter } from "../../src/shared/compFilter";

// IDs as in tests/fixtures/classes.json (only used as test data)
const hpal = { classSlug: "Paladin", specSlug: "Holy", classId: 6, specId: 1 };
const hpri = { classSlug: "Priest", specSlug: "Holy", classId: 7, specId: 2 };
const rsham = { classSlug: "Shaman", specSlug: "Restoration", classId: 9, specId: 3 };
const unknown = { classSlug: "Nope", specSlug: "X", classId: null, specId: null };

describe("compSignature", () => {
  it("is sorted and independent of order, keeping duplicates", () => {
    expect(compSignature([rsham, hpal, hpri, hpal])).toBe("Paladin-Holy|Paladin-Holy|Priest-Holy|Shaman-Restoration");
    expect(compSignature([hpal, rsham])).toBe(compSignature([rsham, hpal]));
    expect(compSignature([])).toBe("");
  });
  it("sortHealers orders by label then actor id", () => {
    const s = sortHealers([
      { ...rsham, actorId: 1 },
      { ...hpal, actorId: 9 },
      { ...hpal, actorId: 3 },
    ]);
    expect(s.map((h) => h.actorId)).toEqual([3, 9, 1]);
  });
});

describe("inferCompMode", () => {
  it("exact only when every count is concrete", () => {
    expect(inferCompMode(parseCompFilter("6.1.1,7.2.1"))).toBe("exact");
    expect(inferCompMode(parseCompFilter("6.1.-1,7.2.1"))).toBe("include");
    expect(inferCompMode([])).toBe("include");
  });
});

describe("matchComposition", () => {
  const kill = [hpal, hpri, rsham];
  it("include: every listed spec present, extras allowed", () => {
    expect(matchComposition(kill, parseCompFilter("6.1.-1,9.3.-1"), "include").ok).toBe(true);
    const m = matchComposition(kill, parseCompFilter("6.1.-1,13.2.-1"), "include");
    expect(m.ok).toBe(false);
    expect(m.reasons).toEqual(["13.2: wanted >=1, found 0"]);
  });
  it("count N means exactly N, also in include mode", () => {
    expect(matchComposition([hpal, hpal, hpri], parseCompFilter("6.1.1"), "include").ok).toBe(false);
    expect(matchComposition([hpal, hpal, hpri], parseCompFilter("6.1.2"), "include").ok).toBe(true);
  });
  it("exact: rejects extra healers", () => {
    expect(matchComposition(kill, parseCompFilter("6.1.1,7.2.1,9.3.1")).ok).toBe(true);
    const m = matchComposition(kill, parseCompFilter("6.1.1,7.2.1"));
    expect(m.ok).toBe(false);
    expect(m.reasons).toEqual(["9.3: 1 extra healer(s)"]);
  });
  it("exact: a healer with unknown class/spec counts as extra", () => {
    expect(matchComposition([hpal, unknown], parseCompFilter("6.1.1")).ok).toBe(false);
  });
  it("merges repeated terms", () => {
    expect(matchComposition([hpal, hpal], parseCompFilter("6.1.1,6.1.1")).ok).toBe(true);
  });
});
