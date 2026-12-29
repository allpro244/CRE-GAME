import { SearchBox } from "@/ui/kit/Icon";
import { useEffect, useState } from "react";
import { useStore } from "@/state/store";
import { TheStreet } from "@/ui/panels/StreetDesk";
import { FirmsForSale } from "@/ui/panels/TakePrivateDesk";
import { Owners } from "@/ui/panels/OwnersDesk";
import { ViewSwitch, useDeskView } from "@/ui/panels/shared";
import { WholeReads } from "@/ui/WholeReads";
import { useNativeReads } from "@/state/nativeReads";

type PlayersView = "street" | "sale" | "private" | "owners";
const VIEWS: readonly PlayersView[] = ["street", "sale", "private", "owners"];

/**
 * WHO ELSE IS IN THIS CITY.
 *
 * This was three tabs on Research — The street, Owners and People — that all
 * answered the same question from different ends, and two of them opened the
 * same drawer. It is one page with one filter strip and one search box now:
 *
 *   Competitors — the operators that bid on your tape, with the league
 *     table, dry powder, leverage, the take-private desk and Jev's reads.
 *   Private holders — the families and trusts that own most of the town and
 *     rarely trade.
 *   All owners — the whole register, firms and holders on one scale.
 *
 * People went into the drawers: a rival's principal is on that firm's row, and
 * your own principal and staff are on Firm → Staff. The search box finds a firm
 * by its name.
 */
export function PlayersPage() {
  useNativeReads();
  const game = useStore((s) => s.game)!;
  const setLens = useStore((s) => s.setLens);
  const setPage = useStore((s) => s.setPage);
  const [view, setView, linked] = useDeskView<PlayersView>("players", "street", VIEWS);
  const [q, setQ] = useState("");
  // a firm's name clicked anywhere opens its page, whichever list was up
  const firmFocus = useStore((s) => s.firmFocus);
  useEffect(() => { if (firmFocus) setView("street"); }, [firmFocus]);   // eslint-disable-line react-hooks/exhaustive-deps
  const live = (game.rivals ?? []).filter((r) => r.failedM === undefined).length;
  return (
    <div>
      <div className="players-bar">
        <ViewSwitch<PlayersView>
          label="Who to show"
          on={view}
          set={setView}
          views={[
            { id: "street", label: "Competitors", n: live },
            { id: "sale", label: "Firms for sale" },
            { id: "private", label: "Private owners" },
            { id: "owners", label: "All owners" },
          ]}
        />
        <SearchBox className="players-search"><input
          className="input"
          placeholder={view === "street" || view === "sale" ? "Firm name" : "Owner name"}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        /></SearchBox>
        <button type="button" className="btn btn-sm"
          onClick={() => { setLens("owners"); setPage("none"); }}>
          Show on map
        </button>
      </div>
      <WholeReads about={view}>
        {view === "street" && <TheStreet q={q} scrollToYou={linked} />}
        {view === "sale" && <FirmsForSale q={q} onOpen={(id) => { setQ(""); useStore.getState().openFirm(id); }} />}
        {view === "private" && <Owners only="private" q={q} />}
        {view === "owners" && <Owners only="all" q={q} />}
      </WholeReads>
    </div>
  );
}
