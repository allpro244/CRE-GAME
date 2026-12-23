import type { ReactNode } from "react";
import "@/ui/cleanup-leasing.css";

/**
 * One setting: the switch on the left, its name on the right, on every row,
 * with a line under the name only where the name does not say what is lost.
 * It was once declared inside SettingsPage, so each render made a new
 * component type and React remounted the row: the button lost keyboard focus
 * the moment you pressed it.
 */
export function Toggle({ on, set, label, detail }: { on: boolean; set: (v: boolean) => void; label: string; detail?: ReactNode }) {
  return (
    <div className="setting-row st-compact">
      {/* A SWITCH, NOT A BUTTON THAT SAYS A WORD. "Off" on a button reads
          as either the state or the action, and the two mean opposite things. */}
      <button type="button" role="switch" className={"switch" + (on ? " on" : "")} aria-checked={on} aria-label={label} onClick={() => set(!on)}>
        <span className="switch-track" aria-hidden="true"><span className="switch-knob" /></span>
        <span className="switch-word">{on ? "On" : "Off"}</span>
      </button>
      <div className="setting-text">
        {label}
        {detail && <div className="setting-note">{detail}</div>}
      </div>
    </div>
  );
}
