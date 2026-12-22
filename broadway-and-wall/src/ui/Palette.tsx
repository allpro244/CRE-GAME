// THE COMMAND PALETTE (Cmd/Ctrl-K). Type three letters and be anywhere: any
// address, tenant, firm, lender, desk, lens or clock action. The hotkey that
// toggles `paletteOpen` lives in GamePanels; everything after the toggle
// lives here.
//
// The outer component subscribes to one boolean, so the index — every parcel
// in a town of up to six thousand lots — is built on the frame the palette
// opens and thrown away when it closes, never kept warm behind a surface
// that is almost always shut.
import { useEffect, useMemo, useRef, useState } from "react";
import { nativeReadsVersion } from "@/iface/runtime";
import { DESKS as DESK_TABLE } from "@/ui/desks";
import { districtLabel } from "@/iface/gen/mix";
import { useStore, type Lens, type Page } from "@/state/store";
import { onScreen } from "@/ui/onScreen";
import { openViewOn } from "@/ui/deskView";
import type { GameState } from "@/shared/engineTypes";
import { CLASS_LABEL, type ParcelTable } from "@/data/types";
import { resolveRec } from "@/iface/gen/value";
import { labelOf } from "@/iface/gen/storyline";
import { attentionItems } from "@/iface/gen/sim";
import { monthLabel } from "@/shared/types";
import { usd } from "@/ui/format";
import "./palette.css";

type Kind = "clock" | "view" | "todo" | "desk" | "lens" | "deed" | "tenant" | "firm" | "lender" | "lot";

interface Entry {
  id: string;
  kind: Kind;
  label: string;
  lower: string;
  sub?: string;
  subLower?: string;
  /** Words that find the row but are not printed on it (a "balloon" is a loan due). */
  find?: string;
  /** Right-aligned kind tag; the word is the category, color only seconds it. */
  tag: string;
  /** The three advance actions sit out while the clock is already running. */
  needsIdleClock?: boolean;
  run: () => void;
}

/** What costs money today, as the desk list has it (docket/build.ts urgentKey). */
const NOW = /^(sweep|facility-sweep|workout|cash|cash-runway|line-over)(:|$)|^balloon:.*:near.*:gap$|^facility-balloon:.*:near$/;

/** Ties break toward the things you can act on over the raw city. */
const KIND_ORDER: Record<Kind, number> = {
  clock: 0, view: 1, todo: 2, desk: 3, lens: 4, deed: 5, tenant: 6, firm: 7, lender: 8, lot: 9,
};

const KIND_KICKER: Record<Kind, string> = {
  clock: "Time",
  view: "The map",
  todo: "On your desk",
  desk: "Pages",
  lens: "Map colours",
  deed: "Your buildings",
  tenant: "Tenants",
  firm: "Competitors",
  lender: "Lenders",
  lot: "The city",
};

// The same rooms the rail's desks hold, read from the same table (desks.ts),
// so the palette cannot drift from the nav it stands in for. Each room is
// labelled with its desk ("Capital · Debt") so a search for either word finds
// it; sections that used to be their own rail rows stay findable by name.
const DESKS: readonly { id: Page; label: string; note: string; jump?: string }[] = [
  ...DESK_TABLE.flatMap((d) => d.tabs.map((t) => ({
    id: t.page,
    label: d.tabs.length > 1 ? `${d.label} · ${t.label}` : t.label,
    note: t.note,
  }))),
  { id: "debt", label: "Capital · Refinance", note: "Every loan you owe, and what lenders would lend on that building today", jump: "Loan by loan" },
  { id: "investors", label: "Capital · Fund", note: "Raise money from investors, buy with it, and pay it back", jump: "The fund" },
  { id: "investors", label: "Capital · Raise equity", note: "People and firms who may put money into a deal, and what they think of you" },
  { id: "debt", label: "Capital · Line of credit", note: "Borrow on your line of credit or pay it back", jump: "Line of credit" },
  { id: "saves", label: "Saves", note: "Your saved games. The game in play saves itself every month" },
  { id: "settings", label: "Settings", note: "Pop-up cards, what stops the clock, graphics, sound and keys" },
  { id: "primer", label: "Primer", note: "Cap rates, NOI and appraisals, in plain words" },
];

