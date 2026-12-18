// The desktop's two Three.js viewers have their own painters. Keep the saved
// Godot key intact and use the generated swatch for each named elevation.
import { FACADE_STYLES } from "@/godot/facades";
import { brickWall, brownWallC, decoWallC, rockFaced, stoneWallC, type FamilySpec } from "@/design/facades";

type Elevation = Partial<FamilySpec> & { base: string };
type Paint = (rgb: [number, number, number], alternate: boolean) => Elevation;

const painters: Record<string, Paint> = {
  roman: (rgb, alt) => ({
    base: "romanesque", wall: rockFaced(rgb), bayW: 3.55, winStyle: "arch", mullions: [3, 3],
    win: { x0: 0.165, x1: 0.835, y0: 0.145, y1: 0.835 }, frameCol: alt ? "#424a3c" : "#41342d",
  }),
  beaux: (rgb, alt) => ({
    base: "stone", wall: stoneWallC(rgb), bayW: 2.86, lintel: "pediment", mullions: [2, 4],
    pier: [0.08, 0.25], frameCol: alt ? "#303336" : "#42675e",
  }),
  gothic: (rgb, alt) => ({
    base: "gothic", wall: alt ? brickWall(rgb) : stoneWallC(rgb), bayW: 2.35, winStyle: "pointed",
    win: { x0: 0.21, x1: 0.79, y0: 0.09, y1: 0.87 }, pier: [0.07, 0.32], frameCol: alt ? "#263f37" : "#303639",
  }),
  artdeco: (rgb, alt) => ({
    base: "deco", bayW: 2.36, wall: decoWallC("rgb(" + rgb.join(",") + ")", alt ? "#599486" : "#2d3030", alt ? "#c5a064" : "#b18d52"),
    frameCol: alt ? "#282d33" : "#2d3030", pier: [0.10, 0.28],
  }),
  italianate: (rgb, alt) => ({
    base: "brownstone", wall: brownWallC(rgb), bayW: 2.72, winStyle: "segment", lintel: "hood",
    frameCol: alt ? "#423b32" : "#392721",
  }),
  queenanne: (rgb, alt) => ({
    base: "romanesque", wall: brickWall(rgb), bayW: 2.75, winStyle: "arch", lintel: "none",
    win: { x0: 0.215, x1: 0.785, y0: 0.20, y1: 0.84 }, frameCol: alt ? "#213446" : "#426960",
  }),
  federal: (rgb, alt) => ({
    base: "georgian", wall: brickWall(rgb), bayW: 2.6, lintel: "flat", mullions: [3, 4],
    shutter: alt ? "#658275" : "#1d2927", frameCol: alt ? "#f1ebdd" : "#f5e9cf",
  }),
  brick: (rgb, alt) => ({
    base: "brick", wall: brickWall(rgb), bayW: 2.8, lintel: "keystone", mullions: [2, 3],
    frameCol: alt ? "#614137" : "#35403c",
  }),
};

export const deskFacades = new Map<string, Elevation>();
for (const style of FACADE_STYLES) {
  const paint = painters[style.key];
  if (!paint) continue;
  for (const v of style.variants) {
    const hex = parseInt(v.wall.slice(1), 16);
    const elevation = paint([hex >> 16, (hex >> 8) & 255, hex & 255], v.key !== style.key);
    deskFacades.set(v.key, { ...elevation, key: elevation.base + "#desk-" + v.key.replace("#", "-"), trim: v.trim, floorH: 3.55 });
  }
}
