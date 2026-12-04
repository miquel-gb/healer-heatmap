import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { bundledCatalogs } from "../../src/server/catalogs";
import { GENERATED_PATH, renderCatalogs } from "../../src/tools/genCatalogs";
import { loadBossCatalogs, loadCdCatalog } from "../../src/tools/catalog";

const root = resolve(__dirname, "../..");

describe("bundled catalogs", () => {
  it("src/server/generated/catalogs.ts is up to date with config/*.yaml (run `pnpm gen:catalogs`)", () => {
    expect(readFileSync(resolve(root, GENERATED_PATH), "utf8")).toBe(renderCatalogs(root));
  });
  it("match what the tools load from YAML", () => {
    const b = bundledCatalogs();
    expect(b.cds.version).toBe(loadCdCatalog(resolve(root, "config/cds.yaml")).version);
    const fromYaml = loadBossCatalogs(resolve(root, "config/bosses"));
    expect([...b.bosses.keys()].sort()).toEqual([...fromYaml.keys()].sort());
    for (const [id, c] of fromYaml) expect(b.bosses.get(id)?.version).toBe(c.version);
  });
});
