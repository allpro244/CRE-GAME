import { useEffect, useRef, useState } from "react";
import { GODOT } from "@/godot/bridge";
import { useStore, renderScales, graphicsEffects } from "@/state/store";
import { Toggle } from "@/ui/Toggle";

/**
 * THE VIDEO SETTINGS: quality, Advanced graphics and the window. The same block on the in-game Settings page and behind
 * the start screens' Video settings button. Every change is saved and sent to Godot by the store and the bridge; with no
 * town loaded Godot only notes the quality (shell.gd "graphics") and puts it on with the next town.
 */
export function VideoSettings() {
  const graphics = useStore((s) => s.graphics);
  const options = useStore((s) => s.graphicsOverrides);
  const customize = useStore((s) => s.setGraphicsOverrides);
  const newCity = !options.disabled.includes("photo");
  const custom = options.scale !== 0 || options.aa !== "auto" || options.sharpness !== "auto" || options.disabled.some((id) => id !== "photo" && !(newCity && (id === "fog" || id === "grade")));   // (the new look has neither: no toggle to put back)
  const renderPercent = options.scale || { low: 75, medium: 85, high: 100, max: 100, extreme: 150, ultra: 200 }[graphics];
  const autoAA = graphics === "low" ? "2x MSAA" : renderPercent < 100 ? "FSR 2" : "TAA";
  const nativeFsr = graphics !== "low" && options.aa === "fsr2" && renderPercent === 100;
  const fsr = nativeFsr || (options.aa === "auto" && autoAA === "FSR 2");
  const topTier = graphics === "ultra" || graphics === "extreme" || graphics === "max";
  const setGraphics = useStore((s) => s.setGraphics);
  const display = useStore((s) => s.display);
  const setDisplay = useStore((s) => s.setDisplay);
  return (
    <>
      <div className="page-section" style={{ marginTop: 12 }}>Graphics</div>
      <div className="btn-row">
        {([
          ["ultra", "Ultra"], ["extreme", "Extreme"], ["max", "Max"], ["high", "High"], ["medium", "Medium"], ["low", "Low"],
        ] as const).map(([q, label]) => (
          <button key={q} type="button" aria-pressed={graphics === q} className={"btn" + (graphics === q ? " btn-on" : "")} onClick={() => setGraphics(q)}>{label}</button>
        ))}
      </div>
      <div className="setting-note">Low is fastest: no shadows or reflections. Use Low for Manhattan.</div>
      {GODOT && (<>
        <div className="setting-row">
          <div className="setting-text">City look</div>
          <div className="seg" role="radiogroup" aria-label="City look">
            {([[true, "New"], [false, "Before"]] as const).map(([on, label]) => (
              <button key={label} type="button" role="radio" aria-checked={newCity === on} className={"seg-btn" + (newCity === on ? " on" : "")}
                onClick={() => customize({ ...options, disabled: [...options.disabled.filter((id) => id !== "photo"), ...(on ? [] : ["photo" as const])] })}>{label}</button>
            ))}
          </div>
        </div>
        <div className="setting-note" aria-live="polite">
          Render scale {renderPercent}%, {Number(((renderPercent / 100) ** 2).toFixed(2))}x screen pixels, {nativeFsr ? "FSR 2 Native AA" : options.aa === "auto" ? autoAA : options.aa === "fxaa" ? "FXAA" : "AA off"}
          {custom && <> <button type="button" className="linkish" onClick={() => setGraphics(graphics)}>Restore preset</button></>}
        </div>
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: "pointer" }}>Advanced graphics{custom ? " (changed)" : ""}</summary>
          <div className="page-section">Render scale, lower is faster</div>
          <div className="btn-row">
            {renderScales.map((scale) => (
              <button key={scale} type="button" className={"btn" + (options.scale === scale ? " btn-on" : "")}
                aria-pressed={options.scale === scale} onClick={() => customize({ ...options, scale, aa: options.aa === "fsr2" && scale !== 100 ? "auto" : options.aa })}>{scale ? scale + "%" : "Auto"}</button>
            ))}
          </div>
          <div className="page-section">Anti-aliasing</div>
          <div className="btn-row">
            {(["auto", "fsr2", "fxaa", "off"] as const).map((aa) => aa === "fsr2" && graphics === "low" ? null : (
              <button key={aa} type="button" className={"btn" + (options.aa === aa ? " btn-on" : "")}
                aria-pressed={options.aa === aa} onClick={() => customize({ ...options, aa, scale: aa === "fsr2" ? 100 : options.scale })}>
                {aa === "auto" ? "Auto" : aa === "fsr2" ? "FSR 2 Native AA" : aa === "fxaa" ? "FXAA" : "Off"}
              </button>
            ))}
          </div>
          {graphics !== "low" && <>
            <div className="setting-note">FSR 2 Native AA sets the render scale to 100%.</div>
            {(fsr || renderPercent >= 100) && <>
              <div className="page-section">{fsr ? "FSR 2 sharpening" : "Adaptive sharpening"}</div>
              <div className="btn-row">
                {(["auto", "off", "soft", "strong"] as const).map(sharpness =>
                  <button key={sharpness} type="button" className={"btn" + (options.sharpness === sharpness ? " btn-on" : "")}
                    aria-pressed={options.sharpness === sharpness} onClick={() => customize({ ...options, sharpness })}>
                    {sharpness === "off" && fsr ? "Minimum" : sharpness[0].toUpperCase() + sharpness.slice(1)}
                  </button>)}
              </div>
            </>}
          </>}
          {graphicsEffects.map((id) => {
            if (id === "photo") return null;   // (its own row above)
            const [label, available] = ({
              shadows: ["Sun shadows", graphics !== "low"],
              ao: ["Ambient occlusion", graphics !== "low"],
              ssr: ["Reflections", graphics !== "low"],
              gi: ["Global illumination", topTier],
              fog: ["Volumetric fog", topTier && !newCity],       // the new look has its own haze and its own curve
              exposure: ["Adaptive exposure", topTier],
              grade: ["Photographic color", graphics !== "low" && !newCity],
              glow: ["Glow", true],
            } as const)[id];
            return available && <Toggle key={id} label={label} on={!options.disabled.includes(id)}
              set={(on) => customize({ ...options, disabled: on ? options.disabled.filter((v) => v !== id) : [...options.disabled, id] })} />;
          })}
        </details>
        <div className="page-section" style={{ marginTop: 12 }}>Window (F11)</div>
        <div className="btn-row">
          {([
            ["windowed", "Windowed"], ["fullscreen", "Fullscreen"],
          ] as const).map(([d, label]) => (
            <button key={d} type="button" className={"btn" + (display === d ? " btn-on" : "")} onClick={() => setDisplay(d)}>{label}</button>
          ))}
        </div>
      </>)}
    </>
  );
}

/** The start menu's and the New game page's way in: the button, and the settings over the page it sits on. */
export function VideoSettingsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="setup-back" aria-haspopup="dialog" onClick={() => setOpen(true)}>Video settings</button>
      {open && <VideoDialog close={() => setOpen(false)} />}
    </>
  );
}

function VideoDialog({ close }: { close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus();
    // Ahead of the game's own keys (RightPanel), which would take Space from the buttons here. F11 still goes through.
    const onKey = (e: KeyboardEvent) => {
      if (/^F\d+$/.test(e.key)) return;
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); shut.current(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); from?.focus(); };
  }, []);
  return (
    <div className="modal-backdrop">
      <div ref={box} className="modal" role="dialog" aria-modal="true" aria-label="Video settings" tabIndex={-1}>
        <div className="modal-title">Video settings</div>
        <VideoSettings />
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" data-esc onClick={close}>Close</button>
        </div>
      </div>
    </div>
  );
}
