import { Button, Group, Progress, Text, Tooltip } from "@mantine/core";
import type { BudgetResponse } from "../../shared/schema";

interface Props {
  budget: BudgetResponse | null;
  checking: boolean;
  /** Asks WCL (~1 point) when the server does not know the state yet. */
  onCheck: () => void;
}

/** WCL points left this hour (the API allows a fixed number per hour; every load spends some). */
export function PointsMeter({ budget, checking, onCheck }: Props) {
  const left = budget?.pointsLeft ?? null;
  if (left == null) {
    return (
      <Group gap={6} className="points-meter" wrap="nowrap">
        <Text size="xs" c="dimmed">
          WCL points: unknown
        </Text>
        <Tooltip label="Asks Warcraft Logs (costs about 1 point)" withArrow>
          <Button size="compact-xs" variant="subtle" loading={checking} onClick={onCheck}>
            Check
          </Button>
        </Tooltip>
      </Group>
    );
  }
  const limit = budget?.limitPerHour ?? 3600;
  const pct = Math.max(0, Math.min(100, (left / limit) * 100));
  const color = pct > 50 ? "teal" : pct > 15 ? "yellow" : "red";
  const reset = budget?.resetInS != null ? `resets in ${Math.max(1, Math.round(budget.resetInS / 60))} min` : "";
  return (
    <Tooltip label={`Warcraft Logs API points left this hour (${left.toLocaleString()} of ${limit.toLocaleString()}) · ${reset}`} withArrow>
      <div className="points-meter">
        <Group justify="space-between" gap={8} wrap="nowrap">
          <Text size="xs" c="dimmed">
            WCL points
          </Text>
          <Text size="xs" fw={600} c={`${color}.4`}>
            {left.toLocaleString()}
          </Text>
        </Group>
        <Progress value={pct} color={color} size={4} radius="xl" />
        <Text size="xs" c="dimmed" ta="right">
          {reset}
        </Text>
      </div>
    </Tooltip>
  );
}
