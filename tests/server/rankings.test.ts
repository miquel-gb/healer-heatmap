import { describe, expect, it, vi } from "vitest";
import filtered from "../fixtures/rankings-speed-holypaladin.json";
import unfiltered from "../fixtures/rankings-speed-nofilter.json";
import fight from "../fixtures/fight.json";
import {
  appendEntries,
  fetchRankings,
  parseRankingsPage,
  RankingsError,
  reportUrl,
} from "../../src/server/steps/rankings";
import { countSpec, healerSpecs } from "../../src/server/steps/composition";
import type { WclClient } from "../../src/server/wcl/client";

const page1 = filtered.worldData.encounter.fightRankings;

/** Fake client that serves the given fightRankings pages in order. */
function clientServing(pages: unknown[]) {
  const query = vi.fn(async (_q: string, vars: Record<string, unknown>) => {
    const p = pages[Number(vars.page) - 1];
    return { data: { worldData: { encounter: { name: "X", fightRankings: p } } }, rateLimit: null };
  });
  return { client: { query } as unknown as WclClient, query };
}

describe("parseRankingsPage (real fixtures)", () => {
  it("parses a filtered page: fewer than 50 matches but more pages", () => {
    const p = parseRankingsPage(page1);
    expect(p.rankings.length).toBe(16);
    expect(p.hasMorePages).toBe(true);
    expect(parseRankingsPage(unfiltered.worldData.encounter.fightRankings).rankings.length).toBe(50);
  });
  it("throws RankingsError on {error}", () => {
    expect(() => parseRankingsPage({ error: "Invalid raid zone specified." })).toThrow(RankingsError);
  });
});

describe("appendEntries", () => {
  it("compacts, numbers ranks, dedupes and caps at top", () => {
    const rows = parseRankingsPage(page1).rankings;
    const a = appendEntries([], rows, 10);
    expect(a).toHaveLength(10);
    expect(a.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(a[0]).toMatchObject({ code: rows[0]!.report.code, fightId: rows[0]!.report.fightID, region: "EU" });
    const b = appendEntries(a, rows, 100);
    expect(b).toHaveLength(16); // the first 10 were duplicates
    expect(b[15]!.rank).toBe(16);
  });
});

describe("fetchRankings", () => {
  it("keeps paging until top is reached", async () => {
    const rows = page1.rankings;
    const mk = (slice: unknown[], more: boolean) => ({ page: 1, hasMorePages: more, count: 50, rankings: slice });
    const { client, query } = clientServing([mk(rows.slice(0, 6), true), mk(rows.slice(6, 12), true), mk(rows.slice(12), true)]);
    const r = await fetchRankings(client, { encounterId: 1, difficulty: 5, metric: "speed", filter: "6.1.-1", top: 10 });
    expect(r.entries).toHaveLength(10);
    expect(r.pagesFetched).toBe(2);
    expect(r.exhausted).toBe(false);
    expect(query.mock.calls.map((c) => c[1].page)).toEqual([1, 2]);
    expect(query.mock.calls[0]![1]).toMatchObject({ filter: "6.1.-1", metric: "speed", region: null });
  });
  it("stops when WCL has no more pages", async () => {
    const { client } = clientServing([{ ...page1, hasMorePages: false }]);
    const r = await fetchRankings(client, { encounterId: 1, difficulty: 5, metric: "speed", filter: "", top: 25 });
    expect(r).toMatchObject({ pagesFetched: 1, exhausted: true });
    expect(r.entries).toHaveLength(16);
  });
  it("respects maxPages", async () => {
    const { client } = clientServing(Array(5).fill({ ...page1, rankings: [] }));
    const r = await fetchRankings(client, { encounterId: 1, difficulty: 5, metric: "speed", filter: "", top: 25, maxPages: 3 });
    expect(r).toMatchObject({ pagesFetched: 3, exhausted: false, entries: [] });
  });
});

describe("composition helpers (real playerDetails)", () => {
  const pd = fight.reportData.report.playerDetails;
  it("lists healer specs and counts a spec", () => {
    const healers = healerSpecs(pd);
    expect(healers.length).toBeGreaterThan(0);
    expect(healers).toEqual([...healers].sort());
    const [cls, spec] = healers[0]!.split("-") as [string, string];
    expect(countSpec(pd, cls, spec)).toBe(healers.filter((h) => h === healers[0]).length);
  });
});

it("reportUrl", () => {
  expect(reportUrl("abc", 3)).toBe("https://www.warcraftlogs.com/reports/abc#fight=3");
});

describe("count semantics fixtures (kills returned by 6.1.1 and 6.1.2)", async () => {
  const one = (await import("../fixtures/player-details-1x-paladin-holy.json")).default;
  const two = (await import("../fixtures/player-details-2x-paladin-holy.json")).default;
  it("6.1.1 kill has exactly one Holy Paladin, 6.1.2 kill exactly two", () => {
    expect(countSpec(one, "Paladin", "Holy")).toBe(1);
    expect(countSpec(two, "Paladin", "Holy")).toBe(2);
  });
});
