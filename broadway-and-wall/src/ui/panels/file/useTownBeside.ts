import { useEffect } from "react";
import { GODOT, standBeside } from "@/godot/bridge";
import { useNewLook } from "@/ui/look";

/** THE BUILDING STANDS IN THE TOWN BESIDE ITS PAGE while the page is open (new look). Not where the page has the whole window
 *  (a small one, or the Build desk): there is no town to stand it in, and the map keeps its view. */
export function useTownBeside(bbl: string | null) {
  const late = useNewLook();
  useEffect(() => {
    const page = document.querySelector<HTMLElement>(".page-backdrop");
    if (!GODOT || !late || !bbl || !page) return;
    let at = "";
    const look = () => {
      const l = (page.offsetLeft + page.offsetWidth) / window.innerWidth, was = `${l} ${window.innerWidth} ${window.innerHeight}`;
      if (l > 0.95 || was === at) return;
      at = was;
      standBeside(bbl, l, (document.querySelector<HTMLElement>(".topbar")?.offsetHeight ?? 0) / window.innerHeight);
    };
    const wide = new ResizeObserver(look);
    wide.observe(page);
    window.addEventListener("resize", look);
    return () => { wide.disconnect(); window.removeEventListener("resize", look); if (at) standBeside(null); };
  }, [late, bbl]);
}
