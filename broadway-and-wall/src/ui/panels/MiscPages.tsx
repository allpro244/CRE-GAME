import { GODOT } from "@/godot/bridge";
import { exportSaveText, importSaveText, listSaves, type SaveMeta } from "@/state/saves";
import { useEffect, useState } from "react";
import "@/ui/cleanup-leasing.css";
import { BuyingPreset } from "@/ui/kit/InterfaceSwitch";
import { useStore, rewindPrefix, renderScales, graphicsEffects } from "@/state/store";
import { monthLabel } from "@/shared/types";
import type { GameState } from "@/shared/engineTypes";
import { usd } from "@/ui/format";
import { soundOn, setSoundOn, play } from "@/ui/Sounds";
import { pendingTerm, glossId, glossaryEntries } from "@/ui/Glossary";
import { Row } from "@/ui/panels/shared";
import { themePref, setThemePref, type ThemePref } from "@/ui/theme";
import { isIronman } from "@/shared/setup";
import { CLOCK_OPTIONS, describeSetup } from "@/shared/setup";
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
        If you have never bought a building, this page is the whole vocabulary. Everything else in the game
        assumes it. It takes about two minutes and the numbers in it are today's, from your own market.
      </div>

      <div className="page-section">1 · NOI — what the building earns</div>
      <div className="hint">
        <b>Net operating income</b> is the rent the building collects in a year, minus what it costs to run —
        taxes, insurance, repairs, management, the lights in the lobby. It does <b>not</b> subtract the mortgage.
        That is the whole trick of the number: NOI describes the <i>building</i>, so two buyers with different
        loans can look at the same one and agree on what it earns. Your mortgage is your problem, not the
        building's.
        <br /><br />
        A building letting {usd(noi * 1.4)} of rent a year that costs {usd(noi * 0.4)} to run has an NOI
        of <b>{usd(noi)}</b>.
      </div>

      <div className="page-section">2 · Cap rate — the yield you buy it at</div>
      <div className="hint">
        The <b>capitalisation rate</b> is one year's NOI divided by the price. Nothing more.
        <br /><br />
        <span className="mono">cap rate = NOI ÷ price</span>
        <br /><br />
        Buy that {usd(noi)} building for {usd(value)} and you are buying a{" "}
        <b>{cap.toFixed(2)}% cap</b> — the yield your money earns in year one if nothing changes.
        Office in this city trades at about {cap.toFixed(2)}% today, and you can watch that move on the City
        page.
        <br /><br />
        <b>A LOW cap rate means an EXPENSIVE building.</b> That is the part everybody gets backwards at first.
        Paying less for the same income is a higher yield, so cheap buildings have high cap rates. When you hear
        that "cap rates compressed", prices went up.
        <br /><br />
        Cap rates are high where the income is risky — an old building, a weak street, one tenant with three
        years left — and low where it is safe. So the cap rate you are quoted is the market telling you what it
        thinks of your building, in one number.
      </div>

      <div className="page-section">3 · Appraisal — somebody's opinion of the price</div>
      <div className="hint">
        An <b>appraisal</b> is a professional estimate of what a building would sell for. Mostly it is the sum
        above run backwards: take the NOI, pick the cap rate the market is paying for buildings like this one,
        and divide.
        <br /><br />
        <span className="mono">value = NOI ÷ cap rate</span>
        <br /><br />
        It is an <b>opinion, not a price</b>. The price is what somebody actually pays, and the two differ all
        the time. The game shows you an appraisal on every building and an ask next to it; the gap between them
        is most of what there is to read. Lenders care because they lend against the appraisal, so it decides
        how much you can borrow.
      </div>

      <div className="page-section">The two traps</div>
      <div className="hint">
        <b>A high cap rate is not a bargain.</b> It is a warning that somebody else looked and passed. Find out
        what they saw — the roll, the lease expiries, the condition — before you decide you are cleverer.
        <br /><br />
        <b>Debt cuts both ways.</b> Borrowing at 6% to buy a 8% yield makes money, and the same loan against a
        building whose tenants leave will take the building. That is what most of the failures in this game are.
      </div>

      <div className="page-section">The words you will meet next</div>
      <div className="grid">
        <Row k="Occupancy" v="How much of the building is let. The rest earns nothing and still costs you." />
        <Row k="Rent roll" v="The list of who is in the building, what they pay, and when they can leave." />
        <Row k="LTV" v="Loan to value — the share of the price the lender put up." />
        <Row k="DSCR" v="NOI divided by the loan payments. Under 1.0 the building cannot pay its own mortgage." />
        <Row k="Yield on cost" v="NOI ÷ what it cost you to build it. The developer's version of a cap rate." />
        <Row k="Lease-up" v="The months between opening an empty building and filling it. Nobody's favourite." />
      </div>
      <div className="hint">
        That is the vocabulary. Everything else the game will teach you by charging you for it.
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
      <div className="page-section">Glossary — every underlined word</div>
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
      <div className="setting-text" title="The desks and cards; the city keeps its own light.">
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
      <BuyingPreset />
      <ThemePicker />
      <Toggle
        on={sound}
        set={(v) => { setSoundOn(v); setSound(v); if (v) play("milestone"); }}
        label="Sounds"
        detail="A soft bell on a milestone, a delivery, a sale and a year closing; a low note on an error. Synthesised, quiet, never on the monthly tick."
      />
      <div className="page-section">Interruptions</div>
      {/* THE CLOCK, as chosen on the setup page — editable here for the life
          of the campaign. See stopRule in engine/sim.ts. */}
      <div className="setting-row">
        <div className="setting-text" title={"What stops Yr / Skip / Play. " + (CLOCK_OPTIONS.find((c) => c.id === clockMode)?.note ?? "")}>
          <span className="has-gloss" style={{ fontWeight: 600 }}>Clock stops for</span>
        </div>
        <div className="seg" role="radiogroup" aria-label="What stops the clock">
          {CLOCK_OPTIONS.map((c) => {
            const on = clockMode === c.id;
            return (
              <button key={c.id} type="button" role="radio" aria-checked={on} title={c.note}
                className={"seg-btn" + (on ? " on" : "")}
                onClick={() => flip({ clockStops: c.id === "decisions" ? undefined : c.id })}>{c.label}</button>
            );
          })}
        </div>
      </div>
      {clockMode !== "decisions" && <Toggle
        on={game.brokerStops !== "never"}
        set={(v) => flip({ brokerStops: v ? undefined : "never" })}
        label="Broker first looks stop the clock"
        detail="On, Yr / Skip / Play stop when a broker's private window on a building is about to lapse — only for buildings you could fund at a typical 65% loan. Off, they wait on the Marketplace, marked FIRST LOOK."
      />}
      <Toggle
        on={!popupsOff}
        set={(v) => setPopupsOff(!v)}
        label="Pop-up cards"
        detail="Offers, bid lists and the auction take the screen when they arrive. Off, they wait on Deals — nothing is lost but the interruption. Letters of intent and renewals always take the screen and stop the clock; a building on auto-lease answers its own."
        more={"Covers quiet offers and marketed bid lists on buildings you are selling, portfolio indications and the auction card. "
          + "Off, they wait on Deals (watch the badge) and on the property desk — not on Portfolio, which only shows that a deed is listed. "
          + "Turn this off to simulate long stretches. Bid lists on your sales, portfolio indications and a ground tenant's default "
          + "are stop-everything cards — the switch below governs those."}
      />
      <Toggle
        on={!alertsOff}
        set={(v) => setAlertsOff(!v)}
        label="Stop-everything cards"
        detail="Bids on a sale you listed, an indication on a book you put up, and your ground tenant's default take the screen. Off, you read them on Deals and News instead. Black swans and the central bank's big moves — a turn of the cycle, half a point or more, a new chair — always stop the game, whatever this says; routine quarter-point steps are in the news — and a single kind can be muted from its own card instead."
        more={"Bank failures, economy-wide events and a competitor's book taken back pass as a line at the top of the screen and do not stop play, "
          + "unless the clock is set to stop for opportunities too or for everything. "
          + "Each is written into the news feed the moment it fires, so turning this off loses the interruption and not the event. "
          + "A lender taking a competitor's whole book puts the package on Marketplace under Books for sale. "
          + "With both switches off a sale or portfolio bid still stops Year/Skip and badges Deals, but will not take the screen — "
          + "and a quiet offer lapses in two months, a bid list in fourteen, a portfolio indication in three, if you never open the desk."}
      />
      {mutedAlerts.length > 0 && (
        <div className="dim" style={{ margin: "4px 0 10px" }} title="Not stopping you for these. Black swans and the central bank's big moves always stop the game.">
          Muted: {mutedAlerts.map((k, i) => (
            <span key={k}>{i > 0 ? " · " : ""}{({ bank: "bank failures", portfolio: "books and portfolio offers", ground: "ground-lease defaults", sale: "bid lists on your sales", fed: "central-bank news", delivered: "deliveries" } as Record<string, string>)[k] ?? k}{" "}
              <button type="button" className="linkish" title="Stop me again for these" onClick={() => muteAlertKind(k, false)}>(unmute)</button></span>
          ))}
        </div>
      )}
      <Toggle
        on={!game.brokersOff}
        set={(v) => flip({ brokersOff: !v })}
        label="Brokers ring you"
        detail="Off-market deals arrive by phone a few times a year once the street knows your name. Off, the phones stay silent entirely — nothing arrives, on any page."
      />
      {/* the two renderer switches were filed under Interruptions */}
      <div className="page-section">Display</div>
      <Toggle
        on={hoverCard}
        set={setHoverCard}
        label="Hover card"
        detail="Point at a building on the map to see its owner, occupancy, rent, value and asking price. Off, the map stays clean and a click still opens the building. Also on the map's bottom strip as Stats."
      />
      <Toggle
        on={fpsOn}
        set={setFpsOn}
        label="Frame counter"
        detail="A frames-per-second readout in the top bar. It is an instrument for looking at the renderer, not part of the game, and it is off unless you want it."
      />
      {!GODOT && (<>
      <div className="page-section" style={{ marginTop: 10 }}>Look</div>
      <div className="btn-row">
        <button type="button" className={"btn" + (diorama ? " btn-on" : "")} title="A toy city: bright colours, soft blue shadows, a miniature blur." onClick={() => setDiorama(true)}>Diorama</button>
        <button type="button" className={"btn" + (!diorama ? " btn-on" : "")} title="The earlier, plainer grade." onClick={() => setDiorama(false)}>Classic</button>
      </div>
      </>)}
      <div className="page-section" style={{ marginTop: 10 }} title="Looks only — the city, its numbers and your save are the same at every setting. If the map stutters, step down one.">Graphics</div>
      <div className="btn-row">
        {([
          ["ultra", "Ultra", "200% render scale per axis, four times native pixels. Longest facade detail range. Lower the render scale under Advanced to keep the detail at a lower cost."],
          ["extreme", "Extreme", "150% render scale, 16× texture filtering and extended facade detail."],
          ["max", "Max", "Native resolution with global illumination, volumetric fog, adaptive exposure and 8192 px sun shadows."],
          ["high", "High", "Native resolution with temporal anti-aliasing, screen space reflections and 4096 px sun shadows."],
          ["medium", "Medium", "85% render scale with FSR 2 upscaling and 2048 px sun shadows."],
          ["low", "Low", "75% render scale, 2× MSAA, no sun shadows or screen space reflections."],
        ] as const).map(([q, label, tip]) => (
          <button key={q} type="button" aria-pressed={graphics === q} className={"btn" + (graphics === q ? " btn-on" : "")} title={tip} onClick={() => setGraphics(q)}>{label}</button>
        ))}
      </div>
      {GODOT && (<>
        <div className="hint" aria-live="polite">
          {renderPercent}% scale · {Number(((renderPercent / 100) ** 2).toFixed(2))}× native pixels · {nativeFsr ? "FSR 2 Native AA" : options.aa === "auto" ? autoAA : options.aa === "fxaa" ? "FXAA" : "AA off"}
          {custom && <> · <button type="button" className="linkish" onClick={() => setGraphics(graphics)}>Restore preset</button></>}
        </div>
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer" }}>Advanced graphics{custom ? " · Custom" : ""}</summary>
          <div className="hint">Lower render scale to keep the same building detail at a lower pixel count. The interface stays at native resolution.</div>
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
          <div className="hint">Auto uses {autoAA} in Forward+. {renderPercent !== 100 && "FXAA and Off use bilinear scaling."}</div>
          {graphics !== "low" && <>
            <div className="hint">FSR 2 Native AA sets the render scale to 100% and uses temporal anti-aliasing at full resolution.</div>
            {(fsr || renderPercent >= 100) && <>
              <div className="page-section">{fsr ? "FSR 2 sharpening" : "Adaptive sharpening"}</div>
              <div className="btn-row">
                {(["auto", "off", "soft", "strong"] as const).map(sharpness =>
                  <button key={sharpness} type="button" className={"btn" + (options.sharpness === sharpness ? " btn-on" : "")}
                    aria-pressed={options.sharpness === sharpness} onClick={() => customize({ ...options, sharpness })}>
                    {sharpness === "off" && fsr ? "Minimum" : sharpness[0].toUpperCase() + sharpness.slice(1)}
                  </button>)}
              </div>
              <div className="hint">{fsr ? "FSR 2 handles sharpening internally." : "Bring out facade detail while limiting halos along the skyline."}</div>
            </>}
          </>}
          {graphicsEffects.map((id) => {
            const [label, detail, available] = ({
              shadows: ["Sun shadows", "Cast directional shadows from buildings and street objects.", graphics !== "low"],
              ao: ["Ambient occlusion", "Darken recesses and contact points.", graphics !== "low"],
              ssr: ["Screen space reflections", "Reflect visible surfaces in the harbour and glass.", graphics !== "low"],
              gi: ["Global illumination", "Use distance fields and screen space bounce lighting.", topTier],
              fog: ["Volumetric fog", "Add shafts of sunlight in haze. Distance haze remains visible when disabled.", topTier],
              exposure: ["Adaptive exposure", "Adjust brightness as the camera moves between sun and shade.", topTier],
              grade: ["Photographic color", "Deepen midtone contrast with cooler shade and warm highlights. Softens in fog and rain.", graphics !== "low"],
              glow: ["Glow", "Soften bright highlights.", true],
            } as const)[id];
            return available && <Toggle key={id} label={label} detail={detail} on={!options.disabled.includes(id)}
              set={(on) => customize({ ...options, disabled: on ? options.disabled.filter((v) => v !== id) : [...options.disabled, id] })} />;
          })}
        </details>
        <div className="page-section" style={{ marginTop: 10 }} title="The desktop app's window. F11 switches between Windowed and Fullscreen.">Display</div>
        <div className="btn-row">
          {([
            ["windowed", "Windowed", "A window you can move and resize."],
            ["fullscreen", "Fullscreen", "The whole screen, without a frame; Alt+Tab to other windows works as usual (F11)."],
          ] as const).map(([d, label, tip]) => (
            <button key={d} type="button" className={"btn" + (display === d ? " btn-on" : "")} title={tip} onClick={() => setDisplay(d)}>{label}</button>
          ))}
        </div>
      </>)}
      <div className="page-section" style={{ marginTop: 18 }}
        title={"Time shortcuts are disabled while a blocking decision card is on screen; answer or dismiss the card first.\n\n"
          + "Pop-up cards is a preference of this browser and applies to every campaign. The broker and auction switches are decisions of this firm and travel with the save."}>
        Keyboard
      </div>
      <div className="grid">
        <Row k="Space / G" v="Play / pause" title="Play / pause — the clock runs a month a second and pauses when something needs you" />
        <Row k="Y" v="Advance a year" title="Advance up to one year, stopping when a decision arrives" />
        <Row k="N" v="Next decision" title="Skip to the next decision, up to three years" />
        <Row k="M" v="Map only" title="Map only — hide firm pages, keep the skyline" />
        <Row k="P" v="Photo frame" title="Photo frame — hide all chrome for a clean skyline still" />
        <Row k="Escape" v="Not now / close" title="Put off the card in front of you (its Not now), else close the open page, else deselect" />
        <Row k="1 – 9" v="Open a desk" title="Open a desk: Portfolio, Market, Deals, Capital, City, Firm" />
        <Row k="⌘K / Ctrl K" v="Search" title="Search every building, desk and firm" />
        <Row k="?" v="All keys" title="Every key on one card, from anywhere" />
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
        <div className="page-section-head" title="Not part of the game. It books nothing and proves nothing — it just puts money on the table so you can try things without playing your way to them first.">Testing</div>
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
      <div>One save, written by the game. Every decision stands.</div>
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
      <div className="page-section-head" title="The game keeps a copy of this campaign from the start of each of its last five years. Load one to go back; everything after it is lost unless you saved it under a name.">Yearly autosaves</div>
      {!points.length && <div className="dim">None yet: the first is written as this year begins.</div>}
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

