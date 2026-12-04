import { Button, Checkbox, Chip, CopyButton, Group, NumberInput, SimpleGrid, Slider, Stack, Table, Text, Textarea, TextInput, Title } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { buildPlan, mrtNote, mrtTime, specDisplay } from "../../shared/plan";
import type { BossResponse } from "../../shared/schema";
import { buildTimeAxis, type TimeMode } from "../../shared/timeAxis";
import { abilityTracks, buildHeatmap, ordinal } from "../../shared/timeline";
import { abilityIconUrl, classIconUrl } from "../iconUrls";
import { getPref, setPref } from "../store";
import { SpellIcon } from "./AssociationTable";

interface Props {
  r: BossResponse;
  timeMode: TimeMode;
  binS: number;
  /** Boss abilities shown in the timeline (the plan names the closest one). */
  showHidden: boolean;
}

const NAMES_PREF = "planNames";

/**
 * Draft CD plan from the top kills, as a Method Raid Tools note. MRT timers are
 * absolute or per phase, so the "% of the fight" axis falls back to absolute.
 */
export function PlanPanel({ r, timeMode, binS, showHidden }: Props) {
  const [minPct, setMinPct] = useState(50);
  const [externals, setExternals] = useState(false);
  const [details, setDetails] = useState(true);
  const [minKills, setMinKills] = useState(3);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    void getPref<Record<string, string>>(NAMES_PREF).then((n) => n && setNames(n));
  }, []);
  const setName = (spec: string, v: string) => {
    const next = { ...names, [spec]: v };
    setNames(next);
    void setPref(NAMES_PREF, next);
  };

  const mode: TimeMode = timeMode === "phase" ? "phase" : "absolute";
  const axis = useMemo(() => buildTimeAxis(r, mode, binS), [r, mode, binS]);
  const entries = useMemo(() => {
    const tracks = abilityTracks(r, axis).filter((t) => showHidden || t.show);
    const kinds = new Set(externals ? ["raid_cd", "external"] : ["raid_cd"]);
    const specs = new Set(r.specs.filter((x) => !excluded.has(x)));
    return buildPlan(r, buildHeatmap(r, axis), tracks, { minShare: minPct / 100, kinds, minKills, specs });
  }, [r, axis, showHidden, externals, minPct, minKills, excluded]);
  const specs = useMemo(() => [...new Set(entries.map((e) => e.spec))].sort(), [entries]);
  const killsWith = (spec: string) => r.kills.filter((k) => k.healers.some((h) => r.specs[h] === spec)).length;
  const title = `${r.encounter.name} · healer CDs from the top ${r.kills.length} kills`;
  const note = useMemo(() => mrtNote(axis, entries, { names, details, title }), [axis, entries, names, details, title]);

  return (
    <Stack gap="sm">
      <div>
        <Title order={3} size="h5">
          CD plan (MRT note)
        </Title>
        <Text size="xs" c="dimmed">
          Where the top kills use each CD: a window counts when at least {minPct}% of the kills with that spec cast it there; time = median
          cast. {mode === "phase" ? "Timers are per phase ({time:m:ss,pN}, N = Warcraft Logs phase id: check it against your boss mod)." : "Timers are from the pull."}
          {timeMode === "percent" && " MRT has no % timers, so this uses time since the pull."}
        </Text>
      </div>

      <Group gap="xl" align="flex-end">
        <Stack gap={2} w={260}>
          <Text size="xs" c="dimmed">
            Minimum share of kills: {minPct}%
          </Text>
          <Slider size="sm" min={20} max={90} step={5} value={minPct} onChange={setMinPct} label={(v) => `${v}%`} />
        </Stack>
        <NumberInput
          size="xs"
          w={120}
          label="Minimum kills"
          min={1}
          max={Math.max(1, r.kills.length)}
          value={minKills}
          onChange={(v) => setMinKills(Math.max(1, Number(v) || 1))}
        />
        <Checkbox size="xs" label="Include externals" checked={externals} onChange={(e) => setExternals(e.currentTarget.checked)} />
        <Checkbox size="xs" label="Mechanic and % in each line" checked={details} onChange={(e) => setDetails(e.currentTarget.checked)} />
      </Group>

      <Group gap={6}>
        <Text size="xs" c="dimmed">
          Specs:
        </Text>
        {r.specs.map((spec) => (
          <Chip
            key={spec}
            size="xs"
            checked={!excluded.has(spec)}
            onChange={(on) =>
              setExcluded((s) => {
                const n = new Set(s);
                if (on) n.delete(spec);
                else n.add(spec);
                return n;
              })
            }
          >
            <Group gap={4} wrap="nowrap">
              <img src={classIconUrl(spec)} alt="" width={14} height={14} className="spec-icon" />
              {specDisplay(spec)} <Text span size="xs" c="dimmed">({killsWith(spec)})</Text>
            </Group>
          </Chip>
        ))}
      </Group>

      {specs.length > 0 && (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="xs" verticalSpacing={6}>
          {specs.map((spec) => (
            <TextInput
              key={spec}
              size="xs"
              placeholder={specDisplay(spec)}
              value={names[spec] ?? ""}
              onChange={(e) => setName(spec, e.currentTarget.value)}
              leftSection={<img src={classIconUrl(spec)} alt="" width={16} height={16} className="spec-icon" />}
              aria-label={`Player for ${specDisplay(spec)}`}
            />
          ))}
        </SimpleGrid>
      )}

      {entries.length === 0 ? (
        <Text size="sm" c="dimmed">
          No CD reaches {minPct}% (and {minKills} kills) in any window. Lower the minimums or add specs.
        </Text>
      ) : (
        <Table verticalSpacing={3} fz="xs" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Time</Table.Th>
              <Table.Th>CD</Table.Th>
              <Table.Th>Who</Table.Th>
              <Table.Th>Near</Table.Th>
              <Table.Th>Kills</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {entries.map((e) => (
              <Table.Tr key={`${e.spellIdx}:${e.x}`}>
                <Table.Td>
                  <Text span size="xs" ff="monospace">
                    {axis.fmtLong(e.x)}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Group gap={6} wrap="nowrap">
                    <SpellIcon url={abilityIconUrl(r.spells[e.spellIdx]?.icon)} />
                    {e.name}
                  </Group>
                </Table.Td>
                <Table.Td>{names[e.spec]?.trim() || <Text span size="xs" c="dimmed">{specDisplay(e.spec)}</Text>}</Table.Td>
                <Table.Td>
                  {e.near ? (
                    <Text span size="xs" c="red.4">
                      {ordinal(e.near.nth)} {e.near.name} {e.near.deltaMs >= 0 ? "+" : "−"}
                      {Math.round(Math.abs(e.near.deltaMs) / 1000)} s
                    </Text>
                  ) : (
                    <Text span size="xs" c="dimmed">
                      —
                    </Text>
                  )}
                </Table.Td>
                <Table.Td>
                  {Math.round(e.share * 100)}% <Text span size="xs" c="dimmed">({e.kills})</Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}

      <Textarea
        label={
          <Group gap="xs">
            <Text size="xs">MRT note</Text>
            <Text size="xs" c="dimmed" ff="monospace">
              {entries[0] ? `${mrtTime(axis, entries[0])}{spell:id} Player - CD` : ""}
            </Text>
          </Group>
        }
        value={note}
        readOnly
        autosize
        minRows={4}
        maxRows={18}
        styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)", fontSize: 12 } }}
      />
      <Group>
        <CopyButton value={note}>
          {({ copied, copy }) => (
            <Button size="xs" variant={copied ? "light" : "filled"} color={copied ? "teal" : "blue"} onClick={copy}>
              {copied ? "Copied" : "Copy note"}
            </Button>
          )}
        </CopyButton>
        <Text size="xs" c="dimmed">
          Paste it in MRT → Note. Player names are saved in this browser.
        </Text>
      </Group>
    </Stack>
  );
}
