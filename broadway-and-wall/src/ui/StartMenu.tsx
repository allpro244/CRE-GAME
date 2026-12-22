import { useEffect, useState } from "react";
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
export default function StartMenu() {
  const phase = useStore((s) => s.phase);
  const resume = useStore((s) => s.resume);
  const building = useStore((s) => s.building);
  const loadError = useStore((s) => s.loadError);
  const continueRun = useStore((s) => s.continueRun);
  const slots = useStore((s) => s.slots);
  const [setup, setSetup] = useState(false);
  const [leave, leaveCard] = useLeaveGame();
  useEffect(() => { if (phase === "menu") void useStore.getState().refreshSlots().catch(() => {}); }, [phase]);

  const islandName = (id: string) => cityList().find((c) => c.id === id)?.name ?? id;
  // A SAVED TOWN IS NAMED, even the generated one — the save carries its seed.
  const townName = (id: string, seed: number) => cityName(id, seed) || islandName(id);

  if (phase === "generating") {
    return (
      <div className="start" aria-busy="true">
        <div className="start-wait">
          <div className="start-title">{building ?? "Your town"}</div>
          <div className="start-wait-line">{building === cityName(ISLAND, 1)
            ? "Drawing the island and filling its buildings. This takes minutes on a town this big; the game has not stopped."
            : "Drawing the streets and the lots."}</div>
          <div className="start-bar"><span /></div>
        </div>
      </div>
    );
  }

  const runs = loadRuns();
  const firstTime = phase === "menu" && !resume && runs.length === 0 && slots.length === 0;
  if (phase === "menu" && (setup || firstTime)) {
    return <GameSetup onBack={firstTime ? undefined : () => setSetup(false)} />;
  }

  return (
    <div className="start hm">
      <div className="hm-wrap">
        <header className="hm-brand">
          <div>
            <div className="start-title">Broadway &amp; Wall</div>
            <div className="hm-tag">Build a real estate firm. You have a hundred years.</div>
          </div>
          {phase === "menu" && <VideoSettingsButton />}
        </header>

        {phase === "boot" ? (
          <div className="hm-boot">Looking for a game&hellip;</div>
        ) : (
          <div className="hm-grid">
            <section className="hm-play">
              {resume && (
                <button type="button" className="hm-continue" onClick={() => void continueRun()}>
                  <span className="hm-k">{resume.over ? "Last game" : "Continue"}</span>
                  <span className="hm-town">{townName(resume.island, resume.seed)}{resume.ironman && <span className="hm-chip">ironman</span>}{resume.over && <span className="hm-chip">game over</span>}</span>
                  <span className="hm-meta mono">{sizeName(resume.island, resume.size)} · {devName(resume.dev)}</span>
                  <span className="hm-stats">
                    <span><b className="mono">{monthLabel(resume.month)}</b><i>date</i></span>
                    <span><b className="mono">{Math.floor(resume.month / 12) + 1}</b><i>year of play</i></span>
                    <span><b className="mono">{usd(resume.cash)}</b><i>cash</i></span>
                  </span>
                  <span className="hm-go">{resume.over ? "See the result ▸" : "Resume ▸"}</span>
                </button>
              )}
              <button type="button" className={"hm-new" + (resume && !resume.over ? "" : " hm-new-primary")} disabled={phase !== "menu"} onClick={() => setSetup(true)}>
                <span className="hm-k">New game</span>
                <span className="hm-new-line">A new island or Manhattan</span>
                <span className="hm-go">Set up ▸</span>
              </button>
              {loadError && <div className="start-err">{loadError}</div>}
            </section>

            <section className="hm-side">
              <div className="hm-box">
                <div className="hm-box-head">Saves<span className="hm-count mono">{slots.length}</span></div>
                {slots.length === 0 ? <div className="hm-none">No saves under a name yet</div> : (
                  <div className="hm-scroll"><table className="hm-table">
                    <thead><tr><th>Name</th><th className="num">Date</th><th className="num">Cash</th><th /></tr></thead>
                    <tbody>
                      {slots.map((m) => (
                        <tr key={m.slot} title={m.setup}>
                          <td className="hm-slot">{m.slot}{m.sandbox && <span className="hm-chip">sandbox</span>}{m.over && <span className="hm-chip">game over</span>}</td>
                          <td className="num mono">{monthLabel(m.month)}</td>
                          <td className="num mono">{usd(m.cash)}</td>
                          <td className="num"><button type="button" className="hm-load" disabled={phase !== "menu"} onClick={() => leave(() => void useStore.getState().openSlot(m.slot))}>Load</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
              </div>
              {runs.length > 0 && (
                <div className="hm-box">
                  <div className="hm-box-head">Best games</div>
                  <table className="hm-table">
                    <thead><tr><th>Town</th><th className="num">Years</th><th className="num">Peak net worth</th><th className="num" title="The highest place your firm held among the town's firms by size">Best size rank</th></tr></thead>
                    <tbody>
                      {runs.slice(0, 5).map((r) => (
                        <tr key={r.seed} title={r.setup ?? undefined}>
                          <td className="hm-slot">{r.town}{r.ironman && <span className="hm-chip">ironman</span>}{!r.over && <span className="hm-chip" title="This game has not ended">still open</span>}</td>
                          <td className="num mono">{r.years}</td>
                          <td className="num mono">{usd(r.peakNw)}</td>
                          <td className="num mono">{r.bestRank !== null ? `${nth(r.bestRank)} / ${r.of}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
        <footer className="hm-foot mono">Version {version} · the economy is different in every game</footer>
      </div>
      {leaveCard}
    </div>
  );
}
