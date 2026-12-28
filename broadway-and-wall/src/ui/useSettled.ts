import { useEffect, useState } from "react";

/** A figure being dragged, once it has stopped: the engine is not asked about every dollar passed on the way. */
export function useSettled<T extends number | string>(v: T): T {
  const [at, set] = useState(v);
  useEffect(() => { const t = window.setTimeout(() => set(v), 350); return () => window.clearTimeout(t); }, [v]);
  return at;
}
