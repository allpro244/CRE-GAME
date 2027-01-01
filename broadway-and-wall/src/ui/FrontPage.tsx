import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ceremonyOf, useStore } from "@/state/store";
import { useCardWait, useNativeReads } from "@/state/nativeReads";
import { deliveryWorthCeremony } from "@/iface/gen/deliveryNotice";
import { START_YEAR } from "@/shared/types";
import { newsWaiting } from "@/state/newsAway";
import { openedCue } from "@/ui/Sounds";
import type { GameState } from "@/shared/engineTypes";
import { GODOT, frontView, siteWatch } from "@/godot/bridge";
import { usd, sf } from "@/ui/format";
import { placeName } from "@/ui/placeName";
import { devUseLabel } from "@/ui/panels/shared";
import { Mark } from "@/ui/kit/Mark";

/** A building that opened, yours or a rival's (store.ts ceremonyOf). */
type Opened = NonNullable<ReturnType<typeof useStore.getState>["deliveryCeremony"]>;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** How much of the window the paper takes, and where the tower's head stands in it (shares of the height). */
const BAND = 0.356, HEAD = 0.135, LINE = 0.235;

/** A card is drawn only when it is its turn (hud.css): the camera and the panels wait for that. */
function useOnScreen(box: React.RefObject<HTMLElement | null>): boolean {
  const [on, setOn] = useState(false);
  useLayoutEffect(() => {
    const app = document.querySelector(".app");
    const look = () => setOn(!!box.current && box.current.getClientRects().length > 0 && document.documentElement.dataset.front !== "film");
    look();
    if (!app) return;
    const mo = new MutationObserver(look);
    mo.observe(app, { childList: true });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-front"] });
    return () => mo.disconnect();
  }, []);
  return on;
}

const unmark = (as: string) => { const on = document.documentElement.dataset; if (on.front === as) delete on.front; };

/** While it is up the camera stands the building there, and the panels make room for it (late.css data-front). */
function useShown(on: boolean, bbl: string, as: "page" | "card", at: () => { left?: number; top?: number; band?: number }) {
  useEffect(() => {
    if (!on) return;
    document.documentElement.dataset.front = as;
    frontView.show(bbl, at());
    return () => { unmark(as); frontView.show(null); };
  }, [on, bbl, as]);
}

/**
 * A BUILDING OF YOURS OPENED, in the new look (modals.tsx AlertBody): your first, and one of the five largest in town, is the
 * front page; any other gets a small card at the side, with the building standing beside it.
 */
export function BuildingOpened({ bbl, queue, close }: { bbl: string; queue: number; close: () => void }) {
  useNativeReads();
  const wait = useCardWait()(bbl), box = useRef<HTMLDivElement>(null), on = useOnScreen(box);
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels), away = useStore((s) => s.newsAway);
  const o = ceremonyOf(game, parcels, bbl, true);
  // (of two that open in one month the first card is the first building: the other's is still waiting behind it)
  const at = game.holdings[bbl]?.deliveredM ?? game.month;
  const waiting = newsWaiting(game, away);
  const before = (b: string, m?: number) => b !== bbl && m !== undefined && m <= at && !waiting.some((a) => a.kind === "delivered" && a.bbl === b);
  const first = !Object.values(game.holdings).some((h) => before(h.bbl, h.deliveredM))
    && !game.exits.some((e) => game.propertyLog?.[e.bbl]?.some((x) => x.kind === "delivered" && x.m >= e.boughtM && x.m <= e.soldM));
  const big = (!!parcels && deliveryWorthCeremony(game, parcels, bbl)) || first;
  useShown(on && !wait && !big, bbl, "card", () => {
    const card = box.current!.firstElementChild!.getBoundingClientRect(), bar = document.querySelector<HTMLElement>(".topbar")?.offsetHeight ?? 0;
    return { left: card.right / window.innerWidth, top: bar / window.innerHeight };
  });
  const small = on && !wait && !big;
  useEffect(() => { if (small) openedCue("opened", bbl); }, [small, bbl]);
  if (!wait && big) return <FrontPage o={o} as="modal-backdrop alert-back" queue={queue} close={close} />;
  const gain = (o.value ?? 0) - (o.basis ?? 0);
  return (
    <div ref={box} className="modal-backdrop alert-back opened-back" data-waiting={wait} data-queue={queue} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal opened-card" role="dialog" aria-modal="true" aria-labelledby="opened-title">
        <div className="modal-title" id="opened-title">{placeName(o.address, bbl)} is open</div>
        <div className="opened-gain"><b className={gain >= 0 ? "pos" : "neg"}>{gain >= 0 ? "+" : ""}{usd(gain)}</b> {gain >= 0 ? "over" : "under"} cost</div>
        <div className="opened-sums">Cost {usd(o.basis ?? 0)}, value {usd(o.value ?? 0)}, {Math.round((o.letPct ?? 0) * 100)}% leased</div>
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={() => { close(); useStore.getState().openProperty(bbl, "leasing"); }}>Leasing</button>
          {filmed(game, bbl) && <button type="button" className="btn" onClick={() => { close(); watch(bbl); }}>Watch it go up</button>}
          <button type="button" className="btn" data-esc onClick={close}>Close</button>
        </div>
      </div>
    </div>
  );
}
/** A building converted from one that stood there has no site to play again. */
const filmed = (game: GameState | null, bbl: string) => GODOT && !!game?.built?.[bbl] && game.built[bbl].shell === undefined;
/** Press and it goes up again on the map. The next card waits until it stands, or until anything is pressed. */
function watch(bbl: string) {
  useStore.getState().setPage("none");
  siteWatch.start(bbl, true);
  document.documentElement.dataset.front = "film";
  const over = (e?: Event) => {
    if (!e && siteWatch.filming()) return;
    if (e instanceof KeyboardEvent && (e.key === "Escape" || e.key === "Enter")) { e.preventDefault(); e.stopImmediatePropagation(); }     // (it would answer the card nobody has seen)
    unmark("film");
    off();
    for (const k of ["pointerdown", "keydown"]) window.removeEventListener(k, over, true);
  };
  const off = siteWatch.subscribe(over);
  for (const k of ["pointerdown", "keydown"]) window.addEventListener(k, over, true);
}

