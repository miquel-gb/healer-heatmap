import { describe, expect, it } from "vitest";
import classesFixture from "../fixtures/classes.json";
import {
  buildCompFilter,
  canonicalCompFilter,
  parseCompFilter,
  resolveSpec,
} from "../../src/shared/compFilter";

const classes = classesFixture.gameData.classes;
const spec = (c: string, s: string) => resolveSpec(classes, c, s);

describe("buildCompFilter: real website examples (SPEC §3, zone 53 / boss 3470)", () => {
  it("one Holy Paladin (any number) → 6.1.-1", () => {
    expect(buildCompFilter([spec("Paladin", "Holy")], "include")).toBe("6.1.-1");
  });
  it("two Holy Paladins → 6.1.2", () => {
    expect(buildCompFilter([{ ...spec("Paladin", "Holy"), count: 2 }], "exact")).toBe("6.1.2");
  });
  it("Holy Priest + Mistweaver + Preservation → 5.2.-1,7.2.-1,13.2.-1", () => {
    const terms = [spec("Priest", "Holy"), spec("Monk", "Mistweaver"), spec("Evoker", "Preservation")];
    expect(buildCompFilter(terms, "include")).toBe("5.2.-1,7.2.-1,13.2.-1");
  });
});

describe("buildCompFilter", () => {
  it("is canonical: order does not matter and duplicates merge", () => {
    const a = buildCompFilter(
      [
        { ...spec("Priest", "Discipline"), count: 1 },
        { ...spec("Druid", "Restoration"), count: 1 },
        { ...spec("Paladin", "Holy"), count: 1 },
        { ...spec("Druid", "Restoration"), count: 1 },
      ],
      "exact",
    );
    expect(a).toBe("2.4.2,6.1.1,7.1.1");
    expect(buildCompFilter([spec("Druid", "Restoration"), spec("Druid", "Restoration")], "include")).toBe("2.4.-1");
  });
  it("include mode ignores counts", () => {
    expect(buildCompFilter([{ ...spec("Paladin", "Holy"), count: 2 }], "include")).toBe("6.1.-1");
  });
  it("rejects invalid input", () => {
    expect(() => buildCompFilter([{ classId: 6, specId: 1 }], "exact")).toThrow();
    expect(() => buildCompFilter([{ classId: 0, specId: 1 }], "include")).toThrow();
    expect(() => buildCompFilter([{ classId: 6, specId: 1, count: 0 }], "include")).toThrow();
  });
  it("empty selection → empty filter", () => {
    expect(buildCompFilter([], "include")).toBe("");
  });
});

describe("parseCompFilter / canonicalCompFilter", () => {
  it("round-trips the website examples", () => {
    for (const f of ["6.1.-1", "6.1.2", "5.2.-1,7.2.-1,13.2.-1"]) {
      expect(canonicalCompFilter(f)).toBe(f);
    }
    expect(parseCompFilter("5.2.-1,7.2.-1")).toEqual([
      { classId: 5, specId: 2, count: -1 },
      { classId: 7, specId: 2, count: -1 },
    ]);
  });
  it("sorts and merges", () => {
    expect(canonicalCompFilter("7.1.1, 2.4.1,2.4.1")).toBe("2.4.2,7.1.1");
    expect(canonicalCompFilter("13.2.-1,5.2.-1")).toBe("5.2.-1,13.2.-1");
  });
  it("rejects garbage", () => {
    expect(() => parseCompFilter("6.1")).toThrow();
    expect(() => parseCompFilter("a.b.c")).toThrow();
  });
});

describe("resolveSpec", () => {
  it("is case-insensitive and fails on unknown slugs", () => {
    expect(resolveSpec(classes, "evoker", "preservation")).toEqual({ classId: 13, specId: 2 });
    expect(() => resolveSpec(classes, "Paladin", "Nope")).toThrow();
  });
});
