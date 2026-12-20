// The engine client, city bridge and optional benchmark listen to the same
// WebView event. Parse even large state replies and preview JPEGs only once.
// The event owns the lifetime of the decoded message.
type Message = { t: string };
const decoded = new WeakMap<Event, Message | null>();

export function godotMessage(ev: Event): Message | null {
  const cached = decoded.get(ev);
  if (cached !== undefined) return cached;
  let data = (ev as CustomEvent).detail;
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch { data = null; }
  }
  const message = typeof data?.t === "string" ? data : null;
  decoded.set(ev, message);
  return message;
}
