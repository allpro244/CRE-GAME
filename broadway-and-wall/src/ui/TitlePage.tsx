import { useState, type ReactNode } from "react";
import { useStore } from "@/state/store";
import { monthLabel } from "@/shared/types";
import { GODOT, quitProgram } from "@/godot/bridge";
import { usd } from "./format";
import { LookSwitch, SoundSwitch, ThemePicker } from "./panels/MiscPages";
import { VideoSettings } from "./VideoSettings";
import town from "./title/town.webp";
import towers from "./title/towers.webp";
import licenses from "./title/licenses.txt?raw";

/**
 * THE GAME'S NAME, STANDING BEHIND ITS TOWERS. The town is a picture of the game's own (Bramley Sound, High), 16 to 9; the
 * towers that stand in front of the letters are cut out of it, and the name between them is type, sharp at any size.
 */
export function TitleArt() {
  return (
    <div className="title-art" aria-hidden="true">
      <img src={town} alt="" draggable={false} />
      <svg viewBox="0 0 1920 1080"><text x="960" y="264" textAnchor="middle">Broadway &amp; Wall</text></svg>
      <img className="title-towers" src={towers} alt="" draggable={false} />
    </div>
  );
}

/** What stands in front of the title: a card with one way out. */
function Card({ title, close, wide, children }: { title: string; close: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
      <div className={"modal title-card" + (wide ? " title-card-wide" : "")} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={(el) => { if (el && !el.contains(document.activeElement)) el.focus(); }}>
        <div className="modal-title">{title}</div>
        {children}
        <div className="modal-actions"><button type="button" className="btn btn-primary" data-esc onClick={close}>Close</button></div>
      </div>
    </div>
  );
}

const MADE_WITH: [string, string, string][] = [
  ["Godot Engine", "Draws the city", "MIT"],
  ["godot_wry, godot-rust", "The panels and the engine inside it", "MIT, MPL 2.0"],
  ["React, Zustand, three.js, earcut", "The panels", "MIT, ISC"],
  ["Source Serif 4, Public Sans, Inter", "Typefaces", "SIL OFL 1.1"],
  ["Lucide, Phosphor", "Icons", "ISC, MIT"],
  ["Poly Haven", "Brick, stone and street textures", "CC0"],
  ["MakeHuman", "The people on the street", "CC0"],
  ["Kevin MacLeod (incompetech.com)", "Music: Cool Vibes, Samba Isobel, Poppers and Prosecco, Smooth Lovin, Backed Vibes (clean), Past Sadness, I Knew a Guy, Night on the Docks - Piano", "CC BY 4.0"],
  ["lazymonk, SpliceSound, overmedium, steaq, SoundsLikeYukon, Dominik_W, Garuda1982, Froey_, I.fekry, clubmydia+, kyles, Breviceps, Komponist, ghostwiremedia (freesound.org)", "Sounds", "CC0"],
];

function Credits({ close }: { close: () => void }) {
  return (
    <Card title="Credits" close={close} wide>
      <table className="tb">
        <thead><tr><th>Made with</th><th>For</th><th>License</th></tr></thead>
        <tbody>{MADE_WITH.map(([name, use, license]) => <tr key={name}><td>{name}</td><td>{use}</td><td>{license}</td></tr>)}</tbody>
      </table>
      <details className="more-fold"><summary>Full licenses</summary><pre className="title-licenses">{licenses}</pre></details>
    </Card>
  );
}

/** THE TITLE PAGE, the new look's start screen (StartMenu.tsx has the one before). `load`: the saves, and the best games. */
export default function TitlePage({ onNew, load, resumeName, children }: { onNew: () => void; load: ReactNode; resumeName: string; children?: ReactNode }) {
  const ready = useStore((s) => s.phase) === "menu";
  const resume = useStore((s) => s.resume);
  const loadError = useStore((s) => s.loadError);
  const [card, setCard] = useState<"load" | "settings" | "credits" | null>(null);
  const close = () => setCard(null);
  const go = resume && !resume.over;
  return (
    <div className="start title">
      <TitleArt />
      <h1 className="title-name">Broadway &amp; Wall</h1>
      <nav className="title-menu" aria-label="Title page">
        {!ready ? <div className="title-game">Loading</div> : (<>
          {resume && (
            <div className="title-game">
              {resumeName}
              <span>{[monthLabel(resume.month), usd(resume.cash), resume.ironman && "Ironman", resume.over && "Game over"].filter(Boolean).join(", ")}</span>
            </div>
          )}
          {go && <button type="button" className="title-go" onClick={() => void useStore.getState().continueRun()}>Continue</button>}
          <button type="button" className={go ? "title-item" : "title-go"} onClick={onNew}>New game</button>
          {resume?.over && <button type="button" className="title-item" onClick={() => void useStore.getState().continueRun()}>See result</button>}
          {load && <button type="button" className="title-item" onClick={() => setCard("load")}>Load game</button>}
          <button type="button" className="title-item" onClick={() => setCard("settings")}>Settings</button>
          <button type="button" className="title-item" onClick={() => setCard("credits")}>Credits</button>
          {GODOT && <button type="button" className="title-item" onClick={quitProgram}>Quit</button>}
          {loadError && <div className="title-err">{loadError}</div>}
        </>)}
      </nav>
      {card === "load" && <Card title="Load game" close={close} wide>{load}</Card>}
      {card === "settings" && <Card title="Settings" close={close}><LookSwitch /><ThemePicker /><SoundSwitch /><VideoSettings /></Card>}
      {card === "credits" && <Credits close={close} />}
      {children}
    </div>
  );
}
