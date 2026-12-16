/**
 * THE GAME ON RUST: ONE SETTING (RUST_PORT_PLAN.md, the switch-on). On, the month runs in the Rust engine with the
 * state held there (sim worker: engine/rsDrive.ts; in Node: engineSwitch.rs), and the screens' reads and the player's
 * actions answer in the page's Rust through the interface switch (src/iface, `rs`). Off, everything is TypeScript.
 *
 * `?rust=on|off` on the page, `BW_RUST=1|0` in Node; otherwise RUST_DEFAULT. The finer switches still win where they
 * are given (`?engine=`, `?iface=`, `BW_ENGINE`, `BW_IFACE`), for measuring one half without the other.
 *
 * RUST_DEFAULT is the PAGE's default only: a sim worker has no query of its own and is told by the page
 * (simClient.ts newSimWorker), and a Node harness runs TypeScript unless BW_RUST / BW_ENGINE / BW_IFACE ask, so
 * flipping the default changes the game a player opens and no test's engine.
 *
 * RUST_DEFAULT flips in its own PR, once the switch-on checklist in RUST_PORT_PLAN.md has passed.
 */
export const RUST_DEFAULT = false;

export function rustAsked(): boolean {
  let v: string | null | undefined;
  try { v = new URLSearchParams(globalThis.location?.search ?? "").get("rust"); } catch { v = null; }
  v ??= (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BW_RUST;
  if (v === "on" || v === "1" || v === "true") return true;
  if (v === "off" || v === "0" || v === "false") return false;
  return RUST_DEFAULT && typeof document !== "undefined";
}
