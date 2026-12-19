import { useEffect, useState } from "react";
import { useStore, pendingGoal } from "@/state/store";
import { START_CASH_CHOICES } from "@/shared/types";
import type { competitorOpeningTable } from "@/iface/gen/rivals";
import { openingRank } from "@/shared/rivals";
import type { GameSetup, FieldChoice, HomeChoice, RivalCapital } from "@/shared/types/engine/setup";
import { DEFAULT_SETUP, FIELDS, HOME_OPTIONS, RIVAL_CAPITAL, CLOCK_OPTIONS, CASH_MIN, CASH_MAX, SANDBOX_CASH } from "@/shared/setup";
import { nativeEngine } from "@/godot/engineClient";
import { setupRead } from "@/state/nativeNewGame";
import { setupCity, currentSize, currentDev, currentCash0 } from "@/state/city";
import { cityList, cityName, sizeList, developmentList, extentList, randomSeed, PARK_AMOUNTS } from "@/citygen/index.mjs";
import { drawPlatOffThread } from "@/state/platClient";
import type { PlatReply } from "@/state/platWorker";
import { usd } from "./format";

/**
 * THE GAME SETUP PAGE — which world you play in (revamped 2026-12-10).
 *
 * Four short sections: the town (map, size, build-out, parks), your firm
 * (name, capital, family book), the street (who owns the town and their
 * cash), and the rules (clock, seed, sandbox or ironman). Each choice carries
 * one plain line, no more (owner, 2026-12-10: no long descriptions). Goals,
 * the market-rule switches and the interruption toggles left this page that
 * day: the last two live in the in-game Settings.
 *
 * Every control is about the player and the town, never the economy, and
 * never a dial (CLAUDE.md, "DIFFICULTY IS AN OUTPUT, NOT A DIAL").
 *
 * The defaults are the standard game exactly — test/setup.mjs holds that with
 * a state hash — so a player who presses Break ground without touching
 * anything plays the game everybody else plays.
 */

const CASH_NOTE: Record<number, string> = {
  1_000_000: "One small building, and little reserve.",
  2_500_000: "The standard opening: a couple of buildings and a reserve.",
  5_000_000: "Room to be wrong once.",
  10_000_000: "A diversified first book.",
  20_000_000: "A serious book from month one.",
};

const MAP_LINE: Record<string, string> = {
  somewhere: "A new island drawn from your seed.",
  manhattan: "The real island, lot for lot.",
};

const DEV_LINE: Record<string, string> = {
  landing: "Two thirds empty. Nothing over four floors.",
  frontier: "Over half empty. A two-storey town.",
  village: "Two fifths empty. Nothing over fourteen floors. The standard opening.",
  town1900: "A third empty. The first towers past twenty floors.",
  provincial: "30% empty. A few thirty-floor towers.",
  harbour: "27% empty. Towers to forty floors.",
  spiky: "A third empty, low fabric, a few very tall towers.",
  capital: "A fifth empty. More redeveloping than building.",
  metropolis: "14% empty. Towers past sixty floors. Little dirt left.",
};

const SIZE_LINE: Record<string, string> = {
  hamlet: "Small enough to own a real slice of it.",
  town: "Tight. Every mistake shows.",
  city: "The standard island, two miles end to end.",
  metro: "Twice the land, and more rivals.",
  giant: "Four times the land. You start as a minnow.",
};

const PARK_LINE: Record<string, string> = { low: "One or two greens, sometimes none.", medium: "As the seed draws them.", high: "A leafy town." };

const CLOCK_LINE: Record<string, string> = {
  decisions: "Stops for what you own: loans, leases, capital calls.",
  opportunities: "Also stops for deals offered to you.",
  everything: "Also stops for notices with nothing to decide.",
};

const FIELD_LINE: Record<string, string> = {
  standard: "Families, institutions, builders and funds.",
  prefunds: "No private-equity or opportunity funds at the start.",
};

