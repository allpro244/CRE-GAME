import { flushSync } from "react-dom";

/**
 * Opens a number box for typing: shows `text` (the plain figure) and selects it, so the first key replaces it. A click
 * drops its caret after the focus, so the selection is made again a frame later, but only while the text is still what
 * the box opened with: keys pressed inside that frame used to be selected too, and the next one wiped them ("1234567"
 * typed fast read "34567").
 */
export function openForTyping(el: HTMLInputElement, set: (text: string) => void, text: string) {
  flushSync(() => set(text));
  el.select();
  requestAnimationFrame(() => { if (el.value === text) el.select(); });
}
