import { GODOT } from "@/godot/bridge";
import { exportSaveText, importSaveText, listSaves, type SaveMeta } from "@/state/saves";
import { useEffect, useState } from "react";
import "@/ui/cleanup-leasing.css";
import { useStore, rewindPrefix, renderScales, graphicsEffects } from "@/state/store";
import { describeGame } from "@/state/city";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { usd } from "@/ui/format";
import { useLeaveGame } from "@/ui/LeaveGame";
import { CLOCK_LINE } from "@/ui/GameSetup";
import { DESKS } from "@/ui/desks";
import { soundOn, setSoundOn, play } from "@/ui/Sounds";
import { pendingTerm, glossId, glossaryEntries } from "@/ui/Glossary";
import { Row } from "@/ui/panels/shared";
import { themePref, setThemePref, type ThemePref } from "@/ui/theme";
import { isIronman } from "@/shared/setup";
import { CLOCK_OPTIONS } from "@/shared/setup";
import { useNativeReads } from "@/state/nativeReads";

export function PrimerPage() {
  const game = useStore((s) => s.game)!;
  const cap = game.econ.capRate.office;
  // A round, legible example building priced off the market the player is
  // actually in, so every number on this page reconciles with the tape. Its
  // size is the town's own (playtest P8: a $14M office against a typical
  // $1.34M building): the median asking price on the tape, at today's office
  // cap, rounded to a legible NOI.
  const asks = game.listings.map((l) => l.ask).filter((a) => a > 0).sort((a, b) => a - b);
  const typical = asks.length ? asks[Math.floor(asks.length / 2)] : 1_340_000;
  const noi = Math.max(10_000, Math.round((typical * cap) / 100 / 10_000) * 10_000);
  const value = Math.round(noi / (cap / 100));
  return (
    <div className="primer-prose">
      <div className="hint">
        New to buildings? Start here. Three numbers explain most of what the game shows you: what a building
        earns, the rate you buy it at, and what someone thinks it is worth. The example uses today's prices in
        your own market.
      </div>

      <div className="page-section">1 · NOI: the income</div>
      <div className="hint">
        <b>Net operating income</b> is the rent a building collects in a year, less what it costs to run: taxes,
        insurance, repairs and management. Loan payments are <b>not</b> taken off. NOI describes the building, so
        two buyers with different loans can look at it and agree on what it earns.
        <br /><br />
        A building that collects {usd(noi * 1.4)} of rent a year and costs {usd(noi * 0.4)} to run has an NOI
        of <b>{usd(noi)}</b>.
      </div>

      <div className="page-section">2 · Cap rate: the yield</div>
      <div className="hint">
        The <b>cap rate</b> (capitalisation rate) is one year of NOI divided by the price.
        <br /><br />
        <span className="mono">cap rate = NOI ÷ price</span>
        <br /><br />
        Pay {usd(value)} for {usd(noi)} of yearly income: that is a cap rate of <b>{cap.toFixed(2)}%</b>, which is
        what offices in this city sell at today. It is what the price earns you in the first year, before any
        loan. The City page shows how it moves.
        <br /><br />
        <b>A low cap rate means an expensive building.</b> If you pay less for the same income, you earn more on the
        price, so cheap buildings have high cap rates. When people say that cap rates fell, prices went up.
        <br /><br />
        Cap rates are high where the income is risky, such as an old building, a weak street or one tenant about
        to leave, and low where it is safe. The rate is the market telling you what it thinks of the building.
      </div>

      <div className="page-section">3 · Appraisal: the value</div>
      <div className="hint">
        An <b>appraisal</b> is a professional's estimate of what a building would sell for. Mostly it is the same
        sum backwards: take the NOI and divide it by the cap rate buyers pay for buildings like this one.
        <br /><br />
        <span className="mono">value = NOI ÷ cap rate</span>
        <br /><br />
        It is an <b>opinion, not a price</b>. The price is what somebody pays, and the two often differ. The game
        shows you an appraisal on every building, and an asking price on each one for sale, so you can compare
        them. Lenders lend against the appraisal, so it decides how much you can borrow.
      </div>

      <div className="page-section">Two easy mistakes</div>
      <div className="hint">
        <b>A high cap rate is not always a bargain.</b> It often means other buyers saw a problem. Look at the
        tenants, when their leases end, and the condition of the building before you buy.
        <br /><br />
        <b>A loan makes gains and losses bigger.</b> Borrow at 6% to buy an 8% yield and the loan adds to your
        return. Borrow the same amount against a building whose tenants leave, and you can lose the building.
        That is how most firms in this game fail.
      </div>

      <div className="page-section">Words you will meet next</div>
      <div className="grid">
        <Row k="Occupancy" v="How much of the building is leased. Empty space earns nothing and still costs you." />
        <Row k="Rent roll" v="The list of tenants, what each one pays and when its lease ends." />
        <Row k="LTV" v="Loan to value: the loan as a share of the appraised value." />
        <Row k="DSCR" v="A year of NOI divided by a year of loan payments. Below 1.00x the building cannot pay its own loan." />
        <Row k="Yield on cost" v="The income of a new building divided by all it cost to build." />
        <Row k="Lease-up" v="The months it takes to fill an empty building with tenants." />
      </div>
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
      <div className="hint">Point at a word with a dotted line anywhere in the game to see what it means. Click it to come here.</div>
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

/**
 * One setting: the switch on the left, what it does on the right, on every
 * row. It was declared inside SettingsPage, so each render made a new
 * component type and React remounted the row — the button lost keyboard focus
 * the moment you pressed it — and .modal-actions wrapped the long rows so the
 * switch sat above its label on some rows and beside it on others.
 */
function Toggle({ on, set, label, detail, more }: { on: boolean; set: (v: boolean) => void; label: string; detail: string; more?: string }) {
  // LABEL AND SWITCH; what it does is on the hover of the row (owner's UI
  // rule). The fine print that sat under a "More" fold joins the same hover.
  const tip = more ? `${detail}\n\n${more}` : detail;
  return (
    <div className="deal setting-row st-compact" title={tip}>
      {/* A SWITCH, NOT A BUTTON THAT SAYS A WORD. "Off" on a button reads
          as either the state or the action, and the two mean opposite things. */}
      <button type="button" role="switch" className={"switch" + (on ? " on" : "")} aria-checked={on} aria-label={label} onClick={() => set(!on)}>
        <span className="switch-track" aria-hidden="true"><span className="switch-knob" /></span>
        <span className="switch-word">{on ? "On" : "Off"}</span>
      </button>
      <div className="setting-text">
        <span className="has-gloss" style={{ fontWeight: 600 }}>{label}</span>
      </div>
    </div>
  );
}

function ThemePicker() {
  useNativeReads();
  const [pref, setPref] = useState<ThemePref>(themePref());
  const opts: [ThemePref, string][] = [["light", "Light"], ["dark", "Dark"], ["system", "Match system"]];
  return (
    <div className="setting-row">
      <div className="setting-text" title="The colours of the pages and cards. The city keeps its own light.">
        <span className="has-gloss" style={{ fontWeight: 600 }}>Appearance</span>
      </div>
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

export function SettingsPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const popupsOff = useStore((s) => s.popupsOff);
  const hoverCard = useStore((s) => s.hoverCard);
  const setHoverCard = useStore((s) => s.setHoverCard);
  const [sound, setSound] = useState(soundOn());
  const setPopupsOff = useStore((s) => s.setPopupsOff);
  const alertsOff = useStore((s) => s.alertsOff);
  const mutedAlerts = useStore((s) => s.mutedAlerts);
  const muteAlertKind = useStore((s) => s.muteAlertKind);
  const setAlertsOff = useStore((s) => s.setAlertsOff);
  const fpsOn = useStore((s) => s.fpsOn);
  const setFpsOn = useStore((s) => s.setFpsOn);
  const graphics = useStore((s) => s.graphics);
  const options = useStore((s) => s.graphicsOverrides);
  const customize = useStore((s) => s.setGraphicsOverrides);
  const custom = options.scale !== 0 || options.aa !== "auto" || options.sharpness !== "auto" || options.disabled.length > 0;
  const renderPercent = options.scale || { low: 75, medium: 85, high: 100, max: 100, extreme: 150, ultra: 200 }[graphics];
  const autoAA = graphics === "low" ? "2× MSAA" : renderPercent < 100 ? "FSR 2" : "TAA";
  const nativeFsr = graphics !== "low" && options.aa === "fsr2" && renderPercent === 100;
  const fsr = nativeFsr || (options.aa === "auto" && autoAA === "FSR 2");
  const topTier = graphics === "ultra" || graphics === "extreme" || graphics === "max";
  const diorama = useStore((s) => s.diorama);
  const setDiorama = useStore((s) => s.setDiorama);
  const setGraphics = useStore((s) => s.setGraphics);
  const display = useStore((s) => s.display);
  const setDisplay = useStore((s) => s.setDisplay);
  const flip = (patch: Partial<GameState>) => {
    const st = useStore.getState();
    useStore.setState({ game: { ...st.game!, ...patch } });
  };
  // "money" is the retired name of today's default (stopRule).
  const clockMode = !game.clockStops || game.clockStops === "money" ? "decisions" : game.clockStops;
  return (
    <div>
      <div className="page-section">General</div>
      <ThemePicker />
      <Toggle
        on={sound}
        set={(v) => { setSoundOn(v); setSound(v); if (v) play("milestone"); }}
        label="Sounds"
        detail="A soft bell for a milestone, a finished building, a sale and the end of a year, and a low note when something goes wrong. Months pass in silence."
      />
      <div className="page-section">Interruptions</div>
      {/* THE CLOCK, as chosen on the setup page — editable here for the life
          of the game. See stopRule in engine/sim.ts. */}
      <div className="setting-row">
        <div className="setting-text" title={"What stops the clock when you play on, advance a year or skip ahead. " + CLOCK_LINE[clockMode]}>
          <span className="has-gloss" style={{ fontWeight: 600 }}>The clock stops for</span>
        </div>
        <div className="seg" role="radiogroup" aria-label="What stops the clock">
          {CLOCK_OPTIONS.map((c) => {
            const on = clockMode === c.id;
            return (
              <button key={c.id} type="button" role="radio" aria-checked={on} title={CLOCK_LINE[c.id]}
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
        detail="The clock stops when a first look at a building is about to end, if you could pay for it with a 65% loan. Off, first looks wait on the Market page."
      />}
      <Toggle
        on={!popupsOff}
        set={(v) => setPopupsOff(!v)}
        label="Offer cards"
        detail="Offers on your buildings, bid lists and the auction open as cards when they arrive. Off, they wait on Deals and on the building's own page. Also hides the cards after a sale, a finished building and a goal."
        more={"Letters from tenants always open and stop the clock, unless the building is on auto-lease. "
          + "An offer you did not ask for lapses in 2 months and a bid on a package in 3, so look at Deals if you turn this off."}
      />
      <Toggle
        on={!alertsOff}
        set={(v) => setAlertsOff(!v)}
        label="Alert cards"
        detail="Bids on a sale you listed, bids on a package you put up, and a default by a tenant who leases your land open as cards. Off, you read them on Deals and in the news."
        more={"Economic shocks and big moves by the central bank always stop the game, whatever this says. "
          + "Bank failures and a competitor losing its buildings pass as a line at the top, unless the clock stops for opportunities too or for everything. "
          + "Everything is also written in the news. You can turn off a single kind from its own card."}
      />
      {mutedAlerts.length > 0 && (
        <div className="dim" style={{ margin: "4px 0 10px" }} title="These no longer open a card. Economic shocks and big moves by the central bank always stop the game.">
          Turned off: {mutedAlerts.map((k, i) => (
            <span key={k}>{i > 0 ? " · " : ""}{({ bank: "bank failures", portfolio: "package bids", ground: "defaults on land you lease out", sale: "bids on your sales", fed: "central-bank news", delivered: "finished buildings" } as Record<string, string>)[k] ?? k}{" "}
              <button type="button" className="linkish" title="Open these as cards again" onClick={() => muteAlertKind(k, false)}>(turn on)</button></span>
          ))}
        </div>
      )}
      <Toggle
        on={!game.brokersOff}
        set={(v) => flip({ brokersOff: !v })}
        label="Broker calls"
        detail="Once your firm is known, brokers call a few times a year with buildings that are not listed. Off, nobody calls, and you do not hear about those buildings anywhere."
      />
      {/* the two renderer switches were filed under Interruptions */}
      <div className="page-section">Display</div>
      <Toggle
        on={hoverCard}
        set={setHoverCard}
        label="Hover card"
        detail="Point at a building on the map to see its owner, occupancy, rent, value and asking price. Off, a click still opens the building. The same switch is on the map, as Stats."
      />
      <Toggle
        on={fpsOn}
        set={setFpsOn}
        label="Frame counter"
        detail="Shows in the top bar how many times a second the city is drawn. It changes nothing in the game."
      />
      {!GODOT && (<>
      <div className="page-section" style={{ marginTop: 10 }}>Look</div>
      <div className="btn-row">
        <button type="button" className={"btn" + (diorama ? " btn-on" : "")} title="A toy city: bright colours, soft blue shadows, a miniature blur." onClick={() => setDiorama(true)}>Diorama</button>
        <button type="button" className={"btn" + (!diorama ? " btn-on" : "")} title="Plainer colours, without the blur." onClick={() => setDiorama(false)}>Plain</button>
      </div>
      </>)}
      <div className="page-section" style={{ marginTop: 10 }} title="Looks only. The game, its numbers and your save are the same at every setting. If the map stutters, go one step down.">Graphics</div>
      <div className="btn-row">
        {([
          ["ultra", "Ultra", "The sharpest picture, drawn at 200% of your screen in each direction. For the strongest graphics cards. Lower the render scale under Advanced graphics to keep the detail at a lower cost."],
          ["extreme", "Extreme", "Drawn at 150% of your screen, with more detail on buildings far away."],
          ["max", "Max", "Your screen's full resolution, with the best light, haze and shadows."],
          ["high", "High", "Your screen's full resolution, with smooth edges, reflections and sharp shadows."],
          ["medium", "Medium", "Drawn at 85% of your screen and scaled up, with softer shadows."],
          ["low", "Low", "Drawn at 75% of your screen, without shadows or reflections. The fastest setting."],
        ] as const).map(([q, label, tip]) => (
          <button key={q} type="button" aria-pressed={graphics === q} className={"btn" + (graphics === q ? " btn-on" : "")} title={tip} onClick={() => setGraphics(q)}>{label}</button>
        ))}
      </div>
      {GODOT && (<>
        <div className="hint" aria-live="polite">
          {renderPercent}% scale · {Number(((renderPercent / 100) ** 2).toFixed(2))}× your screen's pixels · {nativeFsr ? "FSR 2 Native AA" : options.aa === "auto" ? autoAA : options.aa === "fxaa" ? "FXAA" : "AA off"}
          {custom && <> · <button type="button" className="linkish" onClick={() => setGraphics(graphics)}>Restore preset</button></>}
        </div>
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer" }}>Advanced graphics{custom ? " · changed" : ""}</summary>
          <div className="hint">A lower render scale keeps the detail on the buildings and draws fewer pixels, so it runs faster. Pages and text stay sharp.</div>
          <div className="page-section">Render scale</div>
          <div className="btn-row">
            {renderScales.map((scale) => (
              <button key={scale} type="button" className={"btn" + (options.scale === scale ? " btn-on" : "")}
                aria-pressed={options.scale === scale} onClick={() => customize({ ...options, scale, aa: options.aa === "fsr2" && scale !== 100 ? "auto" : options.aa })}>{scale ? scale + "%" : "Auto"}</button>
            ))}
          </div>
          <div className="page-section">Anti-aliasing</div>
          <div className="btn-row">
            {(["auto", "fsr2", "fxaa", "off"] as const).map((aa) => aa === "fsr2" && graphics === "low" ? null : (
              <button key={aa} type="button" className={"btn" + (options.aa === aa ? " btn-on" : "")}
                aria-pressed={options.aa === aa} onClick={() => customize({ ...options, aa, scale: aa === "fsr2" ? 100 : options.scale })}>
                {aa === "auto" ? "Auto" : aa === "fsr2" ? "FSR 2 Native AA" : aa === "fxaa" ? "FXAA" : "Off"}
              </button>
            ))}
          </div>
          <div className="hint">Auto picks the best smoothing for your graphics card. {renderPercent !== 100 && "FXAA and Off look softer at this render scale."}</div>
          {graphics !== "low" && <>
            <div className="hint">FSR 2 Native AA smooths edges at your screen's full resolution and sets the render scale to 100%.</div>
            {(fsr || renderPercent >= 100) && <>
              <div className="page-section">{fsr ? "FSR 2 sharpening" : "Adaptive sharpening"}</div>
              <div className="btn-row">
                {(["auto", "off", "soft", "strong"] as const).map(sharpness =>
                  <button key={sharpness} type="button" className={"btn" + (options.sharpness === sharpness ? " btn-on" : "")}
                    aria-pressed={options.sharpness === sharpness} onClick={() => customize({ ...options, sharpness })}>
                    {sharpness === "off" && fsr ? "Minimum" : sharpness[0].toUpperCase() + sharpness.slice(1)}
                  </button>)}
              </div>
              <div className="hint">{fsr ? "FSR 2 sharpens the picture itself." : "Brings out detail on the buildings."}</div>
            </>}
          </>}
          {graphicsEffects.map((id) => {
            const [label, detail, available] = ({
              shadows: ["Sun shadows", "Buildings and trees cast shadows.", graphics !== "low"],
              ao: ["Ambient occlusion", "Darkens corners and the places where things meet.", graphics !== "low"],
              ssr: ["Screen space reflections", "The water and the glass reflect what is around them.", graphics !== "low"],
              gi: ["Global illumination", "Light bounces off buildings and streets.", topTier],
              fog: ["Volumetric fog", "Shafts of sunlight in the haze. The haze far away stays when this is off.", topTier],
              exposure: ["Adaptive exposure", "The picture brightens and darkens as you move between sun and shade.", topTier],
              grade: ["Photographic color", "Stronger colours, with cool shade and warm light.", graphics !== "low"],
              glow: ["Glow", "A soft glow around bright lights.", true],
            } as const)[id];
            return available && <Toggle key={id} label={label} detail={detail} on={!options.disabled.includes(id)}
              set={(on) => customize({ ...options, disabled: on ? options.disabled.filter((v) => v !== id) : [...options.disabled, id] })} />;
          })}
        </details>
        <div className="page-section" style={{ marginTop: 10 }} title="F11 switches between Windowed and Fullscreen.">Window</div>
        <div className="btn-row">
          {([
            ["windowed", "Windowed", "A window you can move and resize."],
            ["fullscreen", "Fullscreen", "The whole screen, without a frame. Alt+Tab still goes to your other windows."],
          ] as const).map(([d, label, tip]) => (
            <button key={d} type="button" className={"btn" + (display === d ? " btn-on" : "")} title={tip} onClick={() => setDisplay(d)}>{label}</button>
          ))}
        </div>
      </>)}
      <div className="page-section" style={{ marginTop: 18 }}
        title={"The keys that move the clock do nothing while a card waits for your answer.\n\n"
          + "Offer cards, Alert cards, sounds and graphics are kept on this computer for every game. What the clock stops for and Broker calls are kept with this game."}>
        Keyboard
      </div>
      <div className="grid">
        <Row k="Space / G" v="Play / pause" title="The clock runs month by month and pauses when something needs you" />
        <Row k="Y" v="Advance a year" title="Goes on for up to a year, and stops when something needs you" />
        <Row k="N" v="Next decision" title="Goes on until something needs you, for up to three years" />
        <Row k="M" v="Map only" title="Closes the open page and shows the map" />
        <Row k="P" v="Photo mode" title="Hides every panel, for a clean picture of the city" />
        <Row k="Escape" v="Decide later / close" title="Puts off the card in front of you. Without a card, closes the open page" />
        <Row k={`1 to ${DESKS.length}`} v="Open a desk" title={DESKS.map((d) => `${d.key} ${d.label}`).join(", ")} />
        <Row k="⌘K / Ctrl K" v="Search" title="Finds any building, desk or firm" />
        <Row k="?" v="All keys" title="Shows every key on one card" />
      </div>
    </div>
  );
}

export function SavesPage() {
  useNativeReads();
  const devGrant = useStore((s) => s.devGrant);
  const game = useStore((s) => s.game);
  if (isIronman(game)) return <IronmanSaves />;
  return (
    <div>
      <SaveSlots />
      <div className="page-section" style={{ marginTop: 22 }}>
        <div className="page-section-head" title="Not part of the game. It adds money to your cash so you can try things.">Testing</div>
        <div className="btn-row" style={{ marginTop: 8 }}>
          {/* a test lever, not the page's primary action */}
          <button className="btn btn-sm" onClick={devGrant}>+ $100M testing capital</button>
          {game && <span className="dim mono" style={{ margin: "auto 0" }}>cash {usd(game.cash)}</span>}
        </div>
      </div>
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
      <div>The game keeps one save. You cannot go back on a decision.</div>
      <div className="dim mono" style={{ marginTop: 6 }}>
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
    <div style={{ marginTop: 14 }}>
      <div className="page-section-head" title="The game keeps a copy from the start of each of the last five years. Load one to go back. Everything after it is lost unless you saved it under a name.">Yearly autosaves</div>
      {!points.length && <div className="dim">None yet. The first is written when a new year begins.</div>}
      {points.map((m) => (
        <div key={m.slot} className="slot-row">
          <div>
            <div className="slot-name">{monthLabel(m.month)}</div>
            <div className="slot-meta mono">{usd(m.cash)} cash · saved {new Date(m.savedAt).toLocaleDateString()}</div>
          </div>
          <div className="btn-row" style={{ margin: 0 }}>
            {ask === m.slot ? <>
              <span className="dim" style={{ alignSelf: "center" }}>Everything after {monthLabel(m.month)} is lost.</span>
              <button className="btn btn-sell" onClick={() => { setAsk(null); void useStore.getState().loadFrom(m.slot); }}>Go back</button>
              <button className="btn" onClick={() => setAsk(null)}>Cancel</button>
            </> : <button className="btn btn-buy" disabled={m.month >= month} title={m.month >= month ? "This is where you are" : undefined} onClick={() => setAsk(m.slot)}>Load</button>}
          </div>
        </div>
      ))}
    </div>
  );
}

// Named saves are deliberate snapshots; the live game is also protected by
// a debounced idle autosave that stays out of this list.
export function SaveSlots() {
  useNativeReads();
  const slots = useStore((s) => s.slots);
  const thisRun = useStore((s) => s.game);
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
      <div className="page-section-head" title="Your game is saved by itself as you play, and Continue on the start screen opens it where you left off. Save it under a name to keep a copy you can come back to.">Named saves</div>
      {thisRun && (
        <div className="dim" style={{ marginBottom: 6 }}>
          This game: {thisRun.setup?.sandbox ? <><span className="badge badge-warn">SANDBOX</span>{" "}</> : null}
          {describeGame(thisRun)} · seed <span className="mono">{thisRun.citySeed ?? thisRun.seed}</span>
        </div>
      )}
      <div className="btn-row" style={{ marginTop: 8 }}>
        <input
          className="ask-input mono"
          style={{ width: 200 }}
          placeholder="name this save"
          value={name}
          onChange={(e) => { setName(e.target.value); setReplace(null); }}
          onKeyDown={(e) => { if (e.key === "Enter") void save(); }}
          aria-label="Name this save"
        />
        <button className={"btn " + (replace ? "btn-sell" : "btn-buy")} disabled={!typed} title={typed ? undefined : "Type a name first"} onClick={() => void save()}>
          {replace && old ? `Replace ${old.slot} (${monthLabel(old.month)})?` : "Save"}
        </button>
      </div>
      {/* A SAVE AS A FILE (owner, 2026-12-02: "how can I export my save"): the
          game downloads as one file to keep or send, and a file comes back
          in as a named save to load. */}
      <div className="btn-row" style={{ marginTop: 8 }}>
        <button className="btn" disabled={!thisRun} title="Saves this game as a file you can keep or send" onClick={() => {
          const g = useStore.getState().game;
          if (!g) return;
          const blob = new Blob([exportSaveText(g)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = `broadway-and-wall-${monthLabel(g.month).replace(/\s+/g, "-")}.bwsave.json`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        }}>Export current game</button>
        <label className="btn" title="Adds a save file to your named saves. It does not open it">
          Import a save file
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
            useStore.setState({ toast: { text: `Added to your saves as ${slot}. Press Load to open it.`, kind: "ok", at: Date.now() } });
          }} />
        </label>
      </div>
      <div style={{ marginTop: 10 }}>
        {slots.map((m) => (
          <div key={m.slot} className="slot-row">
            <div>
              <div className="slot-name">{m.slot}{m.over && <> <span className="badge">GAME OVER</span></>}</div>
              <div className="slot-meta mono">{monthLabel(m.month)} · {usd(m.cash)} cash · saved {new Date(m.savedAt).toLocaleDateString()}</div>
              {m.setup && <div className="slot-meta">{m.sandbox ? <span className="badge badge-warn">SANDBOX</span> : null} {m.setup}</div>}
            </div>
            <div className="btn-row" style={{ margin: 0 }}>
              <button className="btn btn-buy" onClick={() => leave(() => void loadFrom(m.slot))}>Load</button>
              <button className="btn btn-sell" onClick={() => setKillSlot(m.slot)}>Delete</button>
            </div>
          </div>
        ))}
        {!slots.length && <div className="dim">No saves under a name yet</div>}
        <YearlySaves />
        {(() => {
          const doomed = killSlot === null ? undefined : slots.find((s2) => s2.slot === killSlot);
          if (!doomed) return null;
          return (
            <div className="modal-backdrop">
              <div className="modal">
                <div className="modal-kicker">Delete a saved game</div>
                <div className="modal-title">{doomed.slot}</div>
                <div className="modal-sub">
                  {monthLabel(doomed.month)} · {usd(doomed.cash)} cash · saved {new Date(doomed.savedAt).toLocaleDateString()}.
                  This cannot be undone.
                </div>
                <div className="modal-actions">
                  <button className="btn btn-sell" onClick={() => { setKillSlot(null); void dropSave(doomed.slot); }}>Delete it</button>
                  <button className="btn" data-esc onClick={() => setKillSlot(null)}>Keep it</button>
                </div>
              </div>
            </div>
          );
        })()}
        {leaveCard}
      </div>
    </div>
  );
}
