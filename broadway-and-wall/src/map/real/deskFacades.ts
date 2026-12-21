// The desktop's two Three.js viewers have their own painters. Keep the saved
// Godot key intact and use the generated swatch for each named elevation.
import { FACADE_STYLES } from "@/godot/facades";
import {
  TILE, boardFormed, brickWall, brownWallC, concreteFrame, decoWallC, enamelPanel,
  glazedBrick, metalSeam, panelWall, rockFaced, stoneWallC, type FamilySpec, type Painter,
} from "@/design/facades";

type Elevation = Partial<FamilySpec> & { base: string };
type Paint = (rgb: [number, number, number], alternate: boolean) => Elevation;

function tower(rgb: [number, number, number], base: string, bayW: number, glassCol: string, frameCol: string, w: number, h: number): Elevation {
  return { base, bayW, glassCol, frameCol, wall: panelWall("rgb(" + rgb.join(",") + ")"),
    win: { x0: (1-w)/2, x1: (1+w)/2, y0: (1-h)/2, y1: (1+h)/2 },
    mullions: [base === "grid" ? 1 : 2, 1], reveal: w < 1 ? 0.48 : 0.1, lintel: "none" };
}

// Keep the opening dimensions aligned with the 3.6 m residential and office
// grid and the 4.5 m factory grid. Industrial sills and heads are in metres.
function postwar(width: number, height: number) {
  return { x0: (1 - width) / 2, x1: (1 + width) / 2, y0: 0.52 - height / 2, y1: 0.52 + height / 2 };
}
function factory(width: number, sill: number, head: number) {
  return { x0: (1 - width / 4.5) / 2, x1: (1 + width / 4.5) / 2, y0: sill / 3.55, y1: head / 3.55 };
}

const balcony: Painter = (g, w, h, _rnd, pc) => {
  for (let y = 0; y < h; y += TILE) for (let x = 0; x < w; x += TILE * 2) {
    const sill = y + TILE * 0.875;
    g.fillStyle = "#30393e";
    g.fillRect(x + 6, sill - 36, TILE - 12, 3);
    for (let i = 0; i <= 19; i++) g.fillRect(x + 6 + i * 6, sill - 34, 2, 34);
    g.fillStyle = "#ada89c";
    g.fillRect(x + 4, sill, TILE - 8, 7);
    g.fillStyle = "rgba(25,27,29,0.42)";
    g.fillRect(x + 4, sill + 7, TILE - 8, 5);
    if (pc) { pc.hg.fillStyle = "#ffffff"; pc.hg.fillRect(x + 4, sill, TILE - 8, 7); }
  }
};