const LENSES: readonly { id: Lens; label: string; note: string }[] = [
  { id: "none", label: "Map: no colours", note: "The city as it is" },
  { id: "listings", label: "Map: for sale", note: "Lights up everything for sale" },
  { id: "land", label: "Map: land value", note: "What each lot's land is worth per sf" },
  { id: "demand", label: "Map: demand", note: "How close each lot is to trains and jobs, which is what lifts rents" },
  { id: "sites", label: "Map: vacant land", note: "Vacant lots in black, built lots in white" },
  { id: "demandSites", label: "Map: vacant land and demand", note: "Demand colours, with vacant lots edged in black" },
  { id: "owners", label: "Map: owners", note: "Who owns each building; yours are gold" },
  { id: "pencils", label: "Map: worth building", note: "Vacant lots where a new building makes money at today's land price" },
  { id: "vacancy", label: "Map: vacancy", note: "How full every building is: dark is empty, light is full" },
  { id: "leases", label: "Map: leases ending", note: "How soon the next lease ends in each building you own" },
];

const LENDER_WORD: Record<string, string> = {
  bank: "bank", life: "life insurer", conduit: "bond lender (conduit)", fund: "debt fund",
};

function mk(e: Omit<Entry, "lower" | "subLower">): Entry {
  return { ...e, lower: e.label.toLowerCase(), subLower: [e.sub, e.find].filter(Boolean).join(" ").toLowerCase() || undefined };
}

// Same rule and the same words as the keyboard clock in GamePanels: an
// open card outranks the calendar, however you reach for it.
function clockClear(): boolean {
  if (onScreen(".modal-backdrop")) {
    useStore.setState({
      toast: { text: "Answer the open card first.", kind: "err", at: Date.now() },
    });
    return false;
  }
  return true;
}