const BOOK = [
  { n: 0 as const, label: "None" },
  { n: 2 as const, label: "2 buildings" },
  { n: 3 as const, label: "3 buildings" },
  { n: 4 as const, label: "4 buildings" },
];

const HOME_LABEL: Record<HomeChoice, string> = { any: "Anywhere", core: "The core", middle: "Middle ring", edge: "The edge" };

interface Draft {
  island: string; size: string; dev: string; cash0: number;
  field: FieldChoice; inherit: 0 | 2 | 3 | 4; home: HomeChoice; rivalCapital: RivalCapital;
  parks: "low" | "medium" | "high";
  firmName: string; sandbox: boolean; ironman: boolean; clock: NonNullable<GameSetup["clock"]>; seed: number;
}

function useSetupRead<T>(name: Parameters<typeof setupRead>[0], args: unknown[]) {
  const key = JSON.stringify(args);
  const [reply, setReply] = useState<{ key: string; value: T }>();
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!nativeEngine.ready()) return;
      void setupRead<T>(name, JSON.parse(key)).then(value => {
        if (active) setReply({ key, value });
      }).catch(error => console.warn("Setup read failed", name, error));
    };
    const unsubscribe = nativeEngine.subscribe(refresh);
    refresh();
    return () => { active = false; unsubscribe(); };
  }, [key, name]);
  return reply?.key === key ? reply.value : undefined;
}

function capitalFromText(text: string) {
  const match = /^\$?\s*(\d+\.?\d*|\.\d+)\s*m?$/i.exec(text.trim());
  const dollars = match ? Number(match[1]) * 1e6 : NaN;
  return dollars >= CASH_MIN && dollars <= CASH_MAX ? Math.round(dollars / 50_000) * 50_000 : null;
}

function seedFromText(text: string) {
  const n = Number(text);
  return /^\d+$/.test(text.trim()) && n > 0 && n <= 0xffffffff ? n : null;
}

