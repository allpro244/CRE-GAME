# The pattern book for the run-time city's walls (step 2, buildings).
#
# Which family a building wears is the old renderer's decision, carried over: family_for()
# is src/map/real/facades.ts familyFor/parentFamilyFor line for line (class, year, height,
# the district's masonry tradition, the neighbourhood's revival). How each family LOOKS is
# a row in FAMS below; walls.gdshader draws every family from one material, reading the row
# from uniform tables, so a city is one wall draw per 120 m cell however many families it has.
#
# A family has variants (key#v): the old book's four elevations a family, so a street of
# brick walk-ups is not one lintel repeated.
extends RefCounted

# kinds, window shapes, lintels: the numbers walls.gdshader switches on
enum { K_BRICK, K_CASTIRON, K_STONE, K_DECO, K_RIBBON, K_CURTAIN, K_SHED, K_GRID, K_BRUTAL, K_POMO, K_FINS, K_CLAP,
	K_STUCCO, K_TUDOR, K_DAYLIGHT, K_MODERNE, K_PRECAST, K_CONTEMP, K_TERRA, K_ROMAN, K_DIAGRID, K_MIDC, K_MILL, K_TIMBER, K_METAL }
enum { W_RECT, W_ARCH, W_SEG, W_PAIR, W_POINT, W_CHICAGO, W_TRIPLE }
enum { L_NONE, L_FLAT, L_PED, L_KEY, L_HOOD }

# texture layers of the wall array (Poly Haven, CC0; tools/fetch-assets.sh)
const WALL_TEX := ["red_brick_03", "brown_brick_02", "dark_brick_wall", "beige_wall_001", "concrete_wall_008",
	"large_red_bricks", "large_sandstone_blocks", "granite_wall", "brown_planks_03", "factory_wall",
	"plastered_wall", "painted_brick", "concrete_slab_wall"]
enum { T_RED, T_BROWN, T_DARK, T_PLASTER, T_CONCRETE, T_CLEANBRICK, T_ASHLAR, T_COURSED, T_PLANKS, T_METAL, T_STUCCO, T_PAINTED, T_BOARD }

# Defaults every row starts from. bay/fh metres; ww, wh, wc shares of bay and floor; rev the
# window's depth behind the face (m); px/py panes; shut the share of buildings with shutters;
# para parapet height (m); corn the cornice profile world.gd builds; awn the share of shops with awnings.
const BASE := {"k": K_BRICK, "tex": T_RED, "bay": 2.8, "ww": 0.44, "wh": 0.55, "wc": 0.52, "fh": 3.55, "px": 1.0, "py": 2.0,
	"rev": 0.24, "shape": W_RECT, "lint": L_FLAT, "shut": 0.0, "glass": "33454f", "frame": "1d1f20", "rust": 0.0,
	"ts": 0.9, "rc": 1.0, "jit": 0.0, "acc": "3a3a38", "pier": 0.0, "pal": ["8e3b2a"], "trim": "d8cfbc",
	"para": 0.9, "corn": "bracket", "awn": 0.5}

