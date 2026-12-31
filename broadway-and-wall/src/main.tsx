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
// Very last: the new look, whole under its own mark (ui/look.ts).
import "./ui/system/late.css";
import { applyTheme } from "./ui/theme";
import { applyLook } from "./ui/look";
import { startIface } from "./iface/page";
import { ifaceMode } from "./iface/runtime";
import { startNativeReads } from "./state/nativeReads";
import { startMoneyCards } from "./state/moneyCards";

applyTheme();
applyLook();

// The interface switch (src/iface; RUST_PORT_PLAN.md): `?iface=rs|shadow`, or the one setting (`?rust=on`,
// engine/rustSetting.ts), starts it. It is imported statically,
// because the one-file build (pnpm package:onefile, the desktop app's page) takes exactly one JS chunk; the typed engine
// it loads is fetched from beside the page, never bundled.
if (ifaceMode() === "rs") void startIface();

// the desktop's native engine answers the screens' reads, with ?native-reads=1 (state/nativeReads.ts)
startNativeReads();
startMoneyCards();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
