import { useMemo, useState } from "react";
import type { BossResponse } from "../../shared/schema";
import { abilityTracks, buildHeatmap, fmtTime, killUrl, orderKills, phaseBands, type KillOrder } from "../../shared/timeline";
import { ago } from "../store";
import { TimelineChart } from "./TimelineChart";

interface Props {
  r: BossResponse;
  savedAt: number;
  binS: number;
  order: KillOrder;
  onIncludeMode: (() => void) | null;
}

export function BossView({ r, savedAt, binS, order, onIncludeMode }: Props) {
  const [showHidden, setShowHidden] = useState(false);
  const heatmap = useMemo(() => buildHeatmap(r, binS), [r, binS]);
  const phases = useMemo(() => phaseBands(r), [r]);
  const allTracks = useMemo(() => abilityTracks(r), [r]);
  const tracks = useMemo(() => allTracks.filter((t) => showHidden || t.show), [allTracks, showHidden]);
  const chartInput = useMemo(() => ({ r, heatmap, phases, tracks }), [r, heatmap, phases, tracks]);
  const kills = orderKills(r, order);
  const n = r.kills.length;
  const m = r.meta;
  const compText = m.filter ? (m.mode === "exact" ? "exact composition" : "composition includes the chosen specs") : "any composition";

  return (
    <section className="boss-view">
      <header>
        <h2>
          {r.encounter.name} <small>{m.metric === "speed" ? "Speed" : "Execution"}</small>
        </h2>
        <p className="summary">
          <b>{n} kills</b> · {compText}
          {m.filter && <code> {m.filter}</code>} · ranking {ago(Date.parse(m.rankingFetchedAt))} · loaded {ago(savedAt)}
          {m.rejected > 0 && ` · ${m.rejected} dropped by the composition check`}
        </p>
        {n < m.top && (
          <p className="warn">
            Only {n} of {m.top} kills match this composition.
            {onIncludeMode && (
              <button type="button" onClick={onIncludeMode}>
                Switch to Includes
              </button>
            )}
          </p>
        )}
        {n > 0 && n < 10 && <p className="warn">Fewer than 10 kills: the heatmap is not very representative.</p>}
        {m.warnings.map((w) => (
          <p key={w} className="warn">
            {w}
          </p>
        ))}
      </header>

      {n > 0 && (
        <>
          <div className="chart-tools">
            <label>
              <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Hidden boss abilities (
              {allTracks.length - allTracks.filter((t) => t.show).length})
            </label>
            <span className="hint">Colour = % of kills that used the CD in that window · numbers on red dots = 1st, 2nd… use · scroll to zoom</span>
          </div>
          <TimelineChart {...chartInput} />
        </>
      )}

      <h3>Kills {order === "date" ? "(by date, oldest first)" : "(by ranking)"}</h3>
      {order === "date" && <p className="hint">Best kill of each guild, ordered by date — not the first kills in the world.</p>}
      <table className="kills">
        <thead>
          <tr>
            <th>#</th>
            <th>Guild</th>
            <th>Date</th>
            <th>Time</th>
            <th>Healers</th>
            <th>Log</th>
          </tr>
        </thead>
        <tbody>
          {kills.map((i) => {
            const k = r.kills[i]!;
            return (
              <tr key={`${k.code}-${k.fid}`}>
                <td>{k.rank}</td>
                <td>
                  {k.guild ?? "?"} <span className="hint">{k.region}</span>
                </td>
                <td>{new Date(k.date).toISOString().slice(0, 10)}</td>
                <td>{fmtTime(k.dur)}</td>
                <td>{k.healers.map((s, h) => `${k.names[h]} (${r.specs[s]!.replace("-", " ")})`).join(", ")}</td>
                <td>
                  <a href={killUrl(k.code, k.fid)} target="_blank" rel="noopener">
                    WCL
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
