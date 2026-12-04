import type { Association, CdAssociation } from "../../shared/analysis";
import { ordinal } from "../../shared/timeline";

/** "+2 s" / "−3 s" */
export function fmtDelay(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${s < 0 ? "−" : "+"}${Math.abs(s)} s`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Match({ a }: { a: Association }) {
  return (
    <>
      <b>{pct(a.share)}</b> near the {ordinal(a.nth)} {a.name}{" "}
      <span className="hint">
        {fmtDelay(a.delay.median)}
        {fmtDelay(a.delay.p25) !== fmtDelay(a.delay.p75) && ` (${fmtDelay(a.delay.p25)} to ${fmtDelay(a.delay.p75)})`} · {a.kills}{" "}
        {a.kills === 1 ? "kill" : "kills"}
      </span>
    </>
  );
}

interface Props {
  rows: CdAssociation[];
  selected: number | null;
  onSelect: (row: CdAssociation) => void;
  beforeS: number;
  afterS: number;
}

/** CD ↔ boss mechanic: for each CD, the boss ability use its casts sit closest to. */
export function AssociationTable({ rows, selected, onSelect, beforeS, afterS }: Props) {
  return (
    <>
      <h3>CD ↔ boss mechanic</h3>
      <p className="hint">
        For each cast, the closest use of a shown boss ability between {beforeS} s before and {afterS} s after it (delay = cast − mechanic;
        negative = cast before). Click a row to see it kill by kill below.
      </p>
      <table className="kills assoc">
        <thead>
          <tr>
            <th>CD</th>
            <th>Casts</th>
            <th>Most often near</th>
            <th>Also</th>
            <th>No mechanic</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.spellIdx} className={row.spellIdx === selected ? "selected" : undefined} onClick={() => onSelect(row)}>
              <td>
                {row.name} <span className="hint">{row.spec.replace("-", " ")}</span>
              </td>
              <td>{row.casts}</td>
              <td>{row.top[0] ? <Match a={row.top[0]} /> : <span className="hint">—</span>}</td>
              <td>
                {row.top.slice(1).map((a) => (
                  <div key={`${a.abilityIdx}:${a.nth}`}>
                    <Match a={a} />
                  </div>
                ))}
              </td>
              <td>{row.casts ? pct(row.unmatched / row.casts) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
