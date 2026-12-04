import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import classesRaw from "../fixtures/classes.json";
import { buildCdCatalog } from "../../src/shared/cdCatalog";
import { normalizeClasses } from "../../src/server/zones";

const catalog = buildCdCatalog(parse(readFileSync(resolve(__dirname, "../../config/cds.yaml"), "utf8")));

describe("config/cds.yaml (reviewed in milestone 5)", () => {
  it("every key is a real class/spec of gameData", () => {
    const classes = normalizeClasses(classesRaw);
    for (const spec of new Set(catalog.spells.map((s) => s.spec))) {
      const [c, s] = spec.split("-");
      const cls = classes.find((x) => x.slug === c);
      expect(cls?.specs.some((x) => x.slug === s), spec).toBe(true);
    }
  });
  it("covers the healer specs seen in the fixtures' playerDetails, each with a raid cooldown", () => {
    const specs = new Set(catalog.spells.map((s) => s.spec));
    for (const f of ["fight-holypaladin-kill", "discover-cds-kill"]) {
      const raw = JSON.parse(readFileSync(resolve(__dirname, `../fixtures/${f}.json`), "utf8"));
      const pd = (raw.reportData ?? raw.fight.reportData).report.playerDetails.data.playerDetails;
      for (const h of pd.healers) expect(specs.has(`${h.type}-${h.specs[0].spec}`), h.type).toBe(true);
    }
    for (const spec of specs) {
      expect(catalog.spells.some((s) => s.spec === spec && s.kind === "raid_cd"), spec).toBe(true);
    }
  });
  it("one spell ID per catalog entry across specs", () => {
    expect(catalog.ids.length).toBe(catalog.spells.length);
  });
});
