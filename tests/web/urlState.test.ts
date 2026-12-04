import { describe, expect, it } from "vitest";
import { decodeUrlState, encodeUrlState, type UrlState } from "../../src/web/urlState";

describe("URL state", () => {
  const full: UrlState = {
    raid: 46,
    diff: 5,
    boss: 3470,
    metric: "speed",
    top: 25,
    comp: { "Shaman-Restoration": 1, "Paladin-Holy": 2 },
    mode: "exact",
    axis: "phase",
    bin: 5,
    order: "date",
  };

  it("round-trips, readable", () => {
    const s = encodeUrlState(full);
    expect(s).toBe("raid=46&diff=5&boss=3470&metric=speed&top=25&comp=Paladin-Holy:2,Shaman-Restoration:1&mode=exact&axis=phase&bin=5&order=date");
    expect(decodeUrlState(`?${s}`)).toEqual(full);
  });

  it("drops invalid values; an empty comp means any composition", () => {
    expect(decodeUrlState("?raid=x&top=7&metric=progress&axis=foo&bin=3&order=up&mode=all&comp=bad label:1,Priest-Holy:9,Druid-Restoration")).toEqual({
      comp: { "Druid-Restoration": 1 },
    });
    expect(decodeUrlState("?comp=")).toEqual({ comp: {} });
    expect(decodeUrlState("")).toEqual({});
  });
});
