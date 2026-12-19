import { useEffect, useRef, useState } from "react";
import type { BuildingDesign } from "@/shared/engineTypes";
import type { Studio } from "@/ui/panels/file/Build";
import type { DesignPreview } from "@/state/store";
import { closeDeskPreview, GODOT, requestDeskPreview } from "@/godot/bridge";
import { readKit, withKit } from "@/godot/architecture";
import { CROWN_CHOICES, DECKS, fitFinishes, ROOF_CHOICES } from "@/godot/designFit";
import { drawn, facadeAllowed } from "@/godot/facades";
import { sf, usd } from "@/ui/format";
import "./design-tools.css";

type Drawing = { design: BuildingDesign; floors: number; cov: number };
type Option = { drawing: Drawing; preview: DesignPreview; cost: number; area: number; month: number };
type Saved = { name: string; design: BuildingDesign; floors: number };
const shelf = "bw.designs.v1";

// Copy only the outer finishes. A library entry cannot change the receiving
// lot's zoning, form, signed leases, financing, floor count or measured area.
export function finishes(d: BuildingDesign): BuildingDesign {
  const copy: BuildingDesign = {};
  if (typeof d.facade === "string" && drawn(d.facade)) copy.facade = d.facade;
  if (typeof d.trim === "number" && Number.isInteger(d.trim) && d.trim >= 0 && d.trim <= 4) copy.trim = d.trim;
  if (d.roof && (ROOF_CHOICES.some(r => r.key === d.roof) || Object.hasOwn(DECKS, d.roof))) copy.roof = d.roof;
  if (d.crown && CROWN_CHOICES.some(c => c.key === d.crown)) copy.crown = d.crown;
  if (d.base && ["lobby","stone","columns","arcade","plain"].includes(d.base)) copy.base = d.base;
  if (d.corner && ["square","round","chamfer","tower"].includes(d.corner)) copy.corner = d.corner;
  if (d.depth && ["flat","bands","frames","balconies","loggias","grid","bays"].includes(d.depth)) copy.depth = d.depth;
  if (Array.isArray(d.depthAdd)) copy.depthAdd = d.depthAdd.filter(k => ["bands","bays","balconies"].includes(k));
  if (d.second && typeof d.second.facade === "string" && drawn(d.second.facade) && ["corners","middle","stripes","top"].includes(d.second.at))
    copy.second = { facade:d.second.facade, at:d.second.at };
  return withKit(copy,readKit(d));
}

function library(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(shelf) || "[]");
    return list.filter((x: Saved) => x && typeof x.name==="string" && Number.isInteger(x.floors) && x.floors>0 && x.design)
      .map((x: Saved) => ({ name:x.name, floors:x.floors, design:finishes(x.design) }));
  } catch { return []; }
}

export function useDesignSession(parent: Studio) {
  const { d } = parent;
  const drawing = { floors: d.floors, cov: d.cov, design: d.design };
  const kept = useRef<Drawing>(drawing);
  if (!parent.trying) kept.current = drawing;
  const [past, setPast] = useState<Drawing[]>([]);
  const [future, setFuture] = useState<Drawing[]>([]);
  const [pinned, pin] = useState<Option>();
  const [comparing, compare] = useState(false);
  const [expanded, expand] = useState(false);
  const st: Studio = { ...parent, set: patch => {
    const before = kept.current;
    if ((patch.design && JSON.stringify(patch.design) !== JSON.stringify(before.design)) ||
        (patch.floors !== undefined && patch.floors !== before.floors) ||
        (patch.cov !== undefined && patch.cov !== before.cov)) {
      setPast([...past.slice(-39), kept.current]);
      setFuture([]);
    }
    parent.set(patch);
  } };
  const undo = () => {
    if (!past.length) return;
    setFuture([...future, kept.current]);
    setPast(past.slice(0,-1));
    parent.set(past[past.length-1]);
  };
  const redo = () => {
    if (!future.length) return;
    setPast([...past, kept.current]);
    setFuture(future.slice(0,-1));
    parent.set(future[future.length-1]);
  };
  return { st, undo, redo, past, future, pinned, pin, comparing, compare, expanded, expand, drawing };
}

