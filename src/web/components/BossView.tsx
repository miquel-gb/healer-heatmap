import { useMemo, useState } from "react";
import { cdAssociations, DEFAULT_ASSOC_WINDOW } from "../../shared/analysis";
import type { BossResponse } from "../../shared/schema";
import { buildTimeAxis, type TimeMode } from "../../shared/timeAxis";
import { abilityTracks, buildHeatmap, fmtTime, killUrl, orderKills, phaseBands, type KillOrder } from "../../shared/timeline";
import { ago } from "../store";
import { AssociationTable } from "./AssociationTable";
import { StripPlot } from "./StripPlot";
import { TimelineChart } from "./TimelineChart";

const MODE_HINT: Record<TimeMode, string> = {
  absolute: "Time since the pull; phase bands at their median start (shade = p25–p75)",
  percent: "% of each kill's duration, to compare kills of different length",
  phase: "One column per phase; the clock restarts when the phase starts in each kill; boss uses counted per phase",
};

interface Props {
  r: BossResponse;
  savedAt: number;
  binS: number;
  order: KillOrder;
  timeMode: TimeMode;
  onIncludeMode: (() => void) | null;
}

export function BossView({ r, savedAt, binS, order, timeMode, onIncludeMode }: Props) {
  const [showHidden, setShowHidden] = useState(false);
  const [stripSpell, setStripSpell] = useState<number | null>(null);
  const [stripAbility, setStripAbility] = useState<number | null | undefined>(undefined);
  const axis = useMemo(() => buildTimeAxis(r, timeMode, binS), [r, timeMode, binS]);
  const heatmap = useMemo(() => buildHeatmap(r, axis), [r, axis]);
  const phases = useMemo(() => phaseBands(r, axis), [r, axis]);
  const allTracks = useMemo(() => abilityTracks(r, axis), [r, axis]);
  const tracks = useMemo(() => allTracks.filter((t) => showHidden || t.show), [allTracks, showHidden]);
  const chartInput = useMemo(() => ({ r, heatmap, phases, tracks }), [r, heatmap, phases, tracks]);
  const kills = useMemo(() => orderKills(r, order), [r, order]);

  // Boss abilities that happened in these kills and are shown
  const shownAbilities = useMemo(() => {
    const seen = new Set(r.bossEvents.map((e) => e[1]));
    return r.bossAbilities.map((a, idx) => ({ idx, name: a.name, show: a.show })).filter((a) => seen.has(a.idx) && (showHidden || a.show));
  }, [r, showHidden]);
  const assoc = useMemo(
    () => cdAssociations(r, heatmap.rows.map((x) => x.spellIdx), new Set(shownAbilities.map((a) => a.idx))),
    [r, heatmap, shownAbilities],
  );
  const spell = stripSpell ?? heatmap.rows[0]?.spellIdx ?? null;
  const ability = stripAbility !== undefined ? stripAbility : (assoc.find((a) => a.spellIdx === spell)?.top[0]?.abilityIdx ?? null);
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
            <span className="hint">{MODE_HINT[timeMode]} · colour = % of kills that used the CD in that window · numbers on red dots = 1st, 2nd… use · scroll to zoom</span>
          </div>
          <TimelineChart {...chartInput} />
          <AssociationTable
            rows={assoc}
            selected={spell}
            beforeS={DEFAULT_ASSOC_WINDOW.beforeMs / 1000}
            afterS={DEFAULT_ASSOC_WINDOW.afterMs / 1000}
            onSelect={(row) => {
              setStripSpell(row.spellIdx);
              setStripAbility(row.top[0]?.abilityIdx ?? null);
            }}
          />
          {spell != null && (
            <StripPlot
              r={r}
              axis={axis}
              phases={phases}
              kills={kills}
              cds={heatmap.rows}
              abilities={shownAbilities}
              spellIdx={spell}
              abilityIdx={ability}
              onSpell={(i) => {
                setStripSpell(i);
                setStripAbility(undefined);
              }}
              onAbility={setStripAbility}
            />
          )}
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