const FAMS := {
	# ---- the walk-up traditions
	"brick": {"pal": ["7e4636", "864a3a", "6e3e32", "8a5442", "6a4038", "92584a"], "frame": "e9e2d2", "lint": L_FLAT},
	"brick#hood": {"pal": ["7e4636", "864a3a", "6e3e32", "8a5442"], "frame": "1d1f20", "lint": L_HOOD, "shape": W_SEG, "wh": 0.6, "trim": "c9bfa9"},
	"brick#seg": {"tex": T_BROWN, "pal": ["7b4434", "8a5240", "6e3a2c", "9a5a42"], "lint": L_NONE, "shape": W_SEG, "frame": "e9e2d2"},
	"brick#key": {"tex": T_CLEANBRICK, "pal": ["864a3a", "7e4636", "8a5442"], "lint": L_KEY, "frame": "f0ece2", "py": 3.0, "px": 2.0},
	"buff": {"tex": T_CLEANBRICK, "pal": ["c9a878", "d2b48a", "bf9a6a", "d8c09a", "b8956a"], "trim": "8f4a32", "frame": "3a2e24"},
	"buff#key": {"tex": T_CLEANBRICK, "pal": ["d2b48a", "c9a878", "d8c09a"], "trim": "efe6d2", "lint": L_KEY, "frame": "2a2a28"},
	"brownstone": {"tex": T_PLASTER, "ts": 3.0, "pal": ["6b4a3a", "5e4030", "7a5644", "6a4a3c"], "trim": "5a3c2e", "frame": "e6dfcf",
		"lint": L_HOOD, "shape": W_SEG, "bay": 3.0, "wh": 0.62, "rev": 0.3, "corn": "bracket"},
	"brownstone#ped": {"tex": T_PLASTER, "ts": 3.0, "pal": ["6b4a3a", "5e4030", "7a5644"], "trim": "4e3428", "frame": "e6dfcf",
		"lint": L_PED, "bay": 3.0, "wh": 0.62, "rev": 0.3},
	"georgian": {"tex": T_CLEANBRICK, "pal": ["864a3a", "7e4636", "8a5442", "6e3e32"], "trim": "e6e0d4", "frame": "f2eee4",
		"lint": L_KEY, "px": 2.0, "py": 3.0, "shut": 0.12, "acc": "1f3a2a", "corn": "stone", "para": 0.6, "awn": 0.2},
	"georgian#black": {"tex": T_CLEANBRICK, "pal": ["864a3a", "7e4636", "6e3e32"], "trim": "e6e0d4", "frame": "f2eee4",
		"lint": L_FLAT, "px": 2.0, "py": 3.0, "shut": 0.12, "acc": "1a1a1c", "corn": "stone", "para": 0.6, "awn": 0.2},
	"gothic": {"tex": T_DARK, "pal": ["5a3a30", "6b4a3c", "574d47"], "trim": "c9bfa9", "lint": L_HOOD, "shape": W_POINT, "wh": 0.62, "frame": "2a2420"},
	"romanesque": {"k": K_ROMAN, "tex": T_ASHLAR, "ts": 3.0, "pal": ["7a4a38", "8a5a44", "6b4636", "9a6a50"], "trim": "b8a088",
		"shape": W_PAIR, "lint": L_NONE, "bay": 3.4, "ww": 0.62, "wh": 0.58, "corn": "corbel", "frame": "2a2420", "rev": 0.3},
	"castiron": {"k": K_CASTIRON, "tex": T_PLASTER, "ts": 3.0, "pal": ["d8cdb5", "c8c2b0", "b9b5a8", "e0d8c4", "a8a49a", "8a8e86"],
		"trim": "ece4d0", "frame": "1d2420", "bay": 3.6, "ww": 0.7, "wh": 0.68, "wc": 0.5, "shape": W_SEG, "lint": L_NONE,
		"px": 2.0, "py": 2.0, "fh": 4.2, "corn": "loft", "awn": 0.4},
	"castiron#arch": {"k": K_CASTIRON, "tex": T_PLASTER, "ts": 3.0, "pal": ["d8cdb5", "c8c2b0", "e0d8c4", "5a6258"],
		"trim": "ece4d0", "frame": "1d2420", "bay": 3.6, "ww": 0.66, "wh": 0.7, "wc": 0.5, "shape": W_ARCH, "lint": L_NONE,
		"px": 2.0, "py": 2.0, "fh": 4.2, "corn": "loft", "awn": 0.4},
	"clapboard": {"k": K_CLAP, "tex": T_PLASTER, "ts": 3.0, "pal": ["e8e4da", "c9d3cf", "d9c9a8", "a8b8c0", "e0d0c0", "9aa88a", "c0a090", "7a8a94"],
		"trim": "f2efe8", "frame": "f2efe8", "lint": L_NONE, "ww": 0.38, "wh": 0.5, "px": 2.0, "py": 2.0,
		"acc": "1f3a2a", "corn": "bracket", "para": 0.5, "awn": 0.3, "bay": 2.6, "shut": 0.3},
	"stucco": {"k": K_STUCCO, "tex": T_STUCCO, "ts": 3.0, "pal": ["e8dcc4", "f0e6d2", "dcc8a8", "e6d2b8", "d8b896", "e8d0c0"],
		"trim": "c8b08c", "acc": "5a3a24", "shut": 0.35, "lint": L_NONE, "ww": 0.4, "wh": 0.5, "px": 2.0, "py": 2.0,
		"corn": "tile", "para": 0.7, "frame": "3a2a20"},
	"tudor": {"k": K_TUDOR, "tex": T_RED, "pal": ["8e3b2a", "7a3326", "9a5a42"], "trim": "d8cfbc", "lint": L_NONE,
		"ww": 0.5, "wh": 0.42, "px": 3.0, "py": 2.0, "frame": "2a2420", "corn": "coping", "para": 0.4},
	"whitebrick": {"tex": T_PAINTED, "pal": ["e6e2d8", "dcd8cc", "ece8e0", "d4d0c4", "c8c4b8"], "trim": "c8c4b8",
		"lint": L_NONE, "ww": 0.56, "wh": 0.5, "px": 2.0, "py": 1.0, "frame": "8a8e90", "corn": "coping", "para": 0.6, "rev": 0.2},
	"moderne": {"k": K_MODERNE, "tex": T_STUCCO, "ts": 3.0, "pal": ["e8e2d4", "dcd4c0", "ece8dc", "d8dcd4", "e6d8c8"],
		"trim": "d8d0c0", "acc": "2f4f6a", "lint": L_NONE, "ww": 0.62, "wh": 0.48, "px": 3.0, "py": 1.0, "frame": "3a3a38",
		"corn": "coping", "para": 0.6, "rev": 0.16},
	# ---- stone, deco, terra cotta: the first skyscrapers and the pre-war towers
	"stone": {"k": K_STONE, "tex": T_COURSED, "ts": 4.0, "pal": ["cfc4ad", "d9cfba", "bdb6a6", "c8bda4", "a89c86"], "trim": "e6dccb",
		"lint": L_KEY, "rust": 1.0, "px": 2.0, "py": 2.0, "frame": "1a1a1a", "corn": "stone", "para": 1.1, "awn": 0.2, "bay": 2.9, "rev": 0.32},
	"stone#ped": {"k": K_STONE, "tex": T_COURSED, "ts": 4.0, "pal": ["d9cfba", "cfc4ad", "c4b89e"], "trim": "efe7d6",
		"lint": L_PED, "rust": 1.0, "px": 2.0, "py": 2.0, "frame": "1a1a1a", "corn": "stone", "para": 1.1, "awn": 0.2, "bay": 2.9, "rev": 0.32},
	"newstone": {"k": K_CONTEMP, "tex": T_COURSED, "ts": 4.0, "pal": ["d9d0bc", "e3dccb", "cbc2ae"], "acc": "c4b9a2", "trim": "d0c8b4",
		"lint": L_NONE, "ww": 0.56, "wh": 0.64, "px": 2.0, "py": 1.0, "frame": "3a3c3e", "corn": "cap", "para": 0.8, "bay": 3.2},
	"terracotta": {"k": K_TERRA, "tex": T_PLASTER, "ts": 3.0, "pal": ["e3d6bd", "d9c9a8", "ece2cc", "cdbb9a"], "acc": "b9a27c", "trim": "f0e8d4",
		"shape": W_CHICAGO, "lint": L_NONE, "ww": 0.62, "wh": 0.62, "px": 3.0, "py": 1.0, "frame": "2a2a28", "corn": "stone", "para": 1.2, "bay": 3.4},
	"deco": {"k": K_DECO, "tex": T_PLASTER, "ts": 4.0, "pal": ["d2c3a0", "c4b08a", "dcd2bd", "b9a98d"], "acc": "4c4a46", "trim": "e6dcc6",
		"lint": L_NONE, "ww": 0.44, "wh": 0.64, "px": 2.0, "py": 3.0, "frame": "1f2326", "corn": "deco", "para": 1.3, "awn": 0.1, "bay": 2.4},
	"decobrick": {"k": K_DECO, "tex": T_BROWN, "pal": ["8a5a44", "7b4a38", "9a6a50", "6e4a3c"], "acc": "4a3228", "trim": "d8ccb4",
		"lint": L_NONE, "ww": 0.46, "wh": 0.62, "px": 2.0, "py": 2.0, "frame": "1f2326", "corn": "deco", "para": 1.2, "awn": 0.15, "bay": 2.5},
	# ---- industry
	"industrial": {"k": K_MILL, "tex": T_RED, "pal": ["8e3b2a", "7a3326", "8a5a44", "6e3a2c", "9a5a40"], "trim": "9a8e7c",
		"bay": 4.2, "ww": 0.6, "wh": 0.62, "shape": W_SEG, "lint": L_NONE, "px": 4.0, "py": 4.0, "fh": 4.3, "pier": 0.45,
		"frame": "2b2e30", "corn": "corbel", "para": 1.0, "awn": 0.0, "glass": "3e4c4e"},
	"daylight": {"k": K_DAYLIGHT, "tex": T_CONCRETE, "ts": 4.0, "pal": ["c8c4ba", "b8b4aa", "d0ccc2", "bdb2a0"], "trim": "c8c4ba",
		"bay": 5.0, "ww": 0.84, "wh": 0.66, "wc": 0.58, "px": 6.0, "py": 4.0, "fh": 4.4, "lint": L_NONE, "frame": "2b2e30",
		"corn": "coping", "para": 0.8, "awn": 0.0, "glass": "3e4c4e"},
	"shed": {"k": K_SHED, "tex": T_METAL, "ts": 3.0, "pal": ["a8a49a", "8f9497", "b5ad9b", "7d8a8c", "c2bba9", "6a7a70"], "trim": "9a9a96",
		"bay": 4.2, "ww": 0.8, "wh": 0.25, "wc": 0.72, "px": 4.0, "py": 1.0, "lint": L_NONE, "fh": 4.5, "corn": "coping", "para": 0.4, "awn": 0.0},
	# ---- post-war and after
	"modern": {"k": K_PRECAST, "tex": T_CONCRETE, "ts": 4.0, "pal": ["c9c0b0", "b8b0a0", "d4ccbc", "a8a094"], "trim": "d0ccc4", "acc": "5d6a74",
		"ww": 0.84, "wh": 0.5, "wc": 0.56, "px": 3.0, "py": 1.0, "lint": L_NONE, "frame": "555b60", "corn": "coping", "para": 0.7, "rev": 0.2, "bay": 3.2},
	"precast": {"k": K_PRECAST, "tex": T_CONCRETE, "ts": 4.0, "pal": ["d6d2c8", "c8c4ba", "e0dcd2", "bdb6aa"], "trim": "d6d2c8", "acc": "7a6a58",
		"ww": 0.5, "wh": 0.5, "px": 2.0, "py": 1.0, "lint": L_NONE, "frame": "4a4e52", "corn": "coping", "para": 0.6, "rev": 0.24, "bay": 3.0},
	"midcentury": {"k": K_MIDC, "tex": T_CONCRETE, "ts": 4.0, "pal": ["e0ddd4", "d4d0c6", "c8c4b8"], "acc": "3a6a8a", "trim": "d8d4cc",
		"ww": 0.82, "wh": 0.46, "wc": 0.6, "px": 3.0, "py": 1.0, "lint": L_NONE, "frame": "a8acae", "corn": "cap", "para": 0.5, "rev": 0.14, "bay": 3.0},
	"midcentury#green": {"k": K_MIDC, "tex": T_CONCRETE, "ts": 4.0, "pal": ["e0ddd4", "d4d0c6"], "acc": "4a7a5a", "trim": "d8d4cc",
		"ww": 0.82, "wh": 0.46, "wc": 0.6, "px": 3.0, "py": 1.0, "lint": L_NONE, "frame": "a8acae", "corn": "cap", "para": 0.5, "rev": 0.14, "bay": 3.0},
	"midcentury#gold": {"k": K_MIDC, "tex": T_CONCRETE, "ts": 4.0, "pal": ["e0ddd4", "d4d0c6"], "acc": "c89a3a", "trim": "d8d4cc",
		"ww": 0.82, "wh": 0.46, "wc": 0.6, "px": 3.0, "py": 1.0, "lint": L_NONE, "frame": "a8acae", "corn": "cap", "para": 0.5, "rev": 0.14, "bay": 3.0},
	"ribbon": {"k": K_RIBBON, "tex": T_CONCRETE, "pal": ["d9d7d0"], "acc": "d9d7d0", "wh": 0.5, "wc": 0.62, "frame": "6a6e70",
		"glass": "2a3a44", "corn": "cap", "para": 0.6, "bay": 1.6, "awn": 0.0},
	"grid": {"k": K_GRID, "tex": T_CONCRETE, "ts": 4.0, "pal": ["c8c4bc", "d4d0c6", "b8b4aa"], "ww": 0.86, "wh": 0.72, "wc": 0.6,
		"px": 2.0, "py": 1.0, "lint": L_NONE, "rev": 0.35, "frame": "3a3c3e", "glass": "26343c", "corn": "cap", "para": 0.6, "bay": 3.0, "awn": 0.0},
	"brutalist": {"k": K_BRUTAL, "tex": T_BOARD, "ts": 4.0, "rc": 0.6, "pal": ["a8a49c", "9c988e", "b4b0a6"], "ww": 0.6, "wh": 0.55,
		"px": 1.0, "py": 1.0, "lint": L_NONE, "rev": 0.5, "frame": "2a2c2e", "glass": "26343c", "corn": "cap", "para": 1.0, "bay": 3.4, "awn": 0.0},
	"pomo": {"k": K_POMO, "tex": T_COURSED, "ts": 3.0, "pal": ["b09080", "c8a898", "9c8478", "d0b8a0", "8a6e64"], "acc": "5a3a34", "trim": "e0d4c4",
		"ww": 0.42, "wh": 0.42, "px": 2.0, "py": 2.0, "lint": L_NONE, "frame": "2a3a3a", "glass": "2a4a4a", "corn": "stone", "para": 1.0, "bay": 2.8},
	"glass": {"k": K_CURTAIN, "glass": "355060", "frame": "5a646b", "acc": "2a3a44", "pal": ["8d9196"], "corn": "cap", "para": 0.0, "bay": 3.0, "awn": 0.0, "mull": 1.5},
	"blueglass": {"k": K_CURTAIN, "glass": "234a72", "frame": "4a5a6a", "acc": "1e3a5a", "pal": ["8d9196"], "corn": "cap", "para": 0.0, "awn": 0.0, "mull": 1.5},
	"greenglass": {"k": K_CURTAIN, "glass": "2a5a52", "frame": "4a5a56", "acc": "1e4a44", "pal": ["8d9196"], "corn": "cap", "para": 0.0, "awn": 0.0, "mull": 1.5},
	"silverglass": {"k": K_CURTAIN, "glass": "a4b0b8", "frame": "a4acb2", "acc": "8a96a0", "pal": ["a8b0b6"], "corn": "cap", "para": 0.0, "awn": 0.0, "mull": 1.25},
	"blackglass": {"k": K_CURTAIN, "glass": "0e1216", "frame": "161819", "acc": "101214", "pal": ["3a3e42"], "corn": "cap", "para": 0.0, "awn": 0.0, "mull": 1.5},
	"bronze": {"k": K_CURTAIN, "glass": "3e3022", "frame": "3a2c20", "acc": "2e241a", "pal": ["5a4a3a"], "corn": "cap", "para": 0.0, "awn": 0.0, "mull": 1.5},
	"fins": {"k": K_FINS, "glass": "3a5060", "frame": "5a646b", "acc": "c8ccd0", "pal": ["8d9196"], "corn": "cap", "para": 0.0, "awn": 0.0, "mull": 1.5, "bay": 3.0},
	"diagrid": {"k": K_DIAGRID, "glass": "3a5868", "frame": "6a7680", "acc": "d0d4d8", "pal": ["8d9196"], "corn": "cap", "para": 0.0, "awn": 0.0, "mull": 1.5},
	"pixel": {"k": K_CONTEMP, "tex": T_PLASTER, "ts": 3.0, "pal": ["e6e4de", "d8d8d4"], "acc": "6a8a9a", "ww": 0.5, "wh": 0.6, "px": 1.0, "py": 1.0,
		"lint": L_NONE, "jit": 0.3, "frame": "2a2c2e", "corn": "cap", "para": 0.6, "rev": 0.25, "bay": 2.8},
	"metalpanel": {"k": K_METAL, "tex": T_METAL, "ts": 3.0, "pal": ["8a9096", "6a7076", "b0b4b8", "3a3e44"], "wh": 0.44, "wc": 0.58,
		"frame": "2a2c2e", "corn": "cap", "para": 0.5, "awn": 0.1},
	"fibercement": {"k": K_CONTEMP, "tex": T_PLASTER, "ts": 3.0, "pal": ["d8d4cc", "8a9094", "c8b8a0", "5a6064", "e0dcd4"], "acc": "7a8a90",
		"ww": 0.46, "wh": 0.58, "px": 1.0, "py": 1.0, "lint": L_NONE, "jit": 0.2, "frame": "2a2c2e", "corn": "cap", "para": 0.5, "rev": 0.12, "bay": 2.8},
	"stackbrick": {"k": K_CONTEMP, "tex": T_CLEANBRICK, "pal": ["8a5a48", "6a4a3e", "4a4440", "b8a890", "3a3634"], "acc": "5a4a42",
		"ww": 0.5, "wh": 0.62, "px": 1.0, "py": 1.0, "lint": L_NONE, "jit": 0.15, "frame": "222426", "corn": "cap", "para": 0.6, "rev": 0.2, "bay": 3.0},
	"rainscreen": {"k": K_CONTEMP, "tex": T_PLASTER, "ts": 3.0, "pal": ["b8704a", "a8603e", "c88a60", "9a8a7a"], "acc": "8a5038",
		"ww": 0.5, "wh": 0.62, "px": 1.0, "py": 1.0, "lint": L_NONE, "jit": 0.18, "frame": "222426", "corn": "cap", "para": 0.6, "rev": 0.2, "bay": 3.0},
	"timber": {"k": K_TIMBER, "tex": T_PLANKS, "ts": 3.0, "rc": 0.7, "pal": ["a07a52", "8a6a48", "b08a60"], "ww": 0.56, "wh": 0.64,
		"px": 1.0, "py": 1.0, "lint": L_NONE, "jit": 0.1, "frame": "222426", "corn": "cap", "para": 0.5, "rev": 0.25, "bay": 3.0},
	# a job site's slab and the unknown
	"concrete": {"k": K_PRECAST, "tex": T_CONCRETE, "ts": 4.0, "rc": 0.0, "pal": ["c8c8c8"], "lint": L_NONE, "corn": "coping", "para": 0.0, "awn": 0.0},
}

