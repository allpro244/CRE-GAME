// WHAT A FIRM YOUR SIZE COULD DO NOW, in January's review (ui/openings.ts finds them): the thing, why, the money, and a click.
import { useStore } from "@/state/store";
import { useNativeReads } from "@/state/nativeReads";
import { useReadInTurns } from "@/ui/readInTurns";
import { openFirmToBuy } from "@/ui/panels/TakePrivateDesk";
import { readOpenings, type Opening } from "@/ui/openings";

export default function Openings({ leave }: { leave: () => void }) {
  useNativeReads();
  const game = useStore((s) => s.game)!, parcels = useStore((s) => s.parcels)!;
  const read = useReadInTurns("openings", game, () => readOpenings(game, parcels), [game, parcels]);
  // (last January's are no openings today)
  const rows = read.late ? null : read.got;
  const open = (o: Opening) => { const st = useStore.getState(); if (o.firm) openFirmToBuy(o.firm); else st.openProperty(o.bbl!, o.tab ?? "summary"); leave(); };
  return (
    <table className="tb yr-open">
      <thead><tr><th>Openings</th><th className="n">Money</th></tr></thead>
      <tbody>
        {rows?.map((o) => (
          <tr key={o.kind}><td><button type="button" className="tb-link" onClick={() => open(o)}>{o.what}</button><div className="why-sub">{o.why}</div></td><td className="n">{o.sum}</td></tr>
        ))}
        {!rows?.length && <tr><td colSpan={2} className="dim">{rows ? "None your cash would cover" : "Loading"}</td></tr>}
      </tbody>
    </table>
  );
}
