import { useSyncExternalStore } from "react";

/** Whether the window fits this media query now. */
export const useMedia = (query: string) => useSyncExternalStore((f) => {
  const q = window.matchMedia(query);
  q.addEventListener("change", f);
  return () => q.removeEventListener("change", f);
}, () => window.matchMedia(query).matches);