# the districts' masonry traditions (facades.ts DISTRICT_MASONRY): [brick, buff, brownstone], clapboard share
const DISTRICT_MASONRY := [[[0.12, 0.08, 0.80], 0.15], [[0.82, 0.08, 0.10], 0.30], [[0.18, 0.72, 0.10], 0.30], [[0.60, 0.25, 0.15], 0.85], [[0.55, 0.25, 0.20], 0.50]]
const CURTAIN := ["glass", "blueglass", "greenglass", "silverglass", "blackglass", "bronze", "fins", "diagrid"]


static func pick(roll: float, w: Array) -> String:
	var tot := 0.0
	for e in w: tot += float(e[1])
	var acc := 0.0
	for e in w:
		acc += float(e[1]) / tot
		if roll < acc:
			return e[0]
	return w[w.size() - 1][0]


static func _revival(nb: float, r2: float, r3: float, h: float, lo: float) -> String:
	var q := "georgian" if nb < 0.12 else ("stucco" if nb < 0.17 else ("tudor" if nb < 0.23 else ""))
	if q != "" and r3 < 0.62 and not (q == "tudor" and h > 15.0):
		return q
	if r3 < lo:
		return pick(r2, [["georgian", 0.6], ["stucco", 0.15], ["tudor", 0.25 if h <= 15.0 else 0.0]])
	return ""