export default function GameSetup({ onBack }: { onBack?: () => void }) {
  const phase = useStore((s) => s.phase);
  const startRun = useStore((s) => s.startRun);
  const loadError = useStore((s) => s.loadError);

  const cities = cityList();
  const sizes = sizeList();
  const devs = developmentList();

  const fresh = (): Draft => {
    const island = setupCity();
    return {
      island, size: currentSize(island), dev: currentDev(island), cash0: currentCash0(),
      field: DEFAULT_SETUP.field, inherit: 0, home: "any", rivalCapital: "medium", parks: "medium",
      firmName: "", sandbox: false, ironman: false, clock: "decisions", seed: randomSeed(),
    };
  };
  const [d, setD] = useState<Draft>(fresh);
  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const isWritten = !!cities.find((c) => c.id === d.island)?.extents;
  const pickIsland = (id: string) => up({ island: id, size: currentSize(id), dev: currentDev(id) });

  const [cashText, setCashText] = useState<string | null>(null);
  const [seedText, setSeedText] = useState(String(d.seed));
  useEffect(() => setSeedText(String(d.seed)), [d.seed]);

  // THE SEED'S MAP. Drawn off the page's thread whenever anything that shapes
  // the town changes, after a short pause. Same makeCity call Break ground
  // makes, so this is the town you will get.
  const [plat, setPlat] = useState<{ key: string; svg?: string; lots?: number; err?: string; prices?: PlatReply["prices"] } | null>(null);
  const platKey = `${d.island}|${d.size}|${d.dev}|${d.parks}|${d.seed}`;
  useEffect(() => {
    if (isWritten) return;
    let gone = false;
    const t = setTimeout(() => {
      void drawPlatOffThread({ island: d.island, seed: d.seed, size: d.size, dev: d.dev, parks: d.parks === "medium" ? undefined : d.parks, streets: "natural" },
        (prices) => { if (!gone) setPlat((x) => x?.key === platKey ? { ...x, prices } : x); })
        .then((r) => { if (!gone) setPlat((x) => ({ key: platKey, svg: r.svg, lots: r.lots, err: r.err, prices: x?.key === platKey ? x.prices : undefined })); });
    }, 250);
    return () => { gone = true; clearTimeout(t); };
  }, [platKey, isWritten]);
  const platFresh = plat?.key === platKey;
  const customCash = !START_CASH_CHOICES.includes(d.cash0 as never);

  const badSeed = seedFromText(seedText) === null;
  const badCash = !d.sandbox && cashText !== null && capitalFromText(cashText) === null;
  const randomiseAll = () => {
    const r = Math.random;
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    setD({
      ...d,
      size: isWritten ? pick(extentList()).id : pick(sizes).id,
      dev: pick(devs).id,
      cash0: pick(START_CASH_CHOICES),
      field: pick(FIELDS).id,
      rivalCapital: pick(RIVAL_CAPITAL).id,
      parks: pick(PARK_AMOUNTS).id,
      inherit: pick([0, 0, 2, 3, 4] as const),
      home: pick(HOME_OPTIONS).id,
      seed: randomSeed(),
      sandbox: false,
    });
    setCashText(null);
  };

  const islandWord = cityName(d.island, d.seed) || cities.find((c) => c.id === d.island)?.name || "the island";
  const firmPlaceholder = useSetupRead<{ name: string }>("generateFirmName", [d.seed])?.name ?? "";
  const extents = extentList();
  const sizeName = isWritten ? extents.find((e) => e.id === d.size)?.name : sizes.find((s) => s.id === d.size)?.name;
  const devIdx = Math.max(0, devs.findIndex((x) => x.id === d.dev));
  const devName = devs[devIdx]?.name;
  const opening = d.sandbox ? SANDBOX_CASH : d.cash0;
  // the table Rust answers (rivals.ts competitorOpeningTable, through the switch), ranked as competitorOpeningRange does
  const cr = useSetupRead<ReturnType<typeof competitorOpeningTable>>("competitorOpeningTable", [d.size, d.field, d.rivalCapital]);
  const rank = cr ? openingRank(cr.rankBy, opening) : 0;

  const summary = [
    d.field !== "standard" ? "before the opportunity funds" : null,
    d.inherit ? `${d.inherit} family buildings` : null,
    d.rivalCapital !== "medium" ? `rivals' cash ${RIVAL_CAPITAL.find((c) => c.id === d.rivalCapital)?.label.toLowerCase()}` : null,
    d.parks !== "medium" && !isWritten ? `${PARK_AMOUNTS.find((x) => x.id === d.parks)?.name.toLowerCase()} parks` : null,
  ].filter(Boolean).join(" · ");

  const breakGround = () => {
    if (badCash || badSeed) return;
    pendingGoal.id = null;
    const setup: Partial<GameSetup> = {
      field: d.field, inherit: d.inherit, home: d.home,
      rivalCapital: d.rivalCapital === "medium" ? undefined : d.rivalCapital,
      // a written-down city's parks are real: the choice only applies to a generated island
      parks: d.parks === "medium" || isWritten ? undefined : d.parks,
      firmName: d.firmName.trim() || firmPlaceholder || undefined, sandbox: d.sandbox, clock: d.clock,
      ironman: d.ironman && !d.sandbox ? true : undefined,
    };
    void startRun(d.island, d.size, d.dev, d.cash0, setup, d.seed);
  };

  /** A row of choices: one segmented control. */
  const seg = <T extends string | number | null>(items: { id: T; label: string; title?: string; disabled?: boolean }[], on: T, set: (v: T) => void, label: string) => (
    <div className="hs-seg" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button key={String(it.id)} type="button" role="radio" aria-checked={it.id === on} disabled={it.disabled}
          className={"hs-seg-btn" + (it.id === on ? " on" : "")} title={it.title} onClick={() => set(it.id)}>{it.label}</button>
      ))}
    </div>
  );
  const row = (label: string, body: React.ReactNode, note?: React.ReactNode) => (
    <div className="hs-row">
      <div className="hs-label">{label}</div>
      <div>{body}{note ? <div className="hs-note">{note}</div> : null}</div>
    </div>
  );
  const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
  const extentLots = (note: string) => note.match(/about ([\d,]+)/i)?.[1];

  return (
    <div className="start setup hs">
      <div className="hs-head">
        <div>
          <div className="hs-kicker">New game</div>
          <div className="start-title">Setup</div>
        </div>
        {onBack && <button type="button" className="setup-back" onClick={onBack}>◂ Back</button>}
      </div>

      <div className="hs-frame">
        <div className="hs-form">
          {/* ------------------------------------------------------- the town */}
          <div className="hs-sec">The town</div>
          <div className="hs-row hs-row-map">
            <div className="hs-label">Map</div>
            <div className="hs-maps">
              {cities.map((c) => (
                <button key={c.id} type="button" className={"hs-map" + (c.id === d.island ? " on" : "")} aria-pressed={c.id === d.island} onClick={() => pickIsland(c.id)}>
                  <span className="hs-map-name">{c.name}</span>
                  <span className="hs-map-line">{MAP_LINE[c.id] ?? c.tagline}</span>
                </button>
              ))}
            </div>
          </div>
          {isWritten
            ? row("Uptown to", seg(extents.map((e) => ({ id: e.id, label: e.name.replace(/^below /, "") })), d.size, (v) => up({ size: v }), "How far uptown"),
                (() => { const e = extents.find((x) => x.id === d.size); const n = e && extentLots(e.note); return `${e?.name ?? ""}${n ? ` · about ${n} lots` : ""}`; })())
            : row("Size", seg(sizes.map((s) => ({ id: s.id, label: s.name })), d.size, (v) => up({ size: v }), "How big"),
                // one lot count (playtest P10): the drawn map's own once it is drawn, the size's estimate until then
                <>{platFresh && plat?.lots ? `${plat.lots.toLocaleString()} lots` : lotsAt(sizes.find((s) => s.id === d.size)?.k ?? 1)} · {SIZE_LINE[d.size] ?? ""}</>)}
          {row("Build-out", (
            <div className="hs-slider">
              <input type="range" min={0} max={devs.length - 1} step={1} value={devIdx} aria-label="How built up"
                aria-valuetext={devName} onChange={(e) => up({ dev: devs[Number(e.target.value)].id })} />
              <span className="hs-slider-val">{devName}</span>
            </div>
          ), DEV_LINE[d.dev] ?? devs[devIdx]?.note)}
          {!isWritten && row("Parks", seg(PARK_AMOUNTS.map((x) => ({ id: x.id, label: x.name })), d.parks, (v) => up({ parks: v }), "How many parks"), PARK_LINE[d.parks])}

          {/* ------------------------------------------------------- your firm */}
          <div className="hs-sec">Your firm</div>
          {row("Name", (
            <input className="hs-input hs-input-wide" placeholder={firmPlaceholder} value={d.firmName} maxLength={48}
              aria-label="Firm name" onChange={(e) => up({ firmName: e.target.value })} />
          ))}
          {row("Capital", (
            <div className="hs-inline">
              {seg(START_CASH_CHOICES.map((v) => ({ id: v, label: shortUsd(v), disabled: d.sandbox })), customCash || d.sandbox ? -1 : d.cash0, (v) => { up({ cash0: v }); setCashText(null); }, "Opening capital")}
              <input id="setup-cash" className={"hs-input mono" + (customCash ? " on" : "")} inputMode="decimal" disabled={d.sandbox}
                placeholder={`$${CASH_MIN / 1e6}–${CASH_MAX / 1e6}M`} aria-label="Custom capital in $M"
                aria-invalid={badCash} value={cashText ?? ""} onChange={(e) => {
                  setCashText(e.target.value);
                  const cash0 = capitalFromText(e.target.value);
                  if (cash0 !== null) up({ cash0 });
                }}
                onBlur={() => {
                  if (cashText !== null && !badCash) setCashText(String(d.cash0 / 1e6));
                }} />
            </div>
          ), <>
            {badCash ? `Enter ${CASH_MIN / 1e6}–${CASH_MAX / 1e6} million or choose a preset.` : d.sandbox ? `Sandbox: ${usd(SANDBOX_CASH)}.` : CASH_NOTE[d.cash0] ?? `${usd(d.cash0)}.`}
            {!isWritten && platFresh && plat?.prices ? <> A typical building here is about <b>{usd(plat.prices.mid.building)}</b>.</> : null}
          </>)}
          {row("Family book", (
            <div className="hs-inline">
              {seg(BOOK.map((b) => ({ id: b.n, label: b.label })), d.inherit, (v) => up({ inherit: v }), "Inherited buildings")}
              {d.inherit > 0 && <span className="hs-note hs-in">in</span>}
              {d.inherit > 0 && seg(HOME_OPTIONS.map((h) => ({ id: h.id, label: HOME_LABEL[h.id] })), d.home, (v) => up({ home: v }), "Where the family's buildings are")}
            </div>
          ), d.inherit ? "Inherited buildings, carrying 35% debt from the hometown bank." : "Start with cash only.")}

          {/* ------------------------------------------------------ the street */}
          <div className="hs-sec">The street</div>
          {row("Rivals", seg(FIELDS.map((f) => ({ id: f.id, label: f.label })), d.field, (v) => up({ field: v }), "The incumbents"), FIELD_LINE[d.field])}
          {row("Their cash", seg(RIVAL_CAPITAL.map((c) => ({ id: c.id, label: c.label })), d.rivalCapital, (v) => up({ rivalCapital: v }), "Their cash"),
            cr ? <span id="setup-mix">{cr.firms} property firms in town. A typical one brings {usd(cr.typical)}; you open <b>{nth(rank)} of {cr.firms + 1} firms</b>. In play, Size rank counts every owner on the street: the firms, and the families, funds and institutions besides.</span> : "Waiting for the opening market…")}

          {/* ------------------------------------------------------- the rules */}
          <div className="hs-sec">Rules</div>
          {row("Clock stops", seg(CLOCK_OPTIONS.map((c) => ({ id: c.id, label: c.label })), d.clock, (v) => up({ clock: v }), "What stops the clock"), CLOCK_LINE[d.clock])}
          {loadError && <div className="start-err">{loadError}</div>}
        </div>

        {/* --------------------------------------------------------- the town */}
        <aside className="hs-town">
          {isWritten ? (
            <div className="hs-town-written">Manhattan's streets and lots are the real ones. The seed deals the buildings, not the map.</div>
          ) : (
            <>
              <div
                className="hs-plat"
                aria-label={`Plat map of ${islandWord}`}
                role="img"
                style={{ opacity: platFresh ? 1 : 0.45 }}
                dangerouslySetInnerHTML={plat?.svg ? { __html: plat.svg.replace("<svg ", '<svg width="100%" height="100%" ') } : undefined}
              />
              <div className="hs-town-cap">
                <span className="hs-town-name">{islandWord}</span>
                <span className="mono hs-note">{!platFresh ? "drawing…" : plat?.err ? "map unavailable" : `${plat?.lots?.toLocaleString()} lots`}</span>
                <button type="button" className="hs-btn" onClick={() => up({ seed: randomSeed() })}>New map</button>
              </div>
            </>
          )}
              <div className="hs-card">
                <div className="hs-card-k">Mode</div>
                {seg([
                  { id: "normal", label: "Standard" },
                  { id: "ironman", label: "Ironman" },
                  { id: "sandbox", label: "Sandbox" },
                ], d.sandbox ? "sandbox" : d.ironman ? "ironman" : "normal", (v) => up({ sandbox: v === "sandbox", ironman: v === "ironman" }), "Mode")}
                <div className="hs-card-note">{d.sandbox ? `${usd(SANDBOX_CASH)}, no bankruptcy, not scored.` : d.ironman ? "One save, kept by the game. Every decision stands." : "Save and load whenever you like."}</div>
                <div className="hs-card-rule" />
                <dl className="hs-card-facts">
                  <dt>Firm</dt><dd>{d.firmName.trim() || firmPlaceholder}</dd>
                  <dt>Capital</dt><dd className="mono">{shortUsd(opening)}</dd>
                  <dt>Family book</dt><dd>{d.inherit ? `${d.inherit} buildings · ${HOME_LABEL[d.home].toLowerCase()}` : "none"}</dd>
                  <dt>Rivals</dt><dd>{cr ? <>{cr.firms} firms · you open {nth(rank)}</> : "—"}</dd>
                </dl>
                <div className="hs-card-rule" />
                <div className="hs-card-k">Seed</div>
                <div className="hs-inline">
                  <input id="setup-seed-in" className="hs-input mono" inputMode="numeric" aria-invalid={badSeed} value={seedText} aria-label="Seed"
                    onChange={(e) => {
                      setSeedText(e.target.value);
                      const seed = seedFromText(e.target.value);
                      if (seed !== null) up({ seed });
                    }} />
                  <button type="button" className="hs-btn" onClick={() => up({ seed: randomSeed() })}>New</button>
                  <button type="button" className="hs-btn" disabled={badSeed} onClick={() => { try { void navigator.clipboard?.writeText(String(d.seed)); } catch { /* no clipboard */ } }}>Copy</button>
                </div>
                {/* playtest P9: the seed draws the map only; the market is dealt fresh each game
                    (owner, Oct 2026: "the economy random every single time"; store.ts startRun) */}
                <div className="hs-card-note">{badSeed ? "Enter a whole number from 1 to 4294967295." : "The same seed draws the same town. The market in it is new each game."}</div>
              </div>
        </aside>
      </div>

      <div className="start-foot setup-foot hs-foot">
        <div className="start-foot-sum">
          <span className="start-foot-town">
            {d.sandbox && <span className="setup-badge">SANDBOX</span>}
            {d.ironman && !d.sandbox && <span className="setup-badge">IRONMAN</span>}
            {`${cities.find((c) => c.id === d.island)?.name} · ${sizeName}`} · {devName} · {shortUsd(opening)}
          </span>
          <span className="start-foot-note">
            {summary ? summary + " · " : ""}seed <span className="mono">{d.seed}</span>
          </span>
        </div>
        <div className="setup-foot-act">
          <button type="button" className="setup-btn" onClick={() => { setD(fresh()); setCashText(null); }}>Standard game</button>
          <button type="button" className="setup-btn" onClick={randomiseAll}>Randomise</button>
          <button className="start-go" disabled={phase !== "menu" || badSeed || badCash} onClick={breakGround}>Break ground ▸</button>
        </div>
      </div>
    </div>
  );
}

/** $2.5M, $20M, $1B: the setup page's money, without trailing zeros. */
function shortUsd(v: number) {
  return v >= 1e9 ? `$${+(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${+(v / 1e6).toFixed(2)}M` : usd(v);
}

// Lot count goes as the square of the scale. The standard island is about
// 1,420 lots measured — a preview of a decision, not a promise.
function lotsAt(k: number) {
  const n = 1420 * k * k;
  return n >= 1000 ? `${(n / 1000).toFixed(n < 3000 ? 1 : 0)}k lots` : `${Math.round(n / 50) * 50} lots`;
}
