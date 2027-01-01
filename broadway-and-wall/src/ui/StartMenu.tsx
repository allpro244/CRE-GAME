import { useEffect, useState, useSyncExternalStore } from "react";
import { riseNow, riseSubscribe } from "@/state/cityRise";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { cityList, cityName, ISLAND } from "@/citygen/index.mjs";
import { sizeName, devName } from "@/state/city";
import { version } from "../../package.json";
import { nth, usd } from "./format";
import { loadRuns } from "./RunRecords";
import { useLeaveGame } from "./LeaveGame";
import GameSetup from "./GameSetup";
import { VideoSettingsButton } from "./VideoSettings";
import { useNewLook } from "./look";
import TitlePage, { TitleArt } from "./TitlePage";

// What each part of putting the town up takes of the whole, by the clock (Great City, 2026-12-25: world.gd's WORLD line).
const UP: Record<string, [number, number, string]> = {
  ground: [0, 0.38, "ground"], streets: [0.38, 0.16, "streets"], buildings: [0.54, 0.4, "blocks"], last: [0.94, 0.05, "finishing"],
  changes: [0.99, 0.01, "changed blocks"],
};
/** THE WAIT, AS IT GOES: each line is what one part of the game has done of its work, told by that part (state/cityRise.ts).
 *  A part that cannot say how far it is sweeps instead of filling. */
