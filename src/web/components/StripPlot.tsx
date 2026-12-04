import { Group, Select, Text, Title } from "@mantine/core";
import { useMemo } from "react";
import { stripRows } from "../../shared/analysis";
import type { BossResponse } from "../../shared/schema";
import type { TimeAxis } from "../../shared/timeAxis";
import { killUrl, type HeatmapRow, type PhaseBand } from "../../shared/timeline";
import { buildStripOption, killLabel, stripHeight } from "../stripOption";
import { abilityIconUrl } from "../iconUrls";
import { SpellIcon } from "./AssociationTable";
import { EChart } from "./TimelineChart";

interface Props {
  r: BossResponse;
  axis: TimeAxis;
  phases: PhaseBand[];
  kills: number[];
  cds: HeatmapRow[];
  abilities: Array<{ idx: number; name: string }>;
  spellIdx: number | null;
  abilityIdx: number | null;
  onSpell: (i: number) => void;
  onAbility: (i: number | null) => void;
}

/** One row per kill: casts of one CD (dots) and uses of one boss ability (red ticks). */
export function StripPlot({ r, axis, phases, kills, cds, abilities, spellIdx, abilityIdx, onSpell, onAbility }: Props) {
  const rows = useMemo(() => stripRows(r, axis, kills, spellIdx, abilityIdx), [r, axis, kills, spellIdx, abilityIdx]);
  const spellName = r.spells[spellIdx ?? -1]?.name ?? "";
  const abilityName = abilityIdx == null ? null : (r.bossAbilities[abilityIdx]?.name ?? null);
  const option = useMemo(
    () => buildStripOption({ r, axis, rows, phases, spellName, abilityName }),
    [r, axis, rows, phases, spellName, abilityName],
  );
  const byLabel = useMemo(() => new Map(kills.map((k) => [killLabel(r.kills[k]!), r.kills[k]!])), [r, kills]);
  const withCast = rows.filter((x) => x.casts.length).length;

  return (
    <>
      <Title order={3} size="h5">
        Per kill
      </Title>
      <Group gap="md" align="flex-end" my={6}>
        <Select
          size="xs"
          label="CD"
          w={280}
          value={spellIdx == null ? null : String(spellIdx)}
          onChange={(v) => v != null && onSpell(Number(v))}
          allowDeselect={false}
          searchable
          data={cds.map((c) => ({ value: String(c.spellIdx), label: `${c.name} (${c.spec.replace("-", " ")})` }))}
          leftSection={<SpellIcon url={abilityIconUrl(r.spells[spellIdx ?? -1]?.icon)} />}
          renderOption={({ option }) => (
            <Group gap={8} wrap="nowrap">
              <SpellIcon url={abilityIconUrl(r.spells[Number(option.value)]?.icon)} />
              <Text size="xs">{option.label}</Text>
            </Group>
          )}
        />
        <Select
          size="xs"
          label="Boss ability"
          w={240}
          value={abilityIdx == null ? null : String(abilityIdx)}
          onChange={(v) => onAbility(v == null ? null : Number(v))}
          placeholder="(none)"
          clearable
          data={abilities.map((a) => ({ value: String(a.idx), label: a.name }))}
          leftSection={abilityIdx == null ? undefined : <SpellIcon url={abilityIconUrl(r.bossAbilities[abilityIdx]?.icon)} />}
          renderOption={({ option }) => (
            <Group gap={8} wrap="nowrap">
              <SpellIcon url={abilityIconUrl(r.bossAbilities[Number(option.value)]?.icon)} />
              <Text size="xs">{option.label}</Text>
            </Group>
          )}
        />
        <Text size="xs" c="dimmed" pb={6}>
          Cast in {withCast} of {rows.length} kills · blue = cast, red = boss ability · click a guild to open the log
        </Text>
      </Group>
      <EChart
        option={option}
        height={stripHeight(rows.length)}
        onClick={(p) => {
          const k = p.componentType === "yAxis" ? byLabel.get(String(p.value)) : undefined;
          if (k) window.open(killUrl(k.code, k.fid), "_blank", "noopener");
        }}
      />
    </>
  );
}
