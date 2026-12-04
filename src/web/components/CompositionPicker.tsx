import type { HealerSpec } from "../../shared/schema";

export type CompCounts = Record<string, number>; // spec label → count (0 = not required)

interface Props {
  specs: HealerSpec[];
  counts: CompCounts;
  mode: "include" | "exact";
  onChange: (counts: CompCounts) => void;
  onMode: (mode: "include" | "exact") => void;
  onSavePreset: () => void;
  onLoadPreset: (() => void) | null;
}

/** Healer spec counts + Include/Exact. In Include mode a count > 0 just means "at least one". */
export function CompositionPicker({ specs, counts, mode, onChange, onMode, onSavePreset, onLoadPreset }: Props) {
  const set = (label: string, n: number) => onChange({ ...counts, [label]: Math.max(0, Math.min(5, n)) });
  return (
    <fieldset className="comp">
      <legend>Healer composition</legend>
      <div className="comp-specs">
        {specs.map((s) => {
          const n = counts[s.label] ?? 0;
          return (
            <div key={s.label} className={`comp-spec${n ? " on" : ""}`}>
              <span className="comp-name">
                {s.specName} {s.className}
              </span>
              <button type="button" aria-label={`fewer ${s.specName} ${s.className}`} onClick={() => set(s.label, n - 1)} disabled={!n}>
                −
              </button>
              <span className="comp-count">{mode === "include" && n ? "✓" : n}</span>
              <button type="button" aria-label={`more ${s.specName} ${s.className}`} onClick={() => set(s.label, mode === "include" && n ? n : n + 1)}>
                +
              </button>
            </div>
          );
        })}
      </div>
      <div className="comp-actions">
        <label>
          <input type="radio" checked={mode === "include"} onChange={() => onMode("include")} /> Includes (at least these)
        </label>
        <label>
          <input type="radio" checked={mode === "exact"} onChange={() => onMode("exact")} /> Exact (these and nothing else)
        </label>
        <button type="button" onClick={() => onChange({})}>Any</button>
        <button type="button" onClick={onSavePreset}>Save as guild preset</button>
        {onLoadPreset && (
          <button type="button" onClick={onLoadPreset}>
            Guild preset
          </button>
        )}
      </div>
    </fieldset>
  );
}