function buildIndex(game: GameState, parcels: ParcelTable): Entry[] {
  const st = () => useStore.getState();
  const out: Entry[] = [];

  // The clock first — the actions a player reaches for most, and the whole
  // of the empty-query screen's opening group.
  out.push(mk({
    id: "c:month", kind: "clock", label: "Advance a month", tag: "clock", needsIdleClock: true,
    sub: "Moves the clock on one month",
    run: () => { if (clockClear()) st().advance(); },
  }));
  out.push(mk({
    id: "c:year", kind: "clock", label: "Advance a year", tag: "clock", needsIdleClock: true,
    sub: "Up to twelve months, stopping when something needs you (Y)",
    run: () => { if (clockClear()) st().advanceYear(); },
  }));
  out.push(mk({
    id: "c:skip", kind: "clock", label: "Skip to next decision", tag: "clock", needsIdleClock: true,
    sub: "Runs until something needs you, up to three years (N)",
    run: () => { if (clockClear()) st().advanceUntil(); },
  }));
  out.push(mk({
    id: "c:maponly", kind: "view", label: "Map only", tag: "map",
    sub: "Closes the page and shows the map (M)",
    run: () => st().setMapOnly(!st().mapOnly),
  }));
  out.push(mk({
    id: "c:frame", kind: "view", label: "Photo mode", tag: "map",
    sub: "Only the city, nothing on top of it (P)",
    run: () => st().setPhotoFrame(true),
  }));
  out.push(mk({
    id: "c:book", kind: "view", label: "Show my buildings on the map", tag: "map",
    sub: "Moves the map to what you own and lights it up",
    run: () => st().showBookOnMap(),
  }));

  for (const d of DESKS) {
    out.push(mk({
      // by its name: two rows open Investors, and rows that share a key pile up as you type
      id: `desk:${d.label}`, kind: "desk", label: d.label, sub: d.note, tag: "page",
      run: () => st().setPage(d.id, d.jump),
    }));
  }

  for (const l of LENSES) {
    out.push(mk({
      id: `lens:${l.id}`, kind: "lens", label: l.label, sub: l.note, tag: "map",
      run: () => st().setLens(l.id),
    }));
  }

  // WHAT IS WAITING, FINDABLE BY NAME. The docket lists it by kind; here a
  // tenant's name, "letter", "loan" or an address finds the item and Enter
  // opens it exactly as the docket row would. What puts a building at risk
  // comes first, then what the desk list marks "now", then the nearest date.
  const waiting = [...attentionItems(game, parcels)].sort((a, b) =>
    Number(!!b.critical) - Number(!!a.critical) || Number(NOW.test(b.key)) - Number(NOW.test(a.key)) || Number(!!a.soft) - Number(!!b.soft)
    || (a.lastM ?? Infinity) - (b.lastM ?? Infinity) || 0);
  for (const a of waiting) {
    out.push(mk({
      id: `a:${a.key}`, kind: "todo", label: a.label, tag: a.critical ? "at risk" : NOW.test(a.key) ? "now" : a.lastM !== undefined ? `by ${monthLabel(a.lastM)}` : "waiting",
      run: () => st().openAttention(a.key),
    }));
  }

  // Deeds you hold, then the tenants inside them. resolveRec sees through
  // assemblages and ground-up work, so a merged site answers to the parent
  // address the rest of the game uses for it.
  for (const [bbl, h] of Object.entries(game.holdings)) {
    const rec = resolveRec(parcels, game, bbl);
    const address = rec?.address ?? bbl;
    out.push(mk({
      id: `d:${bbl}`, kind: "deed", label: address, tag: "yours",
      // The loan rides the sub line, so "loan", "debt" or "balloon" finds the
      // deeds that carry it — the search used to know only districts.
      sub: rec ? `${districtLabel(rec)} · ${CLASS_LABEL[rec.class]}`
        + (h.loan ? ` · loan ${usd(h.loan.balance)}, due ${monthLabel(h.loan.maturityM)}` : " · no loan") : undefined,
      find: h.loan ? "debt balloon" : "no debt",
      run: () => st().focus(bbl, true),
    }));
    h.tenants.forEach((t, ti) => {
      out.push(mk({
        id: `t:${bbl}:${ti}`, kind: "tenant", label: t.name, sub: address, tag: "tenant",
        run: () => { st().focus(bbl); st().setPage("property"); },
      }));
    });
  }

  // The state's own firms, not copies of them: labelOf refuses a copy.
  for (const r of game.rivals ?? []) {
    if (r.failedM !== undefined) continue;
    const held = r.bbls.length;
    out.push(mk({
      id: `f:${r.id}`, kind: "firm", label: r.name, tag: "firm",
      sub: [labelOf(game, r), held ? `${held} building${held === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · "),
      run: () => st().openFirm(r.id),
    }));
  }

  for (const l of game.lenders ?? []) {
    const word = LENDER_WORD[l.kind] ?? l.kind;
    out.push(mk({
      id: `ln:${l.id}`, kind: "lender", label: l.name, tag: "lender",
      sub: l.failedM !== undefined ? `${word} · failed` : word,
      run: () => { openViewOn("banks", l.name); st().setPage("banks"); },
    }));
  }

  // The whole city, flat. Deeds you hold already carry their address above,
  // and rank above the raw lot list by kind order.
  for (const bbl of Object.keys(parcels)) {
    if (game.holdings[bbl]) continue;
    const rec = parcels[bbl];
    out.push(mk({
      id: `p:${bbl}`, kind: "lot", label: rec.address, sub: districtLabel(rec), tag: "lot",
      run: () => st().focus(bbl, true),
    }));
  }

  return out;
}

// starts-with beats a word-boundary hit beats a bare substring; the sub line
// (district, building, style) is the weakest voice. No fuzz — a miss is a miss.
function rankOf(e: Entry, q: string): number {
  if (e.lower.startsWith(q)) return 4;
  if (e.lower.includes(" " + q)) return 3;
  if (e.lower.includes(q)) return 2;
  if (e.subLower && e.subLower.includes(q)) return 1;
  return 0;
}

const CAP = 12;

export default function Palette() {
  const open = useStore((s) => s.paletteOpen);
  if (!open) return null;
  return <PaletteBody />;
}

function PaletteBody() {
  const game = useStore((s) => s.game);
  const parcels = useStore((s) => s.parcels);
  const advancing = useStore((s) => s.advancing);
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const entries = useMemo(
    () => (game && parcels ? buildIndex(game, parcels) : []),
    [game, parcels],
  );

  const q = query.trim().toLowerCase();
  const { list, total } = useMemo(() => {
    if (!q) {
      // The blank screen is the lists worth memorising: the clock and the
      // map, then up to five things waiting on you, then every page.
      const todo = entries.filter((e) => e.kind === "todo").slice(0, 5);
      const base = [...entries.filter((e) => e.kind === "clock" || e.kind === "view"), ...todo, ...entries.filter((e) => e.kind === "desk")];
      return { list: base, total: base.length };
    }
    const scored: { e: Entry; rank: number }[] = [];
    for (const e of entries) {
      const rank = rankOf(e, q);
      if (rank > 0) scored.push({ e, rank });
    }
    scored.sort((a, b) =>
      b.rank - a.rank
      || KIND_ORDER[a.e.kind] - KIND_ORDER[b.e.kind]
      || a.e.label.length - b.e.label.length
      || a.e.label.localeCompare(b.e.label));
    return { list: scored.slice(0, CAP).map((x) => x.e), total: scored.length };
  }, [nativeReadsVersion(), entries, q]);

  // Rows render grouped under tiny kickers. Group order is order of first
  // appearance in the ranked list, so the strongest match's company leads and
  // the top hit is always the first row on screen.
  const grouped = useMemo(() => {
    const order: { kind: Kind; kicker: string; items: { e: Entry; i: number }[] }[] = [];
    const at = new Map<Kind, number>();
    for (const e of list) {
      let gi = at.get(e.kind);
      if (gi === undefined) {
        gi = order.length;
        at.set(e.kind, gi);
        order.push({ kind: e.kind, kicker: KIND_KICKER[e.kind], items: [] });
      }
      order[gi].items.push({ e, i: 0 });
    }
    let i = 0;
    for (const g of order) for (const it of g.items) it.i = i++;
    return order;
  }, [nativeReadsVersion(), list]);
  const flat = useMemo(() => grouped.flatMap((g) => g.items.map((it) => it.e)), [nativeReadsVersion(), grouped]);

  const selIdx = flat.length ? Math.min(sel, flat.length - 1) : -1;

  // The key handler reads through refs so the one window listener attaches
  // once and never goes stale against a fresh keystroke's results.
  const flatRef = useRef(flat); flatRef.current = flat;
  const selRef = useRef(selIdx); selRef.current = selIdx;
  const advRef = useRef(advancing); advRef.current = advancing;

  const runEntry = (en: Entry) => {
    if (en.needsIdleClock && advRef.current) return;
    useStore.getState().setPaletteOpen(false);
    en.run();
  };

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { setSel(0); }, [q]);

  useEffect(() => {
    // ONE window listener, capture phase, stopping the keys it spends — the
    // global handler in GamePanels reads Escape as close-the-page and space
    // as advance-the-month, and must never see the palette's traffic.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        useStore.getState().setPaletteOpen(false);
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); e.stopPropagation();
        const rows = flatRef.current;
        if (!rows.length) return;
        const d = e.key === "ArrowDown" ? 1 : -1;
        setSel((s0) => {
          let i = Math.min(s0, rows.length - 1);
          // Wrap, skipping whatever the running clock has benched.
          for (let n = 0; n < rows.length; n++) {
            i = (i + d + rows.length) % rows.length;
            if (!(rows[i].needsIdleClock && advRef.current)) return i;
          }
          return s0;
        });
        return;
      }
      if (e.key === "Enter") {
        // An IME commit ends on Enter too; that keystroke belongs to the
        // composition, not to the selected row.
        if (e.isComposing) return;
        e.preventDefault(); e.stopPropagation();
        const rows = flatRef.current;
        const i = selRef.current;
        const en = i >= 0 ? rows[i] : undefined;
        if (!en || (en.needsIdleClock && advRef.current)) return;
        useStore.getState().setPaletteOpen(false);
        en.run();
        return;
      }
      // The clock and chrome hotkeys stay benched while the palette is up,
      // WHEREVER focus sits — a click on the card's padding blurs the input,
      // and a Space that then advanced a month behind an open palette would
      // be the exact surprise the capture listener exists to prevent. Typing
      // in the input is untouched: these only fire when focus has left it.
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag !== "INPUT" && tag !== "TEXTAREA"
        && (e.code === "Space" || e.code === "KeyY" || e.code === "KeyN"
          || e.code === "KeyM" || e.code === "KeyP" || e.code === "KeyG" || /^Digit[1-9]$/.test(e.code))
        && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault(); e.stopPropagation();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (selIdx >= 0) document.getElementById(`palette-opt-${selIdx}`)?.scrollIntoView({ block: "nearest" });
  }, [selIdx]);

  if (!game || !parcels) return null;

  return (
    <div
      className="palette-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) useStore.getState().setPaletteOpen(false); }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search">
        <div className="palette-kicker">Go to</div>
        <input
          ref={inputRef}
          className="palette-input"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Type an address, a tenant, a firm, a lender or a page"
          aria-label="Search the city and the firm"
          role="combobox"
          aria-expanded={flat.length > 0}
          aria-controls="palette-list"
          aria-activedescendant={selIdx >= 0 ? `palette-opt-${selIdx}` : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        {flat.length > 0 ? (
          // mousedown is swallowed so a click on a row never steals focus
          // from the search box; the click itself still runs the row.
          <div className="palette-list" id="palette-list" role="listbox" onMouseDown={(e) => e.preventDefault()}>
            {grouped.map((g) => (
              <div className="palette-group" key={g.kind}>
                <div className="palette-group-kicker" aria-hidden="true">{g.kicker}</div>
                {g.items.map(({ e: en, i }) => {
                  const dis = !!en.needsIdleClock && advancing;
                  return (
                    <button
                      type="button"
                      key={en.id}
                      id={`palette-opt-${i}`}
                      role="option"
                      aria-selected={i === selIdx}
                      aria-disabled={dis || undefined}
                      className={
                        "palette-row"
                        + (i === selIdx ? " palette-row-on" : "")
                        + (dis ? " palette-row-off" : "")
                        + (en.sub ? "" : " palette-row-solo")
                      }
                      onClick={() => runEntry(en)}
                      onMouseEnter={() => setSel(i)}
                    >
                      <span className="palette-row-label">{en.label}</span>
                      {en.sub && <span className="palette-row-sub">{en.sub}</span>}
                      <span className={"palette-tag palette-tag-" + en.kind}>{en.tag}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        ) : (
          <div className="hint palette-empty">
            Nothing found for “{query.trim()}”. Try part of an address or of a name.
          </div>
        )}
        <div className="palette-foot" onMouseDown={(e) => e.preventDefault()}>
          <span className="palette-keys">
            <kbd>↑↓</kbd> move · <kbd>enter</kbd> go · <kbd>esc</kbd> close
          </span>
          {total > flat.length && (
            <span className="palette-count mono">{flat.length} of {total}</span>
          )}
        </div>
      </div>
    </div>
  );
}
