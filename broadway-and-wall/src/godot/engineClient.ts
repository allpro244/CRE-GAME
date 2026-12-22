/**
 * THE NATIVE ENGINE, FROM THE PAGE (RUST_PORT_PLAN.md phase 6, PR 2). Inside the Godot shell started with
 * --native-engine, engine-rs runs natively in Godot's process (engine-gd, on its own engine thread), and the page
 * reaches it here: one of the WebAssembly build's calls, with the same strings, answered asynchronously
 * ({t:"eng"} out, {t:"eng-r"} back; prototypes/street-block/godot/engine_link.gd).
 *
 * Off unless Godot says so ({t:"eng-ready", on: true} after the page's "ready"): nothing in the game calls it yet,
 * and the page keeps its own engine (TypeScript, or the WebAssembly switch) as before.
 */
import { godotMessage } from "./message";
import { godotSend } from "./bridge";

type Answer = { out: string } | { err: string };
let on = false;
let next = 0;
const waiting = new Map<number, (a: Answer) => void>();
const readySubs = new Set<() => void>();

type Reply = { t: string; id?: number; out?: string; err?: string };
/**
 * A LONG ANSWER IN PARTS (engine-gd answer.rs): the month's whole state is ~34 MB, and the page reads one string that
 * long far slower than the same text in megabyte pieces. They are joined here under the engine's own job number (page
 * ids start again when the page reloads, the engine's do not), and answered once every part is in.
 */
type Part = { t: string; id?: number; job: number; k: number; of: number; s: string };
const partial = new Map<number, { got: number; s: string[] }>();
function receivePart(m: Part) {
  let p = partial.get(m.job);
  if (!p) partial.set(m.job, p = { got: 0, s: new Array<string>(m.of) });
  if (p.s[m.k] === undefined) p.got++;
  p.s[m.k] = m.s;
  if (p.got < m.of) return;
  partial.delete(m.job);
  receive({ t: "eng-r", id: m.id, out: p.s.join("") });
}
function receive(m: Reply) {
  if (m.t !== "eng-r" || typeof m.id !== "number") return;
  const done = waiting.get(m.id);
  if (!done) return;
  waiting.delete(m.id);
  done(typeof m.out === "string" ? { out: m.out } : { err: m.err ?? "no answer" });
}

// Group only the reads issued together by a render. Flush before a write so
// the engine sees the same call order. Older shells get individual messages.
let batchReads = false;
type Read = { t: "eng"; id: number; call: string; a: string; b: string; n: number; read: boolean };
let reads: Read[] = [];
let chars = 0;
function flushReads() {
  if (!reads.length) return;
  const group = reads;
  reads = [];
  chars = 0;
  try {
    godotSend(group.length === 1 ? group[0] : { t: "eng-reads", calls: group.map(m => JSON.stringify(m)) });
  } catch (err) {
    for (const m of group) receive({ t: "eng-r", id: m.id, err: String(err) });
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("message", (ev) => {
    const m: (Reply & { on?: boolean; batchReads?: boolean; replies?: Reply[]; back?: string }) | null = godotMessage(ev);
    if (!m) return;
    if (m.t === "eng-ready") {
      on = !!m.on;
      batchReads = !!m.batchReads;
      back = m.back ?? back;
      readySubs.forEach((f) => f());
    } else if (m.t === "eng-results" && Array.isArray(m.replies)) {
      for (const reply of m.replies) receive(reply);
    } else if (m.t === "eng-part") receivePart(m as unknown as Part);
    else receive(m);
  });
}

// ask Godot whether the native engine is on once this listens (its answer to the page's "ready" may come first)
if (typeof window !== "undefined") queueMicrotask(() => godotSend({ t: "eng-hello" }));

/** Told of every call that can change the state lane 0 holds, before it goes; what it returns runs once that is
 *  answered (state/pageBack.ts). */
let onWrite: ((call: string, name: string) => (failed: boolean) => void) | null = null;
export const tellWrites = (f: typeof onWrite) => { onWrite = f; };
const WRITES = /^(state_(?!held|lend)|month_run|iface_)/;

/** The last mark of the page before this one, when that one died: in the shell's answer to this page's "eng-hello". */
let back: string | null = null;
export const backFromShell = () => back;

/** A line for the Godot shell's log (printed there always): where a month ran, the page's own Rust. */
export const engineLog = (m: Record<string, unknown>) => godotSend(m);

export const nativeEngine = {
  /** Whether Godot runs the native engine for this page. */
  ready: (): boolean => on,
  subscribe(f: () => void): () => void { readySubs.add(f); return () => { readySubs.delete(f); }; },
  /**
   * One call on the engine thread: `call` as engine-rs lib.rs names it (state_hold, iface_call, month_run_held,
   * state_held, ...), `a`/`b` its strings in that order, `n` its number, `read` iface_call's flag. Resolves to the
   * answer string WebAssembly gives; rejects when there is no native engine.
   */
  call(call: string, a = "", b = "", n = 0, read = false, lane = 0): Promise<string> {
    if (!on) return Promise.reject(new Error("no native engine"));
    const id = ++next;
    return new Promise((resolve, reject) => {
      const answered = lane || read || !WRITES.test(call) ? undefined : onWrite?.(call, a);
      waiting.set(id, (r) => { if ("out" in r) resolve(r.out); else reject(new Error(r.err)); answered?.(!("out" in r) || r.out.startsWith("error")); });
      // lane 1: the second engine thread, which plays the months ahead (state/simClient.ts); lane 2: the third, which
      // writes them out. The keys' order is read by
      // Godot: a message starting {"t":"eng","id": goes to the engine thread unparsed, and its lane is read from its
      // head, so "lane" comes before the call's strings (engine-gd lib.rs lane_of)
      if (batchReads && !lane && read && call === "iface_call" && b.length < 16384) {
        if (!reads.length) queueMicrotask(flushReads);
        reads.push({ t: "eng", id, call, a, b, n, read });
        chars += a.length + b.length;
        if (reads.length >= 64 || chars >= 32768) flushReads();
      } else {
        flushReads();
        godotSend(lane ? { t: "eng", id, lane, call, a, b, n, read, parts: true } : { t: "eng", id, call, a, b, n, read, parts: true });
      }
    });
  },
};
