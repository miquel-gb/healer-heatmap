import { describe, expect, it, vi } from "vitest";
import fightHpal from "../fixtures/fight-holypaladin-kill.json";
import fightOld from "../fixtures/fight.json";
import classesRaw from "../fixtures/classes.json";
import rankingsRaw from "../fixtures/rankings-speed-holypaladin.json";
import { parseCompFilter } from "../../src/shared/compFilter";
import { matchComposition } from "../../src/shared/composition";
import { normalizeClasses } from "../../src/server/zones";
import { getKillDetails, getPhaseInfo } from "../../src/server/cache";
import { mapLimit } from "../../src/server/concurrency";
import { Budget, BudgetExhaustedError } from "../../src/server/budget";
import {
  ensureKillDetails,
  FightError,
  parseFight,
  rankingToRef,
  relativePhases,
} from "../../src/server/steps/fight";
import { parseRankingsPage, appendEntries } from "../../src/server/steps/rankings";
import type { WclClient } from "../../src/server/wcl/client";
import { sqliteD1 } from "../helpers/sqliteD1";

const classes = normalizeClasses(classesRaw);
const ranking = appendEntries([], parseRankingsPage(rankingsRaw.worldData.encounter.fightRankings).rankings, 25);
const first = ranking[0]!; // yH78wTQRhYxZzM3C#3, the kill saved in fight-holypaladin-kill.json

describe("parseFight (real fixture)", () => {
  const { detail, phaseInfo } = parseFight(fightHpal, rankingToRef(first), classes, 1000);

  it("matches the ranking entry: duration and pull time", () => {
    expect(detail.code).toBe(first.code);
    expect(detail.fightId).toBe(first.fightId);
    expect(detail.durationMs).toBe(first.duration);
    expect(detail.killDate).toBe(first.startTime);
    expect(detail.guild).toBe(first.guild);
    expect(detail.region).toBe(first.region);
  });

  it("reads zone, encounter and difficulty", () => {
    expect(detail.zoneId).toBe(53);
    expect(detail.encounterId).toBe(3470);
    expect(detail.difficulty).toBe(5);
  });

  it("phases are relative to the pull and named by encounter", () => {
    expect(detail.phases.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(detail.phases[0]!.startMs).toBe(0);
    expect(detail.phases.every((p) => p.startMs >= 0 && p.startMs <= detail.durationMs)).toBe(true);
    expect(phaseInfo.map((p) => p.intermission)).toEqual([false, true, false]);
  });

  it("healers with resolved IDs and the composition signature", () => {
    expect(detail.healers).toHaveLength(first.healers!);
    expect(detail.compSignature).toBe("Paladin-Holy|Priest-Holy|Shaman-Restoration");
    expect(detail.healers.map((h) => `${h.classId}.${h.specId}`)).toEqual(["6.1", "7.2", "9.3"]);
  });

  it("verifies the composition locally (filter 6.1.1 does not exclude other healers)", () => {
    expect(matchComposition(detail.healers, parseCompFilter("6.1.1"), "include").ok).toBe(true);
    expect(matchComposition(detail.healers, parseCompFilter("6.1.1"), "exact").ok).toBe(false);
    expect(matchComposition(detail.healers, parseCompFilter("6.1.1,7.2.1,9.3.1"), "exact").ok).toBe(true);
  });

  it("older fixture without report startTime falls back to the ranking time", () => {
    const { detail: d } = parseFight(fightOld, { code: "x", fightId: 3, startTime: 42 }, classes, 0);
    expect(d.killDate).toBe(42);
    expect(d.zoneId).toBeNull();
    expect(d.durationMs).toBe(1004609 - 812820);
  });

  it("rejects missing fights, missing reports and wipes", () => {
    expect(() => parseFight(fightHpal, { code: "x", fightId: 99 }, classes, 0)).toThrow(FightError);
    expect(() => parseFight({ reportData: { report: null } }, { code: "x", fightId: 3 }, classes, 0)).toThrow(FightError);
    const wipe = structuredClone(fightHpal) as typeof fightHpal;
    wipe.reportData.report.fights[0]!.kill = false;
    expect(() => parseFight(wipe, rankingToRef(first), classes, 0)).toThrow(/not a kill/);
  });
});

describe("relativePhases", () => {
  it("sorts, shifts to the pull, clamps and drops consecutive repeats", () => {
    expect(
      relativePhases(
        [
          { id: 2, startTime: 1500 },
          { id: 1, startTime: 990 },
          { id: 2, startTime: 1600 },
          { id: 3, startTime: 9999 },
        ],
        1000,
        5000,
      ),
    ).toEqual([
      { id: 1, startMs: 0 },
      { id: 2, startMs: 500 },
      { id: 3, startMs: 5000 },
    ]);
    expect(relativePhases([], 0, 100)).toEqual([]);
  });
});

describe("mapLimit", () => {
  it("keeps order and never exceeds the limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5 - (n % 3)));
      inFlight--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });
});

