import { describe, expect, it, vi } from "vitest";
import { Budget, BudgetExhaustedError } from "../../src/server/budget";
import { ensureIcons, parseIcons } from "../../src/server/steps/icons";
import type { WclClient } from "../../src/server/wcl/client";
import { abilityIconsQuery } from "../../src/server/wcl/queries";
import iconsFx from "../fixtures/ability-icons.json";
import { sqliteD1 } from "../helpers/sqliteD1";

describe("ability icons", () => {
  it("builds one aliased field per id", () => {
    expect(abilityIconsQuery([740, 1])).toContain("a740: ability(id: 740) { id icon }");
    expect(abilityIconsQuery([740, 1])).toContain("a1: ability(id: 1) { id icon }");
  });

  it("parses the real response; unknown abilities get an empty icon", () => {
    expect(parseIcons(iconsFx, [740, 98008, 999999999])).toEqual({
      740: "spell_nature_tranquility.jpg",
      98008: "spell_shaman_spiritlink.jpg",
      999999999: "",
    });
  });

  it("asks only for ids never seen, then never again", async () => {
    const db = sqliteD1();
    const query = vi.fn(async () => ({ data: iconsFx, rateLimit: null }));
    const client = () => ({ query, budget: new Budget() }) as unknown as WclClient;
    const first = await ensureIcons(db, client, [740, 98008, 999999999], 1);
    expect(first[740]).toBe("spell_nature_tranquility.jpg");
    expect(await ensureIcons(db, client, [740, 999999999], 2)).toMatchObject({ 740: "spell_nature_tranquility.jpg", 999999999: "" });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("no points left: returns what it has, without failing the load", async () => {
    const db = sqliteD1();
    const query = vi.fn(async () => {
      throw new BudgetExhaustedError({ limitPerHour: 3600, pointsSpentThisHour: 3600, pointsResetIn: 60, pointsLeft: 0, observedAt: 0 }, 1);
    });
    const client = () => ({ query, budget: new Budget() }) as unknown as WclClient;
    expect(await ensureIcons(db, client, [740], 1)).toEqual({});
  });
});