const painters: Record<string, Paint> = {
  strip: (rgb) => ({ ...tower(rgb, "grid", 5.8, "#455e68", "#343c41", .79, .62), brow: [1, 1.28] }),
  garden: (rgb) => ({ base: "brick", wall: brickWall(rgb), bayW: 3.3, win: postwar(.59, .5), mullions: [2, 1] }),
  flex: (rgb) => ({ base: "daylight", wall: metalSeam(rgb, 12), bayW: 5.2, win: postwar(.65, .62), mullions: [4, 2] }),
  distribution: (rgb) => ({ base: "metalpanel", wall: concreteFrame(rgb), bayW: 9.2, win: { x0: .2, x1: .8, y0: .675, y1: .865 }, mullions: [6, 1] }),
  podium: (rgb) => ({ base: "brick", wall: brickWall(rgb), bayW: 3.15, win: postwar(.61, .72), pier: [.06, .32] }),
  motel: (rgb) => ({ ...tower(rgb, "grid", 3.9, "#455e68", "#343c41", .55, .53), over: balcony }),
  postmodern: (rgb) => ({ ...tower(rgb, "stone", 3.7, "#455e68", "#343c41", .61, .66), wall: stoneWallC(rgb) }),
  clinic: (rgb) => tower(rgb, "ribbon", 3.4, "#455e68", "#343c41", .94, .46),
  streamline: (rgb) => ({ ...tower(rgb, "grid", 3, "#455e68", "#343c41", .81, .48), brow: [1, .77] }),
  bayard: (rgb, alt) => ({
    ...tower(rgb, "stone", 4.44, alt ? "#414c55" : "#465563", alt ? "#393735" : "#3e3936", 0.84, 0.65),
    wall: stoneWallC(rgb), mullions: [1, 2], pier: [0.09, 0.32],
  }),
  haughwout: (rgb, alt) => ({
    ...tower(rgb, "stone", 2.85, alt ? "#435660" : "#384955", alt ? "#24272a" : "#403b33", 0.68, 0.68),
    wall: stoneWallC(rgb), winStyle: "arch", mullions: [2, 3],
  }),
  lincoln: (rgb, alt) => tower(rgb, "grid", 4.2, alt ? "#375065" : "#465661", alt ? "#313c43" : "#49443d", 0.82, 0.8),
  rivercourt: (rgb, alt) => ({
    ...tower(rgb, "grid", 4.0, alt ? "#4b6269" : "#445562", alt ? "#454338" : "#393f41", 0.67, 0.76),
    wall: brickWall(rgb), mullions: [3, 1],
  }),
  screen: (rgb, alt) => tower(rgb, "glass", 3.05, alt ? "#455b6a" : "#71939b", alt ? "#343e49" : "#51646a", 1, 0.8),
  outrigger: (rgb, alt) => tower(rgb, "glass", 3.4, alt ? "#324757" : "#4c6d8c", alt ? "#233441" : "#344b62", 1, 0.8),
  brooklyntower: (rgb, alt) => tower(rgb, "grid", 2.8, alt ? "#637782" : "#46545c", alt ? "#424e53" : "#39332d", 0.60, 0.81),
  kent: (rgb, alt) => ({
    ...tower(rgb, "grid", 3.9, alt ? "#596771" : "#4d606a", alt ? "#373e43" : "#30393a", 0.77, 0.74),
    wall: brickWall(rgb), mullions: [3, 2],
  }),
  parksouth: (rgb, alt) => ({
    ...tower(rgb, "glass", 3.6, alt ? "#496b7e" : "#6e6860", alt ? "#263741" : "#46392f", 1, 0.83),
    over: balcony,
  }),
  sutton: (rgb, alt) => ({
    base: "whitebrick", wall: glazedBrick(rgb), bayW: 3.6, win: postwar(0.74, 0.79), mullions: [3, 1], over: balcony,
    glassCol: alt ? "#465a67" : "#546775", frameCol: alt ? "#3c4147" : "#454b50", lintel: "none",
  }),
  avenue: (rgb, alt) => ({
    base: "ribbon", wall: enamelPanel(alt ? [114,129,135] : [146,155,156], rgb), bayW: 3.6, win: postwar(0.96, 0.59),
    mullions: [3, 1], glassCol: alt ? "#3f5564" : "#536976", frameCol: alt ? "#728187" : "#929b9c",
  }),
  civic: (rgb, alt) => ({
    base: "grid", wall: concreteFrame(rgb), bayW: 2.85, win: postwar(.74, .73), mullions: [2, 1],
    glassCol: alt ? "#405765" : "#4d5457", frameCol: alt ? "#353739" : "#544738", pier: [.2, .53],
  }),
  oriel: (rgb, alt) => ({
    base: "brick", wall: brickWall(rgb), bayW: 4.65, win: postwar(.78, .7), mullions: [4, 2],
    glassCol: alt ? "#42575c" : "#425862", frameCol: alt ? "#343f3d" : "#423e36", pop: [1, .64],
  }),
  madison: (rgb, alt) => ({
    base: "midcentury", wall: enamelPanel(alt ? [73,62,52] : [40,45,50], rgb), bayW: 3.6, win: postwar(0.88, 0.76),
    mullions: [2, 1], glassCol: alt ? "#544d48" : "#424e56", frameCol: alt ? "#493e34" : "#282d32", pier: [0.045, 0.17],
  }),
  waffle: (rgb, alt) => ({
    base: "precast", wall: concreteFrame(rgb), bayW: 3.6, win: postwar(0.68, 0.64), mullions: [2, 1],
    glassCol: alt ? "#374856" : "#415361", frameCol: alt ? "#3a4248" : "#5a534b", pop: [1, 0.28],
  }),
  breuer: (rgb, alt) => ({
    base: "brutalist", wall: boardFormed(rgb), bayW: 3.6, win: postwar(0.74, 0.46), mullions: [3, 1],
    glassCol: alt ? "#354658" : "#39444d", frameCol: alt ? "#33393c" : "#424644", brow: [1, 0.72],
  }),
  ind1: (rgb, alt) => ({
    base: "industrial", wall: brickWall(rgb), bayW: 4.5, win: factory(2.7, 0.70, 2.85), mullions: [6, 4],
    glassCol: alt ? "#49575a" : "#46575c", frameCol: alt ? "#3e4241" : "#393839", lintel: "hood", winStyle: "rect",
  }),
  ind2: (rgb, alt) => ({
    base: "daylight", wall: concreteFrame(rgb), bayW: 4.5, win: factory(3.96, 0.48, 3.08), mullions: [8, 4],
    glassCol: alt ? "#585e5d" : "#52676d", frameCol: alt ? "#4d4a40" : "#41484a", pier: [0.06, 0.22],
  }),
  ind3: (rgb, alt) => ({
    base: "metalpanel", wall: metalSeam(rgb, 16), bayW: 4.5, win: factory(3.48, 0.63, 2.97), mullions: [6, 4],
    glassCol: alt ? "#536975" : "#485966", frameCol: alt ? "#454f54" : "#34383a", winJitter: 0, pop: undefined, pier: [0.05, 0.18],
  }),
  ind4: (rgb, alt) => ({
    base: "metalpanel", wall: metalSeam(rgb, 9), bayW: 4.5, win: factory(3.94, 1.94, 2.97), mullions: [5, 2],
    glassCol: alt ? "#394d5c" : "#435968", frameCol: alt ? "#35424b" : "#495257", winJitter: 0, pop: undefined, brow: [1, 0.38],
  }),
  terraces: (rgb, alt) => tower(rgb, "glass", 3.3, alt ? "#456170" : "#6e8996", alt ? "#26353e" : "#534639", 1, 0.8),
  recessed: (rgb, alt) => tower(rgb, "grid", 3.65, alt ? "#364550" : "#455869", alt ? "#353d43" : "#677379", 0.72, 0.73),
  parkstone: (rgb, alt) => tower(rgb, "stone", 3.15, alt ? "#394858" : "#475866", alt ? "#30393f" : "#54463a", 0.63, 0.7),
  fluted: (rgb, alt) => tower(rgb, "fins", 3.35, alt ? "#344756" : "#596875", alt ? "#233d51" : "#51463e", 1, 0.8),
  sculpted: (rgb, alt) => tower(rgb, "silverglass", 3.6, alt ? "#829fad" : "#577589", alt ? "#647783" : "#495866", 1, 0.8),
  harbor: (rgb, alt) => tower(rgb, "blueglass", 3.2, alt ? "#74767a" : "#739fb9", alt ? "#796e5e" : "#587686", 1, 0.8),
  veil: (rgb, alt) => tower(rgb, "fins", 2.25, alt ? "#384b55" : "#4b636f", alt ? "#313b43" : "#403932", 1, 0.8),
  facet: (rgb, alt) => tower(rgb, "glass", 3.8, alt ? "#4a6378" : "#82adc5", alt ? "#33414b" : "#6a8392", 1, 0.8),
  vault: (rgb, alt) => ({ ...tower(rgb, "grid", 3.45, alt ? "#4b6070" : "#425567", alt ? "#47494a" : "#463930", 0.66, 0.78), winStyle: "arch" }),
  petal: (rgb, alt) => tower(rgb, "rainscreen", 3.15, alt ? "#3c525b" : "#537083", alt ? "#354447" : "#41494b", 0.64, 0.72),
  exchange: (rgb, alt) => tower(rgb, "bronze", 3.04, alt ? "#474442" : "#705f50", alt ? "#312f2f" : "#382f28", 1, 0.8),
  prism: (rgb, alt) => tower(rgb, "diagrid", 3.04, alt ? "#364e60" : "#62849a", alt ? "#293741" : "#414e57", 1, 0.8),
  roman: (rgb, alt) => ({
    base: "romanesque", wall: rockFaced(rgb), bayW: 3.55, winStyle: "arch", mullions: [3, 3],
    win: { x0: 0.165, x1: 0.835, y0: 0.145, y1: 0.835 }, frameCol: alt ? "#424a3c" : "#41342d",
  }),
  beaux: (rgb, alt) => ({
    base: "stone", wall: stoneWallC(rgb), bayW: 2.78, lintel: "none", mullions: [2, 4],
    pier: [0.08, 0.25], frameCol: alt ? "#303336" : "#42675e",
  }),
  gothic: (rgb, alt) => ({
    base: "gothic", wall: alt ? brickWall(rgb) : stoneWallC(rgb), bayW: 2.35, winStyle: "pointed",
    win: { x0: 0.21, x1: 0.79, y0: 0.09, y1: 0.87 }, pier: [0.07, 0.32], frameCol: alt ? "#263f37" : "#303639",
  }),
  artdeco: (rgb, alt) => ({
    base: "deco", bayW: 2.64, wall: decoWallC("rgb(" + rgb.join(",") + ")", alt ? "#599486" : "#466e68", alt ? "#c5a064" : "#e4d8bd"),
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
  if (!paint) throw new Error(`Missing desk preview for ${style.key}`);
  for (const v of style.variants) {
    const hex = parseInt(v.wall.slice(1), 16);
    const elevation = paint([hex >> 16, (hex >> 8) & 255, hex & 255], v.key !== style.key);
    deskFacades.set(v.key, { ...elevation, key: elevation.base + "#desk-" + v.key.replace("#", "-"), trim: v.trim, floorH: 3.55 });
  }
}
