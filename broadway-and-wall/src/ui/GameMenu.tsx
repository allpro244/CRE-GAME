import { useStore } from "@/state/store";
import { GODOT, quitProgram } from "@/godot/bridge";

/**
 * THE MENU. Escape with nothing open brings it up (RightPanel.tsx), and "Menu" at the foot of the new look's menu. Leaving
 * saves first (store.ts saveToLeave), so nothing here asks a question.
 */
export default function GameMenu() {
  const open = useStore((s) => s.menuOpen);
  const st = useStore.getState();
  if (!open) return null;
  const shut = () => st.setMenuOpen(false);
  const leave = (go: () => void) => async () => { if (await st.saveToLeave()) go(); };
  const to = (page: "saves" | "settings" | "primer") => () => { shut(); st.setPage(page); };
  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) shut(); }}>
      <div className="modal game-menu" role="dialog" aria-modal="true" aria-label="Menu">
        <div className="modal-title">Broadway &amp; Wall</div>
        <button type="button" className="btn btn-primary" data-esc autoFocus onClick={shut}>Resume</button>
        <button type="button" className="btn" onClick={to("saves")}>Save or load</button>
        <button type="button" className="btn" onClick={to("settings")}>Settings</button>
        <button type="button" className="btn" onClick={to("primer")}>Primer</button>
        <button type="button" className="btn" onClick={leave(() => location.reload())}>Title page</button>
        {GODOT && <button type="button" className="btn" onClick={leave(quitProgram)}>Quit</button>}
        <div className="modal-note">Title page and Quit save your game first.</div>
      </div>
    </div>
  );
}