# facades.ts parentFamilyFor, line for line
static func parent_family(cls: String, year: int, h: float, roll: float, district: int, nb: float) -> String:
	var dm: Array = DISTRICT_MASONRY[((district % 5) + 5) % 5]
	var w: Array = dm[0]
	var r2 := fmod(roll * 7.13, 1.0)
	var r3 := fmod(roll * 13.71, 1.0)
	if h <= 8.5 and year < 1950 and (cls == "multifamily" or cls == "retail") and r2 < float(dm[1]):
		return "clapboard"
	var old_brick := "brick" if roll < w[0] else ("buff" if roll < w[0] + w[1] else "brownstone")
	if cls == "industrial":
		if year < 1905: return "industrial"
		if year < 1940: return "daylight" if r2 < 0.45 else "industrial"
		if year < 1970: return pick(r2, [["industrial", 0.45], ["daylight", 0.25], ["precast", 0.3]])
		return pick(r2, [["industrial", 0.3], ["precast", 0.35], ["metalpanel", 0.35]])
	if cls == "office":
		if year >= 1958:
			if h <= 30.0:
				if year < 1975: return pick(roll, [["modern", 0.35], ["precast", 0.15], ["midcentury", 0.3], ["brutalist", 0.2 if year >= 1962 else 0.0]])
				if year < 2005: return pick(roll, [["modern", 0.35], ["precast", 0.25], ["fins", 0.1], ["glass", 0.12], ["brutalist", 0.1 if year < 1982 else 0.0], ["pomo", 0.12 if year > 1981 and year < 1998 else 0.0]])
				return pick(roll, [["modern", 0.12], ["precast", 0.1], ["fins", 0.12], ["glass", 0.14], ["metalpanel", 0.16], ["rainscreen", 0.12 if year >= 2010 else 0.04], ["stackbrick", 0.14 if year >= 2010 else 0.04], ["timber", 0.08 if year >= 2016 else 0.0], ["pixel", 0.06 if year >= 2010 else 0.0]])
			if year < 1973: return pick(roll, [["ribbon", 0.24], ["grid", 0.14], ["blackglass", 0.22], ["glass", 0.14], ["precast", 0.07], ["bronze", 0.07], ["brutalist", 0.1 if year >= 1962 else 0.0], ["midcentury", 0.06 if h < 60.0 else 0.0]])
			if year < 1988: return pick(roll, [["bronze", 0.16], ["blackglass", 0.1], ["glass", 0.11], ["grid", 0.06], ["ribbon", 0.06], ["precast", 0.09], ["pomo", 0.16], ["silverglass", 0.13], ["greenglass", 0.04], ["brutalist", 0.08 if year < 1981 else 0.0]])
			if year < 2005: return pick(roll, [["glass", 0.17], ["blueglass", 0.15], ["greenglass", 0.12], ["silverglass", 0.13], ["fins", 0.14], ["pomo", 0.14 if year < 1998 else 0.02], ["bronze", 0.04], ["precast", 0.05], ["newstone", 0.04 if year >= 2000 else 0.0]])
			return pick(roll, [["glass", 0.16], ["blueglass", 0.12], ["greenglass", 0.08], ["silverglass", 0.12], ["fins", 0.14], ["diagrid", 0.1 if h > 90.0 else 0.03], ["pixel", 0.13 if year >= 2010 else 0.04], ["newstone", 0.05], ["metalpanel", 0.05 if h < 70.0 else 0.0]])
		if year >= 1945:
			return pick(roll, [["modern", 0.4], ["whitebrick", 0.2], ["buff", 0.2], ["grid", 0.2]]) if h > 30.0 else pick(roll, [["modern", 0.45], ["midcentury", 0.3], ["buff", 0.25]])
		if year >= 1922 and h > 30.0: return pick(roll, [["deco", 0.3], ["decobrick", 0.28], ["stone", 0.24], ["terracotta", 0.18]])
		if year < 1890 and year >= 1848 and h <= 30.0 and r2 < 0.42: return "castiron"
		if year >= 1880 and year < 1902 and h > 12.0 and r2 < 0.35: return "romanesque"
		if year >= 1890 and h > 14.0: return pick(roll, [["terracotta", 0.32], ["stone", 0.4], ["buff", 0.14], ["brick", 0.14]])
		return "stone" if h > 22.0 else old_brick
	if cls == "multifamily" or cls == "residential" or cls == "hotel" or cls == "mixed":
		if h < 26.0:
			if year < 1850: return "brick" if roll < 0.6 else "georgian"
			if year < 1890: return "gothic" if year >= 1860 and r2 < 0.1 else old_brick
			if year < 1915:
				if year >= 1880 and year < 1902 and r2 < 0.1: return "romanesque"
				if year >= 1900:
					var rv := _revival(nb, r2, r3, h, 0.08)
					if rv != "": return rv
				return old_brick
			if year < 1945:
				var rv := _revival(nb, r2, r3, h, 0.16)
				if rv != "": return rv
				if year >= 1933 and r2 < 0.18: return "moderne"
				return old_brick if year < 1930 else ("brick" if roll < 0.7 else "buff")
			if year < 1975: return pick(roll, [["brick", 0.3], ["buff", 0.18], ["whitebrick", 0.24 if h > 10.0 else 0.06], ["modern", 0.14], ["moderne", 0.12 if year < 1952 else 0.0], ["stucco", 0.03]])
			if year < 2003: return pick(roll, [["brick", 0.38], ["buff", 0.12], ["modern", 0.18], ["precast", 0.1], ["stucco", 0.05], ["georgian", 0.1]])
			return pick(roll, [["fibercement", 0.3], ["metalpanel", 0.16 if year >= 2008 else 0.06], ["stackbrick", 0.16 if year >= 2008 else 0.04], ["brick", 0.14], ["rainscreen", 0.07 if year >= 2010 else 0.0], ["timber", 0.06 if year >= 2016 else 0.0], ["stucco", 0.03], ["modern", 0.05]])
		if year < 1945:
			if h > 40.0: return pick(roll, [["deco", 0.26], ["decobrick", 0.3], ["stone", 0.26], ["georgian", 0.18 if h < 60.0 else 0.0]])
			var rv := _revival(nb, r2, r3, h, 0.1)
			return rv if rv != "" else old_brick
		if year < 1975:
			if year < 1958: return pick(roll, [["whitebrick", 0.34], ["brick", 0.26], ["buff", 0.24], ["modern", 0.16]])
			return pick(roll, [["grid", 0.14], ["modern", 0.18], ["precast", 0.1], ["brick", 0.16], ["buff", 0.12], ["ribbon", 0.06], ["whitebrick", 0.14], ["brutalist", 0.1 if year >= 1962 else 0.0]])
		if year < 1996: return pick(roll, [["modern", 0.26], ["precast", 0.24], ["pomo", 0.18 if year > 1981 else 0.04], ["buff", 0.1], ["brick", 0.08], ["silverglass", 0.12 if h > 40.0 else 0.02]])
		if h > 40.0: return pick(roll, [["glass", 0.22], ["blueglass", 0.13], ["fins", 0.15], ["greenglass", 0.08], ["silverglass", 0.09], ["newstone", 0.16 if year >= 2002 else 0.04], ["precast", 0.05], ["pixel", 0.08 if year >= 2010 else 0.0], ["metalpanel", 0.06 if h < 70.0 and year >= 2008 else 0.0]])
		return pick(roll, [["precast", 0.14], ["modern", 0.12], ["brick", 0.14], ["newstone", 0.12 if year >= 2002 else 0.0], ["fibercement", 0.14 if year >= 2003 else 0.0], ["metalpanel", 0.12 if year >= 2008 else 0.0], ["stackbrick", 0.12 if year >= 2008 else 0.0], ["rainscreen", 0.08 if year >= 2010 else 0.0], ["glass", 0.06]])
	if cls == "retail":
		if year >= 1848 and year < 1890 and h > 8.0: return "castiron" if r2 < 0.45 else old_brick
		if year < 1925: return old_brick
		if year < 1950: return pick(roll, [["brick", 0.4], ["moderne", 0.3 if year >= 1933 else 0.0], ["stucco", 0.1], ["buff", 0.2]]) if h < 12.0 else old_brick
		if year < 1972: return pick(roll, [["midcentury", 0.35], ["modern", 0.35], ["brick", 0.24], ["stucco", 0.06]])
		if year < 2005: return pick(roll, [["modern", 0.45], ["stucco", 0.1], ["precast", 0.2], ["brick", 0.25]])
		return pick(roll, [["modern", 0.2], ["metalpanel", 0.22], ["fibercement", 0.18], ["stackbrick", 0.2], ["rainscreen", 0.1], ["timber", 0.1 if year >= 2016 else 0.0]])
	return old_brick if year < 1945 or h < 14.0 else "modern"


