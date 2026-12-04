/** "free" for 0, else "≈N pts" (estimates are rough). */
export function costLabel(points: number): string {
  return points <= 0 ? "free" : `≈${Math.max(1, Math.round(points))} pts`;
}

/** Share of the hourly points left that a cost would take, as a severity. */
export function costLevel(points: number, pointsLeft: number | null): "free" | "ok" | "high" | "over" {
  if (points <= 0) return "free";
  if (pointsLeft == null) return "ok";
  if (points > pointsLeft) return "over";
  return points > pointsLeft * 0.25 ? "high" : "ok";
}
