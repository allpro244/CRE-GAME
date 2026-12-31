import { useEffect, useState } from "react";
import { useStore, pendingGoal } from "@/state/store";
import { START_CASH_CHOICES, DEFAULT_START_CASH } from "@/shared/types";
import type { GameSetup, FieldChoice, HomeChoice, RivalCapital } from "@/shared/types/engine/setup";
import { DEFAULT_SETUP, FIELDS, HOME_OPTIONS, RIVAL_CAPITAL, CLOCK_OPTIONS, CASH_MIN, CASH_MAX, SANDBOX_CASH } from "@/shared/setup";
import { nativeEngine } from "@/godot/engineClient";
import { setupRead } from "@/state/nativeNewGame";
import { setupCity, currentSize, currentDev, currentCash0, defaultSize, defaultDev, sizeName, DEFAULT_CITY } from "@/state/city";
import { cityList, cityName, sizeList, developmentList, ISLAND, randomSeed, PARK_AMOUNTS } from "@/citygen/index.mjs";
import { drawPlatOffThread, dropPlat } from "@/state/platClient";
import type { PlatReply } from "@/state/platWorker";
import { usd } from "./format";
import { useLeaveGame } from "./LeaveGame";
import { VideoSettingsButton } from "./VideoSettings";

/**
 * THE GAME SETUP PAGE — which world you play in (revamped 2026-12-10).
 *
 * Four short sections: the town (map, size, build-out, parks), your firm
 * (name, starting cash, inherited buildings), the street (who owns the town and their
 * cash), and the rules (clock, seed, sandbox or ironman). A choice carries
 * a line only where its label leaves something out (owner, 2026-12-10: no long descriptions). Goals,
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

const MAP_LINE: Record<string, string> = {
  somewhere: "Drawn from the seed",
  [ISLAND]: "Real streets and density",
};

const SIZE_LINE: Record<string, string> = {
  metro: "2x standard land, more competitors",
  giant: "4x standard land, more competitors",
  world: "About 8x standard land, more competitors. Slower to start, slower months",
};

const DEV_LINE: Record<string, string> = {
  landing: "Mostly open land",
  frontier: "Scattered low buildings",
  village: "Standard. Low-rise, many vacant lots",
  town1900: "Built around the harbor, gaps farther out",
  provincial: "Busier downtown, some taller buildings",
  harbour: "Fewer sites left for new construction",
  spiky: "Low-rise, scattered tower sites",
  capital: "Dense center, more redevelopment",
  metropolis: "Few open lots",
};

const PARK_LINE: Record<string, string> = { low: "None to two", high: "Fewer lots to build on" };

export const CLOCK_LINE: Record<string, string> = {
  decisions: "Loans, leases and bills that need an answer",
  opportunities: "Also deals offered to you",
  everything: "Also notices with nothing to decide",
};

const BOOK = [
  { n: 0 as const, label: "None" },
  { n: 2 as const, label: "2 buildings" },
  { n: 3 as const, label: "3 buildings" },
  { n: 4 as const, label: "4 buildings" },
];

const HOME_LABEL: Record<HomeChoice, string> = { any: "Anywhere", core: "Core", middle: "Middle ring", edge: "Edge" };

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

  // Manhattan has one size and one build-out: the one it is drawn at.
  const townSetting = (id: string, standard = false) => standard || id === ISLAND
    ? { size: defaultSize(id), dev: defaultDev(id) } : { size: currentSize(id), dev: currentDev(id) };
  // The page opens on the town you last played; "Reset to standard" is the same for everyone.
  const draft = (standard: boolean): Draft => {
    const island = standard ? DEFAULT_CITY : setupCity();
    return {
      island, ...townSetting(island, standard),
      cash0: standard ? DEFAULT_START_CASH : currentCash0(),
      field: DEFAULT_SETUP.field, inherit: 0, home: "any", rivalCapital: "medium", parks: "medium",
      firmName: "", sandbox: false, ironman: false, clock: "decisions", seed: randomSeed(),
    };
  };
  const [d, setD] = useState<Draft>(() => draft(false));
  const [leave, leaveCard] = useLeaveGame();
  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const drawn = d.island === ISLAND;
  const pickIsland = (id: string) => up({ island: id, ...townSetting(id) });

  const [cashText, setCashText] = useState<string | null>(null);
  const [seedText, setSeedText] = useState(String(d.seed));
  useEffect(() => setSeedText(String(d.seed)), [d.seed]);

  // THE SEED'S MAP. Drawn off the page's thread whenever anything that shapes
  // the town changes, after a short pause. Same makeCity call Break ground
  // makes, so this is the town you will get.
  const [plat, setPlat] = useState<{ key: string; svg?: string; lots?: number; err?: string; prices?: PlatReply["prices"] } | null>(null);
  const platKey = `${d.island}|${d.size}|${d.dev}|${d.parks}|${d.seed}`;
  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => {
      void drawPlatOffThread({ island: d.island, seed: d.seed, size: d.size, dev: d.dev, parks: d.parks === "medium" ? undefined : d.parks, streets: "natural" },
        (prices) => { if (!gone) setPlat((x) => x?.key === platKey ? { ...x, prices } : x); })
        .then((r) => { if (!gone) setPlat((x) => ({ key: platKey, svg: r.svg, lots: r.lots, err: r.err, prices: x?.key === platKey ? x.prices : undefined })); });
    }, 250);
    return () => { gone = true; clearTimeout(t); };
  }, [platKey]);
  const platFresh = plat?.key === platKey;
  const customCash = !START_CASH_CHOICES.includes(d.cash0 as never);

  const badSeed = seedFromText(seedText) === null;
  const badCash = !d.sandbox && cashText !== null && capitalFromText(cashText) === null;
  const randomizeAll = () => {
    const r = Math.random;
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    setD({
      ...d,
      ...(drawn ? {} : { size: pick(sizes).id, dev: pick(devs).id }),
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

  const islandWord = cityName(d.island, d.seed) || cities.find((c) => c.id === d.island)?.name || "Island";
  const firmPlaceholder = useSetupRead<{ name: string }>("generateFirmName", [d.seed])?.name ?? "";
  const size = sizeName(d.island, d.size);
  const devIdx = Math.max(0, devs.findIndex((x) => x.id === d.dev));
  const devName = devs[devIdx]?.name;
  const opening = d.sandbox ? SANDBOX_CASH : d.cash0;
  const breakGround = () => {
    if (badCash || badSeed) return;
    pendingGoal.id = null;
    const setup: Partial<GameSetup> = {
      field: d.field, inherit: d.inherit, home: d.home,
      rivalCapital: d.rivalCapital === "medium" ? undefined : d.rivalCapital,
      // Manhattan's parks are the real ones: the choice only applies to a generated island
      parks: d.parks === "medium" || drawn ? undefined : d.parks,
      firmName: d.firmName.trim() || firmPlaceholder || undefined, sandbox: d.sandbox, clock: d.clock,
      ironman: d.ironman && !d.sandbox ? true : undefined,
    };
    void startRun(d.island, d.size, d.dev, d.cash0, setup, d.seed);
  };

  /** A row of choices: one segmented control. */
  const seg = <T extends string | number | null>(items: { id: T; label: string; sub?: string; title?: string; disabled?: boolean }[], on: T, set: (v: T) => void, label: string) => (
    <div className="hs-seg" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button key={String(it.id)} type="button" role="radio" aria-checked={it.id === on} disabled={it.disabled}
          className={"hs-seg-btn" + (it.id === on ? " on" : "")} title={it.title} onClick={() => set(it.id)}>{it.label}{it.sub ? <span className="hs-seg-sub">{it.sub}</span> : null}</button>
      ))}
    </div>
  );
  const row = (label: string, body: React.ReactNode, note?: React.ReactNode) => (
    <div className="hs-row">
      <div className="hs-label">{label}</div>
      <div>{body}{note ? <div className="hs-note">{note}</div> : null}</div>
    </div>
  );

  return (
    <div className="start setup hs">
      <div className="hs-head">
        <div>
          <div className="start-title">New game</div>
        </div>
        <div className="hs-head-act">
          <VideoSettingsButton />
          {onBack && <button type="button" className="setup-back" onClick={() => { dropPlat(); onBack(); }}>Back</button>}
        </div>
      </div>

      <div className="hs-frame">
        <div className="hs-form">
          {/* ------------------------------------------------------- the town */}
          <div className="hs-sec">City</div>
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
          {drawn
            ? row("Size", <span>{size}</span>,
                "About 3x a Great City. A new game takes minutes to start and months are slow.")
            : row("Size", seg(sizes.map((s) => ({ id: s.id, label: s.name, sub: `${s.usual.toLocaleString()} lots` })), d.size, (v) => up({ size: v }), "Size"), SIZE_LINE[d.size])}
          {!drawn && row("Build-out", (
            <div className="hs-slider">
              <input type="range" min={0} max={devs.length - 1} step={1} value={devIdx} aria-label="Build-out"
                aria-valuetext={devName} onChange={(e) => up({ dev: devs[Number(e.target.value)].id })} />
              <span className="hs-slider-val">{devName}</span>
            </div>
          ), DEV_LINE[d.dev])}
          {!drawn && row("Parks", seg(PARK_AMOUNTS.map((x) => ({ id: x.id, label: x.name })), d.parks, (v) => up({ parks: v }), "Parks"), PARK_LINE[d.parks])}

          {/* ------------------------------------------------------- your firm */}
          <div className="hs-sec">Your firm</div>
          {row("Name", (
            <input className="hs-input hs-input-wide" placeholder={firmPlaceholder} value={d.firmName} maxLength={48}
              aria-label="Firm name" onChange={(e) => up({ firmName: e.target.value })} />
          ))}
          {row("Starting cash", (
            <div className="hs-inline">
              {seg(START_CASH_CHOICES.map((v) => ({ id: v, label: shortUsd(v), disabled: d.sandbox })), customCash || d.sandbox ? -1 : d.cash0, (v) => { up({ cash0: v }); setCashText(null); }, "Starting cash")}
              <input id="setup-cash" className={"hs-input" + (customCash ? " on" : "")} inputMode="decimal" disabled={d.sandbox}
                placeholder={`$${CASH_MIN / 1e6}M to $${CASH_MAX / 1e6}M`} aria-label="Another amount, in millions of dollars"
                aria-invalid={badCash} value={cashText ?? ""} onChange={(e) => {
                  setCashText(e.target.value);
                  const cash0 = capitalFromText(e.target.value);
                  if (cash0 !== null) up({ cash0 });
                }}
                onBlur={() => {
                  if (cashText !== null && !badCash) setCashText(`$${d.cash0 / 1e6}M`);
                }} />
            </div>
          ), <>
            {badCash ? `Enter $${CASH_MIN / 1e6}M to $${CASH_MAX / 1e6}M.` : d.sandbox ? `Sandbox starts with ${shortUsd(SANDBOX_CASH)}.` : "Local prices usually run 0.6x to 1.6x typical. Cash does not change with them."}
            {!drawn && platFresh && plat?.prices ? <> Typical building price {usd(plat.prices.mid.building)}</> : null}
          </>)}
          {row("Inherited buildings", (
            <div className="hs-inline">
              {seg(BOOK.map((b) => ({ id: b.n, label: b.label })), d.inherit, (v) => up({ inherit: v }), "Inherited buildings")}
              {d.inherit > 0 && <span className="hs-note hs-in">in</span>}
              {d.inherit > 0 && seg(HOME_OPTIONS.map((h) => ({ id: h.id, label: HOME_LABEL[h.id] })), d.home, (v) => up({ home: v }), "Where the inherited buildings are")}
            </div>
          ), d.inherit ? "In addition to cash. Loans up to 35% of value. Some have none." : null)}

          {/* ------------------------------------------------------ the street */}
          <div className="hs-sec">Competitors</div>
          {row("Types", seg(FIELDS.map((f) => ({ id: f.id, label: f.label })), d.field, (v) => up({ field: v }), "Competitor types"), d.field === "prefunds" ? "At the start only" : null)}
          {row("Cash at start", seg(RIVAL_CAPITAL.map((c) => ({ id: c.id, label: c.label })), d.rivalCapital, (v) => up({ rivalCapital: v }), "Competitors' cash at start"))}

          {/* ------------------------------------------------------- the rules */}
          <div className="hs-sec">Rules</div>
          {row("Clock stops for", seg(CLOCK_OPTIONS.map((c) => ({ id: c.id, label: c.label })), d.clock, (v) => up({ clock: v }), "What stops the clock"), CLOCK_LINE[d.clock])}
          {loadError && <div className="start-err">{loadError}</div>}
        </div>

        {/* --------------------------------------------------------- the town */}
        <aside className="hs-town">
          <>
              <div
                className="hs-plat"
                aria-label={`Map of ${islandWord}`}
                role="img"
                style={{ opacity: platFresh ? 1 : 0.45, ...(drawn ? { aspectRatio: "3 / 4" } : {}) }}
                dangerouslySetInnerHTML={plat?.svg ? { __html: plat.svg.replace("<svg ", '<svg width="100%" height="100%" ') } : undefined}
              />
              <div className="hs-town-cap">
                <span className="hs-town-name">{islandWord}</span>
                <span className="hs-note">{!platFresh ? "Drawing" : plat?.err ? "Map unavailable" : `${plat?.lots?.toLocaleString()} lots`}</span>
                <button type="button" className="hs-btn" onClick={() => up({ seed: randomSeed() })}>New map</button>
              </div>
          </>
              <div className="hs-card">
                <div className="hs-card-k">Mode</div>
                {seg([
                  { id: "normal", label: "Standard" },
                  { id: "ironman", label: "Ironman" },
                  { id: "sandbox", label: "Sandbox" },
                ], d.sandbox ? "sandbox" : d.ironman ? "ironman" : "normal", (v) => up({ sandbox: v === "sandbox", ironman: v === "ironman" }), "Mode")}
                <div className="hs-card-note">{d.sandbox ? `${shortUsd(SANDBOX_CASH)} cash, no bankruptcy, not scored.` : d.ironman ? "One save. Decisions cannot be undone." : null}</div>
                <div className="hs-card-rule" />
                <div className="hs-card-k">Seed</div>
                <div className="hs-inline">
                  <input id="setup-seed-in" className="hs-input" inputMode="numeric" aria-invalid={badSeed} value={seedText} aria-label="Seed"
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
                <div className="hs-card-note">{badSeed ? "Enter a whole number from 1 to 4294967295." : drawn ? "Sets lots, buildings and owners. The economy and price level differ every game." : "Same seed and city settings, same map. The economy and price level differ every game."}</div>
              </div>
        </aside>
      </div>

      <div className="start-foot setup-foot hs-foot">
        <div className="start-foot-sum">
          <span className="start-foot-town">
            {[d.sandbox ? "Sandbox" : d.ironman ? "Ironman" : null, cities.find((c) => c.id === d.island)?.name, size, drawn ? null : devName, `${shortUsd(opening)} cash`].filter(Boolean).join(", ")}
          </span>
        </div>
        <div className="setup-foot-act">
          <button type="button" className="setup-btn" onClick={() => { setD(draft(true)); setCashText(null); }}>Reset to standard</button>
          <button type="button" className="setup-btn" onClick={randomizeAll}>Randomize</button>
          <button className="start-go" disabled={phase !== "menu" || badSeed || badCash}
            title={badSeed ? "Enter a valid seed" : badCash ? "Enter a valid starting cash" : undefined} onClick={() => leave(breakGround)}>Break ground</button>
        </div>
      </div>
      {leaveCard}
    </div>
  );
}

/** $2.5M, $20M, $1B: the setup page's money, without trailing zeros. */
function shortUsd(v: number) {
  return v >= 1e9 ? `$${+(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${+(v / 1e6).toFixed(2)}M` : usd(v);
}
