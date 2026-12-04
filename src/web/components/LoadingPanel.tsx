import { Avatar, Group, Paper, Skeleton, Stack, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { costLabel } from "../cost";
import { bossIconUrl } from "../iconUrls";

interface Props {
  encounter: { id: number; name: string };
  startedAt: number;
  /** Estimated points of this load, when known. */
  points: number | null;
}

/** What a load is doing while /api/boss works (it can take a while when kills come from WCL). */
export function LoadingPanel({ encounter, startedAt, points }: Props) {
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
            <Text size="xl" fw={700} ff="monospace">
              {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
            </Text>
            {points != null && (
              <Text size="xs" c="dimmed">
                {costLabel(points)}
              </Text>
            )}
          </Stack>
        </Group>
      </Paper>
      <Paper p="md" withBorder>
        <Stack gap={6}>
          <Skeleton height={18} radius="sm" />
          <Skeleton height={44} radius="sm" />
          <Skeleton height={56} radius="sm" />
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} height={14} radius="sm" width={`${100 - ((i * 37) % 30)}%`} />
          ))}
        </Stack>
      </Paper>
    </Stack>
  );
}
