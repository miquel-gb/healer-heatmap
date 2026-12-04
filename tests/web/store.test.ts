import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { ago, bossKey, clearBoss, getBoss, getPref, listBoss, putBoss, setPref } from "../../src/web/store";
import type { BossResponse } from "../../src/shared/schema";

describe("IndexedDB store", () => {
  it("boss responses round-trip, list and clear", async () => {
    const key = bossKey({ encounter: 1, difficulty: 5, metric: "speed", comp: "", mode: "include", top: 25 });
    expect(key).toBe("1|5|speed|-|include|25");
    expect(await getBoss(key)).toBeUndefined();
    const response = { encounter: { id: 1, name: "B", difficulty: 5 } } as BossResponse;
    expect(await putBoss({ key, response, savedAt: 42 })).toBe(true);
    expect(await getBoss(key)).toEqual({ key, response, savedAt: 42 });
    expect(await listBoss()).toHaveLength(1);
    await clearBoss();
    expect(await listBoss()).toEqual([]);
  });
  it("preferences", async () => {
    expect(await getPref("preset")).toBeUndefined();
    await setPref("preset", { comp: "6.1.1" });
    expect(await getPref("preset")).toEqual({ comp: "6.1.1" });
  });
  it("ago", () => {
    const now = 10 * 86_400_000;
    expect([0, 59, 300, 7200, 3 * 86_400].map((s) => ago(now - s * 1000, now))).toEqual(["just now", "just now", "5 min ago", "2 h ago", "3 d ago"]);
  });
});
