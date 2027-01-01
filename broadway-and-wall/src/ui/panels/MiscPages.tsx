import { START_LINES } from "@/ui/PrimerOffer";
import { GODOT } from "@/godot/bridge";
import { withoutNewsAway } from "@/state/newsAway";
import { exportSaveText, importSaveText, listSaves, type SaveMeta } from "@/state/saves";
import { useEffect, useState, type CSSProperties } from "react";
import { overPage } from "@/ui/kit/overPage";
import "@/ui/cleanup-leasing.css";
import { useStore, rewindPrefix } from "@/state/store";
import { describeGame } from "@/state/city";
import { monthLabel } from "@/shared/types";
import { usd } from "@/ui/format";
import { useLeaveGame } from "@/ui/LeaveGame";
import { CLOCK_LINE } from "@/ui/GameSetup";
import { DESKS } from "@/ui/desks";
import { LOOK_MAX, LOOK_MIN, lookSettings } from "@/godot/walk";
import { cue, soundOn, setSoundOn, soundLevels, setSoundLevels, play, type Levels } from "@/ui/Sounds";
import { pendingTerm, glossId, glossaryEntries } from "@/ui/Glossary";
import { Toggle } from "@/ui/Toggle";
import { VideoSettings } from "@/ui/VideoSettings";
import { setLookPref, useNewLook, type LookPref } from "@/ui/look";
import { themePref, setThemePref, type ThemePref } from "@/ui/theme";
import { isIronman } from "@/shared/setup";
import { CLOCK_OPTIONS } from "@/shared/setup";
import { useNativeReads } from "@/state/nativeReads";

/** What the player needs and no screen shows. Each line is a rule of the engine: check it there before changing it. */
const RULES: readonly [string, readonly [string, string][]][] = [
  ["First buildings", START_LINES],
  ["Cash", [
    ["Cash below zero", "From month 6, creditors take the least valuable building that pays what you owe, or the one that pays most. They leave one that pays nothing, and turn down a bid under two thirds of the appraisal. The rest of the price, or of a later resale, is yours, less tax. Each month above zero takes one month off the count. 24 months, or no building left, ends the game."],
    ["Local price level", "Drawn at the start of each game. Rents, building prices, construction and pay rise and fall with it. Your starting cash does not. See City, Markets."],
    ["End date", "None. Only insolvency ends the game."],
    ["Line of credit", "Cash above one month of debt service pays it down automatically. The limit is reviewed yearly."],
  ]],
  ["Loans", [
    ["Missed payments", "3 in a row is a default. From then the loan costs 4 points more. You have 6 months to pay before foreclosure is filed. Auction is at least 14 months later. On a loan you guaranteed you owe any shortfall, after an auction or a deed in lieu."],
    ["Covenant tests", "None in the first 12 months, or 36 after a construction loan converts. Then DSCR quarterly, or yearly for bank loans. Banks and debt funds also test LTV monthly. Life insurers and agencies do not test."],
    ["Failed covenant", "Paid down from cash, then the credit line, if they cover it (switch on Debt). Otherwise cash sweep until 2 clean quarters. 24 months in breach is a default, except on CMBS. No foreclosure for it while payments are current."],
    ["Loan due", "Renews automatically at that day's terms if a lender covers the balance or you can fund the gap. Otherwise extend, refinance, repay, sell or hand back the building. Foreclosure can be filed after 6 months, or 12 if payments stay current."],
    ["Rate cap", "When it expires, a floating rate has no limit."],
    ["Portfolio facility", "Tested, defaulted and foreclosed like a single loan, on all its buildings together."],
  ]],
  ["Taxes", [
    ["Income tax", "25% of the year's taxable income. Losses on sales offset the year's gains, then its income. Past losses offset up to 80% of it and do not expire. Settled each January."],
    ["Property tax", "Assessed at your purchase price, then revalued every 5 years."],
    ["1031 exchange", "Opens automatically on a taxable sale. Buy for at least the sale price within 6 months. Any shortfall is taxed. Fund and syndicated buildings do not qualify."],
  ]],
];

