import { Group, Paper, Skeleton, Stack } from "@mantine/core";
import type { ReactNode } from "react";
import type { BlockId, Layout } from "../layout";

/**
 * Placeholder of the boss view while it loads: the same blocks, in the
 * sidebar's order and visibility, each shaped like its final content.
 */
export function BossSkeleton({ layout, summary = true }: { layout: Layout; summary?: boolean }) {
  return (
    <Stack gap="md" aria-busy="true" aria-label="Loading the boss view">
      {summary && (
        <Paper p="md" withBorder>
          <Group justify="space-between" align="flex-start">
            <Stack gap={8}>
              <Skeleton height={22} width={260} radius="sm" />
              <Skeleton height={12} width={340} radius="sm" />
              <Skeleton height={10} width={220} radius="sm" />
            </Stack>
            <Stack gap={8}>
              <Skeleton height={14} width={180} radius="sm" />
              <Skeleton height={14} width={200} radius="sm" />
            </Stack>
          </Group>
        </Paper>
      )}
      {layout
        .filter((b) => b.visible)
        .map((b) => (
          <Paper key={b.id} p="md" withBorder>
            {BLOCK[b.id]()}
          </Paper>
        ))}
    </Stack>
  );
}

const LABEL_W = 200;

/** A row label (icon + name) of the charts. */
const Label = ({ w = 120 }: { w?: number }) => (
  <Group gap={6} wrap="nowrap" justify="flex-end" w={LABEL_W} style={{ flex: "none" }}>
    <Skeleton height={10} width={w} radius="sm" />
    <Skeleton height={16} width={16} radius="sm" />
  </Group>
);

/** Heatmap-like row: scattered cells, the same pattern for a given seed. */
function CellsRow({ seed }: { seed: number }) {
  const cells = Array.from({ length: 6 }, (_, i) => ({ left: ((seed * 37 + i * 53) % 90) + 2, w: 2 + ((seed + i) % 4) }));
  return (
    <div style={{ position: "relative", flex: 1, height: 12 }}>
      {cells.map((c, i) => (
        <Skeleton key={i} height={12} radius={2} style={{ position: "absolute", left: `${c.left}%`, width: `${c.w}%` }} />
      ))}
    </div>
  );
}

function Title({ w = 160 }: { w?: number }) {
  return <Skeleton height={16} width={w} radius="sm" mb={10} />;
}

function TableRows({ rows, cols }: { rows: number; cols: number[] }) {
  return (
    <Stack gap={8}>
      {Array.from({ length: rows }, (_, r) => (
        <Group key={r} gap="md" wrap="nowrap">
          {cols.map((w, c) => (
            <Skeleton key={c} height={10} radius="sm" style={{ flex: w }} />
          ))}
        </Group>
      ))}
    </Stack>
  );
}

const BLOCK: Record<BlockId, () => ReactNode> = {
  timeline: () => (
    <Stack gap={6}>
      <Skeleton height={10} width="70%" radius="sm" mb={6} />
      {/* phases */}
      <Group gap={8} wrap="nowrap">
        <Group w={LABEL_W} justify="flex-end" style={{ flex: "none" }}>
          <Skeleton height={10} width={50} radius="sm" />
        </Group>
        <Group gap={2} wrap="nowrap" style={{ flex: 1 }}>
          <Skeleton height={20} radius={2} style={{ flex: 5 }} />
          <Skeleton height={20} radius={2} style={{ flex: 2 }} />
          <Skeleton height={20} radius={2} style={{ flex: 4 }} />
        </Group>
      </Group>
      {/* boss abilities */}
      {[0, 1, 2].map((r) => (
        <Group key={`b${r}`} gap={8} wrap="nowrap">
          <Label w={90} />
          <div style={{ position: "relative", flex: 1, height: 14 }}>
            {[8, 30, 47, 66, 85].slice(r, r + 3).map((x) => (
              <Skeleton key={x} circle height={12} style={{ position: "absolute", left: `${x + r * 4}%` }} />
            ))}
          </div>
        </Group>
      ))}
      {/* damage taken */}
      <Group gap={8} wrap="nowrap" mt={4}>
        <Group w={LABEL_W} justify="flex-end" style={{ flex: "none" }}>
          <Skeleton height={10} width={110} radius="sm" />
        </Group>
        <Skeleton height={56} radius="sm" style={{ flex: 1 }} />
      </Group>
      {/* heatmap */}
      <Stack gap={6} mt={6}>
        {Array.from({ length: 14 }, (_, r) => (
          <Group key={`h${r}`} gap={8} wrap="nowrap">
            <Label w={70 + ((r * 29) % 60)} />
            <CellsRow seed={r} />
          </Group>
        ))}
      </Stack>
      <Group gap={8} wrap="nowrap" mt={4}>
        <div style={{ width: LABEL_W, flex: "none" }} />
        <Skeleton height={14} radius="xl" style={{ flex: 1 }} />
      </Group>
    </Stack>
  ),
  kills: () => (
    <>
      <Title w={130} />
      <TableRows rows={8} cols={[0.4, 2, 1.2, 0.6, 6, 0.5]} />
    </>
  ),
  assoc: () => (
    <>
      <Title w={170} />
      <Stack gap={10}>
        {[0, 1, 2, 3].map((g) => (
          <Stack key={g} gap={6}>
            <Group gap={8}>
              <Skeleton height={14} width={14} radius="sm" />
              <Skeleton height={12} width={110} radius="sm" />
            </Group>
            <TableRows rows={2} cols={[2, 0.6, 3, 3, 1]} />
          </Stack>
        ))}
      </Stack>
    </>
  ),
  strip: () => (
    <>
      <Group mb={10}>
        <Skeleton height={16} width={90} radius="sm" />
        <Skeleton height={28} width={220} radius="sm" />
        <Skeleton height={28} width={220} radius="sm" />
      </Group>
      <Stack gap={6}>
        {Array.from({ length: 8 }, (_, r) => (
          <Group key={r} gap={8} wrap="nowrap">
            <Group w={LABEL_W} justify="flex-end" style={{ flex: "none" }}>
              <Skeleton height={10} width={80 + ((r * 23) % 50)} radius="sm" />
            </Group>
            <div style={{ position: "relative", flex: 1, height: 10 }}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} circle height={10} style={{ position: "absolute", left: `${(r * 17 + i * 31) % 95}%` }} />
              ))}
            </div>
          </Group>
        ))}
      </Stack>
    </>
  ),
  plan: () => (
    <>
      <Title w={150} />
      <Group mb={10}>
        <Skeleton height={8} width={240} radius="xl" />
        <Skeleton height={28} width={110} radius="sm" />
      </Group>
      <Skeleton height={120} radius="sm" />
    </>
  ),
};
