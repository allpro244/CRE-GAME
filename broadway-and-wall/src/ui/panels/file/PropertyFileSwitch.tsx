/**
 * THE DOOR BETWEEN THE TWO PROPERTY FILES (fileMode.ts). The classic file is
 * what opens unless the new one was asked for; the new one draws deeds you own
 * and nothing else (a building that is not yours, and a house, stay classic).
 */
import { useStore } from "@/state/store";
import { PropertyPage } from "@/ui/panels/PropertyPage";
import { PropertyFile } from "./PropertyFile";
import { useFileMode } from "./fileMode";

export function PropertyFileSwitch() {
  const mode = useFileMode((s) => s.mode);
  const setMode = useFileMode((s) => s.setMode);
  // a folded lot reads as its site, as the classic file resolves it
  const bbl = useStore((s) => (s.selectedBBL ? s.game?.merged?.[s.selectedBBL] ?? s.selectedBBL : null));
  const mine = useStore((s) => !!bbl && !!s.game?.holdings[bbl] && s.parcels?.[bbl]?.class !== "house");
  if (mode === "new" && mine && bbl) return <PropertyFile bbl={bbl} />;
  return (
    <>
      {mine && (
        <div className="pf-try">
          <button type="button" className="btn btn-sm" title="An experiment: the building drawn floor by floor, with its lease calendar"
            onClick={() => setMode("new")}>
            Try the new property file
          </button>
        </div>
      )}
      <PropertyPage />
    </>
  );
}
