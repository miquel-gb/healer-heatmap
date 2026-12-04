import { ActionIcon, Button, Group, SegmentedControl, Stack, Text, UnstyledButton } from "@mantine/core";
import type { HealerSpec } from "../../shared/schema";
import { classIconUrl } from "../iconUrls";
import { IconMinus, IconPlus } from "./icons";

export type CompCounts = Record<string, number>; // spec label → count (0 = not required)

interface Props {
  specs: HealerSpec[];
  counts: CompCounts;
  mode: "include" | "exact";
  onChange: (counts: CompCounts) => void;
  onMode: (mode: "include" | "exact") => void;
  onSavePreset: () => void;
  onLoadPreset: (() => void) | null;
}

/** Healer spec counts + Include/Exact. In Include mode a count > 0 just means "at least one". */
export function CompositionPicker({ specs, counts, mode, onChange, onMode, onSavePreset, onLoadPreset }: Props) {
  const set = (label: string, n: number) => onChange({ ...counts, [label]: Math.max(0, Math.min(5, n)) });
  return (
    <Stack gap={8}>
      <SegmentedControl
        fullWidth
        size="xs"
        value={mode}
        onChange={(v) => onMode(v as "include" | "exact")}
        data={[
          { value: "include", label: "Includes" },
          { value: "exact", label: "Exact" },
        ]}
      />
      <Text size="xs" c="dimmed">
        {mode === "include" ? "Kills with at least these healers" : "Exactly these healers and nothing else"}
      </Text>
      <Stack gap={2}>
        {specs.map((s) => {
          const n = counts[s.label] ?? 0;
          const name = `${s.specName} ${s.className}`;
          return (
            <Group key={s.label} gap={6} wrap="nowrap" className={`comp-spec${n ? " on" : ""}`}>
              {/* Clicking the name toggles the spec on/off */}
              <UnstyledButton className="comp-name" onClick={() => set(s.label, n ? 0 : 1)}>
                <Group gap={8} wrap="nowrap">
                  <img src={classIconUrl(s.label)} alt="" width={20} height={20} className={`spec-icon${n ? "" : " off"}`} />
                  <Text size="sm" fw={n ? 600 : 400} c={n ? undefined : "dimmed"} truncate>
                    {name}
                  </Text>
                </Group>
              </UnstyledButton>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`fewer ${name}`} disabled={!n} onClick={() => set(s.label, n - 1)}>
                <IconMinus />
              </ActionIcon>
              <Text size="sm" w={18} ta="center" fw={600} c={n ? "blue.3" : "dimmed"}>
                {mode === "include" && n ? "✓" : n}
              </Text>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`more ${name}`}
                onClick={() => set(s.label, mode === "include" && n ? n : n + 1)}
              >
                <IconPlus />
              </ActionIcon>
            </Group>
          );
        })}
      </Stack>
      <Group gap={6}>
        <Button size="compact-xs" variant="default" onClick={() => onChange({})}>
          Any
        </Button>
        <Button size="compact-xs" variant="default" onClick={onSavePreset}>
          Save as guild preset
        </Button>
        {onLoadPreset && (
          <Button size="compact-xs" variant="light" onClick={onLoadPreset}>
            Guild preset
          </Button>
        )}
      </Group>
    </Stack>
  );
}
