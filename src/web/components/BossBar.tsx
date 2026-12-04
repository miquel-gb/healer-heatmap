import { ActionIcon, Avatar, Loader, Text, Tooltip, UnstyledButton } from "@mantine/core";
import type { BossEstimate } from "../../shared/schema";
import { costLabel, costLevel } from "../cost";
import { bossIconUrl } from "../iconUrls";
import { ago, type StoredBoss } from "../store";
import { IconDownload, IconRefresh } from "./icons";

interface Props {
  encounters: Array<{ id: number; name: string }>;
  stored: ReadonlyMap<number, StoredBoss>;
  loading: ReadonlySet<number>;
  errors: ReadonlyMap<number, string>;
  selected: number | null;
  /** Estimated WCL points per boss for the current controls (absent while unknown). */
  estimates: ReadonlyMap<number, BossEstimate>;
  pointsLeft: number | null;
  onLoad: (id: number, refresh: boolean) => void;
  onSelect: (id: number) => void;
}

/**
 * Horizontal boss bar: nothing is downloaded until a boss is loaded. Clicking a
 * loaded boss shows it; clicking one not loaded yet loads it.
 */
export function BossBar({ encounters, stored, loading, errors, selected, estimates, pointsLeft, onLoad, onSelect }: Props) {
  return (
    <nav className="boss-bar" aria-label="Bosses">
      {encounters.map((e, i) => {
        const s = stored.get(e.id);
        const busy = loading.has(e.id);
        const err = errors.get(e.id);
        const est = estimates.get(e.id);
        // Not in the browser yet: say what loading it would cost (free = the server already has it)
        const level = est ? costLevel(est.points, pointsLeft) : null;
        const status = busy
          ? "Loading…"
          : err
            ? "Error"
            : s
              ? `${s.response.kills.length} kills · ${ago(s.savedAt)}`
              : est
                ? est.points <= 0
                  ? "Ready · free"
                  : `Load · ${costLabel(est.points)}`
                : "Not loaded";
        const statusColor = err
          ? "red.4"
          : s
            ? "blue.3"
            : level === "free"
              ? "teal.4"
              : level === "over"
                ? "red.4"
                : level === "high"
                  ? "yellow.4"
                  : "dimmed";
        const tip = err
          ? err
          : s
            ? `Update: re-requests the ranking and fetches new kills${est ? ` (${costLabel(est.refreshPoints)})` : ""}`
            : est
              ? est.points <= 0
                ? "Load: the server already has these kills (no Warcraft Logs points)"
                : `Load from Warcraft Logs (${costLabel(est.points)}${est.stored ? `; ${est.stored} kills already on the server` : ""})`
              : "Load";
        const cls = ["boss-tab", selected === e.id && "selected", s && "loaded", err && "failed"].filter(Boolean).join(" ");
        return (
          <div key={e.id} className={cls}>
            <UnstyledButton className="boss-main" title={e.name} onClick={() => (s ? onSelect(e.id) : onLoad(e.id, false))} disabled={busy}>
              <Avatar src={bossIconUrl(e.id)} alt="" size={34} radius="sm" className="boss-icon">
                {i + 1}
              </Avatar>
              <Text size="sm" fw={600} lineClamp={2} className="boss-title">
                {e.name}
              </Text>
              <Text size="xs" c={statusColor} truncate>
                {status}
              </Text>
            </UnstyledButton>
            <Tooltip label={tip} withArrow multiline maw={260}>
              <ActionIcon
                className="boss-action"
                variant={s ? "subtle" : "light"}
                color={err ? "red" : s ? "gray" : "blue"}
                size="sm"
                disabled={busy}
                aria-label={s ? `Update ${e.name}` : `Load ${e.name}`}
                onClick={() => onLoad(e.id, !!s)}
              >
                {busy ? <Loader size={12} /> : s ? <IconRefresh /> : <IconDownload />}
              </ActionIcon>
            </Tooltip>
          </div>
        );
      })}
    </nav>
  );
}