/**
 * A FINISHED TOWER IS THE FRONT PAGE of the town's paper, and the tower stands in front of the headline. The town under it is
 * the game's own, live: Godot takes its camera there and sends the tower's outline, which is left out of the page
 * (shell.gd _cut_out). Without an outline the headline runs across in one piece. New look only; the other look keeps its card.
 */
export function FrontPage({ o, as, queue, close }: { o: Opened; /** the card it stands in for, which the queue of cards counts */ as: string; queue?: number; close: () => void }) {
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLSpanElement>(null), word = useRef<HTMLSpanElement>(null);
  const game = useStore((s) => s.game), town = useStore((s) => s.manifest?.city);
  const on = useOnScreen(box);
  useShown(on, o.bbl, "page", () => ({ top: HEAD, band: BAND }));
  const cut = useSyncExternalStore(frontView.subscribe, frontView.get);
  const [ready, setReady] = useState(!GODOT);
  const [size, setSize] = useState(0);
  useEffect(() => {
    if (!on) return;
    const late = window.setTimeout(() => setReady(true), 4000);     // (no outline: the page comes without one)
    return () => window.clearTimeout(late);
  }, [on]);
  const said = cut?.bbl === o.bbl ? cut : null, tower = said?.mask ? said : null;
  useEffect(() => { if (said) setReady(true); }, [said]);
  useEffect(() => { if (ready && on && !o.rival) openedCue("front", o.bbl); }, [ready, on, o.rival, o.bbl]);
  const parted = !!tower && tower.top < LINE;
  const l = tower?.l ?? 0.5, r = tower?.r ?? 0.5;
  // the headline as large as its narrower side lets it be
  useLayoutEffect(() => {
    const fit = () => {
      const W = window.innerWidth, a = head.current, b = word.current;
      if (!a || !b) return;
      const was = parseFloat(getComputedStyle(a).fontSize), per = (e: HTMLElement) => e.scrollWidth / was;
      const most = Math.min(W * 0.071, window.innerHeight * 0.126), room = (share: number) => share * W - 64 - W * 0.02;
      setSize(Math.floor(parted ? Math.min(most, room(l) / per(a), room(1 - r) / per(b)) : Math.min(most, (W - 128) / (per(a) + per(b) + 0.3))));
    };
    fit();
    window.addEventListener("resize", fit);
    void document.fonts?.ready.then(fit);
    return () => window.removeEventListener("resize", fit);
  }, [parted, l, r, ready]);
  const m = game?.month ?? 0, builder = o.rival ? o.builder : game?.firm?.name ?? "you";
  const gain = o.value !== undefined && o.basis !== undefined ? o.value - o.basis : null;
  const end = (then: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); close(); then(); };
  return (
    <div ref={box} className={`${as} front-page`} data-queue={queue} role="dialog" aria-modal="true" aria-labelledby="front-head" onClick={close}>
      {ready && (
        <div className={"front-paper" + (parted ? " front-parted" : "")}
          style={{ height: `${BAND * 100}vh`, ["--front-l" as string]: `${l * 100}vw`, ["--front-r" as string]: `${(1 - r) * 100}vw`,
            ...(tower ? { ["--front-cut" as string]: `url(data:image/png;base64,${tower.mask})` } : {}) }}>
          <div className="front-mast"><span>{town}</span><b>Broadway &amp; Wall</b><span>{MONTHS[((m % 12) + 12) % 12]} {START_YEAR + Math.floor(m / 12)}</span></div>
          <h1 id="front-head" className="front-head" style={{ fontSize: size || undefined }}>
            <span ref={head}>{placeName(o.address, o.bbl)}</span> <span ref={word}>opens</span>
          </h1>
          <div className="front-by">
            <b>Built by {builder && <Mark kind={o.rival ? "firm" : "you"} name={builder} />}{builder ?? "another firm"}</b>
            <span>{[devUseLabel(o.use) ?? o.use, o.floors && `${o.floors} floor${o.floors === 1 ? "" : "s"}`, sf(o.sf)].filter(Boolean).join(", ")}</span>
          </div>
          {gain !== null && (
            <div className="front-gain"><b className={gain >= 0 ? "pos" : "neg"}>{gain >= 0 ? "+" : ""}{usd(gain)}</b> <span>{gain >= 0 ? "over" : "under"} the {usd(o.basis!)} it cost</span></div>
          )}
        </div>
      )}
      <div className="front-tools modal" onClick={(e) => e.stopPropagation()}>
        {filmed(game, o.bbl) && <button type="button" className="btn btn-primary" onClick={end(() => watch(o.bbl))}>Watch it go up</button>}
        {!o.rival && <button type="button" className="btn" onClick={end(() => useStore.getState().openProperty(o.bbl, "leasing"))}>Leasing</button>}
        <button type="button" className="btn" data-esc onClick={end(() => {})}>Close</button>
      </div>
    </div>
  );
}
