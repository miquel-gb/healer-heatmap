import { Table, Text, Title } from "@mantine/core";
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
  beforeS: number;
  afterS: number;
}

/** CD ↔ boss mechanic: for each CD, the boss ability use its casts sit closest to. */
export function AssociationTable({ rows, selected, onSelect, beforeS, afterS }: Props) {
  return (
    <>
      <Title order={3} size="h5">
        CD ↔ boss mechanic
      </Title>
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
          {rows.map((row) => (
            <Table.Tr
              key={row.spellIdx}
              className={row.spellIdx === selected ? "selected" : undefined}
              onClick={() => onSelect(row)}
            >
              <Table.Td>
                <Text span size="xs" fw={600}>
                  {row.name}
                </Text>{" "}
                <Text span size="xs" c="dimmed">
                  {row.spec.replace("-", " ")}
                </Text>
              </Table.Td>
              <Table.Td>{row.casts}</Table.Td>
              <Table.Td>{row.top[0] ? <Match a={row.top[0]} /> : <Text span size="xs" c="dimmed">—</Text>}</Table.Td>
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
        </Table.Tbody>
      </Table>
    </>
  );
}
