import { useCallback, useEffect, useMemo, useState } from "react";
import { buildCompFilter } from "../shared/compFilter";
import type { HealerSpec, RankingMetric, ZonesResponse } from "../shared/schema";
import type { TimeMode } from "../shared/timeAxis";
import type { KillOrder } from "../shared/timeline";
import { fetchBoss, fetchZones, type BossParams } from "./api";
import { BossList } from "./components/BossList";
import { BossView } from "./components/BossView";
import { CompositionPicker, type CompCounts } from "./components/CompositionPicker";
import { defaultRaid, listRaids } from "./raids";
import { bossKey, clearBoss, getBoss, getPref, putBoss, setPref, type StoredBoss } from "./store";

const BINS = [2, 5, 10, 15];

/** Composition counts → WCL filter (IDs from /api/zones, never hardcoded). */
export function compToFilter(specs: readonly HealerSpec[], counts: CompCounts, mode: "include" | "exact"): string {
  const terms = specs
    .filter((s) => (counts[s.label] ?? 0) > 0)
    .map((s) => ({ classId: s.classId, specId: s.specId, count: counts[s.label] }));
  return terms.length ? buildCompFilter(terms, mode) : "";
}

export function App() {
  const [zones, setZones] = useState<ZonesResponse | null>(null);
  const [zonesError, setZonesError] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState<number | null>(null);
  const [difficulty, setDifficulty] = useState<number | null>(null);
  const [metric, setMetric] = useState<RankingMetric>("speed");
  const [counts, setCounts] = useState<CompCounts>({});
  const [mode, setMode] = useState<"include" | "exact">("include");
  const [top, setTop] = useState(25);
  const [order, setOrder] = useState<KillOrder>("rank");
  const [binS, setBinS] = useState(5);
  const [timeMode, setTimeMode] = useState<TimeMode>("absolute");
  const [preset, setPreset] = useState<{ counts: CompCounts; mode: "include" | "exact" } | undefined>();

  const [stored, setStored] = useState<Map<number, StoredBoss>>(new Map());
  const [loading, setLoading] = useState<Set<number>>(new Set());
  const [errors, setErrors] = useState<Map<number, string>>(new Map());
  const [selected, setSelected] = useState<number | null>(null);

  // Only /api/zones is requested at start-up; bosses load on demand
  useEffect(() => {
    fetchZones()
      .then((z) => {
        setZones(z);
        const raid = defaultRaid(listRaids(z));
        if (raid) {
          setZoneId(raid.id);
          setDifficulty(Math.max(...raid.difficulties.map((d) => d.id)));
        }
      })
      .catch((e: unknown) => setZonesError(e instanceof Error ? e.message : String(e)));
    getPref<{ counts: CompCounts; mode: "include" | "exact" }>("preset").then((p) => {
      setPreset(p);
      if (p) {
        setCounts(p.counts);
        setMode(p.mode);
      }
    });
  }, []);

  const raids = useMemo(() => (zones ? listRaids(zones) : []), [zones]);
  const zone = raids.find((z) => z.id === zoneId) ?? null;
  const healerSpecs = zones?.healerSpecs ?? [];
  const comp = useMemo(() => compToFilter(healerSpecs, counts, mode), [healerSpecs, counts, mode]);
  const params = useCallback(
    (encounter: number): BossParams => ({ encounter, difficulty: difficulty ?? 0, metric, comp, mode, top }),
    [difficulty, metric, comp, mode, top],
  );

  // What is already in the browser for the current controls
  useEffect(() => {
    if (!zone || difficulty == null) return;
    let cancelled = false;
    Promise.all(zone.encounters.map(async (e) => [e.id, await getBoss(bossKey(params(e.id)))] as const)).then((rows) => {
      if (cancelled) return;
      setStored(new Map(rows.filter((r): r is readonly [number, StoredBoss] => !!r[1])));
    });
    return () => {
      cancelled = true;
    };
  }, [zone, difficulty, params]);

  const load = useCallback(
    async (encounter: number, refresh: boolean) => {
      const p = params(encounter);
      setLoading((s) => new Set(s).add(encounter));
      setErrors((m) => {
        const n = new Map(m);
        n.delete(encounter);
        return n;
      });
      try {
        const response = await fetchBoss(p, refresh);
        const entry = { key: bossKey(p), response, savedAt: Date.now() };
        await putBoss(entry);
        setStored((m) => new Map(m).set(encounter, entry));
        setSelected(encounter);
      } catch (e) {
        setErrors((m) => new Map(m).set(encounter, e instanceof Error ? e.message : String(e)));
      } finally {
        setLoading((s) => {
          const n = new Set(s);
          n.delete(encounter);
          return n;
        });
      }
    },
    [params],
  );

  const current = selected != null ? stored.get(selected) : undefined;

  return (
    <div className="app">
      <header className="top">
        <h1>Healer CD heatmap</h1>
        <p className="hint">Where healers use their cooldowns in the top kills of each boss · data from Warcraft Logs</p>
      </header>

      {zonesError && <p className="error">Could not load raids: {zonesError}</p>}
      {!zones && !zonesError && <p>Loading raids…</p>}

      {zones && (
        <div className="layout">
          <aside className="controls">
            <label>
              Raid
              <select value={zoneId ?? ""} onChange={(e) => setZoneId(Number(e.target.value))}>
                {raids.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                    {z.frozen ? " (old)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Difficulty
              <select value={difficulty ?? ""} onChange={(e) => setDifficulty(Number(e.target.value))}>
                {(zone?.difficulties ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ranking
              <select value={metric} onChange={(e) => setMetric(e.target.value as RankingMetric)}>
                <option value="speed">Speed</option>
                <option value="execution">Execution</option>
              </select>
            </label>
            <label>
              Kills
              <select value={top} onChange={(e) => setTop(Number(e.target.value))}>
                {[10, 25, 50].map((n) => (
                  <option key={n} value={n}>
                    Top {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Order
              <select value={order} onChange={(e) => setOrder(e.target.value as KillOrder)}>
                <option value="rank">By ranking</option>
                <option value="date">By date (oldest first)</option>
              </select>
            </label>
            <label>
              Time axis
              <select value={timeMode} onChange={(e) => setTimeMode(e.target.value as TimeMode)}>
                <option value="absolute">Since the pull</option>
                <option value="percent">% of the fight</option>
                <option value="phase">By phase</option>
              </select>
            </label>
            <label>
              Bin
              <select value={binS} onChange={(e) => setBinS(Number(e.target.value))}>
                {BINS.map((b) => (
                  <option key={b} value={b}>
                    {b} s
                  </option>
                ))}
              </select>
            </label>
            <CompositionPicker
              specs={healerSpecs}
              counts={counts}
              mode={mode}
              onChange={setCounts}
              onMode={setMode}
              onSavePreset={() => {
                const p = { counts, mode };
                setPreset(p);
                void setPref("preset", p);
              }}
              onLoadPreset={
                preset
                  ? () => {
                      setCounts(preset.counts);
                      setMode(preset.mode);
                    }
                  : null
              }
            />
            <p className="hint">
              Filter: <code>{comp || "(any)"}</code>
            </p>
            <button
              type="button"
              className="link"
              onClick={() => {
                void clearBoss();
                setStored(new Map());
                setSelected(null);
              }}
            >
              Clear browser cache
            </button>
          </aside>

          <main>
            {zone && (
              <BossList
                encounters={zone.encounters}
                stored={stored}
                loading={loading}
                errors={errors}
                selected={selected}
                onLoad={load}
                onSelect={setSelected}
              />
            )}
            {current ? (
              <BossView
                key={current.key}
                r={current.response}
                savedAt={current.savedAt}
                binS={binS}
                order={order}
                timeMode={timeMode}
                onIncludeMode={mode === "exact" ? () => setMode("include") : null}
              />
            ) : (
              <p className="hint empty">Press “Load” on a boss to download its top kills with this composition.</p>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
