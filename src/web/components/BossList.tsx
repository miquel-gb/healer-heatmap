import { ago, type StoredBoss } from "../store";

interface Props {
  encounters: Array<{ id: number; name: string }>;
  stored: ReadonlyMap<number, StoredBoss>;
  loading: ReadonlySet<number>;
  errors: ReadonlyMap<number, string>;
  selected: number | null;
  onLoad: (id: number, refresh: boolean) => void;
  onSelect: (id: number) => void;
}

/** One row per boss: nothing is downloaded until its button is pressed. */
export function BossList({ encounters, stored, loading, errors, selected, onLoad, onSelect }: Props) {
  return (
    <ul className="boss-list">
      {encounters.map((e) => {
        const s = stored.get(e.id);
        const busy = loading.has(e.id);
        return (
          <li key={e.id} className={selected === e.id ? "selected" : ""}>
            <button type="button" className="boss-name" disabled={!s} onClick={() => onSelect(e.id)}>
              {e.name}
            </button>
            <span className="boss-status">
              {busy ? "loading…" : s ? `${s.response.kills.length} kills · loaded ${ago(s.savedAt)}` : "not loaded"}
              {errors.get(e.id) && <span className="error"> · {errors.get(e.id)}</span>}
            </span>
            <button type="button" disabled={busy} onClick={() => onLoad(e.id, !!s)}>
              {s ? "Update" : "Load"}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
