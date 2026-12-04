import { ActionIcon, Avatar, Loader, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { bossIconUrl } from "../iconUrls";
import { ago, type StoredBoss } from "../store";
import { IconDownload, IconRefresh } from "./icons";

interface Props {
  encounters: Array<{ id: number; name: string }>;
  stored: ReadonlyMap<number, StoredBoss>;
  loading: ReadonlySet<number>;
  errors: ReadonlyMap<number, string>;
  selected: number | null;
  onLoad: (id: number, refresh: boolean) => void;
  onSelect: (id: number) => void;
}

/**
 * Horizontal boss bar: nothing is downloaded until a boss is loaded. Clicking a
 * loaded boss shows it; clicking one not loaded yet loads it.
 */
export function BossBar({ encounters, stored, loading, errors, selected, onLoad, onSelect }: Props) {
  return (
    <nav className="boss-bar" aria-label="Bosses">
      {encounters.map((e, i) => {
        const s = stored.get(e.id);
        const busy = loading.has(e.id);
        const err = errors.get(e.id);
        const status = busy ? "Loading…" : err ? "Error" : s ? `${s.response.kills.length} kills · ${ago(s.savedAt)}` : "Not loaded";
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
              <Text size="xs" c={err ? "red.4" : s ? "blue.3" : "dimmed"} truncate>
                {status}
              </Text>
            </UnstyledButton>
            <Tooltip label={err ?? (s ? "Update (new kills since the last load)" : "Load")} withArrow multiline maw={260}>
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
