import { useEffect, useState, useSyncExternalStore } from "react";
import TopBar from "@/ui/TopBar";
import RightPanel from "@/ui/RightPanel";
import StartMenu from "@/ui/StartMenu";
import MapRail from "@/ui/MapRail";
import MapControls from "@/ui/MapControls";
import { FundClosedCard } from "@/ui/panels/FundDesk";
import YearReview, { MilestoneFlash, ExitCard, GoalCard } from "@/ui/YearReview";
import Shortcuts from "@/ui/Shortcuts";
import AutoPlay from "@/ui/AutoPlay";
import LeaseToasts from "@/ui/LeaseToasts";
import PerfPanel from "@/ui/PerfPanel";
import Sounds from "@/ui/Sounds";
import RunRecorder from "@/ui/RunRecords";
import DeliveryCeremony from "@/ui/DeliveryCeremony";
import PrimerOffer from "@/ui/PrimerOffer";
import { useStore } from "@/state/store";
import { openPage } from "@/state/pageBack";
import AtRiskBanner from "@/ui/AtRiskBanner";
import CardQueue from "@/ui/CardQueue";
import ReadsBoundary from "@/ui/ReadsBoundary";
import "@/ui/kit/kit.css";
import "@/ui/press.css";
import "@/ui/going";
import WalkHud from "@/ui/WalkHud";
import WalkDrop from "@/ui/WalkDrop";
import WalkMap from "@/ui/WalkMap";
import { GODOT, godotSend, godotWalk, startGodotBridge } from "@/godot/bridge";
import { GodotHoverCard } from "@/godot/HoverCard";
import { GodotBadges, GodotEventPops } from "@/godot/Overlays";
import { useCrashReport } from "@/godot/crashReport";
import "@/godot/godot.css";

