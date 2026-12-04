import { Alert, Button, Code, Group, Loader, Paper, SegmentedControl, Select, Stack, Text, Title } from "@mantine/core";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildCompFilter } from "../shared/compFilter";
import type { HealerSpec, RankingMetric, ZonesResponse } from "../shared/schema";
import type { TimeMode } from "../shared/timeAxis";
import type { KillOrder } from "../shared/timeline";
import { fetchBoss, fetchZones, type BossParams } from "./api";
import { BossBar } from "./components/BossBar";
import { BossView } from "./components/BossView";
import { CompositionPicker, type CompCounts } from "./components/CompositionPicker";
import { IconTrash } from "./components/icons";
import { LayoutPanel } from "./components/LayoutPanel";
import { DEFAULT_LAYOUT, LAYOUT_PREF, normalizeLayout, type Layout } from "./layout";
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
  const [layout, setLayoutState] = useState<Layout>(DEFAULT_LAYOUT);
  const setLayout = useCallback((l: Layout) => {
    setLayoutState(l);
    void setPref(LAYOUT_PREF, l);
  }, []);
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
    getPref<unknown>(LAYOUT_PREF).then((l) => l && setLayoutState(normalizeLayout(l)));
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

  // The sticky sidebar sits right under the sticky top bar, whose height varies
  const topbar = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = topbar.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--topbar-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const raidData = useMemo(() => {
    const item = (z: (typeof raids)[number]) => ({ value: String(z.id), label: z.name });
    return [
      { group: "Current", items: raids.filter((z) => !z.frozen).map(item) },
      { group: "Older", items: raids.filter((z) => z.frozen).map(item) },
    ].filter((g) => g.items.length);
  }, [raids]);

  return (
    <div className="app">
      <header className="topbar" ref={topbar}>
        <div className="brand">
          <Title order={1} size="h3">
            Healer CD heatmap
          </Title>
          <Text size="xs" c="dimmed">
            Where healers use their cooldowns in the top kills of each boss · data from Warcraft Logs
          </Text>
        </div>
        {zone && (
          <BossBar
            encounters={zone.encounters}
            stored={stored}
            loading={loading}
            errors={errors}
            selected={selected}
            onLoad={load}
            onSelect={setSelected}
          />
        )}
      </header>

      {zonesError && (
        <Alert color="red" variant="light" m="md">
          Could not load raids: {zonesError}
        </Alert>
      )}
      {!zones && !zonesError && (
        <Group p="md" gap="xs">
          <Loader size="sm" /> <Text size="sm">Loading raids…</Text>
        </Group>
      )}

      {zones && (
        <div className="layout">
          <aside className="controls">
            <Stack gap="lg">
              <Section title="Raid">
                <Select
                  data={raidData}
                  value={zoneId == null ? null : String(zoneId)}
                  onChange={(v) => v && setZoneId(Number(v))}
                  searchable
                  allowDeselect={false}
                  maxDropdownHeight={360}
                  comboboxProps={{ withinPortal: true }}
                />
                <SegmentedControl
                  fullWidth
                  size="xs"
                  value={difficulty == null ? "" : String(difficulty)}
                  onChange={(v) => setDifficulty(Number(v))}
                  data={(zone?.difficulties ?? []).map((d) => ({ value: String(d.id), label: d.name }))}
                />
              </Section>

              <Section title="Ranking">
                <SegmentedControl
                  fullWidth
                  size="xs"
                  value={metric}
                  onChange={(v) => setMetric(v as RankingMetric)}
                  data={[
                    { value: "speed", label: "Speed" },
                    { value: "execution", label: "Execution" },
                  ]}
                />
                <SegmentedControl
                  fullWidth
                  size="xs"
                  value={String(top)}
                  onChange={(v) => setTop(Number(v))}
                  data={[10, 25, 50].map((n) => ({ value: String(n), label: `Top ${n}` }))}
                />
              </Section>

              <Section title="Healer composition">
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
                <Text size="xs" c="dimmed">
                  WCL filter: <Code>{comp || "(any)"}</Code>
                </Text>
              </Section>

              <Section title="View">
                <Field label="Time axis">
                  <SegmentedControl
                    fullWidth
                    size="xs"
                    value={timeMode}
                    onChange={(v) => setTimeMode(v as TimeMode)}
                    data={[
                      { value: "absolute", label: "Pull" },
                      { value: "percent", label: "% fight" },
                      { value: "phase", label: "Phase" },
                    ]}
                  />
                </Field>
                <Field label="Bin">
                  <SegmentedControl
                    fullWidth
                    size="xs"
                    value={String(binS)}
                    onChange={(v) => setBinS(Number(v))}
                    data={BINS.map((b) => ({ value: String(b), label: `${b} s` }))}
                  />
                </Field>
                <Field label="Kill order">
                  <SegmentedControl
                    fullWidth
                    size="xs"
                    value={order}
                    onChange={(v) => setOrder(v as KillOrder)}
                    data={[
                      { value: "rank", label: "Ranking" },
                      { value: "date", label: "Date" },
                    ]}
                  />
                </Field>
              </Section>

              <Section title="Main area">
                <LayoutPanel layout={layout} onChange={setLayout} />
              </Section>

              <Button
                variant="subtle"
                color="red"
                size="compact-sm"
                leftSection={<IconTrash />}
                onClick={() => {
                  void clearBoss();
                  setStored(new Map());
                  setSelected(null);
                }}
              >
                Clear browser cache
              </Button>
            </Stack>
          </aside>

          <main>
            {current ? (
              <BossView
                key={current.key}
                r={current.response}
                savedAt={current.savedAt}
                binS={binS}
                order={order}
                timeMode={timeMode}
                layout={layout}
                onIncludeMode={mode === "exact" ? () => setMode("include") : null}
              />
            ) : (
              <Paper className="empty" p="xl" withBorder>
                <Text c="dimmed" ta="center">
                  Pick a boss in the bar above to download its top kills with this composition.
                </Text>
              </Paper>
            )}
          </main>
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap={8}>
      <Text size="xs" fw={700} tt="uppercase" c="dimmed" lts={0.6}>
        {title}
      </Text>
      {children}
    </Stack>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack gap={4}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      {children}
    </Stack>
  );
}