/** Fake client: answers FIGHT_QUERY for any kill with the fixture, renumbering the fight. */
function fightClient(opts: { failOn?: Set<string>; budgetAfter?: number } = {}) {
  let calls = 0;
  const query = vi.fn(async (_q: string, vars: Record<string, unknown>) => {
    calls++;
    if (opts.budgetAfter !== undefined && calls > opts.budgetAfter) {
      throw new BudgetExhaustedError(
        { limitPerHour: 3600, pointsSpentThisHour: 3590, pointsResetIn: 100, pointsLeft: 10, observedAt: 0 },
        50,
      );
    }
    const code = String(vars.code);
    const fid = Number(vars.fid);
    if (opts.failOn?.has(code)) return { data: { reportData: { report: null } }, rateLimit: null };
    const data = structuredClone(fightHpal) as typeof fightHpal;
    data.reportData.report.fights[0]!.id = fid;
    return { data, rateLimit: null };
  });
  return { client: { query, budget: new Budget() } as unknown as WclClient, query };
}

describe("ensureKillDetails (D1 on node:sqlite + real migrations)", () => {
  const refs = ranking.slice(0, 5).map(rankingToRef);

  it("fetches missing kills, stores them, and a second run makes 0 WCL requests", async () => {
    const db = sqliteD1();
    const { client, query } = fightClient();
    const r1 = await ensureKillDetails(db, client, refs, { classes, now: () => 123 });
    expect(r1).toMatchObject({ fromCache: 0, fetched: 5, failed: [], partial: false });
    expect(r1.kills.map((k) => k.code)).toEqual(refs.map((r) => r.code));
    expect(query).toHaveBeenCalledTimes(5);

    const r2 = await ensureKillDetails(db, client, refs, { classes });
    expect(r2).toMatchObject({ fromCache: 5, fetched: 0, partial: false });
    expect(query).toHaveBeenCalledTimes(5);
    expect(r2.kills).toEqual(r1.kills);
  });

  it("stores duration, phases, signature and healers in D1", async () => {
    const db = sqliteD1();
    const { client } = fightClient();
    await ensureKillDetails(db, client, refs.slice(0, 1), { classes, now: () => 123 });
    const row = db.sqlite.prepare("SELECT * FROM kills").get() as Record<string, unknown>;
    expect(row).toMatchObject({
      report_code: first.code,
      fight_id: first.fightId,
      zone_id: 53,
      encounter_id: 3470,
      difficulty: 5,
      duration_ms: first.duration,
      kill_date: first.startTime,
      comp_signature: "Paladin-Holy|Priest-Holy|Shaman-Restoration",
      status: "details_ok",
      fetched_at: 123,
    });
    expect(JSON.parse(String(row.phases_json))[0]).toEqual({ id: 1, start_ms: 0 });
    const healers = db.sqlite.prepare("SELECT class_id, spec_id, class_slug, spec_slug FROM kill_healers").all();
    expect(healers).toHaveLength(3);
    expect((await getPhaseInfo(db, 3470))?.map((p) => p.id)).toEqual([1, 2, 3]);

    const back = await getKillDetails(db, refs.slice(0, 1));
    expect(back.get(`${first.code}#${first.fightId}`)?.healers.map((h) => h.specSlug)).toEqual([
      "Holy",
      "Holy",
      "Restoration",
    ]);
  });

  it("only requests the kills not yet stored", async () => {
    const db = sqliteD1();
    const { client, query } = fightClient();
    await ensureKillDetails(db, client, refs.slice(0, 2), { classes });
    const r = await ensureKillDetails(db, client, refs, { classes });
    expect(r).toMatchObject({ fromCache: 2, fetched: 3 });
    expect(query).toHaveBeenCalledTimes(5);
  });

  it("reports failed kills without storing them", async () => {
    const db = sqliteD1();
    const { client } = fightClient({ failOn: new Set([refs[1]!.code]) });
    const r = await ensureKillDetails(db, client, refs, { classes });
    expect(r.fetched).toBe(4);
    expect(r.failed).toEqual([{ code: refs[1]!.code, fightId: refs[1]!.fightId, error: expect.stringMatching(/not found/) }]);
    expect(r.kills).toHaveLength(4);
  });

  it("returns a partial result when the points budget runs out, and resumes later", async () => {
    const db = sqliteD1();
    const a = fightClient({ budgetAfter: 2 });
    const r = await ensureKillDetails(db, a.client, refs, { classes, concurrency: 1 });
    expect(r).toMatchObject({ fetched: 2, partial: true, failed: [] });
    expect(r.kills).toHaveLength(2);

    const b = fightClient();
    const r2 = await ensureKillDetails(db, b.client, refs, { classes });
    expect(r2).toMatchObject({ fromCache: 2, fetched: 3, partial: false });
    expect(b.query).toHaveBeenCalledTimes(3);
  });
});
