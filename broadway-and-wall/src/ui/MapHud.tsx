import { memo, useDeferredValue, useMemo } from "react";
import type { GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { nativeReadsVersion } from "@/iface/runtime";
import { goalProgress, goalDef } from "@/iface/gen/goals";
import { useStore } from "@/state/store";
import { mapHudSnapshot } from "@/ui/mapHudData";
import { developableSites } from "@/ui/developable";
import { resolveRec } from "@/iface/gen/value";
import { sf } from "@/ui/format";
import { FIRM_TINT, HOLDER_TINT } from "@/ui/ownerTints";
import "./mapHudLegend.css";

/**
 * THE COLOURS UNDER THE OWNERS LENS, REPRODUCED OFF-MAP. The map paints a
 * building with a tint triple times one grey (godot/lensItems.ts, OWNER_BASE),
 * so the legend runs the same arithmetic and a swatch is the map's colour.
 */
const OWNER_BASE = 0.72;
const tintCss = (t: [number, number, number]): string =>
  `rgb(${t.map((x) => Math.round(Math.min(1, x * OWNER_BASE) * 255)).join(", ")})`;
// The gold mark on your own buildings.
const HOLDINGS_TINT: [number, number, number] = [1.28, 1.1, 0.72];

// What each private tint means, in the order a reader wants them: the ones
// with a clock on them first, in words rather than the engine's `SellerKind`.
const HOLDER_KEY: [string, string][] = [
  ["estate", "Heirs of a past owner"],
  ["lender", "A lender that took it back"],
  ["institution", "A fund or insurer"],
  ["partnership", "A partnership"],
  ["local", "A local family"],
  ["developer", "The builder who built it"],
];

/**
 * Persistent map overlay: next deliveries, balloon cliffs, desk count.
 * Click a row → focus the parcel (or open the inbox route).
 */
export default function MapHud() {
  // redrawn just after whatever changed the game is on screen, as the top bar is: it prices every site you own, ~20 ms
  // with 50 buildings in the largest city (cloud machine), and each decision waited for it
  const game = useDeferredValue(useStore((s) => s.game));
  const parcels = useDeferredValue(useStore((s) => s.parcels));
  return <Hud game={game} parcels={parcels} />;
}
const Hud = memo(function Hud({ game, parcels }: { game: GameState | null; parcels: ParcelTable | null }) {
  const focus = useStore((s) => s.focus);
  const lens = useStore((s) => s.lens);

  const snap = useMemo(() => {
    if (!game || game.gameOver) return null;
    return mapHudSnapshot(game, parcels);
  }, [nativeReadsVersion(), game, parcels]);

  const ready = useMemo(() => {
    if (!game || !parcels || game.gameOver) return [];
    return developableSites(game, parcels).filter((s) => s.pencils).slice(0, 2)
      .map((s) => ({ ...s, vacant: !resolveRec(parcels, game, s.bbl)?.bldgArea }));
  }, [nativeReadsVersion(), game, parcels]);
  // BEFORE THE FIRST DEED, BUILDINGS — NOT DIRT. "Sites ready · pencils" from
  // month 0 pointed a newcomer at development, the hardest path in the game,
  // before they owned anything. Until the first deed the block stays quiet;
  // the docket's "Start here" names the best yield they could buy outright.
  const firstDeed = !!game && Object.keys(game.holdings).length === 0 && (game.exits ?? []).length === 0;

  // One row per tint slot, not per firm. A firm's slot is its position in
  // game.rivals with the dead still counted, because that is exactly how the
  // mesh picks a colour (MapView: indexOf % 8) — filter first and every
  // swatch shifts off its building by the number of the failed. Past eight
  // living firms the palette wraps, so firms sharing a slot share a row.
  // A FAILED firm still holding deeds stays in the key: the receiver sells
  // for years and the mesh keeps painting that book in the firm's tint the
  // whole time — a legend that omits it is naming someone else's colour.
  const legendRows = useMemo(() => {
    if (lens !== "owners" || !game) return null;
    const bySlot = new Map<number, { name: string; dead: boolean; bbl: string | null; extra: number }>();
    (game.rivals ?? []).forEach((r, i) => {
      if (r.bbls.length === 0) return;
      const slot = i % FIRM_TINT.length;
      const cur = bySlot.get(slot);
      if (cur) {
        cur.extra += 1;
        // A living firm's name outranks a dead one on a shared slot.
        if (cur.dead && r.failedM == null) {
          cur.name = r.name; cur.dead = false; cur.bbl = r.bbls[0] ?? null;
        }
      } else {
        bySlot.set(slot, {
          name: r.name, dead: r.failedM != null, bbl: r.bbls[0] ?? null, extra: 0,
        });
      }
    });
    return [...bySlot.entries()].map(([slot, v]) => ({
      slot,
      color: tintCss(FIRM_TINT[slot]),
      ...v,
    }));
  }, [nativeReadsVersion(), lens, game]);

  if (!snap) return null;
  // Nothing about the city to say yet — no card at all, rather than a heading
  // over an empty box.
  const goalShown = !!game?.goal && !!goalProgress(game, parcels);
  if (!legendRows && snap.deliveries.length === 0 && !goalShown
    && (firstDeed || ready.length === 0) && snap.deliveredSf <= 0) return null;

  return (
    <aside className="map-hud" aria-label="City status">
      <div className="map-hud-kicker">City</div>
      {/* The Desk row and the balloon block moved to the docket rail — the one
          stream for everything that wants the principal. Two counters over the
          same map disagreed by construction; this side keeps what is about the
          CITY: cranes, sites, the lens key, and the emphasis filters. */}

      {legendRows && (
        <div className="map-hud-block" role="group" aria-label="Who owns what">
          <div className="map-hud-label">Who owns what</div>
          <div className="map-hud-legend-row">
            <span
              className="map-hud-swatch"
              style={{ background: tintCss(HOLDINGS_TINT) }}
              aria-hidden="true"
            />
            <span className="map-hud-legend-name">You</span>
          </div>
          {legendRows.map((r) => (
            <button
              key={r.slot}
              type="button"
              className="map-hud-legend-row"
              onClick={() => { if (r.bbl) focus(r.bbl, false); }}
              title={`Show one of ${r.name}'s buildings on the map`}
            >
              <span
                className="map-hud-swatch"
                style={{ background: r.color }}
                aria-hidden="true"
              />
              <span className="map-hud-legend-name">
                {r.name}
                {r.dead && <span className="dim"> · failed</span>}
              </span>
              {r.extra > 0 && (
                <span className="map-hud-legend-extra">
                  {`+ ${r.extra} more in this colour`}
                </span>
              )}
            </button>
          ))}
          {/* AND THE PRIVATE STOCK, which is most of the map. The firms above
              get a colour each because you compete with them by name; two
              hundred families cannot, so they are keyed by what KIND of hand
              a block is in — which is the question a city-wide ownership
              picture is actually read for. Where the estates are is a map
              worth having. */}
          <div className="map-hud-label" style={{ marginTop: 6 }}>Private owners</div>
          {HOLDER_KEY.map(([kind, label]) => (
            <div className="map-hud-legend-row" key={kind}>
              <span
                className="map-hud-swatch"
                style={{ background: tintCss(HOLDER_TINT[kind]) }}
                aria-hidden="true"
              />
              <span className="map-hud-legend-name">{label}</span>
            </div>
          ))}
          {/* The two story colours (COMPETITORS_PLAN.md §5a, §7). */}
          <div className="map-hud-legend-row">
            <span className="map-hud-swatch" style={{ background: tintCss([1.42, 1.22, 0.55]) }} aria-hidden="true" />
            <span className="map-hud-legend-name">Likely to sell soon</span>
          </div>
          <div className="map-hud-legend-row">
            <span className="map-hud-swatch" style={{ background: tintCss([1.38, 0.66, 0.62]) }} aria-hidden="true" />
            <span className="map-hud-legend-name">A competitor in trouble</span>
          </div>
        </div>
      )}

      {snap.deliveries.length > 0 && (
        <div className="map-hud-block">
          <div className="map-hud-label">Under construction</div>
          {snap.deliveries.map((d) => (
            <button
              key={d.bbl}
              type="button"
              className="map-hud-row"
              onClick={() => focus(d.bbl, true)}
              title={d.label}
            >
              {d.label}
            </button>
          ))}
        </div>
      )}

      {game?.goal && (() => {
        const g = game.goal;
        const p = goalProgress(game, parcels);
        if (!p) return null;
        const left = Math.max(0, Math.ceil((g.deadlineM - game.month) / 12));
        return (
          <div className="map-hud-block">
            <div className="map-hud-label">Goal · {goalDef(g.id).label}</div>
            {g.doneM !== undefined || g.failedM !== undefined ? (
              <button type="button" className="map-hud-row" title="See how it ended and pick a new goal"
                onClick={() => useStore.setState({ goalCard: g.doneM !== undefined ? "done" : "failed" })}>
                {g.doneM !== undefined ? "✓ Met" : "Missed"} · pick a new goal ▸
              </button>
            ) : (
              <div className="map-hud-row" style={{ cursor: "default" }}>{`${p.text} · ${left} yr left`}</div>
            )}
            {g.doneM === undefined && g.failedM === undefined && <div className="goal-bar"><span style={{ width: `${Math.round(p.share * 100)}%` }} /></div>}
          </div>
        );
      })()}

      {/* "On the tape for you" lived here as well as on the docket and on
          Marketplace's "Where to start". The docket keeps it — that is the
          list of what wants you — so the city card no longer repeats it. */}
      {!firstDeed && ready.length > 0 && (
        <div className="map-hud-block">
          {/* A lot with a building on it is a rebuild; the row opens its Build
              tab, where the study behind the claim is. */}
          {[true, false].map((vacant) => {
            const rows = ready.filter((s) => s.vacant === vacant);
            return rows.length > 0 && (
              <div key={String(vacant)}>
                <div className="map-hud-label">{vacant ? "Worth building" : "Worth rebuilding"}</div>
                {rows.map((s) => (
                  <button
                    key={s.bbl}
                    type="button"
                    className="map-hud-row"
                    onClick={() => useStore.getState().openProperty(s.bbl, "build")}
                    title={vacant
                      ? `A builder could pay $${s.residualPsf.toFixed(0)} per sf for this lot and still make money. Opens its Build tab.`
                      : `Cleared, this land is worth more to a builder than the building is today: $${s.residualPsf.toFixed(0)} per sf of land. Opens its Build tab.`}
                  >
                    {s.address}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {snap.deliveredSf > 0 && (
        <div className="map-hud-meta mono">
          You have built {sf(snap.deliveredSf)}
        </div>
      )}

      {/* The City / Your buildings / Under construction emphasis and the lens buttons moved
          to the map's own control strip (MapControls), with the other lenses. */}
    </aside>
  );
});