# The family and its variant: a variant is drawn from the same roll so a building never changes.
static func family_for(cls: String, year: int, h: float, roll: float, district: int, nb: float) -> String:
	var fam := parent_family(cls, year, h, roll, district, nb)
	var vs := [fam]
	for k in FAMS:
		if k.begins_with(fam + "#"):
			vs.append(k)
	return vs[int(fmod(roll * 51.7, 1.0) * vs.size()) % vs.size()]


static func lin(hex: String) -> Color:
	return Color.html(hex).srgb_to_linear()


static func row(name: String) -> Dictionary:
	var r: Dictionary = BASE.duplicate()
	r.merge(FAMS.get(name, FAMS["brick"]), true)
	return r


# The texture arrays (albedo, normal, ARM) and each layer's mean colour, from the imported textures.
static func tex_arrays() -> Dictionary:
	# built once from the imported textures (about 1.5 s), then kept in user:// for the next start
	# the cache key covers every source file's size and date, so a changed or newly fetched texture
	# rebuilds it; a missing texture builds a grey stand-in and the result is not cached
	var sig := []
	var complete := true
	for n in WALL_TEX:
		for suf in ["diff", "nor", "arm"]:
			var src := "res://tex/%s_%s.jpg" % [n, suf]
			var f := FileAccess.open(src, FileAccess.READ)
			if f == null:
				# an exported game keeps only the imported copy: fine; missing altogether is not
				complete = complete and ResourceLoader.exists(src)
				sig.append(src)
			else:
				sig.append([src, f.get_length(), FileAccess.get_modified_time(src)])
	var tag := "user://wall_tex_v3_%d" % hash(sig)
	if FileAccess.file_exists(tag + "_avg.var"):
		var f := FileAccess.open(tag + "_avg.var", FileAccess.READ)
		var got := {"avg": f.get_var()}
		for suf in ["diff", "nor", "arm"]:
			var t = load(tag + "_" + suf + ".res") if ResourceLoader.exists(tag + "_" + suf + ".res") else null
			if t is Texture2DArray:
				got[suf] = t
		if got.size() == 4 and got["avg"] is Array:
			return got
	var out := {"avg": []}
	for suf in ["diff", "nor", "arm"]:
		var imgs: Array[Image] = []
		for n in WALL_TEX:
			# the source JPG itself when it is there (a dev checkout): its pixels do not depend on how
			# the editor chose to import it (VRAM-compressed imports do not always decompress); the
			# imported texture's image only in an exported build
			var src := "res://tex/%s_%s.jpg" % [n, suf]
			var img: Image = null
			if FileAccess.file_exists(src):
				img = Image.load_from_file(ProjectSettings.globalize_path(src))
			if img == null and ResourceLoader.exists(src):
				var tex: Texture2D = load(src)
				img = tex.get_image() if tex else null
				if img and img.is_compressed() and img.decompress() != OK:
					push_warning("wall texture %s_%s is VRAM-compressed and will not decompress" % [n, suf])
					img = null
			if img == null:
				push_warning("wall texture missing: %s_%s (run tools/fetch-assets.sh)" % [n, suf])
				complete = false
				img = Image.create(1024, 1024, false, Image.FORMAT_RGBA8)
				img.fill(Color(0.5, 0.5, 1.0) if suf == "nor" else (Color(1.0, 0.8, 0.0) if suf == "arm" else Color(0.5, 0.5, 0.5)))
			img.clear_mipmaps()
			img.convert(Image.FORMAT_RGBA8)
			if img.get_width() != 1024 or img.get_height() != 1024:
				img.resize(1024, 1024, Image.INTERPOLATE_BILINEAR)
			if img.get_format() != Image.FORMAT_RGBA8:
				push_warning("wall texture %s_%s: unusable format %d" % [n, suf, img.get_format()])
				complete = false
				img = Image.create(1024, 1024, false, Image.FORMAT_RGBA8)
				img.fill(Color(0.5, 0.5, 0.5))
			if suf == "diff":
				var one := img.duplicate() as Image
				one.resize(1, 1, Image.INTERPOLATE_BILINEAR)
				var c := one.get_pixel(0, 0).srgb_to_linear()
				out["avg"].append(Vector3(c.r, c.g, c.b))
			img.generate_mipmaps()
			imgs.append(img)
		var arr := Texture2DArray.new()
		if arr.create_from_images(imgs) != OK or arr.get_layers() != WALL_TEX.size():
			push_error("wall texture array %s could not be built" % suf)
			complete = false
		out[suf] = arr
	while out["avg"].size() < 16:
		out["avg"].append(Vector3.ONE * 0.5)
	if not complete:
		return out
	for suf in ["diff", "nor", "arm"]:
		ResourceSaver.save(out[suf], tag + "_" + suf + ".res")
	var fw := FileAccess.open(tag + "_avg.var", FileAccess.WRITE)
	fw.store_var(out["avg"])
	return out


