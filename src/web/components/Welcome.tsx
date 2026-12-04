import { Avatar, Badge, Group, Paper, SimpleGrid, Stack, Text, ThemeIcon, Title, UnstyledButton } from "@mantine/core";
import type { BossEstimate } from "../../shared/schema";
import { costLabel, costLevel } from "../cost";
import { bossIconUrl } from "../iconUrls";
import { ago, type StoredBoss } from "../store";

interface Props {
  raid: string;
  difficulty: string;
  /** Composition in words ("Restoration Shaman", "any composition"). */
  comp: string;
  encounters: Array<{ id: number; name: string }>;
  stored: ReadonlyMap<number, StoredBoss>;
  estimates: ReadonlyMap<number, BossEstimate>;
  pointsLeft: number | null;
  onOpen: (id: number) => void;
}

const LEVEL_COLOR = { free: "teal", ok: "gray", high: "yellow", over: "red" } as const;

/** First screen: what the app does, the three steps and the bosses of the raid as big cards. */
export function Welcome({ raid, difficulty, comp, encounters, stored, estimates, pointsLeft, onOpen }: Props) {
  const steps = [
    { title: "Raid and difficulty", text: `${raid} · ${difficulty}` },
    { title: "Healer composition", text: comp },
    { title: "Load a boss", text: "Its top kills are downloaded once and kept" },
  ];
  return (
    <Paper p="xl" withBorder className="welcome">
      <Stack gap="lg">
        <div>
          <Title order={2} size="h3">
            Where do the best raids use their healing cooldowns?
          </Title>
          <Text size="sm" c="dimmed" maw={720} mt={4}>
            Pick a composition and a boss: the app gathers the top kills from Warcraft Logs and lines up every healer cooldown with the boss
            timeline, the raid damage taken and each mechanic.
          </Text>
        </div>
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
          {steps.map((s, i) => (
            <Group key={s.title} gap="sm" wrap="nowrap" align="flex-start" className="welcome-step">
              <ThemeIcon radius="xl" size={26} variant="light">
                <Text size="sm" fw={700}>
                  {i + 1}
                </Text>
              </ThemeIcon>
              <div>
                <Text size="sm" fw={600}>
                  {s.title}
                </Text>
                <Text size="xs" c="dimmed">
                  {s.text}
                </Text>
              </div>
            </Group>
          ))}
        </SimpleGrid>
        <SimpleGrid cols={{ base: 2, sm: 3, lg: 5 }} spacing="sm">
          {encounters.map((e) => {
            const s = stored.get(e.id);
            const est = estimates.get(e.id);
            const level = est ? costLevel(est.points, pointsLeft) : null;
            return (
              <UnstyledButton
                key={e.id}
                className="welcome-boss"
                onClick={() => onOpen(e.id)}
                aria-label={`${s ? "Open" : "Load"} ${e.name}`}
              >
                <Avatar src={bossIconUrl(e.id)} alt="" size={56} radius="md" />
                <Text size="sm" fw={600} ta="center" lineClamp={2}>
                  {e.name}
                </Text>
                {s ? (
                  <Badge size="xs" variant="light" color="blue">
                    {s.response.kills.length} kills · {ago(s.savedAt)}
                  </Badge>
                ) : est && level ? (
                  <Badge size="xs" variant="light" color={LEVEL_COLOR[level]}>
                    {est.points <= 0 ? "free · on the server" : costLabel(est.points)}
                  </Badge>
                ) : (
                  <Badge size="xs" variant="light" color="gray">
                    not loaded
                  </Badge>
                )}
              </UnstyledButton>
            );
          })}
        </SimpleGrid>
        <Text size="xs" c="dimmed">
          Warcraft Logs allows a fixed number of API points per hour: the badge says what a first load costs (≈ estimate), and a boss
          already on the server is free.
        </Text>
      </Stack>
    </Paper>
  );
}