export function PrimerPage() {
  return (
    <div className="primer">
      {RULES.map(([head, rows]) => (
        <div key={head}>
          <div className="page-section">{head}</div>
          <table className="tb tb-text"><tbody>
            {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
          </tbody></table>
        </div>
      ))}
      <PrimerGlossary />
    </div>
  );
}

/**
 * EVERY UNDERLINED WORD, IN ONE PLACE. A dotted word anywhere in the game
 * opens the Primer; it used to open it at the top, a page away from the word.
 * It now lands here, on the entry, lit for a moment.
 */
function PrimerGlossary() {
  useNativeReads();
  const [lit, setLit] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const go = () => {
      const k = pendingTerm.key;
      if (!k) return;
      pendingTerm.key = null;
      const el = document.getElementById(glossId(k));
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      setLit(glossId(k));
      if (t) clearTimeout(t);
      t = setTimeout(() => setLit(null), 2200);
    };
    go();
    window.addEventListener("bw:gloss", go);
    return () => { window.removeEventListener("bw:gloss", go); if (t) clearTimeout(t); };
  }, []);
  return (
    <>
      <div className="page-section">Glossary</div>
      <div className="gloss-list">
        {glossaryEntries().map((e) => (
          <div key={e.key} id={glossId(e.key)} className={"gloss-entry" + (lit === glossId(e.key) ? " gloss-lit" : "")}>
            <span className="gloss-key">{e.key}</span>
            <span className="gloss-def">{e.def}</span>
          </div>
        ))}
      </div>
    </>
  );
}

