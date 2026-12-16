/**
 * THE NATIVE ENGINE, FROM THE PAGE (RUST_PORT_PLAN.md phase 6, PR 2). Inside the Godot shell started with
 * --native-engine, engine-rs runs natively in Godot's process (engine-gd, on its own engine thread), and the page
 * reaches it here: one of the WebAssembly build's calls, with the same strings, answered asynchronously
 * ({t:"eng"} out, {t:"eng-r"} back; prototypes/street-block/godot/engine_link.gd).
 *
 * Off unless Godot says so ({t:"eng-ready", on: true} after the page's "ready"): nothing in the game calls it yet,
 * and the page keeps its own engine (TypeScript, or the WebAssembly switch) as before.
 */
import { godotSend } from "./bridge";

type Answer = { out: string } | { err: string };
let on = false;
let next = 0;
const waiting = new Map<number, (a: Answer) => void>();
const readySubs = new Set<() => void>();

if (typeof document !== "undefined") {
  document.addEventListener("message", (ev) => {
    let m: { t?: string; id?: number; on?: boolean; out?: string; err?: string };
    try { m = JSON.parse(String((ev as CustomEvent).detail)); } catch { return; }
    if (m.t === "eng-ready") { on = !!m.on; readySubs.forEach((f) => f()); }
    else if (m.t === "eng-r" && typeof m.id === "number") {
      const done = waiting.get(m.id);
      if (!done) return;
      waiting.delete(m.id);
      done(typeof m.out === "string" ? { out: m.out } : { err: m.err ?? "no answer" });
    }
  });
}

export const nativeEngine = {
  /** Whether Godot runs the native engine for this page. */
  ready: (): boolean => on,
  subscribe(f: () => void): () => void { readySubs.add(f); return () => { readySubs.delete(f); }; },
  /**
   * One call on the engine thread: `call` as engine-rs lib.rs names it (state_hold, iface_call, month_run_held,
   * state_held, ...), `a`/`b` its strings in that order, `n` its number, `read` iface_call's flag. Resolves to the
   * answer string WebAssembly gives; rejects when there is no native engine.
   */
  call(call: string, a = "", b = "", n = 0, read = false): Promise<string> {
    if (!on) return Promise.reject(new Error("no native engine"));
    const id = ++next;
    return new Promise((resolve, reject) => {
      waiting.set(id, (r) => ("out" in r ? resolve(r.out) : reject(new Error(r.err))));
      godotSend({ t: "eng", id, call, a, b, n, read });
    });
  },
};
