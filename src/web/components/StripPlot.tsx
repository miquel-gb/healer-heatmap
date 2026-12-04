import { useMemo } from "react";
import { stripRows } from "../../shared/analysis";
import type { BossResponse } from "../../shared/schema";
import type { TimeAxis } from "../../shared/timeAxis";
import { killUrl, type HeatmapRow, type PhaseBand } from "../../shared/timeline";
import { buildStripOption, killLabel, stripHeight } from "../stripOption";
import { EChart } from "./TimelineChart";

interface Props {
  r: BossResponse;
  axis: TimeAxis;
  phases: PhaseBand[];
  kills: number[];
  cds: HeatmapRow[];
  abilities: Array<{ idx: number; name: string }>;
  spellIdx: number | null;
  abilityIdx: number | null;
  onSpell: (i: number) => void;
  onAbility: (i: number | null) => void;
}

/** One row per kill: casts of one CD (dots) and uses of one boss ability (red ticks). */
export function StripPlot({ r, axis, phases, kills, cds, abilities, spellIdx, abilityIdx, onSpell, onAbility }: Props) {
  const rows = useMemo(() => stripRows(r, axis, kills, spellIdx, abilityIdx), [r, axis, kills, spellIdx, abilityIdx]);
  const spellName = r.spells[spellIdx ?? -1]?.name ?? "";
  const abilityName = abilityIdx == null ? null : (r.bossAbilities[abilityIdx]?.name ?? null);
  const option = useMemo(
    () => buildStripOption({ r, axis, rows, phases, spellName, abilityName }),
    [r, axis, rows, phases, spellName, abilityName],
  );
  const byLabel = useMemo(() => new Map(kills.map((k) => [killLabel(r.kills[k]!), r.kills[k]!])), [r, kills]);
  const withCast = rows.filter((x) => x.casts.length).length;

  return (
    <>
      <h3>Per kill</h3>
      <div className="strip-tools">
        <label>
          CD{" "}
          <select value={spellIdx ?? ""} onChange={(e) => onSpell(Number(e.target.value))}>
            {cds.map((c) => (
              <option key={c.spellIdx} value={c.spellIdx}>
                {c.name} ({c.spec.replace("-", " ")})
              </option>
            ))}
          </select>
        </label>
        <label>
          Boss ability{" "}
          <select value={abilityIdx ?? ""} onChange={(e) => onAbility(e.target.value === "" ? null : Number(e.target.value))}>
            <option value="">(none)</option>
            {abilities.map((a) => (
              <option key={a.idx} value={a.idx}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <span className="hint">
          Cast in {withCast} of {rows.length} kills · blue = cast, red = boss ability · click a guild to open the log
        </span>
      </div>
      <EChart
        option={option}
        height={stripHeight(rows.length)}
        onClick={(p) => {
          const k = p.componentType === "yAxis" ? byLabel.get(String(p.value)) : undefined;
          if (k) window.open(killUrl(k.code, k.fid), "_blank", "noopener");
        }}
      />
    </>
  );
}
