import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./ui/craft.css"; // after index.css on purpose — these rules settle ties
// The design system loads last: fonts, tokens, components, the shell, the rooms.
import "./ui/system/fonts.css";
import "./ui/system/tokens.css";
import "./ui/system/components.css";
import "./ui/system/shell.css";
import "./ui/system/pages.css";
import "./ui/system/setup.css";
import "./ui/system/home.css";
// Layout for the decluttered shell (desk tabs, the map control strip). Kept
// apart from the design system so a restyle there does not collide with it.
import "./ui/declutter.css";
// Last: the status bar, the cards and the docket. See UI_PRINCIPLES.md.
import "./ui/hud.css";
import { applyTheme } from "./ui/theme";
import { startIface } from "./iface/page";

applyTheme();

// The interface switch (src/iface; RUST_PORT_PLAN.md): only `?iface=rs|shadow` starts it (the desktop app's native
// engine opens the page with ?iface=rs). Imported statically: the game ships as one HTML file (package/build-onefile.mjs),
// so a lazy import split into a second chunk could neither be built nor loaded there.
if (/[?&]iface=(rs|shadow)\b/.test(location.search)) void startIface();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
