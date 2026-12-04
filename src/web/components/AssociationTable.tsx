import { Button, Group, Table, Text, Title } from "@mantine/core";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { Association, CdAssociation } from "../../shared/analysis";
import { ordinal } from "../../shared/timeline";

/** "+2 s" / "−3 s" */
export function fmtDelay(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${s < 0 ? "−" : "+"}${Math.abs(s)} s`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Match({ a }: { a: Association }) {
  return (
    <>
      <b>{pct(a.share)}</b> near the {ordinal(a.nth)} {a.name}{" "}
      <Text span size="xs" c="dimmed">
        {fmtDelay(a.delay.median)}
        {fmtDelay(a.delay.p25) !== fmtDelay(a.delay.p75) && ` (${fmtDelay(a.delay.p25)} to ${fmtDelay(a.delay.p75)})`} · {a.kills}{" "}
        {a.kills === 1 ? "kill" : "kills"}
      </Text>
    </>
  );
}

interface Props {
  rows: CdAssociation[];
  selected: number | null;
  onSelect: (row: CdAssociation) => void;
  /** Spell icon URL by spell index. */
  iconOf: (spellIdx: number) => string | null;
  beforeS: number;
  afterS: number;
}

/** "Druid-Restoration" → "Druid" */
const classOf = (spec: string) => spec.split("-")[0] ?? spec;

export function SpellIcon({ url, size = 18 }: { url: string | null; size?: number }) {
  return url ? <img src={url} alt="" width={size} height={size} className="spell-icon" /> : null;
}

/**
 * CD ↔ boss mechanic: for each CD, the boss ability use its casts sit closest
 * to. Rows are grouped by class; each group folds.
 */
export function AssociationTable({ rows, selected, onSelect, iconOf, beforeS, afterS }: Props) {
  const groups = useMemo(() => {
    const m = new Map<string, CdAssociation[]>();
    for (const row of rows) m.set(classOf(row.spec), [...(m.get(classOf(row.spec)) ?? []), row]);
    return [...m];
  }, [rows]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  // A CD selected elsewhere (heatmap, strip plot) opens its class group
  useEffect(() => {
    const row = rows.find((x) => x.spellIdx === selected);
    if (!row) return;
    const cls = classOf(row.spec);
    setClosed((s) => {
      if (!s.has(cls)) return s;
      const n = new Set(s);
      n.delete(cls);
      return n;
    });
  }, [selected, rows]);
  const toggle = (c: string) =>
    setClosed((s) => {
      const n = new Set(s);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });

  return (
    <>
      <Group justify="space-between" align="flex-end">
        <Title order={3} size="h5">
          CD ↔ boss mechanic
        </Title>
        <Group gap={4}>
          <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setClosed(new Set())}>
            Expand all
          </Button>
          <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setClosed(new Set(groups.map(([c]) => c)))}>
            Collapse all
          </Button>
        </Group>
      </Group>
      <Text size="xs" c="dimmed" mb={6}>
        For each cast, the closest use of a shown boss ability between {beforeS} s before and {afterS} s after it (delay = cast − mechanic;
        negative = cast before). Click a row to see it kill by kill below.
      </Text>
      <Table highlightOnHover verticalSpacing={4} fz="xs" className="assoc">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>CD</Table.Th>
            <Table.Th>Casts</Table.Th>
            <Table.Th>Most often near</Table.Th>
            <Table.Th>Also</Table.Th>
            <Table.Th>No mechanic</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {groups.map(([cls, list]) => {
            const open = !closed.has(cls);
            const specs = [...new Set(list.map((x) => x.spec))];
            return (
              <Fragment key={cls}>
                <Table.Tr className="assoc-group" onClick={() => toggle(cls)} aria-expanded={open}>
                  <Table.Td colSpan={5}>
                    <Group gap={8} wrap="nowrap">
                      <span className={`chevron${open ? " open" : ""}`}>▸</span>
                      <Text size="sm" fw={700}>
                        {cls}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {specs.map((x) => x.split("-").slice(1).join(" ")).join(", ")} · {list.reduce((n, x) => n + x.casts, 0)} casts
                      </Text>
                      {!open && (
                        <Group gap={3} ml="xs">
                          {list.map((x) => (
                            <SpellIcon key={x.spellIdx} url={iconOf(x.spellIdx)} size={16} />
                          ))}
                        </Group>
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>
                {open &&
                  list.map((row) => (
                    <Table.Tr key={row.spellIdx} className={row.spellIdx === selected ? "selected" : undefined} onClick={() => onSelect(row)}>
                      <Table.Td>
                        <Group gap={6} wrap="nowrap" pl={18}>
                          <SpellIcon url={iconOf(row.spellIdx)} />
                          <div>
                            <Text size="xs" fw={600}>
                              {row.name}
                            </Text>
                            <Text size="xs" c="dimmed">
                              {row.spec.split("-").slice(1).join(" ")}
                            </Text>
                          </div>
                        </Group>
                      </Table.Td>
                      <Table.Td>{row.casts}</Table.Td>
                      <Table.Td>
                        {row.top[0] ? (
                          <Match a={row.top[0]} />
                        ) : (
                          <Text span size="xs" c="dimmed">
                            —
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td>
                        {row.top.slice(1).map((a) => (
                          <div key={`${a.abilityIdx}:${a.nth}`}>
                            <Match a={a} />
                          </div>
                        ))}
                      </Table.Td>
                      <Table.Td>{row.casts ? pct(row.unmatched / row.casts) : ""}</Table.Td>
                    </Table.Tr>
                  ))}
              </Fragment>
            );
          })}
        </Table.Tbody>
      </Table>
    </>
  );
}
