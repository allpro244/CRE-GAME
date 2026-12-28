import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** A window, a drawer or a menu over the whole page, inside `.app`: the theme's colors, the one card at a time rule (hud.css)
 *  and Escape all reach only what is in there. Never draw one into document.body (test/over-page.mjs). */
export const overPage = (card: ReactNode) => createPortal(card, document.querySelector(".app") ?? document.body);