export function ThemePicker() {
  useNativeReads();
  const [pref, setPref] = useState<ThemePref>(themePref());
  const opts: [ThemePref, string][] = [["light", "Light"], ["dark", "Dark"], ["system", "System"]];
  return (
    <div className="setting-row">
      <div className="setting-text">Appearance</div>
      <div className="seg" role="radiogroup" aria-label="Appearance">
        {opts.map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={pref === v}
            className={"seg-btn" + (pref === v ? " on" : "")}
            onClick={() => { setThemePref(v); setPref(v); }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The new look or the one before it (ui/look.ts): at once, and never in a save. */
export function LookSwitch() {
  const late = useNewLook();
  return (
    <div className="setting-row">
      <div className="setting-text">Look</div>
      <div className="seg" role="radiogroup" aria-label="Look">
        {([["new", "New"], ["before", "Before"]] as [LookPref, string][]).map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={late === (v === "new")}
            className={"seg-btn" + (late === (v === "new") ? " on" : "")} onClick={() => setLookPref(v)}>{label}</button>
        ))}
      </div>
    </div>
  );
}

export function SoundSwitch() {
  const late = useNewLook();
  const [sound, setSound] = useState(soundOn()), [l, setL] = useState(soundLevels());
  const put = (x: Partial<Levels>) => { const n = { ...l, ...x }; setSoundLevels(n); setL(n); };
  const toggle = <Toggle on={sound} set={(v) => { setSoundOn(v); setSound(v); if (v && !(late && GODOT)) play("milestone"); }} label={late ? "Sound" : "Sounds"} />;
  if (!late || !GODOT || !sound) return toggle;
  return (
    <>
      {toggle}
      {([["all", "Volume"], ["music", "Music"], ["city", "City"], ["notices", "Notices"]] as const).map(([k, name]) => (
        <div className="setting-row" key={k}>
          <div className="setting-text">{name}</div>
          <span className="slider setting-range"><input type="range" aria-label={name} min={0} max={100} step={5} value={l[k]} style={{ "--fill": `${l[k]}%` } as CSSProperties}
            onChange={(e) => put({ [k]: Number(e.target.value) })} onPointerUp={() => { if (k === "notices") cue("needs"); }} /></span>
          <span className="num" style={{ minWidth: 44, textAlign: "right" }}>{l[k] ? `${l[k]}%` : "Off"}</span>
        </div>
      ))}
      <Toggle on={l.behind} set={(v) => put({ behind: v })} label="Play behind other windows" />
    </>
  );
}

/** Started for testing: `?dev=1` on the page, `--dev` on the program (shell.gd). */
const DEV = new URLSearchParams(location.search).get("dev") === "1";

/** Walking the streets: how the mouse turns the view (godot/walk.ts keeps both). */
function WalkSettings() {
  const [speed, setSpeed] = useState(lookSettings.speed());
  const [invert, setInvert] = useState(lookSettings.invert());
  return (
    <>
      <div className="page-section">Walking</div>
      <div className="setting-row">
        <div className="setting-text">Mouse speed</div>
        <span className="slider setting-range"><input type="range" aria-label="Mouse speed" min={LOOK_MIN} max={LOOK_MAX} step={0.05} value={speed}
          style={{ "--fill": `${(100 * (speed - LOOK_MIN)) / (LOOK_MAX - LOOK_MIN)}%` } as CSSProperties}
          onChange={(e) => { const v = Number(e.target.value); lookSettings.setSpeed(v); setSpeed(v); }} /></span>
        <span className="num" style={{ minWidth: 44, textAlign: "right" }}>{Math.round(speed * 100)}%</span>
      </div>
      <Toggle on={invert} set={(v) => { lookSettings.setInvert(v); setInvert(v); }} label="Invert look" />
    </>
  );
}

export function SettingsPage() {
  useNativeReads();
  const late = useNewLook();
  const game = useStore((s) => s.game)!;
  const popupsOff = useStore((s) => s.popupsOff);
  const hoverCard = useStore((s) => s.hoverCard);
  const setHoverCard = useStore((s) => s.setHoverCard);
  const setPopupsOff = useStore((s) => s.setPopupsOff);
  const alertsOff = useStore((s) => s.alertsOff);
  const mutedAlerts = useStore((s) => s.mutedAlerts);
  const muteAlertKind = useStore((s) => s.muteAlertKind);
  const setAlertsOff = useStore((s) => s.setAlertsOff);
  const fpsOn = useStore((s) => s.fpsOn);
  const setFpsOn = useStore((s) => s.setFpsOn);
  const testMoney = useStore((s) => s.testMoney);
  const setTestMoney = useStore((s) => s.setTestMoney);
  const [money] = useState(testMoney || DEV);   // (once shown it stays while the page is open, to be switched back)
  const perfOn = useStore((s) => s.perfOn);
  const setPerfOn = useStore((s) => s.setPerfOn);
  const diorama = useStore((s) => s.diorama);
  const setDiorama = useStore((s) => s.setDiorama);
  const flip = useStore((s) => s.changeGame);
  // "money" is the retired name of today's default (stopRule).
  const clockMode = !game.clockStops || game.clockStops === "money" ? "decisions" : game.clockStops;
  return (
    <div>
      <div className="page-section">General</div>
      <LookSwitch />
      <ThemePicker />
      <SoundSwitch />
      <div className="page-section">Interruptions</div>
      {/* THE CLOCK, as chosen on the setup page — editable here for the life
          of the game. See stopRule in engine/sim.ts. */}
      <div className="setting-row">
        <div className="setting-text">Clock stops for
          <div className="setting-note">{CLOCK_LINE[clockMode]}</div>
        </div>
        <div className="seg" role="radiogroup" aria-label="What stops the clock">
          {CLOCK_OPTIONS.map((c) => {
            const on = clockMode === c.id;
            return (
              <button key={c.id} type="button" role="radio" aria-checked={on}
                className={"seg-btn" + (on ? " on" : "")}
                onClick={() => flip({ clockStops: c.id === "decisions" ? undefined : c.id })}>{c.label}</button>
            );
          })}
        </div>
      </div>
      {clockMode !== "decisions" && <Toggle
        on={game.brokerStops !== "never"}
        set={(v) => flip({ brokerStops: v ? undefined : "never" })}
        label="First looks stop the clock"
        detail="Only those you could buy with a 65% LTV loan."
      />}
      <Toggle
        on={!popupsOff}
        set={(v) => setPopupsOff(!v)}
        label="Offer cards"
        detail="Off: offers wait on Deals. Unsolicited offers expire in 2 mo, package bids in 3 mo. LOIs still open unless the building is on auto-lease."
      />
      <Toggle
        on={!alertsOff}
        set={(v) => setAlertsOff(!v)}
        label="Alert cards"
        detail="Off: bids on your listings and packages, and ground tenant defaults, show on Deals and in the news. Economic shocks and a new central bank chair always stop the game."
      />
      {late && !alertsOff && <Toggle
        on={!mutedAlerts.includes("delivered")}
        set={(v) => muteAlertKind("delivered", !v)}
        label="Cards for finished buildings"
        detail="Off: each passes as a green line in the corner."
      />}
      {mutedAlerts.some((k) => !late || k !== "delivered") && (
        <div className="dim" style={{ margin: "4px 0 12px" }}>
          Alerts turned off: {mutedAlerts.filter((k) => !late || k !== "delivered").map((k, i) => (
            <span key={k}>{i > 0 ? ", " : ""}{({ bank: "bank failures", portfolio: "package bids", ground: "ground tenant defaults", sale: "bids on your listings", fed: "central bank news", delivered: "finished buildings" } as Record<string, string>)[k] ?? k}{" "}
              <button type="button" className="linkish" onClick={() => muteAlertKind(k, false)}>Turn on</button></span>
          ))}
        </div>
      )}
      <Toggle
        on={!game.brokersOff}
        set={(v) => flip({ brokersOff: !v })}
        label="Broker calls"
        detail="Off: no off-market offers."
      />
      {/* the two renderer switches were filed under Interruptions */}
      <div className="page-section">Display</div>
      <Toggle
        on={hoverCard}
        set={setHoverCard}
        label="Building stats on hover"
      />
      <Toggle
        on={fpsOn}
        set={setFpsOn}
        label="Frame rate"
      />
      <Toggle
        on={perfOn}
        set={setPerfOn}
        label="Performance box"
      />
      {money && <Toggle
        on={testMoney}
        set={setTestMoney}
        label="Testing money"
        detail="Adds $100M on the Saves page."
      />}
      {!GODOT && (<>
      <div className="page-section">Look</div>
      <div className="btn-row">
        <button type="button" className={"btn" + (diorama ? " btn-on" : "")} onClick={() => setDiorama(true)}>Diorama</button>
        <button type="button" className={"btn" + (!diorama ? " btn-on" : "")} onClick={() => setDiorama(false)}>Plain</button>
      </div>
      </>)}
      {GODOT && <WalkSettings />}
      <VideoSettings />
      <div className="page-section">Keyboard</div>
      <table className="tb tb-text"><tbody>
        {([
          ["Space or G", "Play / pause"],
          ["Y", "Advance up to 1 yr"],
          ["N", "Next decision, up to 3 yr"],
          ["M", "Map only"],
          ["P", "Photo mode"],
          ["Esc", "Decide later / close / menu"],
          [`1 to ${DESKS.length}`, DESKS.map((d) => d.label).join(", ")],
          ["Ctrl K or Cmd K", "Search"],
          ["?", "All keys"],
        ] as const).map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
      </tbody></table>
    </div>
  );
}

export function SavesPage() {
  useNativeReads();
  const devGrant = useStore((s) => s.devGrant);
  const testMoney = useStore((s) => s.testMoney);
  const game = useStore((s) => s.game);
  if (isIronman(game)) return <IronmanSaves />;
  return (
    <div>
      <SaveSlots />
      {testMoney && <div className="page-section">
        <div className="page-section-head">Testing</div>
        <div className="btn-row" style={{ marginTop: 8 }}>
          {/* a test lever, not the page's primary action */}
          <button className="btn btn-sm" onClick={devGrant}>Add $100M</button>
          {game && <span className="dim" style={{ margin: "auto 0" }}>Cash {usd(game.cash)}</span>}
        </div>
      </div>}
    </div>
  );
}

/**
 * IRONMAN: the Saves page has nothing to offer but the fact of the one save.
 * No naming, no loading, no export, no testing money (engine/setup.ts).
 */
function IronmanSaves() {
  useNativeReads();
  const auto = useStore((s) => s.autosave);
  return (
    <div className="page-section">
      <div className="page-section-head">Ironman</div>
      <div>One save. Decisions cannot be undone.</div>
      <div className="dim" style={{ marginTop: 8 }}>
        {auto.err ? `Last save failed: ${auto.err}` : auto.month !== null ? `Saved ${monthLabel(auto.month)}` : "Not saved yet"}
      </div>
    </div>
  );
}

/**
 * ONCE A YEAR, KEPT (owner, 2026-12-07: "create an autosave mechanic, once a
 * year"). The store already keeps the first autosave of each of this run's
 * last five calendar years (writeRewind); they were only offered on the
 * game-over card. Here they can be loaded mid-game. Loading one discards
 * everything since, so it asks first.
 */
function YearlySaves() {
  useNativeReads();
  const game = useStore((s) => s.game);
  const seed = game?.seed;
  const month = game?.month ?? 0;
  const [points, setPoints] = useState<SaveMeta[]>([]);
  const [ask, setAsk] = useState<string | null>(null);
  useEffect(() => {
    if (seed === undefined) return;
    let live = true;
    void listSaves().then((all) => {
      if (!live) return;
      const pre = rewindPrefix(seed);
      setPoints(all.filter((m) => m.slot.startsWith(pre)).sort((a, b) => b.month - a.month));
    }).catch(() => { /* no save store */ });
    return () => { live = false; };
  }, [seed, month]);
  if (seed === undefined) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <div className="page-section-head">Yearly autosaves, last 5</div>
      {!points.length && <div className="dim">None yet</div>}
      {points.length > 0 && (
        <table className="tb">
          <thead><tr><th>Date</th><th className="n">Cash</th><th className="n">Saved</th><th /></tr></thead>
          <tbody>
            {points.map((m) => (
              <tr key={m.slot}>
                <td>{monthLabel(m.month)}</td>
                <td className="n">{usd(m.cash)}</td>
                <td className="n">{new Date(m.savedAt).toLocaleDateString()}</td>
                <td className="n">
                  {ask === m.slot ? <span className="save-acts">
                    <span>Unsaved play after {monthLabel(m.month)} is lost.</span>
                    <button className="btn btn-sm btn-sell" onClick={() => { setAsk(null); void useStore.getState().loadFrom(m.slot); }}>Load {monthLabel(m.month)}</button>
                    <button className="btn btn-sm" onClick={() => setAsk(null)}>Cancel</button>
                  </span> : <button className="btn btn-sm" onClick={() => setAsk(m.slot)}>Load</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Named saves are deliberate snapshots; the live game is also protected by
// a debounced idle autosave that stays out of this list.
export function SaveSlots() {
  useNativeReads();
  const slots = useStore((s) => s.slots);
  const thisRun = useStore((s) => s.game);
  const autosave = useStore((s) => s.autosave);
  const { saveTo, loadFrom, dropSave, refreshSlots } = useStore.getState();
  const [name, setName] = useState("");
  const [leave, leaveCard] = useLeaveGame();
  // The name whose save a second press will write over.
  const [replace, setReplace] = useState<string | null>(null);
  // The named save with a deletion pending — window.confirm here had the same
  // browser-chrome problem as demolition, and the same silent-false failure.
  const [killSlot, setKillSlot] = useState<string | null>(null);
  useEffect(() => { void refreshSlots(); }, [refreshSlots]);
  const typed = name.trim();
  const old = slots.find((m) => m.slot === typed);
  const save = async () => {
    if (!typed) return;
    if (old && replace !== typed) { setReplace(typed); return; }
    setReplace(null);
    if (await saveTo(typed)) setName("");
  };
  return (
    <div className="page-section">
      {thisRun && autosave.err && (
        <div className="neg" style={{ marginBottom: 8 }}>
          Autosave failed: {autosave.err}. Last saved {autosave.month !== null ? monthLabel(autosave.month) : "at the start"}.
        </div>
      )}
      <div className="page-section-head">Named saves</div>
      {thisRun && (
        <div className="dim" style={{ marginBottom: 8 }}>
          This game: {thisRun.setup?.sandbox ? "Sandbox, " : ""}{describeGame(thisRun)}, seed {thisRun.citySeed ?? thisRun.seed}
        </div>
      )}
      <div className="btn-row" style={{ marginTop: 8 }}>
        <input
          className="ask-input"
          style={{ width: 200 }}
          placeholder="Save name"
          maxLength={40}
          value={name}
          onChange={(e) => { setName(e.target.value); setReplace(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
          aria-label="Save name"
        />
        <button className={"btn " + (replace ? "btn-sell" : "btn-buy")} disabled={!typed} title={typed ? undefined : "Enter a name"} onClick={() => void save()}>
          {replace && old ? `Replace ${old.slot} (${monthLabel(old.month)})?` : "Save"}
        </button>
      </div>
      {/* A SAVE AS A FILE (owner, 2026-12-02: "how can I export my save"): the
          game downloads as one file to keep or send, and a file comes back
          in as a named save to load. */}
      <div className="btn-row" style={{ marginTop: 8 }}>
        <button className="btn" disabled={!thisRun} title={thisRun ? undefined : "No game open"} onClick={() => {
          const g = useStore.getState().game;
          if (!g) return;
          const blob = new Blob([exportSaveText(withoutNewsAway(g, useStore.getState().newsAway))], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = `broadway-and-wall-${monthLabel(g.month).replace(/\s+/g, "-")}.bwsave.json`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        }}>Export game</button>
        <label className="btn">
          Import save
          <input type="file" accept=".json,application/json" style={{ display: "none" }} onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            // an import never writes over a save that is there: it takes the next free name
            const base = `imported ${f.name.replace(/\.bwsave\.json$|\.json$/, "")}`.slice(0, 56);
            let slot = base;
            for (let n = 2; slots.some((m) => m.slot === slot); n++) slot = `${base} (${n})`;
            const r = await importSaveText(await f.text(), slot);
            if (r.err) { useStore.setState({ toast: { text: r.err, kind: "critical", at: Date.now() } }); return; }
            await refreshSlots();
            useStore.setState({ toast: { text: `Imported as ${slot}.`, kind: "ok", at: Date.now() } });
          }} />
        </label>
      </div>
      <div style={{ marginTop: 12 }}>
        {slots.length > 0 ? (
          <table className="tb">
            <thead><tr><th>Name</th><th>Game</th><th className="n">Date</th><th className="n">Cash</th><th className="n">Saved</th><th /></tr></thead>
            <tbody>
              {slots.map((m) => (
                <tr key={m.slot}>
                  <td className="save-name">{m.slot}</td>
                  <td>{[m.over && "Game over", m.sandbox && "Sandbox", m.setup].filter(Boolean).join(", ")}</td>
                  <td className="n">{monthLabel(m.month)}</td>
                  <td className="n">{usd(m.cash)}</td>
                  <td className="n">{new Date(m.savedAt).toLocaleDateString()}</td>
                  <td className="n"><span className="save-acts">
                    <button className="btn btn-sm" onClick={() => leave(() => void loadFrom(m.slot))}>Load</button>
                    <button className="btn btn-sm" onClick={() => setKillSlot(m.slot)}>Delete</button>
                  </span></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="dim">No named saves</div>}
        <YearlySaves />
        {(() => {
          const doomed = killSlot === null ? undefined : slots.find((s2) => s2.slot === killSlot);
          if (!doomed) return null;
          return overPage(
            <div className="modal-backdrop">
              <div className="modal">
                <div className="modal-title">Delete {doomed.slot}?</div>
                <div className="modal-sub">
                  {monthLabel(doomed.month)}, {usd(doomed.cash)} cash. This cannot be undone.
                </div>
                <div className="modal-actions">
                  <button className="btn btn-sell" onClick={() => { setKillSlot(null); void dropSave(doomed.slot); }}>Delete</button>
                  <button className="btn" data-esc onClick={() => setKillSlot(null)}>Cancel</button>
                </div>
              </div>
            </div>);
        })()}
        {leaveCard && overPage(leaveCard)}
      </div>
    </div>
  );
}
