import { describe, expect, it } from "vitest";
import rankings from "../fixtures/rankings-speed-holypaladin.json";
import { extractFirstKill } from "../../src/tools/measureCost";

describe("extractFirstKill", () => {
  it("saca report code y fightID de fightRankings real", () => {
    const k = extractFirstKill(rankings.worldData.encounter.fightRankings);
    expect(k?.code).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(typeof k?.fightID).toBe("number");
  });
  it("devuelve null con {error}", () => {
    expect(extractFirstKill({ error: "Invalid raid zone specified." })).toBeNull();
  });
});