function Rising() {
  const r = useSyncExternalStore(riseSubscribe, riseNow);
  const t = r.town && UP[r.town.at];
  const built = r.up ? 1 : t ? t[0] + t[1] * Math.min(1, r.town!.done / r.town!.of) : undefined;
  const count = r.town && r.town.of > 1 ? `${r.town.done.toLocaleString("en-US")} of ${r.town.of.toLocaleString("en-US")} ` : "";
  const rows: [string, string, number | undefined][] = [
    ["Lots", r.cut ? "Done" : "", r.cut ? 1 : undefined],
    ...(r.dealt === undefined ? [] : [["Market", r.dealt === 1 ? "Done" : r.cut ? "12 years of history" : "", r.dealt || undefined] as [string, string, number | undefined]]),
    ["City", r.up ? "Done" : t ? count + t[2] : "", built],
  ];
  return (
    <div className="start-rise">
      {rows.map(([name, note, done], i) => (
        <div key={name} className="start-rise-row">
          <span>{name}</span><i>{note}</i>
          <div className="start-bar">{(done !== undefined || i === 0 || r.cut) && <span className={done === undefined ? "" : "start-bar-done"} style={done === undefined ? undefined : { transform: `scaleX(${done})` }} />}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * THE START SCREEN (revamped 2026-10-22, owner: "the home screen could use a
 * revamp like the rest of the UI"). Three things, in the order a returning
 * player wants them: Continue, New game, and the saves. The record of past
 * runs sits under the saves. A first-time player has nothing to continue and
 * nothing saved, and is taken straight to the setup, whose defaults are the
 * standard game on the island.
 *
 * Nothing is generated until Break ground is pressed on the setup page.
 */
/** The save's city came out another way (store.ts continueRun): said before play, and the player decides. */
function TownOdd() {
  const odd = useStore((s) => s.townOdd);
  if (!odd) return null;
  const close = () => useStore.setState({ townOdd: null });
  return (
    <div className="modal-backdrop">
      <div className="modal" role="alertdialog" aria-label="This city has changed since the save">
        <div className="modal-title">This city has changed since the save</div>
        <div className="modal-sub">
          {odd.changed !== undefined && odd.of
            ? `${odd.changed.toLocaleString()} of ${odd.of.toLocaleString()} lots differ, ${odd.yours ? `${odd.yours.toLocaleString()} of them yours` : "none of them yours"}. `
            : "Its lots do not add up to the ones the save was played on. "}
          If you open it, buildings, tenants and rents may not match.
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" data-esc onClick={close}>Back</button>
          <button type="button" className="btn btn-sell" onClick={() => void useStore.getState().continueRun({ ...odd.run, anyway: true })}>Open anyway</button>
        </div>
      </div>
    </div>
  );
}

export default function StartMenu() {
  const phase = useStore((s) => s.phase);
  const resume = useStore((s) => s.resume);
  const building = useStore((s) => s.building);
  const loadError = useStore((s) => s.loadError);
  const continueRun = useStore((s) => s.continueRun);
  const slots = useStore((s) => s.slots);
  const [setup, setSetup] = useState(false);
  const [leave, leaveCard] = useLeaveGame();
  const late = useNewLook();
  useEffect(() => { if (phase === "menu") void useStore.getState().refreshSlots().catch(() => {}); }, [phase]);

  const islandName = (id: string) => cityList().find((c) => c.id === id)?.name ?? id;
  // A SAVED TOWN IS NAMED, even the generated one — the save carries its seed.
  const townName = (id: string, seed: number) => cityName(id, seed) || islandName(id);

  if (phase === "generating") {
    return (
      <div className={"start" + (late ? " title" : "")} aria-busy="true">
        {late && <TitleArt />}
        <div className="start-wait">
          <div className="start-title">{building ?? "Your city"}</div>
          <Rising />
          {building === cityName(ISLAND, 1) &&
            <div className="start-wait-line">Takes several minutes.</div>}
        </div>
      </div>
    );
  }

  const runs = loadRuns();
  const firstTime = phase === "menu" && !resume && runs.length === 0 && slots.length === 0;
  if (phase === "menu" && (setup || (firstTime && !late))) {
    return <GameSetup onBack={firstTime && !late ? undefined : () => setSetup(false)} />;
  }

  const saves = (
    <div className="hm-scroll"><table className="hm-table">
      <thead><tr><th>Name</th><th>Game</th><th className="num">Date</th><th className="num">Cash</th><th /></tr></thead>
      <tbody>
        {slots.map((m) => (
          <tr key={m.slot}>
            <td className="hm-slot">{m.slot}</td>
            <td className="hm-setup">{[m.over && "Game over", m.sandbox && "Sandbox", m.setup].filter(Boolean).join(", ")}</td>
            <td className="num">{monthLabel(m.month)}</td>
            <td className="num">{usd(m.cash)}</td>
            <td className="num"><button type="button" className="hm-load" disabled={phase !== "menu"} onClick={() => leave(() => void useStore.getState().openSlot(m.slot))}>Load</button></td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
  const best = (
    <table className="hm-table">
      <thead><tr><th>City</th><th>Game</th><th className="num">Years</th><th className="num">Peak net worth</th><th className="num">Best size rank</th></tr></thead>
      <tbody>
        {runs.slice(0, 5).map((r) => (
          <tr key={r.seed}>
            <td className="hm-slot">{r.town}</td>
            <td className="hm-setup">{[!r.over && "In progress", r.setup].filter(Boolean).join(", ")}{!!r.goals?.length && <div className="dim">{r.goals.map((g) => `Goal ${g.met ? "met" : "missed"} ${g.year}: ${g.name}`).join(", ")}</div>}</td>
            <td className="num">{r.years}</td>
            <td className="num">{usd(r.peakNw)}</td>
            <td className="num">{r.bestRank !== null ? `${nth(r.bestRank)} of ${r.of}` : "None"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  if (late) return (
    <TitlePage onNew={() => setSetup(true)} resumeName={resume ? townName(resume.island, resume.seed) : ""}
      load={(slots.length > 0 || runs.length > 0) && <>{slots.length > 0 && saves}{runs.length > 0 && <div className="page-section">Best games</div>}{runs.length > 0 && best}</>}>
      {leaveCard}
      {phase === "menu" && <TownOdd />}
    </TitlePage>
  );

  return (
    <div className="start hm">
      <div className="hm-wrap">
        <header className="hm-brand">
          <div className="start-title">Broadway &amp; Wall</div>
          {phase === "menu" && <VideoSettingsButton />}
        </header>

        {phase === "boot" ? (
          <div className="hm-boot">Loading</div>
        ) : (
          <div className="hm-grid">
            <section className="hm-play">
              {resume && (
                <button type="button" className="hm-continue" onClick={() => void continueRun()}>
                  <span className="hm-k">{resume.over ? "Last game" : "Continue"}</span>
                  <span className="hm-town">{townName(resume.island, resume.seed)}{resume.ironman && <span className="hm-chip">Ironman</span>}{resume.over && <span className="hm-chip">Game over</span>}</span>
                  <span className="hm-meta">{sizeName(resume.island, resume.size)}, {devName(resume.dev)}</span>
                  <span className="hm-stats">
                    <span><b>{monthLabel(resume.month)}</b><i>Date</i></span>
                    <span><b>{usd(resume.cash)}</b><i>Cash</i></span>
                  </span>
                  <span className="hm-go">{resume.over ? "See result" : "Resume"}</span>
                </button>
              )}
              <button type="button" className={"hm-new" + (resume && !resume.over ? "" : " hm-new-primary")} disabled={phase !== "menu"} onClick={() => setSetup(true)}>
                <span className="hm-k">New game</span>
              </button>
              {loadError && <div className="start-err">{loadError}</div>}
            </section>

            <section className="hm-side">
              <div className="hm-box">
                <div className="hm-box-head">Saves</div>
                {slots.length === 0 ? <div className="hm-none">No named saves</div> : saves}
              </div>
              {runs.length > 0 && (
                <div className="hm-box">
                  <div className="hm-box-head">Best games</div>
                  {best}
                </div>
              )}
            </section>
          </div>
        )}
        <footer className="hm-foot">Version {version}</footer>
      </div>
      {leaveCard}
      {phase === "menu" && <TownOdd />}
    </div>
  );
}
