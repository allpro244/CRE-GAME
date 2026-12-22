/**
 * THE REPORT OF A GAME THAT ENDED BADLY. The shell makes it and puts it on the Desktop (godot/crash_report.gd) and says
 * so: {t:"report", why, desktop, name}. This is the one line that tells the player, on the menu or over the city, with a
 * button that shows the file. The other way goes what the report needs and no other message carries, {t:"here"}: which
 * town this is, its month, the desk open. Ids only, nothing typed.
 */
import { useEffect, useSyncExternalStore } from "react";
import { monthLabel } from "@/shared/types";
import { useStore } from "@/state/store";
import { version } from "../../package.json";
import { GODOT, godotSend } from "./bridge";
import { godotMessage } from "./message";

type Report = { t: string; why: "closed" | "page" | "engine"; desktop: boolean; name: string };
const WHY = {
  closed: "The game closed unexpectedly last time.",
  page: "The panels stopped.",
  engine: "The game's engine had a fault. If the months stop, start the game again.",
};
let report: Report | null = null;
const subs = new Set<() => void>();
const show = (r: Report | null) => { report = r; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
if (typeof document !== "undefined") document.addEventListener("message", (ev) => {
  const m = godotMessage(ev) as Report | null;
  if (m?.t === "report" && m.why in WHY) show(m);
});

const said: Record<string, unknown> = {};
function tell(): void {
  const { game: g, page, selectedBBL } = useStore.getState();
  const now: Record<string, unknown> = { Version: version, month: g ? monthLabel(g.month) : "", desk: page === "property" ? `property ${selectedBBL}` : page };
  if (g) Object.assign(now, { Town: [g.cityIsland, g.citySize, g.cityDev].filter(Boolean).join(", "), "Map number": g.citySeed, "Economy number": g.seed });
  const news: Record<string, unknown> = {};
  for (const k in now) if (now[k] !== undefined && now[k] !== said[k]) news[k] = said[k] = now[k];
  if (news.desk === "none") delete news.desk;
  if (Object.keys(news).length) godotSend({ t: "here", ...news });
}

/** The line for the toast lane (App.tsx), or null; and the shell kept told, for as long as the app is up. */
export function useCrashReport() {
  useEffect(() => {
    if (!GODOT) return;
    tell();
    return useStore.subscribe((s, p) => { if (s.game !== p.game || s.page !== p.page || s.selectedBBL !== p.selectedBBL) tell(); });
  }, []);
  const r = useSyncExternalStore(subscribe, () => report);
  return r && (
    <div className="toast toast-report" role="alert">
      <span>{WHY[r.why]} A report is {r.desktop ? "on your Desktop" : "in the game's folder"}.</span>
      <button type="button" className="btn" title={`${r.name}. The game sends it nowhere: that is up to you.`} onClick={() => godotSend({ t: "show-report" })}>Show the file</button>
      <button type="button" className="toast-report-x" aria-label="Close this message" title="Close" onClick={() => { show(null); godotSend({ t: "report-seen" }); }}>✕</button>
    </div>
  );
}