export default function App() {
  const loadError = useStore((s) => s.loadError);
  // THE GAME NO LONGER STARTS ITSELF. Mounting used to generate a city and
  // drop the player into it; it now checks for a named save and stops, and the
  // start screen decides what gets built; the Godot window draws the city.
  const playing = useStore((s) => s.phase === "playing");
  const perfOn = useStore((s) => s.perfOn);
  const photoFrame = useStore((s) => s.photoFrame);
  const [orbit, setOrbit] = useState(72);
  useEffect(() => {
    if (!playing) setOrbit(72);
    if (GODOT && playing) godotSend({ t: "orbitLens", degrees: orbit });
  }, [playing, orbit]);
  // ONE CARD AT A TIME. The year's review, a goal verdict, an exit and a
  // delivery are each a moment, and one advance can produce all four — they
  // used to arrive stacked on top of each other. They queue now, in the order
  // a principal would read them: the year, the goal, the sale, the building.
  // Each still clears its own state, and the next one shows when it does.
  // A card that would not draw itself (the run over) must not hold the queue
  // either, so the gate here is the cards' own. "Pop-up cards" off stops a card
  // from opening by itself (the store decides that, cardsOpen); a card in the
  // store is one the player asked for.
  const card = useStore((s) => {
    const over = !!s.game?.gameOver;
    return s.yearReviewY !== null && s.yearReviewOpen && !over ? "year"
      : s.goalCard && s.game?.goal ? "goal"
      : s.exitCards.length && !over ? "exit"
      : s.fundCard && !over ? "fund"
      : s.deliveryCeremony ? "delivery"
      : null;
  });
  // How many moments wait behind the one on screen: the pill counts mounted
  // cards, and only one moment is ever mounted.
  const momentsWaiting = useStore((s) => {
    const over = !!s.game?.gameOver;
    const n = [s.yearReviewY !== null && s.yearReviewOpen && !over, !!(s.goalCard && s.game?.goal),
      !!(s.fundCard && !over), !!s.deliveryCeremony].filter(Boolean).length + (over ? 0 : s.exitCards.length) + s.deliveriesWaiting.length;
    return Math.max(0, n - 1);
  });
  useEffect(() => {
    void openPage();
    startGodotBridge();
  }, []);
  // RightPanel (and its keybindings) unmount in photo frame — keep P/Esc here.
  useEffect(() => {
    if (!photoFrame) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "Escape" || (e.code === "KeyP" && !e.metaKey && !e.ctrlKey && !e.altKey)) {
        e.preventDefault();
        useStore.getState().setPhotoFrame(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [photoFrame]);
  return (
    <div className={"app" + (photoFrame ? " photo-frame" : "")}>
      {GODOT && playing && !photoFrame && <ReadsBoundary><GodotHoverCard /></ReadsBoundary>}
      {GODOT && playing && <ReadsBoundary><GodotBadges /></ReadsBoundary>}
      {GODOT && playing && <ReadsBoundary><GodotEventPops /></ReadsBoundary>}
      {playing && !photoFrame && <ReadsBoundary><TopBar /></ReadsBoundary>}
      {playing && !photoFrame && <ReadsBoundary><MapRail /></ReadsBoundary>}
      {playing && !photoFrame && <ReadsBoundary><MapControls orbit={orbit} setOrbit={setOrbit} /></ReadsBoundary>}
      {GODOT && playing && !photoFrame && <><WalkHud /><WalkMap /><WalkDrop /></>}
      {playing && !photoFrame && <ReadsBoundary><RightPanel /></ReadsBoundary>}
      {!photoFrame && (card === "delivery" || !playing) && <ReadsBoundary><DeliveryCeremony /></ReadsBoundary>}
      {playing && !photoFrame && card === "year" && <ReadsBoundary><YearReview /></ReadsBoundary>}
      {playing && !photoFrame && <MilestoneFlash />}
      {playing && !photoFrame && card === "exit" && <ReadsBoundary><ExitCard /></ReadsBoundary>}
      {playing && !photoFrame && card === "fund" && <ReadsBoundary><FundClosedCard /></ReadsBoundary>}
      {playing && !photoFrame && card === "goal" && <ReadsBoundary><GoalCard /></ReadsBoundary>}
      {playing && <Shortcuts />}
      {playing && <AutoPlay />}
      {playing && <LeaseToasts />}
      {playing && !photoFrame && perfOn && <PerfPanel />}
      {playing && <Sounds />}
      {playing && <RunRecorder />}
      {playing && !photoFrame && <ReadsBoundary><PrimerOffer /></ReadsBoundary>}
      {playing && !photoFrame && <ReadsBoundary><CardQueue extra={momentsWaiting} /></ReadsBoundary>}
      {photoFrame && <PhotoFrameHint orbit={orbit} />}
      <Toast />
      {!playing && <StartMenu />}
      {/* The start screen carries its own copy of this, because a city that
          would not build is the one error you can still act on from there. */}
      {loadError && playing && <div className="load-error">{loadError}</div>}
    </div>
  );
}

function PhotoFrameHint({ orbit }: { orbit: number }) {
  const setPhotoFrame = useStore((s) => s.setPhotoFrame);
  const walking = useSyncExternalStore(godotWalk.subscribe, godotWalk.get);
  const [tele, setTele] = useState(false);
  useEffect(() => {
    if (walking) setTele(false);
  }, [walking]);
  return (
    <div className="photo-frame-hint">
      {GODOT && !walking && orbit === 72 && (
        <button type="button" aria-pressed={tele}
          onClick={() => {
            godotSend({ t: "photoLens", tele: !tele });
            setTele(!tele);
          }}>
          {tele ? "Telephoto 38°" : "Wide 72°"}
        </button>
      )}
      <button type="button" onClick={() => setPhotoFrame(false)}>
        Exit photo mode (P)
      </button>
    </div>
  );
}

/**
 * THE TOAST LANE. One slot used to mean the month-close line overwrote
 * whatever the same click had just said ("◆ Delivered", "Stopped after…") on
 * the same tick. The store still sets a single `toast`; this keeps the last
 * three on screen, newest at the bottom, each for as long as it takes to read. Why the clock stopped stands first whatever
 * order they come in: a January brings its appraisals and its review a moment later, and they pushed it off.
 */
type ToastItem = { text: string; kind: "ok" | "err" | "critical"; at: number; attnKey?: string; yearReview?: boolean; stop?: boolean; alone?: boolean; id: number };
let toastSeq = 0;
function Toast() {
  const toast = useStore((s) => s.toast);
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    if (!toast) return;
    const id = ++toastSeq;
    // A line about the same thing replaces the older one: a balloon toasted
    // in June ("7 months") and again in July ("6 months") used to sit stacked,
    // the same sentence twice with one number changed.
    setItems((xs) => {
      const all = [...xs.filter((x) => !toast.alone && x.text !== toast.text && !(toast.attnKey && x.attnKey === toast.attnKey)), { ...toast, id }];
      const stop = all.filter((x) => x.stop).slice(-1);
      return [...stop, ...all.filter((x) => !x.stop).slice(stop.length - 3)];
    });
    // ~3s for a short line, longer for a long one; errors linger, and a stop
    // for something being taken from you lingers longest.
    const ms = Math.min(9000, 2600 + toast.text.length * 35)
      + (toast.kind === "err" ? 1500 : toast.kind === "critical" ? 6000 : 0);
    // Not cleared when the next toast lands — each line keeps its own clock.
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), ms);
  }, [toast]);
  const playing = useStore((s) => s.phase === "playing" && !s.photoFrame);
  const report = useCrashReport();
  if (!items.length && !playing && !report) return null;
  return (
    <div className="toast-stack">
      {report}
      {playing && <AtRiskBanner />}
      {items.map((t) => (
        <div
          key={t.id}
          className={"toast toast-" + t.kind + (t.attnKey || t.yearReview ? " toast-link" : "")}
          role={t.kind === "ok" ? "status" : "alert"}
          aria-live={t.kind === "ok" ? "polite" : "assertive"}
          aria-atomic="true"
          onClick={() => {
            setItems((xs) => xs.filter((x) => x.id !== t.id));
            // A stop names the thing that stopped it; the click takes you there.
            if (t.attnKey) useStore.getState().openAttention(t.attnKey);
            if (t.yearReview) useStore.getState().openYearReview();
          }}
        >
          {t.text}
          {(t.attnKey || t.yearReview) && <span className="toast-go" aria-hidden="true"> Open</span>}
        </div>
      ))}
    </div>
  );
}
