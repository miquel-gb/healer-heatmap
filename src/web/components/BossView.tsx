import { Alert, Anchor, Badge, Button, Checkbox, Code, Group, Paper, Stack, Table, Text, Title } from "@mantine/core";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { cdAssociations, DEFAULT_ASSOC_WINDOW } from "../../shared/analysis";
import type { BossResponse } from "../../shared/schema";
import { buildTimeAxis, type TimeMode } from "../../shared/timeAxis";
import { damageCurve, killsWithDamage } from "../../shared/damage";
import { abilityTracks, buildHeatmap, fmtTime, killUrl, orderKills, phaseBands, type KillOrder } from "../../shared/timeline";
import { abilityIconUrl, classIconUrl } from "../iconUrls";
import { specDisplay } from "../../shared/plan";
import { heatColor } from "../specColors";
import type { BlockId, Layout } from "../layout";
import { ago } from "../store";
import { AssociationTable } from "./AssociationTable";
import { PlanPanel } from "./PlanPanel";
import { StripPlot } from "./StripPlot";
import { TimelineChart } from "./TimelineChart";
import type { ChartSelection } from "../chartOption";
import { isZoomed, resetZoom, useZoom } from "../zoom";
import { SpellIcon } from "./AssociationTable";

const MODE_HINT: Record<TimeMode, string> = {
  absolute: "Time since the pull; phase bands at their median start (shade = p25–p75)",
  percent: "% of each kill's duration, to compare kills of different length",
  phase: "One column per phase; the clock restarts when the phase starts in each kill; boss uses counted per phase",
};

interface Props {
  r: BossResponse;
  savedAt: number;
  binS: number;
  order: KillOrder;
  timeMode: TimeMode;
  layout: Layout;
  onIncludeMode: (() => void) | null;
}