# The shared wall material and the table of families: {mat, id: {name -> row index}, info: {name -> row}}.
static func build_material() -> Dictionary:
	var T := tex_arrays()
	var m := ShaderMaterial.new()
	m.shader = load("res://walls.gdshader")
	m.set_shader_parameter("tex_diff", T["diff"])
	m.set_shader_parameter("tex_nor", T["nor"])
	m.set_shader_parameter("tex_arm", T["arm"])
	m.set_shader_parameter("tex_avg", T["avg"])
	m.set_shader_parameter("tex_shutter", load("res://tex/painted_metal_shutter_diff.jpg"))
	var cols := {"a": [], "b": [], "c": [], "d": [], "e": [], "f": [], "g": []}
	var ids := {}
	var info := {}
	for name in FAMS:
		var r := row(name)
		ids[name] = cols["a"].size()
		var g := lin(r["glass"]); var fr := lin(r["frame"]); var ac := lin(r["acc"])
		cols["a"].append(Vector4(r["bay"], r["ww"], r["wh"], r["wc"]))
		cols["b"].append(Vector4(r["fh"], r["px"], r["py"], r["rev"]))
		cols["c"].append(Vector4(r["k"], r["shape"], r["lint"], r["shut"]))
		cols["d"].append(Vector4(g.r, g.g, g.b, r.get("mull", 1.5)))
		cols["e"].append(Vector4(fr.r, fr.g, fr.b, r["rust"]))
		cols["f"].append(Vector4(r["tex"], r["ts"], r["rc"], r["jit"]))
		cols["g"].append(Vector4(ac.r, ac.g, ac.b, r["pier"]))
		var pal := []
		for h in r["pal"]:
			# the lightest paints and stones held under ~0.68 sRGB luminance: whiter walls blow out in sun
			var sc := Color.html(h)
			var l := sc.get_luminance()
			if l > 0.56:
				sc = Color(sc.r * 0.56 / l, sc.g * 0.56 / l, sc.b * 0.56 / l)
			pal.append(sc.srgb_to_linear())
		info[name] = {"pal": pal, "trim": lin(r["trim"]), "para": r["para"], "corn": r["corn"], "awn": r["awn"],
			"curtain": r["k"] in [K_CURTAIN, K_FINS, K_DIAGRID], "bay": r["bay"], "kind": r["k"], "fh": r["fh"]}
	for k in cols:
		while cols[k].size() < 64:
			cols[k].append(Vector4.ZERO)
		m.set_shader_parameter("fam_" + k, cols[k])
	# the ghost signs' painted words (tools/bake-ghost-words.py)
	if ResourceLoader.exists("res://kit/ghost_words.png"):
		m.set_shader_parameter("ghost_atlas", load("res://kit/ghost_words.png"))
	return {"mat": m, "id": ids, "info": info}
