import { Avatar, Group, Loader, Paper, Stack, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { costLabel } from "../cost";
import { bossIconUrl } from "../iconUrls";
import type { Layout } from "../layout";
import { BossSkeleton } from "./BossSkeleton";

interface Props {
  encounter: { id: number; name: string };
  startedAt: number;
  /** Estimated points of this load, when known. */
  points: number | null;
  /** The boss view's blocks, to draw their placeholders in the same order. */
  layout: Layout;
}

/** What a load is doing while /api/boss works (it can take a while when kills come from WCL). */
export function LoadingPanel({ encounter, startedAt, points, layout }: Props) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  const step =
    points === 0
      ? "Reading the kills stored on the server…"
      : s < 4
        ? "Asking Warcraft Logs for the ranking…"
        : "Downloading kills: details, cooldown casts, boss events and damage taken…";
  return (
    <Stack gap="md">
      <Paper p="md" withBorder>
        <Group gap="md" wrap="nowrap">
          <Avatar src={bossIconUrl(encounter.id)} alt="" size={44} radius="md" />
          <div style={{ flex: 1 }}>
            <Title order={2} size="h4">
              {encounter.name}
            </Title>
            <Text size="sm" c="dimmed">
              {step}
            </Text>
          </div>
          <Stack gap={0} align="flex-end">
            <Group gap={8} wrap="nowrap">
              <Loader size="sm" type="oval" aria-label="Loading" />
              <Text size="xl" fw={700} ff="monospace">
                {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
              </Text>
            </Group>
            {points != null && (
              <Text size="xs" c="dimmed">
                {costLabel(points)}
              </Text>
            )}
          </Stack>
        </Group>
      </Paper>
      <BossSkeleton layout={layout} summary={false} />
    </Stack>
  );
}
