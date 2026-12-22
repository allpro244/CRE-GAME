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
  const custom = options.scale !== 0 || options.aa !== "auto" || options.sharpness !== "auto" || options.disabled.length > 0;
  const renderPercent = options.scale || { low: 75, medium: 85, high: 100, max: 100, extreme: 150, ultra: 200 }[graphics];
  const autoAA = graphics === "low" ? "2× MSAA" : renderPercent < 100 ? "FSR 2" : "TAA";
  const nativeFsr = graphics !== "low" && options.aa === "fsr2" && renderPercent === 100;
  const fsr = nativeFsr || (options.aa === "auto" && autoAA === "FSR 2");
  const topTier = graphics === "ultra" || graphics === "extreme" || graphics === "max";
  const setGraphics = useStore((s) => s.setGraphics);
  const display = useStore((s) => s.display);
  const setDisplay = useStore((s) => s.setDisplay);
  return (
    <>
      <div className="page-section" style={{ marginTop: 10 }} title="Looks only. The game, its numbers and your save are the same at every setting. If the map stutters, go one step down.">Graphics</div>
      <div className="btn-row">
        {([
          ["ultra", "Ultra", "The sharpest picture, drawn at 200% of your screen in each direction. For the strongest graphics cards. Lower the render scale under Advanced graphics to keep the detail at a lower cost."],
          ["extreme", "Extreme", "Drawn at 150% of your screen, with more detail on buildings far away."],
          ["max", "Max", "Your screen's full resolution, with the best light, haze and shadows."],
          ["high", "High", "Your screen's full resolution, with smooth edges, reflections and sharp shadows."],
          ["medium", "Medium", "Drawn at 85% of your screen and scaled up, with softer shadows."],
          ["low", "Low", "Drawn at 75% of your screen, without shadows or reflections. The fastest setting."],
        ] as const).map(([q, label, tip]) => (
          <button key={q} type="button" aria-pressed={graphics === q} className={"btn" + (graphics === q ? " btn-on" : "")} title={tip} onClick={() => setGraphics(q)}>{label}</button>
        ))}
      </div>
      <div className="hint">A higher setting needs a stronger graphics card. Start Manhattan on Low: it is by far the biggest town.</div>
      {GODOT && (<>
        <div className="hint" aria-live="polite">
          {renderPercent}% scale · {Number(((renderPercent / 100) ** 2).toFixed(2))}× your screen's pixels · {nativeFsr ? "FSR 2 Native AA" : options.aa === "auto" ? autoAA : options.aa === "fxaa" ? "FXAA" : "AA off"}
          {custom && <> · <button type="button" className="linkish" onClick={() => setGraphics(graphics)}>Restore preset</button></>}
        </div>
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer" }}>Advanced graphics{custom ? " · changed" : ""}</summary>
          <div className="hint">A lower render scale keeps the detail on the buildings and draws fewer pixels, so it runs faster. Pages and text stay sharp.</div>
          <div className="page-section">Render scale</div>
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
          <div className="hint">Auto picks the best smoothing for your graphics card. {renderPercent !== 100 && "FXAA and Off look softer at this render scale."}</div>
          {graphics !== "low" && <>
            <div className="hint">FSR 2 Native AA smooths edges at your screen's full resolution and sets the render scale to 100%.</div>
            {(fsr || renderPercent >= 100) && <>
              <div className="page-section">{fsr ? "FSR 2 sharpening" : "Adaptive sharpening"}</div>
              <div className="btn-row">
                {(["auto", "off", "soft", "strong"] as const).map(sharpness =>
                  <button key={sharpness} type="button" className={"btn" + (options.sharpness === sharpness ? " btn-on" : "")}
                    aria-pressed={options.sharpness === sharpness} onClick={() => customize({ ...options, sharpness })}>
                    {sharpness === "off" && fsr ? "Minimum" : sharpness[0].toUpperCase() + sharpness.slice(1)}
                  </button>)}
              </div>
              <div className="hint">{fsr ? "FSR 2 sharpens the picture itself." : "Brings out detail on the buildings."}</div>
            </>}
          </>}
          {graphicsEffects.map((id) => {
            const [label, detail, available] = ({
              shadows: ["Sun shadows", "Buildings and trees cast shadows.", graphics !== "low"],
              ao: ["Ambient occlusion", "Darkens corners and the places where things meet.", graphics !== "low"],
              ssr: ["Screen space reflections", "The water and the glass reflect what is around them.", graphics !== "low"],
              gi: ["Global illumination", "Light bounces off buildings and streets.", topTier],
              fog: ["Volumetric fog", "Shafts of sunlight in the haze. The haze far away stays when this is off.", topTier],
              exposure: ["Adaptive exposure", "The picture brightens and darkens as you move between sun and shade.", topTier],
              grade: ["Photographic color", "Stronger colours, with cool shade and warm light.", graphics !== "low"],
              glow: ["Glow", "A soft glow around bright lights.", true],
            } as const)[id];
            return available && <Toggle key={id} label={label} detail={detail} on={!options.disabled.includes(id)}
              set={(on) => customize({ ...options, disabled: on ? options.disabled.filter((v) => v !== id) : [...options.disabled, id] })} />;
          })}
        </details>
        <div className="page-section" style={{ marginTop: 10 }} title="F11 switches between Windowed and Fullscreen.">Window</div>
        <div className="btn-row">
          {([
            ["windowed", "Windowed", "A window you can move and resize."],
            ["fullscreen", "Fullscreen", "The whole screen, without a frame. Alt+Tab still goes to your other windows."],
          ] as const).map(([d, label, tip]) => (
            <button key={d} type="button" className={"btn" + (display === d ? " btn-on" : "")} title={tip} onClick={() => setDisplay(d)}>{label}</button>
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
        <div className="modal-sub">Saved on this computer. The next town opens with them.</div>
        <VideoSettings />
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" data-esc onClick={close}>Close</button>
        </div>
      </div>
    </div>
  );
}