type Session = ReturnType<typeof useDesignSession>;
export function DesignTools({ session:s, preview, month }: { session:Session; preview:DesignPreview|null; month:number }) {
  const { st, pinned } = s;
  const { d } = st;
  const [saved, change] = useState(library);
  const [name, setName] = useState("");
  const [message, say] = useState("");
  const [open, toggle] = useState(false);
  const write = (list:Saved[], note:string) => {
    try { localStorage.setItem(shelf, JSON.stringify(list)); change(list); say(note); }
    catch { say("Storage unavailable. No changes saved."); }
  };
  const lock = st.trying || !!d.design.signature;
  const apply = (entry:Saved) => {
    const { form, stack, formRetained, formSkin } = d.design;
    const fitted = fitFinishes(entry.design,d.use,d.floors,false);
    st.set({ design: { form, stack, formRetained, formSkin, ...fitted } });
    say("Applied " + entry.name + ". Check floor ranges and roof fit on this lot.");
  };
  return <div className="bw-tools">
    <div className="bw-actions">
      <button type="button" disabled={st.trying || !s.past.length} onClick={s.undo}>Undo</button>
      <button type="button" disabled={st.trying || !s.future.length} onClick={s.redo}>Redo</button>
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>My designs</button>
      <button type="button" disabled={st.trying || !preview || !d.plan} onClick={() => {
        if (preview && d.plan) s.pin({ drawing:s.drawing, preview, cost:d.plan.basisTotal, area:d.plan.sf, month });
      }}>{pinned ? "Replace A" : "Pin as A"}</button>
      <button type="button" disabled={!s.comparing && (!pinned || !preview || st.trying)} aria-pressed={s.comparing}
        onClick={() => s.compare(!s.comparing)}>{s.comparing ? "Back to model" : "Compare A/B"}</button>
      <button type="button" className="bw-expand" disabled={s.comparing} aria-pressed={s.expanded}
        onClick={() => s.expand(!s.expanded)}>{s.expanded ? "Show drawing" : "Enlarge model"}</button>
    </div>
    {open && <div className="bw-library">
      <p>Saved on this device. Reuse finishes, glass and sections on a different lot. Its footprint, height and setbacks stay in place.</p>
      {d.design.signature && <p>Choose a standard shape to use saved finishes.</p>}
      <div className="bw-actions">
        <input aria-label="Design name" maxLength={44} value={name} placeholder="Name this design" onChange={e => setName(e.target.value)} />
        <button type="button" disabled={lock || !name.trim()} onClick={() => {
          const key = name.trim();
          if (saved.some(x => x.name.toLowerCase()===key.toLowerCase())) return say("Choose a different name.");
          write([{name:key,design:finishes(d.design),floors:d.floors},...saved], "Saved " + key);
          setName("");
        }}>Save design</button>
      </div>
      <div role="status">{message}</div>
      {saved.map((x,i) => {
        const unavailable = [x.design.facade,...readKit(x.design).sections.map(z=>z.facade)].some(k=>!facadeAllowed(k,d.use));
        return <div key={x.name} className="bw-actions">
          <span>{x.name} · {x.floors} fl</span>
          <button type="button" disabled={lock || unavailable} onClick={() => apply(x)}>{unavailable ? "Industrial only" : "Apply"}</button>
          <button type="button" aria-label={"Remove "+x.name} onClick={() => write(saved.filter((_,j) => j!==i),"Removed " + x.name)}>Remove</button>
        </div>;
      })}
    </div>}
    {pinned && s.comparing && preview && d.plan && <Comparison a={pinned} b={{drawing:s.drawing,preview,cost:d.plan.basisTotal,area:d.plan.sf,month}}
      restore={() => { st.set(pinned.drawing); s.compare(false); }} />}
  </div>;
}

function Comparison({ a, b, restore }: {a:Option;b:Option;restore:()=>void}) {
  const [frames, show] = useState<string[]>([]);
  const [error, fail] = useState(false);
  const [aerial, toggle] = useState(false);
  const key = JSON.stringify([a.preview,b.preview,aerial]);
  useEffect(() => {
    show([]); fail(false);
    if (!GODOT) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => { cancelled = true; fail(true); closeDeskPreview(); },16000);
    const view = {az:-0.7,el:aerial ? 1.03 : 0.33,zoom:1,width:640,height:720,light:"afternoon" as const};
    // One native render target. Request sequentially so the two schemes
    // cannot cancel each other's frame or leave the wrong lot in the cache.
    const capture = (i:number) => requestDeskPreview(i===0?a.preview:b.preview,view,jpeg=>{
      if (cancelled) return;
      if (!jpeg) { window.clearTimeout(timeout); fail(true); return; }
      show(f => [...f,"data:image/jpeg;base64,"+jpeg]);
      if (!i) capture(1); else window.clearTimeout(timeout);
    });
    capture(0);
    return () => { cancelled=true; window.clearTimeout(timeout); closeDeskPreview(); };
  },[key]);
  return <div>
    <div className="bw-actions">
      <button type="button" onClick={() => toggle(!aerial)}>{aerial?"Street angle":"Aerial angle"}</button>
      <button type="button" onClick={restore}>Restore A drawing</button>
    </div>
    <div className="bw-compare">
      {[a,b].map((o,i) => <div key={i}>
        <strong>{i?"B · Current":"A · Pinned"}</strong>
        {frames[i] ? <img src={frames[i]} alt={i?"Current design":"Pinned design"}/> : <p>{error || !GODOT ? "Preview unavailable" : "Rendering…"}</p>}
        <div>{o.drawing.floors} floors · {sf(o.area)}</div>
        <div>{usd(o.cost)} total cost · month {o.month+1}</div>
      </div>)}
    </div>
    <p>Both views fit to frame. Costs reflect each snapshot. Restore A changes the drawing only.</p>
  </div>;
}
