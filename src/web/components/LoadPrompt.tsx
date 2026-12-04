import { Avatar, Badge, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import type { BossEstimate } from "../../shared/schema";
import { costLabel, costLevel } from "../cost";
import { bossIconUrl } from "../iconUrls";

interface Props {
  encounter: { id: number; name: string };
  estimate: BossEstimate | null;
  pointsLeft: number | null;
  compWords: string;
  onLoad: () => void;
  onBack: () => void;
}

const LEVEL_COLOR = { free: "teal", ok: "gray", high: "yellow", over: "red" } as const;

/** A selected boss that is not in this browser yet (e.g. from a shared link): loading it is the user's call. */
export function LoadPrompt({ encounter, estimate, pointsLeft, compWords, onLoad, onBack }: Props) {
  const level = estimate ? costLevel(estimate.points, pointsLeft) : null;
  return (
    <Paper p="xl" withBorder>
      <Stack gap="md" align="center" ta="center">
        <Avatar src={bossIconUrl(encounter.id)} alt="" size={72} radius="md" />
        <div>
          <Title order={2} size="h3">
            {encounter.name}
          </Title>
          <Text size="sm" c="dimmed">
            {compWords}
          </Text>
        </div>
        {estimate && level && (
          <Badge variant="light" color={LEVEL_COLOR[level]}>
            {estimate.points <= 0
              ? "Free: the server already has these kills"
              : `${costLabel(estimate.points)} of Warcraft Logs${estimate.stored ? ` · ${estimate.stored} kills already on the server` : ""}`}
          </Badge>
        )}
        <Group>
          <Button onClick={onLoad}>Load {encounter.name}</Button>
          <Button variant="subtle" color="gray" onClick={onBack}>
            All bosses
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
