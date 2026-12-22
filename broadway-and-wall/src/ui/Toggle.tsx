import "@/ui/cleanup-leasing.css";

/**
 * One setting: the switch on the left, what it does on the right, on every
 * row. It was once declared inside SettingsPage, so each render made a new
 * component type and React remounted the row — the button lost keyboard focus
 * the moment you pressed it — and .modal-actions wrapped the long rows so the
 * switch sat above its label on some rows and beside it on others.
 */
export function Toggle({ on, set, label, detail, more }: { on: boolean; set: (v: boolean) => void; label: string; detail: string; more?: string }) {
  // LABEL AND SWITCH; what it does is on the hover of the row (owner's UI
  // rule). The fine print that sat under a "More" fold joins the same hover.
  const tip = more ? `${detail}\n\n${more}` : detail;
  return (
    <div className="deal setting-row st-compact" title={tip}>
      {/* A SWITCH, NOT A BUTTON THAT SAYS A WORD. "Off" on a button reads
          as either the state or the action, and the two mean opposite things. */}
      <button type="button" role="switch" className={"switch" + (on ? " on" : "")} aria-checked={on} aria-label={label} onClick={() => set(!on)}>
        <span className="switch-track" aria-hidden="true"><span className="switch-knob" /></span>
        <span className="switch-word">{on ? "On" : "Off"}</span>
      </button>
      <div className="setting-text">
        <span className="has-gloss" style={{ fontWeight: 600 }}>{label}</span>
      </div>
    </div>
  );
}