export function BossView({ r, savedAt, binS, order, timeMode, layout, onIncludeMode }: Props) {
  const [showHidden, setShowHidden] = useState(false);
  const [showDamage, setShowDamage] = useState(true);
  const [hoverKill, setHoverKill] = useState<number | null>(null);
  const [selection, setSelection] = useState<ChartSelection | null>(null);
  const [onlySelected, setOnlySelected] = useState(false);
  const [stripSpell, setStripSpell] = useState<number | null>(null);
  const [stripAbility, setStripAbility] = useState<number | null | undefined>(undefined);
  const axis = useMemo(() => buildTimeAxis(r, timeMode, binS), [r, timeMode, binS]);
  const heatmap = useMemo(() => buildHeatmap(r, axis), [r, axis]);
  const phases = useMemo(() => phaseBands(r, axis), [r, axis]);
  const allTracks = useMemo(() => abilityTracks(r, axis), [r, axis]);
  const tracks = useMemo(() => allTracks.filter((t) => showHidden || t.show), [allTracks, showHidden]);
  const withDamage = useMemo(() => killsWithDamage(r), [r]);
  const damage = useMemo(() => (showDamage && withDamage ? damageCurve(r, axis) : []), [r, axis, showDamage, withDamage]);
  const chartInput = useMemo(() => ({ r, heatmap, phases, tracks, damage }), [r, heatmap, phases, tracks, damage]);
  const kills = useMemo(() => orderKills(r, order), [r, order]);
  // A clicked cell belongs to one axis: a new axis keeps only the selected CD
  useEffect(() => setSelection((s) => (s && s.bin != null ? { spellIdx: s.spellIdx, bin: null, kills: null } : s)), [axis]);
  useEffect(() => setSelection(null), [r]);
  // A new boss starts unzoomed; a new time mode or bin keeps the zoom (zoom.ts)
  useEffect(() => resetZoom(), [r]);
  const zoom = useZoom();
  const zoomed = isZoomed(zoom);
  const selKills = useMemo(() => new Set(selection?.kills ?? []), [selection]);
  const selBin = selection?.bin != null ? axis.bins[selection.bin] : undefined;
  const shownKills = onlySelected && selection?.kills ? kills.filter((i) => selKills.has(i)) : kills;

  // Boss abilities that happened in these kills and are shown
  const shownAbilities = useMemo(() => {
    const seen = new Set(r.bossEvents.map((e) => e[1]));
    return r.bossAbilities.map((a, idx) => ({ idx, name: a.name, show: a.show })).filter((a) => seen.has(a.idx) && (showHidden || a.show));
  }, [r, showHidden]);
  const assoc = useMemo(
    () =>
      cdAssociations(
        r,
        heatmap.rows.map((x) => x.spellIdx),
        new Set(shownAbilities.map((a) => a.idx)),
      ),
    [r, heatmap, shownAbilities],
  );
  const spell = stripSpell ?? heatmap.rows[0]?.spellIdx ?? null;
  const ability = stripAbility !== undefined ? stripAbility : (assoc.find((a) => a.spellIdx === spell)?.top[0]?.abilityIdx ?? null);
  const n = r.kills.length;
  const m = r.meta;
  const compText = m.filter ? (m.mode === "exact" ? "exact composition" : "composition includes the chosen specs") : "any composition";

  const blocks: Record<BlockId, ReactNode> = {
    timeline: n > 0 && (
      <Paper p="md" withBorder>
        {zoomed && (
          <Group justify="flex-end" mb={-4}>
            <Button size="compact-xs" variant="light" onClick={resetZoom}>
              Reset zoom ({axis.fmtLong((axis.max * zoom.start) / 100)} – {axis.fmt((axis.max * zoom.end) / 100)})
            </Button>
          </Group>
        )}
        <Text size="xs" c="dimmed" mb={4}>
          {MODE_HINT[timeMode]} · boss abilities: icon at the median use (badge = 1st, 2nd…), bar = p25–p75 · heatmap: colour = spec,
          brighter = more kills used the CD there · hover an ability to see its uses across the chart · click a cell to select its kills ·
          scroll to zoom
        </Text>
        <Group gap="md" mb={4} className="spec-legend">
          {r.specs
            .filter((spec) => heatmap.rows.some((row) => row.spec === spec))
            .map((spec) => (
              <Group key={spec} gap={6} wrap="nowrap">
                <img src={classIconUrl(spec)} alt="" width={14} height={14} className="spec-icon" />
                <Text size="xs">{specDisplay(spec)}</Text>
                <span
                  className="spec-ramp"
                  style={{ background: `linear-gradient(90deg, ${heatColor(spec, 0.05)}, ${heatColor(spec, 0.5)}, ${heatColor(spec, 1)})` }}
                />
              </Group>
            ))}
          <Text size="xs" c="dimmed">
            0% → 100% of kills
          </Text>
        </Group>
        <TimelineChart
          input={chartInput}
          hoverKill={hoverKill}
          selection={selection}
          onSelect={(sel) => {
            setSelection(sel);
            setStripSpell(sel?.spellIdx ?? null);
            setStripAbility(undefined);
          }}
        />
      </Paper>
    ),
    assoc: n > 0 && (
      <Paper p="md" withBorder>
        <AssociationTable
          rows={assoc}
          selected={spell}
          iconOf={(i) => abilityIconUrl(r.spells[i]?.icon)}
          beforeS={DEFAULT_ASSOC_WINDOW.beforeMs / 1000}
          afterS={DEFAULT_ASSOC_WINDOW.afterMs / 1000}
          onSelect={(row) => {
            setSelection({ spellIdx: row.spellIdx, bin: null, kills: null });
            setStripSpell(row.spellIdx);
            setStripAbility(row.top[0]?.abilityIdx ?? null);
          }}
        />
      </Paper>
    ),
    plan: n > 0 && (
      <Paper p="md" withBorder>
        <PlanPanel r={r} timeMode={timeMode} binS={binS} showHidden={showHidden} />
      </Paper>
    ),
    strip: n > 0 && spell != null && (
      <Paper p="md" withBorder>
        <StripPlot
          r={r}
          axis={axis}
          phases={phases}
          kills={kills}
          cds={heatmap.rows}
          abilities={shownAbilities}
          spellIdx={spell}
          abilityIdx={ability}
          onSpell={(i) => {
            setSelection({ spellIdx: i, bin: null, kills: null });
            setStripSpell(i);
            setStripAbility(undefined);
          }}
          onAbility={setStripAbility}
        />
      </Paper>
    ),
    kills: (
      <Paper p="md" withBorder>
        <Group justify="space-between" align="baseline" mb={4}>
          <Title order={3} size="h5">
            Kills {order === "date" ? "(by date, oldest first)" : "(by ranking)"}
          </Title>
          <Text size="xs" c="dimmed">
            Hover a kill to mark its casts on the heatmap (yellow dots) · click a heatmap cell to find its kills
          </Text>
        </Group>
        {order === "date" && (
          <Text size="xs" c="dimmed" mb={4}>
            Best kill of each guild, ordered by date — not the first kills in the world.
          </Text>
        )}
        {selection?.kills && selBin && (
          <Alert color="yellow" variant="light" p={6} mb={6}>
            <Group gap="sm" wrap="nowrap">
              <SpellIcon url={abilityIconUrl(r.spells[selection.spellIdx]?.icon)} />
              <Text size="xs">
                <b>{r.spells[selection.spellIdx]?.name}</b> at {axis.fmtLong(selBin.from)} – {axis.fmt(selBin.to)}: used in{" "}
                <b>{selection.kills.length}</b> kills (highlighted)
              </Text>
              <Checkbox size="xs" label="Only these" checked={onlySelected} onChange={(e) => setOnlySelected(e.currentTarget.checked)} />
              <Button size="compact-xs" variant="subtle" color="gray" ml="auto" onClick={() => setSelection(null)}>
                Clear
              </Button>
            </Group>
          </Alert>
        )}
        <Table striped highlightOnHover verticalSpacing={4} fz="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>#</Table.Th>
              <Table.Th>Guild</Table.Th>
              <Table.Th>Date</Table.Th>
              <Table.Th>Time</Table.Th>
              <Table.Th>Healers</Table.Th>
              <Table.Th>Log</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shownKills.map((i) => {
              const k = r.kills[i]!;
              return (
                <Table.Tr
                  key={`${k.code}-${k.fid}`}
                  className={[hoverKill === i && "kill-hover", selKills.has(i) && "kill-selected"].filter(Boolean).join(" ") || undefined}
                  onMouseEnter={() => setHoverKill(i)}
                  onMouseLeave={() => setHoverKill((h) => (h === i ? null : h))}
                >
                  <Table.Td>{k.rank}</Table.Td>
                  <Table.Td>
                    {k.guild ?? "?"}{" "}
                    <Text span size="xs" c="dimmed">
                      {k.region}
                    </Text>
                  </Table.Td>
                  <Table.Td>{new Date(k.date).toISOString().slice(0, 10)}</Table.Td>
                  <Table.Td>{fmtTime(k.dur)}</Table.Td>
                  <Table.Td>{k.healers.map((s, h) => `${k.names[h]} (${r.specs[s]!.replace("-", " ")})`).join(", ")}</Table.Td>
                  <Table.Td>
                    <Anchor href={killUrl(k.code, k.fid)} target="_blank" rel="noopener" size="xs">
                      WCL
                    </Anchor>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Paper>
    ),
  };

  return (
    <Stack gap="md" className="boss-view">
      <Paper p="md" withBorder>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <div>
            <Group gap="xs" align="baseline">
              <Title order={2} size="h3">
                {r.encounter.name}
              </Title>
              <Badge variant="light" size="sm">
                {m.metric === "speed" ? "Speed" : "Execution"}
              </Badge>
            </Group>
            <Text size="sm" mt={4}>
              <b>{n} kills</b> · {compText}
              {m.filter && <Code ml={4}>{m.filter}</Code>}
            </Text>
            <Text size="xs" c="dimmed">
              Ranking {ago(Date.parse(m.rankingFetchedAt))} · loaded {ago(savedAt)}
              {m.rejected > 0 && ` · ${m.rejected} dropped by the composition check`}
            </Text>
          </div>
          {n > 0 && (
            <Stack gap={6}>
              <Checkbox
                size="xs"
                checked={showHidden}
                onChange={(e) => setShowHidden(e.currentTarget.checked)}
                label={`Hidden boss abilities (${allTracks.length - allTracks.filter((t) => t.show).length})`}
              />
              <Checkbox
                size="xs"
                checked={showDamage && withDamage > 0}
                disabled={!withDamage}
                onChange={(e) => setShowDamage(e.currentTarget.checked)}
                label={withDamage ? `Raid damage taken (${withDamage} kills)` : "Raid damage taken (update the boss to get it)"}
              />
            </Stack>
          )}
        </Group>
        {(n < m.top || (n > 0 && n < 10) || m.warnings.length > 0) && (
          <Stack gap={6} mt="sm">
            {n < m.top && (
              <Alert color="yellow" variant="light" p="xs">
                <Group gap="sm">
                  <Text size="sm">
                    Only {n} of {m.top} kills match this composition.
                  </Text>
                  {onIncludeMode && (
                    <Button size="compact-xs" variant="light" color="yellow" onClick={onIncludeMode}>
                      Switch to Includes
                    </Button>
                  )}
                </Group>
              </Alert>
            )}
            {n > 0 && n < 10 && (
              <Alert color="yellow" variant="light" p="xs">
                <Text size="sm">Fewer than 10 kills: the heatmap is not very representative.</Text>
              </Alert>
            )}
            {m.warnings.map((w) => (
              <Alert key={w} color="orange" variant="light" p="xs">
                <Text size="sm">{w}</Text>
              </Alert>
            ))}
          </Stack>
        )}
      </Paper>

      {layout
        .filter((b) => b.visible)
        .map((b) => (
          <Fragment key={b.id}>{blocks[b.id]}</Fragment>
        ))}
    </Stack>
  );
}