// Named saves are deliberate snapshots; the live campaign is also protected by
// a debounced idle autosave that stays out of this list.
export function SaveSlots() {
  useNativeReads();
  const slots = useStore((s) => s.slots);
  const thisRun = useStore((s) => s.game);
  const { saveTo, loadFrom, dropSave, refreshSlots } = useStore.getState();
  const [name, setName] = useState("");
  // The named save with a deletion pending — window.confirm here had the same
  // browser-chrome problem as demolition, and the same silent-false failure.
  const [killSlot, setKillSlot] = useState<string | null>(null);
  useEffect(() => { void refreshSlots(); }, [refreshSlots]);
  return (
    <div className="page-section">
      <div className="page-section-head" title="Your live campaign autosaves after changes and Continue opens the newest state. Name a slot when you want a permanent snapshot you can return to without overwriting it.">Named saves</div>
      {thisRun?.setup && (
        <div className="dim" style={{ marginBottom: 6 }}>
          This campaign: {thisRun.setup.sandbox ? <span className="badge badge-warn">SANDBOX</span> : null}{" "}
          {describeSetup(thisRun.setup) || "the standard world"} · seed <span className="mono">{thisRun.citySeed ?? thisRun.seed}</span>
        </div>
      )}
      <div className="btn-row" style={{ marginTop: 8 }}>
        <input
          className="ask-input mono"
          style={{ width: 200 }}
          placeholder="name this save"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) { void saveTo(name.trim()); setName(""); } }}
          aria-label="Name this save"
        />
        <button className="btn btn-buy" disabled={!name.trim()} onClick={() => { void saveTo(name.trim()); setName(""); }}>
          Save
        </button>
      </div>
      {/* A SAVE AS A FILE (owner, 2026-12-02: "how can I export my save"): the
          campaign downloads as one file to keep or send, and a file comes back
          in as a named save to load. */}
      <div className="btn-row" style={{ marginTop: 8 }}>
        <button className="btn" disabled={!thisRun} title="Download this campaign as a file you can keep or send" onClick={() => {
          const g = useStore.getState().game;
          if (!g) return;
          const blob = new Blob([exportSaveText(g)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = `broadway-and-wall-${monthLabel(g.month).replace(/\s+/g, "-")}.bwsave.json`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        }}>Export current game</button>
        <label className="btn" title="Load a save file someone sent you (it is added to your named saves)">
          Import a save file
          <input type="file" accept=".json,application/json" style={{ display: "none" }} onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const slot = `imported ${f.name.replace(/\.bwsave\.json$|\.json$/, "")}`.slice(0, 60);
            const r = await importSaveText(await f.text(), slot);
            if (r.err) { useStore.setState({ toast: { text: r.err, kind: "critical", at: Date.now() } }); return; }
            await refreshSlots();
            useStore.setState({ toast: { text: `Imported as “${slot}” — press Load on it below.`, kind: "ok", at: Date.now() } });
          }} />
        </label>
      </div>
      <div style={{ marginTop: 10 }}>
        {slots.map((m) => (
          <div key={m.slot} className="slot-row">
            <div>
              <div className="slot-name">{m.slot}</div>
              <div className="slot-meta mono">{monthLabel(m.month)} · {usd(m.cash)} cash · saved {new Date(m.savedAt).toLocaleDateString()}</div>
              {m.setup && <div className="slot-meta">{m.sandbox ? <span className="badge badge-warn">SANDBOX</span> : null} {m.setup}</div>}
            </div>
            <div className="btn-row" style={{ margin: 0 }}>
              <button className="btn btn-buy" onClick={() => void loadFrom(m.slot)}>Load</button>
              <button className="btn btn-sell" onClick={() => setKillSlot(m.slot)}>Delete</button>
            </div>
          </div>
        ))}
        {!slots.length && <div className="dim">None</div>}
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
                  Gone is gone — there is no bin to fish it back out of.
                </div>
                <div className="modal-actions">
                  <button className="btn btn-sell" onClick={() => { setKillSlot(null); void dropSave(doomed.slot); }}>Delete it</button>
                  <button className="btn" data-esc onClick={() => setKillSlot(null)}>Keep it</button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
