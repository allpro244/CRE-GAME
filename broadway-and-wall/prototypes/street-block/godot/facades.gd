# The pattern book for the run-time city's walls (step 2, buildings).
#
# FAMS supplies the shared wall shader. Concrete is reserved for structural parts.
extends RefCounted

# kinds, window shapes, lintels: the numbers walls.gdshader switches on
enum { K_BRICK, K_CASTIRON, K_STONE, K_DECO, K_RIBBON, K_CURTAIN, K_SHED, K_GRID, K_BRUTAL, K_POMO, K_FINS, K_CLAP,
	K_STUCCO, K_TUDOR, K_DAYLIGHT, K_MODERNE, K_PRECAST, K_CONTEMP, K_TERRA, K_ROMAN, K_DIAGRID, K_MIDC, K_MILL, K_TIMBER, K_METAL, K_ORIEL }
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
	# The first entry defines the architecture. Its alternate inherits it in row().
	"italianate": {"k": K_STONE, "tex": T_COURSED, "ts": 2.4, "pal": ["73584a"], "trim": "947963", "frame": "392721",
		"acc": "48261e", "bay": 2.72, "ww": 0.48, "wh": 0.63, "rev": 0.34, "shape": W_SEG, "lint": L_HOOD, "rust": 1.0, "para": 0.46},
	"italianate#limestone": {"pal": ["b4a693"], "trim": "c9bda8", "acc": "254637", "frame": "423b32"},
	"federal": {"pal": ["844e40"], "trim": "c6ba9f", "frame": "f5e9cf", "acc": "1d2927", "bay": 2.6,
		"ww": 0.4, "wh": 0.54, "px": 3.0, "py": 4.0, "shut": 1.0, "corn": "corbel", "para": 0.28},
	"federal#ivory": {"pal": ["bbb5a5"], "tex": T_PAINTED, "trim": "a79a81", "frame": "f1ebdd", "acc": "658275"},
	"queenanne": {"k": K_ROMAN, "tex": T_BROWN, "pal": ["754446"], "trim": "ab8565", "frame": "426960", "acc": "478573",
		"bay": 2.75, "shape": W_ARCH, "lint": L_NONE, "ww": 0.57, "wh": 0.64, "rev": 0.29, "px": 2.0, "py": 3.0, "corn": "corbel", "para": 0.38},
	"queenanne#gold": {"pal": ["b48b61"], "trim": "ccb592", "frame": "213446", "acc": "354959"},
	"brick": {"pal": ["905543"], "trim": "bda989", "frame": "35403c", "acc": "373636", "corn": "stone",
		"ww": 0.49, "wh": 0.61, "rev": 0.31, "px": 2.0, "py": 3.0, "rust": 1.0},
	"brick#tan": {"pal": ["b29878"], "trim": "d0bda2", "frame": "614137", "acc": "72373a"},
	"roman": {"k": K_ROMAN, "tex": T_BROWN, "pal": ["753f33"], "trim": "ca996c", "acc": "41342d", "frame": "41342d",
		"bay": 3.55, "ww": 0.67, "wh": 0.69, "wc": 0.49, "shape": W_ARCH, "lint": L_NONE, "px": 3.0, "py": 3.0, "rev": 0.38, "corn": "corbel", "para": 0.52},
	"roman#buff": {"pal": ["ac825c"], "trim": "e6d2ad", "acc": "424a3c", "frame": "424a3c"},
	"beaux": {"k": K_STONE, "tex": T_COURSED, "ts": 2.6, "pal": ["c5b69c"], "trim": "deceb4", "frame": "42675e", "acc": "42675e",
		"bay": 2.78, "ww": 0.53, "wh": 0.74, "lint": L_PED, "rust": 1.0, "px": 2.0, "py": 4.0, "rev": 0.32, "corn": "stone", "para": 0.28},
	"beaux#park": {"pal": ["908982"], "trim": "ded0b8", "frame": "303336", "acc": "303336"},
	"gothic": {"k": K_STONE, "tex": T_COURSED, "ts": 2.2, "pal": ["827e76"], "trim": "b4ad9c", "acc": "303639", "frame": "303639",
		"bay": 2.35, "ww": 0.58, "wh": 0.78, "wc": 0.48, "shape": W_POINT, "lint": L_NONE, "px": 2.0, "py": 4.0, "rev": 0.36, "corn": "coping", "para": 0.62},
	"gothic#red": {"tex": T_BROWN, "ts": 1.0, "pal": ["72574a"], "trim": "b2a596", "acc": "393a39", "frame": "393a39"},
	"artdeco": {"k": K_DECO, "tex": T_COURSED, "ts": 2.2, "pal": ["d6cab4"], "trim": "e4d8bd", "frame": "2d3030", "acc": "52595b",
		"bay": 2.64, "ww": 0.64, "wh": 0.62, "shape": W_RECT, "lint": L_NONE, "px": 2.0, "py": 3.0, "corn": "deco", "para": 0.66},
	"artdeco#midnight": {"pal": ["45494b"], "trim": "a69c8b", "frame": "282d33", "acc": "505c63"},
	"terraces": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.3, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.65, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["d1cdc3"], "trim": "b6b4aa", "glass": "6e8996", "frame": "534639", "acc": "b6b4aa"},
	"terraces#zinc": {"pal": ["444d53"], "trim": "929fa5", "glass": "456170", "frame": "26353e", "acc": "929fa5"},
	"recessed": {"k": K_GRID, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.65, "ww": 0.72, "wh": 0.73, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.825, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["cfcac1"], "trim": "cccbc5", "glass": "455869", "frame": "677379", "acc": "cccbc5"},
	"recessed#basalt": {"pal": ["585959"], "trim": "717674", "glass": "364550", "frame": "353d43", "acc": "717674"},
	"parkstone": {"k": K_CONTEMP, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.15, "ww": 0.63, "wh": 0.7, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.575, "rev": 0.48, "px": 2.0, "py": 1.0, "pal": ["cbbfac"], "trim": "ddd4bf", "glass": "475866", "frame": "54463a", "acc": "ddd4bf"},
	"parkstone#pearl": {"pal": ["969999"], "trim": "c1c3c1", "glass": "394858", "frame": "30393f", "acc": "c1c3c1"},
	"fluted": {"k": K_FINS, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.35, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.675, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["cabfa9"], "trim": "d6cbb6", "glass": "596875", "frame": "51463e", "acc": "d6cbb6"},
	"fluted#steel": {"pal": ["5b6c7b"], "trim": "a9bac7", "glass": "48606f", "frame": "3f5a6c", "acc": "a9bac7"},
	"sculpted": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.6, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.8, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["98a8b1"], "trim": "a1aeb8", "glass": "577589", "frame": "495866", "acc": "a1aeb8"},
	"sculpted#porcelain": {"pal": ["dad7ce"], "trim": "d5d5cd", "glass": "829fad", "frame": "647783", "acc": "d5d5cd"},
	"harbor": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.2, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.6, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["59859d"], "trim": "a5b9c3", "glass": "739fb9", "frame": "587686", "acc": "a5b9c3"},
	"harbor#smoke": {"pal": ["a79d8d"], "trim": "c9b89b", "glass": "7d7b77", "frame": "8b7a64", "acc": "c9b89b"},
	"veil": {"k": K_FINS, "tex": T_CONCRETE, "ts": 4.0, "bay": 2.25, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.125, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["93634d"], "trim": "987e6b", "glass": "4b636f", "frame": "403932", "acc": "987e6b"},
	"veil#aluminum": {"pal": ["989fa2"], "trim": "b1b7ba", "glass": "384b55", "frame": "313b43", "acc": "b1b7ba"},
	"facet": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.8, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.9, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["759aaa"], "trim": "b5c6cb", "glass": "82adc5", "frame": "6a8392", "acc": "b5c6cb"},
	"facet#pewter": {"pal": ["7b8c97"], "trim": "a3b0b5", "glass": "5a7386", "frame": "55646e", "acc": "a3b0b5"},
	"vault": {"k": K_CONTEMP, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.45, "ww": 0.66, "wh": 0.78, "shape": W_ARCH, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"pier": 0.0, "mull": 1.52, "rev": 0.55, "px": 2.0, "py": 1.0, "pal": ["484442"], "trim": "736b60", "glass": "425567", "frame": "463930", "acc": "736b60"},
	"vault#ash": {"pal": ["958f84"], "trim": "b0ab9f", "glass": "4b6070", "frame": "47494a", "acc": "b0ab9f"},
	"petal": {"k": K_CONTEMP, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.15, "ww": 0.64, "wh": 0.72, "shape": W_RECT, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"pier": 0.0, "mull": 1.52, "rev": 0.55, "px": 2.0, "py": 1.0, "pal": ["d0ccc3"], "trim": "d9d7cf", "glass": "537083", "frame": "41494b", "acc": "d9d7cf"},
	"petal#jade": {"pal": ["777d80"], "trim": "b1b4b4", "glass": "3c525b", "frame": "393f44", "acc": "b1b4b4"},
	"exchange": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.04, "ww": 1, "wh": 0.8, "shape": W_RECT, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"pier": 0.31, "mull": 1.52, "rev": 0.55, "px": 2.0, "py": 1.0, "pal": ["705f50"], "trim": "ad9369", "glass": "705f50", "frame": "382f28", "acc": "ad9369"},
	"exchange#carbon": {"pal": ["474442"], "trim": "988d7d", "glass": "474442", "frame": "312f2f", "acc": "988d7d"},
	"prism": {"k": K_DIAGRID, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.04, "ww": 1, "wh": 0.8, "shape": W_RECT, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"pier": 0.0, "mull": 1.52, "rev": 0.55, "px": 2.0, "py": 1.0, "pal": ["62849a"], "trim": "c4cace", "glass": "62849a", "frame": "414e57", "acc": "c4cace"},
	"prism#ink": {"pal": ["5d7688"], "trim": "c2cbd1", "glass": "47637a", "frame": "46575f", "acc": "c2cbd1"},
	# Post-war, 3.6 m structural grid.
	"parksouth": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 3.6, "bay": 3.6, "ww": 1.0, "wh": 0.83, "wc": 0.5, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"mull": 1.2, "rev": 0.32, "px": 1.0, "py": 1.0, "pal": ["70665c"], "trim": "bfb2a0", "glass": "4a535b", "frame": "64594d", "acc": "9e9080"},
	"parksouth#slate": {"pal": ["6d7f89"], "trim": "a7b5bb", "glass": "507387", "frame": "33454f", "acc": "b1c0c3"},
	"sutton": {"k": K_BRICK, "tex": T_CLEANBRICK, "ts": 1.2, "bay": 3.6, "ww": 0.74, "wh": 0.79, "wc": 0.52, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.22, "px": 3.0, "py": 1.0, "pal": ["c8c3b8"], "trim": "b2ab9e", "glass": "546775", "frame": "454b50", "acc": "394349"},
	"sutton#slate": {"pal": ["7f878b"], "trim": "bdbab2", "glass": "4a606e", "frame": "464c52", "acc": "3f4b52"},
	"avenue": {"k": K_RIBBON, "tex": T_METAL, "ts": 3.6, "bay": 3.6, "ww": 0.96, "wh": 0.59, "wc": 0.52, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.11, "px": 3.0, "py": 1.0, "pal": ["9da6a7"], "trim": "b8bdbd", "glass": "536976", "frame": "929b9c", "acc": "8e999d"},
	"avenue#blue": {"pal": ["536977"], "trim": "a4afb3", "glass": "3f5564", "frame": "728187", "acc": "465e70"},
	"madison": {"k": K_MIDC, "tex": T_METAL, "ts": 3.6, "bay": 3.6, "ww": 0.88, "wh": 0.76, "wc": 0.52, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.17, "px": 2.0, "py": 1.0, "pal": ["34383c"], "trim": "606569", "glass": "424e56", "frame": "282d32", "acc": "393f43"},
	"madison#bronze": {"pal": ["453f39"], "trim": "726960", "glass": "384853", "frame": "3c3734", "acc": "49433e"},
	"waffle": {"k": K_PRECAST, "tex": T_CONCRETE, "ts": 3.6, "bay": 3.6, "ww": 0.68, "wh": 0.64, "wc": 0.52, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.39, "px": 2.0, "py": 1.0, "pal": ["c1b6a3"], "trim": "d0c6b5", "glass": "415361", "frame": "5a534b", "acc": "978f82"},
	"waffle#ash": {"pal": ["898780"], "trim": "a8a49a", "glass": "374856", "frame": "3a4248", "acc": "75736f"},
	"breuer": {"k": K_BRUTAL, "tex": T_BOARD, "ts": 3.6, "bay": 3.6, "ww": 0.74, "wh": 0.46, "wc": 0.52, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.44, "px": 3.0, "py": 1.0, "pal": ["99958b"], "trim": "b0a99b", "glass": "39444d", "frame": "424644", "acc": "696762"},
	"breuer#graphite": {"pal": ["535960"], "trim": "86898a", "glass": "354658", "frame": "33393c", "acc": "4a5052"},
	# Industrial, 4.5 m structural grid. Opening sizes match the steel sash meshes.
	"ind1": {"k": K_MILL, "tex": T_BROWN, "ts": 1.15, "bay": 4.5, "ww": 0.6, "wh": 0.60563, "wc": 0.5, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.26, "px": 6.0, "py": 4.0, "pal": ["854b3a"], "trim": "ac967a", "glass": "46575c", "frame": "393839", "acc": "604034"},
	"ind1#umber": {"pal": ["705645"], "trim": "a89783", "glass": "49575a", "frame": "3e4241", "acc": "533b33"},
	"ind2": {"k": K_DAYLIGHT, "tex": T_CONCRETE, "ts": 4.5, "bay": 4.5, "ww": 0.88, "wh": 0.73239, "wc": 0.50141, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.21, "px": 8.0, "py": 4.0, "pal": ["999994"], "trim": "b7b3a6", "glass": "52676d", "frame": "41484a", "acc": "787b77"},
	"ind2#sand": {"pal": ["b19e81"], "trim": "c6bba6", "glass": "585e5d", "frame": "4d4a40", "acc": "91836e"},
	"ind3": {"k": K_SHED, "tex": T_METAL, "ts": 3.5, "bay": 4.5, "ww": 0.77333, "wh": 0.65915, "wc": 0.50704, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.16, "px": 6.0, "py": 4.0, "pal": ["50575b"], "trim": "806d5c", "glass": "485966", "frame": "34383a", "acc": "654f43"},
	"ind3#zinc": {"pal": ["879297"], "trim": "a1a8a9", "glass": "536975", "frame": "454f54", "acc": "606a6e"},
	"ind4": {"k": K_METAL, "tex": T_METAL, "ts": 3.5, "bay": 4.5, "ww": 0.87556, "wh": 0.29014, "wc": 0.69155, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.13, "px": 5.0, "py": 2.0, "pal": ["a9adae"], "trim": "575f68", "glass": "435968", "frame": "495257", "acc": "606e76"},
	"ind4#blue": {"pal": ["455e71"], "trim": "a5abab", "glass": "394d5c", "frame": "35424b", "acc": "344957"},
	"bayard": {"k": K_TERRA, "tex": T_PLASTER, "ts": 2.25, "bay": 4.44, "ww": 0.84, "wh": 0.65, "wc": 0.51, "shape": W_PAIR,
		"lint": L_NONE, "corn": "coping", "para": 0.64, "px": 1.0, "py": 2.0, "rev": 0.41, "pal": ["c9bdaa"], "trim": "e0d5bf", "frame": "3e3936", "glass": "465563", "acc": "968575"},
	"bayard#celadon": {"pal": ["9e958b"], "trim": "c8bfb3", "frame": "393735", "glass": "414c55", "acc": "776f67"},
	"haughwout": {"k": K_CASTIRON, "tex": T_PLASTER, "ts": 2.0, "bay": 2.85, "ww": 0.68, "wh": 0.68, "wc": 0.475, "shape": W_ARCH,
		"lint": L_NONE, "corn": "coping", "para": 0.53, "px": 2.0, "py": 3.0, "rev": 0.35, "pal": ["bdb19b"], "trim": "d9ceb9", "frame": "403b33", "glass": "384955", "acc": "706855"},
	"haughwout#iron": {"pal": ["414346"], "trim": "78797a", "frame": "24272a", "glass": "435660", "acc": "2e3034"},
	"lincoln": {"k": K_GRID, "tex": T_CONCRETE, "ts": 4.2, "bay": 4.2, "ww": 0.82, "wh": 0.8, "wc": 0.52, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.34, "px": 3.0, "py": 1.0, "pal": ["bcb39e"], "trim": "d4c9b4", "glass": "465661", "frame": "49443d", "acc": "827665"},
	"lincoln#pewter": {"pal": ["a3a8a8"], "trim": "c0c7c8", "glass": "3f5a70", "frame": "3a474f", "acc": "707e85"},
	"rivercourt": {"k": K_BRICK, "tex": T_CLEANBRICK, "ts": 1.2, "bay": 4.0, "ww": 0.67, "wh": 0.76, "wc": 0.50, "lint": L_NONE, "corn": "cap", "para": 0.72,
		"rev": 0.24, "px": 3.0, "py": 1.0, "pal": ["825547"], "trim": "b4a594", "glass": "445562", "frame": "393f41", "acc": "484644"},
	"rivercourt#buff": {"pal": ["ad976e"], "trim": "c9bca3", "glass": "4b6269", "frame": "454338", "acc": "58574d"},
	"screen": {"k": K_CURTAIN, "tex": T_METAL, "ts": 3.6, "bay": 3.05, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 0.95,
		"mull": 1.525, "rev": 0.38, "px": 2.0, "py": 1.0, "pal": ["87a3a7"], "trim": "c5c6bf", "glass": "71939b", "frame": "51646a", "acc": "a2b1af"},
	"screen#graphite": {"pal": ["52616b"], "trim": "92989b", "glass": "455b6a", "frame": "343e49", "acc": "7c898f"},
	"outrigger": {"k": K_CURTAIN, "tex": T_METAL, "ts": 4.0, "bay": 3.4, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.1,
		"mull": 1.7, "rev": 0.46, "px": 2.0, "py": 1.0, "pal": ["557491"], "trim": "bcc1c4", "glass": "4c6d8c", "frame": "344b62", "acc": "9dabb5"},
	"outrigger#titanium": {"pal": ["6f7f8b"], "trim": "b3bec6", "glass": "4a6070", "frame": "44545f", "acc": "a6b6c0"},
	"brooklyntower": {"k": K_CONTEMP, "tex": T_CONCRETE, "ts": 3.4, "bay": 2.8, "ww": 0.60, "wh": 0.81, "wc": 0.5, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.47, "px": 2.0, "py": 1.0, "pal": ["393839"], "trim": "706458", "glass": "46545c", "frame": "39332d", "acc": "716457"},
	"brooklyntower#pearl": {"pal": ["b3ada2"], "trim": "d1cec6", "glass": "637782", "frame": "424e53", "acc": "818b91"},
	"kent": {"k": K_CONTEMP, "tex": T_CLEANBRICK, "ts": 1.15, "bay": 3.9, "ww": 0.77, "wh": 0.74, "wc": 0.5, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.34, "px": 3.0, "py": 2.0, "pal": ["875743"], "trim": "665044", "glass": "4d606a", "frame": "30393a", "acc": "5b4a40"},
	"kent#smoke": {"tex": T_DARK, "pal": ["575657"], "trim": "737978", "glass": "596771", "frame": "373e43", "acc": "727673"},
	# a job site's slab and the unknown
	"concrete": {"k": K_PRECAST, "tex": T_CONCRETE, "ts": 4.0, "rc": 0.0, "pal": ["c8c8c8"], "lint": L_NONE, "corn": "coping", "para": 0.0, "awn": 0.0},
	"strip": {"k": K_STUCCO, "tex": T_STUCCO, "ts": 2.0, "bay": 5.6, "ww": 0.79, "wh": 0.62, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["d4bc9d"], "trim": "326666", "glass": "455e68", "frame": "343c41"},
	"strip#warm": {"pal": ["b28770"], "trim": "634032", "glass": "596467"},
	"garden": {"k": K_BRICK, "tex": T_CLEANBRICK, "ts": 2.0, "bay": 3.3, "ww": 0.59, "wh": 0.5, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["995a41"], "trim": "e4d5bd", "glass": "455e68", "frame": "343c41"},
	"garden#warm": {"pal": ["c2ae87"], "trim": "485648", "glass": "596467"},
	"flex": {"k": K_DAYLIGHT, "tex": T_METAL, "ts": 2.0, "bay": 5.2, "ww": 0.65, "wh": 0.62, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["a3a8a4"], "trim": "246778", "glass": "455e68", "frame": "343c41"},
	"flex#warm": {"pal": ["917561"], "trim": "cc943a", "glass": "596467"},
	"distribution": {"k": K_METAL, "tex": T_CONCRETE, "ts": 2.0, "bay": 9.2, "ww": 0.6, "wh": 0.19, "wc": 0.77, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["c1c2ba"], "trim": "334e68", "glass": "455e68", "frame": "343c41"},
	"distribution#warm": {"pal": ["858a8a"], "trim": "b87439", "glass": "596467"},
	"podium": {"k": K_CONTEMP, "tex": T_CLEANBRICK, "ts": 2.0, "bay": 3.15, "ww": 0.61, "wh": 0.72, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["825247"], "trim": "d5c6ac", "glass": "455e68", "frame": "343c41"},
	"podium#warm": {"pal": ["b09772"], "trim": "474f4e", "glass": "596467"},
	"motel": {"k": K_STUCCO, "tex": T_STUCCO, "ts": 2.0, "bay": 3.9, "ww": 0.55, "wh": 0.53, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["dfcaaa"], "trim": "367775", "glass": "455e68", "frame": "343c41"},
	"motel#warm": {"pal": ["b59583"], "trim": "803127", "glass": "596467"},
	"postmodern": {"k": K_POMO, "tex": T_ASHLAR, "ts": 2.0, "bay": 3.7, "ww": 0.64, "wh": 0.66, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["b6897d"], "trim": "e9d9bc", "glass": "455e68", "frame": "343c41"},
	"postmodern#warm": {"pal": ["aba79a"], "trim": "584d46", "glass": "596467"},
	"clinic": {"k": K_RIBBON, "tex": T_PLASTER, "ts": 2.0, "bay": 3.4, "ww": 0.94, "wh": 0.46, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["d6d2c3"], "trim": "337577", "glass": "455e68", "frame": "343c41"},
	"clinic#warm": {"pal": ["9dabae"], "trim": "3e5268", "glass": "596467"},
	"streamline": {"k": K_MODERNE, "tex": T_STUCCO, "ts": 2.0, "bay": 3.0, "ww": 0.81, "wh": 0.48, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["e3d8bc"], "trim": "438488", "glass": "455e68", "frame": "343c41"},
	"streamline#warm": {"pal": ["d1ae9c"], "trim": "804433", "glass": "596467"},
	"deck": {"k": K_BRUTAL, "tex": T_CONCRETE, "ts": 2.0, "bay": 6.0, "ww": 0.9, "wh": 0.56, "wc": 0.52, "px": 2.0, "py": 1.0, "lint": L_NONE, "corn": "cap", "para": 0.65, "awn": 0.0, "pal": ["999b97"], "trim": "42494b", "glass": "455e68", "frame": "343c41"},
	"civic": {"k": K_GRID, "tex": T_CONCRETE, "ts": 2.6, "bay": 2.85, "ww": 0.74, "wh": 0.73, "wc": 0.50, "lint": L_NONE, "corn": "cap", "para": 0.72,
		"rev": 0.35, "px": 2.0, "py": 1.0, "pal": ["b8b09e"], "trim": "b5ab98", "glass": "4d5457", "frame": "544738", "acc": "70685b"},
	"civic#ash": {"pal": ["969795"], "trim": "b1b0a9", "glass": "405765", "frame": "353739", "acc": "545654"},
	"oriel": {"k": K_ORIEL, "tex": T_BROWN, "ts": 1.0, "bay": 4.65, "ww": 0.78, "wh": 0.70, "wc": 0.50, "lint": L_NONE, "corn": "coping", "para": 0.8,
		"rev": 0.13, "px": 4.0, "py": 2.0, "pal": ["854f3f"], "trim": "57524a", "glass": "425862", "frame": "423e36", "acc": "95816b"},
	"oriel#buff": {"tex": T_CLEANBRICK, "pal": ["b19878"], "trim": "49534e", "glass": "42575c", "frame": "343f3d", "acc": "a3927c"},
}

# Fit v1: outer and preferred floor limits, dates and programs.
const PRODUCTS := {"strip":"strip","community":"strip","neighborhood":"strip","flex":"flex","shallowbay":"flex","bulk":"distribution"}
const SPECIALISTS := ["motel","postmodern","clinic","deck","civic","oriel"]
const FIT := {
	"italianate": [2, 3, 5, 6, 1850, 1895, ["multifamily", "residential"]],
	"federal": [2, 2, 4, 5, 1790, 1860, ["multifamily", "residential"]],
	"queenanne": [2, 3, 5, 7, 1875, 1910, ["multifamily", "residential", "retail"]],
	"brick": [3, 5, 8, 12, 1880, 1940, ["multifamily", "residential", "mixed"]],
	"roman": [2, 4, 8, 12, 1870, 1915, ["office", "mixed", "retail", "multifamily", "residential"]],
	"beaux": [4, 7, 12, 20, 1890, 1930, ["hotel", "multifamily", "residential", "office"]],
	"gothic": [6, 15, 28, 40, 1900, 1935, ["office", "hotel"]],
	"artdeco": [5, 15, 35, 55, 1925, 1945, ["office", "hotel", "multifamily", "residential"]],
	"terraces": [4, 8, 18, 30, 2000, 9999, ["multifamily", "residential", "hotel"]],
	"recessed": [3, 5, 11, 18, 1990, 9999, ["mixed", "office", "multifamily", "residential"]],
	"parkstone": [6, 12, 24, 38, 1985, 9999, ["multifamily", "residential", "hotel", "office"]],
	"fluted": [8, 18, 35, 55, 1980, 9999, ["office", "hotel"]],
	"sculpted": [5, 9, 18, 30, 2005, 9999, ["multifamily", "residential", "hotel"]],
	"harbor": [6, 15, 32, 55, 1980, 9999, ["office", "hotel", "multifamily", "residential"]],
	"veil": [2, 3, 8, 12, 1995, 9999, ["retail", "office", "medical"]],
	"facet": [8, 18, 30, 48, 1990, 9999, ["office", "hotel"]],
	"vault": [3, 6, 12, 20, 2005, 9999, ["multifamily", "residential", "mixed", "hotel"]],
	"petal": [4, 6, 12, 20, 2000, 9999, ["multifamily", "residential", "hotel"]],
	"exchange": [6, 15, 35, 55, 1955, 1995, ["office"]],
	"prism": [16, 24, 48, 70, 2000, 9999, ["office", "mixed"]],
	"parksouth": [6, 10, 22, 35, 1955, 1980, ["multifamily", "residential", "hotel"]],
	"sutton": [4, 6, 14, 24, 1945, 1985, ["multifamily", "residential"]],
	"avenue": [3, 7, 18, 32, 1950, 1985, ["office", "medical"]],
	"madison": [5, 12, 30, 50, 1950, 1985, ["office"]],
	"waffle": [3, 5, 12, 22, 1960, 1985, ["office", "multifamily", "residential", "medical"]],
	"breuer": [3, 6, 14, 26, 1960, 1985, ["office", "institutional", "multifamily", "residential"]],
	"ind1": [1, 3, 7, 10, 1870, 1940, ["industrial", "conversion"]],
	"ind2": [1, 3, 8, 12, 1905, 1960, ["industrial", "conversion"]],
	"ind3": [1, 1, 3, 5, 1900, 1970, ["industrial"]],
	"ind4": [1, 1, 2, 3, 1960, 9999, ["industrial", "logistics"]],
	"bayard": [4, 7, 13, 18, 1890, 1925, ["office", "mixed", "multifamily", "residential"]],
	"haughwout": [3, 4, 6, 8, 1850, 1900, ["retail", "office", "conversion"]],
	"lincoln": [5, 10, 20, 32, 1955, 1980, ["office", "institutional", "multifamily", "residential"]],
	"rivercourt": [5, 8, 16, 25, 1945, 1980, ["multifamily", "residential"]],
	"screen": [5, 9, 20, 35, 1995, 9999, ["office", "medical"]],
	"outrigger": [18, 30, 55, 70, 1990, 9999, ["office", "mixed"]],
	"brooklyntower": [15, 25, 50, 70, 2010, 9999, ["multifamily", "residential", "mixed"]],
	"kent": [3, 5, 10, 16, 1995, 9999, ["multifamily", "residential", "mixed", "office"]],
	"strip": [1, 1, 2, 3, 1945, 9999, ["retail"]],
	"garden": [2, 2, 3, 4, 1935, 9999, ["multifamily", "residential"]],
	"flex": [1, 1, 2, 4, 1960, 9999, ["industrial"]],
	"distribution": [1, 1, 2, 3, 1970, 9999, ["industrial"]],
	"podium": [4, 5, 7, 10, 1980, 9999, ["mixed", "multifamily", "residential"]],
	"motel": [1, 2, 3, 4, 1945, 9999, ["hotel"]],
	"postmodern": [3, 6, 20, 40, 1975, 2000, ["office", "hotel"]],
	"clinic": [1, 2, 6, 10, 1960, 9999, ["medical", "office"]],
	"streamline": [2, 4, 9, 15, 1930, 1960, ["hotel", "mixed", "retail"]],
	"civic": [4, 6, 16, 28, 1959, 1986, ["office"]],
	"oriel": [3, 4, 10, 18, 1885, 1935, ["office"]],
	"deck": [2, 3, 6, 10, 1940, 9999, ["parking"]]
}

# Styles whose place whole designs have taken (mason.gd pick): off the Build desk, and on the lots a design does not fit
# the wall beside them is drawn, in the town and for a building saved with one. They keep their rows for a build without
# the designs' library. A shop on an odd lot keeps its own front: no other wall has one that low.
const RETIRED := {
	"strip": "strip", "streamline": "bayard", "motel": "sutton", "flex": "ind1", "distribution": "ind1", "ind2": "ind1",
	"ind3": "ind1", "ind4": "ind1", "garden": "sutton", "podium": "kent", "waffle": "civic", "breuer": "civic",
	"artdeco": "beaux", "gothic": "oriel", "madison": "fluted", "avenue": "fluted", "exchange": "fluted", "postmodern": "civic",
	"parkstone": "sutton", "petal": "sutton", "recessed": "kent", "terraces": "kent", "screen": "veil", "clinic": "veil", "vault": "kent"
}

# Default for generated buildings and retired facade keys.
const DEFAULT_FAMILY := "brick"


static func lin(hex: String) -> Color:
	return Color.html(hex).srgb_to_linear()


static func row(name: String) -> Dictionary:
	var r: Dictionary = BASE.duplicate()
	r.merge(FAMS.get(name.get_slice("#", 0), FAMS[DEFAULT_FAMILY]), true)
	if "#" in name:
		r.merge(FAMS.get(name, {}), true)
	return r


# The shader divides the photographed wall by its mean reflectance.
# A 1x1 bilinear resize samples the centre, which can land on a mortar
# line or shadow. Integrate in linear light on the normalized 1024² layer.
static func mean_albedo(img: Image) -> Vector3:
	var sum := Vector3.ZERO
	for y in range(8,1024,16):
		for x in range(8,1024,16):
			var c := img.get_pixel(x,y).srgb_to_linear()
			sum += Vector3(c.r,c.g,c.b)
	return sum / 4096.0


# The wall arrays kept in user:// (tex_arrays): [the files' shared name, every source file is there]. The key covers
# every source file's size and date, so a changed or newly fetched texture rebuilds them
static func tex_kept() -> Array:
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
	return ["user://wall_tex_v4_%d" % hash(sig), complete]


# The texture arrays (albedo, normal, ARM) and each layer's mean colour, from the imported textures.
static func tex_arrays() -> Dictionary:
	# built once from the imported textures (about 1.5 s), then kept in user:// for the next start; a missing
	# texture builds a grey stand-in and the result is not cached
	var kept := tex_kept()
	var tag: String = kept[0]
	var complete: bool = kept[1]
	# The headless dummy renderer cannot read back texture layers for ResourceSaver.
	# Never let a test run replace the real renderer cache with empty arrays.
	var cacheable := DisplayServer.get_name() != "headless"
	if cacheable and FileAccess.file_exists(tag + "_avg.var"):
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
				out["avg"].append(mean_albedo(img))
			img.generate_mipmaps()
			imgs.append(img)
		var arr := Texture2DArray.new()
		if arr.create_from_images(imgs) != OK or arr.get_layers() != WALL_TEX.size():
			push_error("wall texture array %s could not be built" % suf)
			complete = false
		out[suf] = arr
	while out["avg"].size() < 16:
		out["avg"].append(Vector3.ONE * 0.5)
	if not complete or not cacheable:
		return out
	for suf in ["diff", "nor", "arm"]:
		ResourceSaver.save(out[suf], tag + "_" + suf + ".res")
	var fw := FileAccess.open(tag + "_avg.var", FileAccess.WRITE)
	fw.store_var(out["avg"])
	return out


# One spec per coating. Linear transmittance colour, specular, roughness,
# relative transmission and backing gain. Art direction, not product data.
const GLAZING := {
	"low_iron": [Vector3(0.98,1.00,0.97), Vector4(0.68,0.055,1.13,0.60)],
	"silver": [Vector3(0.96,0.99,1.00), Vector4(1.00,0.046,0.54,0.98)],
	"blue": [Vector3(0.57,0.81,1.00), Vector4(0.97,0.060,0.75,0.81)],
	"bronze": [Vector3(1.00,0.69,0.47), Vector4(0.86,0.085,0.67,0.88)],
	"smoke": [Vector3(0.77,0.85,0.89), Vector4(0.84,0.080,0.60,0.66)],
	"green": [Vector3(0.62,0.97,0.84), Vector4(0.85,0.072,0.86,0.74)],
	"champagne": [Vector3(1.00,0.86,0.65), Vector4(0.98,0.061,0.61,1.04)],
	"graphite": [Vector3(0.92,0.90,0.87), Vector4(0.80,0.085,0.50,0.62)],
	"emerald": [Vector3(0.38,0.86,0.70), Vector4(0.79,0.069,0.61,0.59)],
	"pewter": [Vector3(1.00,0.95,0.87), Vector4(0.80,0.094,0.80,0.72)],
	"black": [Vector3(0.72,0.74,0.76), Vector4(0.86,0.060,0.42,0.44)],
	"seafoam": [Vector3(0.76,1.00,0.95), Vector4(0.97,0.060,0.78,0.96)],
}
# Related finishes within each architectural design. The centre choice
# is most frequent. No changes to the facade, frame or player selection.
const GLASS_BY_DESIGN := {
	"terraces":["seafoam","low_iron","pewter"], "terraces#zinc":["seafoam","green","low_iron"],
	"fluted":["champagne","bronze","pewter"], "fluted#steel":["blue","silver","seafoam"],
	"sculpted":["seafoam","green","emerald"], "sculpted#porcelain":["silver","low_iron","seafoam"],
	"harbor":["seafoam","blue","silver"], "harbor#smoke":["bronze","graphite","pewter"],
	"veil":["pewter","bronze","champagne"], "veil#aluminum":["low_iron","silver","blue"],
	"facet":["blue","silver","seafoam"], "facet#pewter":["silver","pewter","smoke"],
	"exchange":["champagne","bronze","pewter"], "exchange#carbon":["black","graphite","smoke"],
	"prism":["seafoam","silver","blue"], "prism#ink":["emerald","blue","smoke"],
	"parksouth":["pewter","bronze","champagne"], "parksouth#slate":["silver","green","emerald"],
	"screen":["seafoam","low_iron","silver"], "screen#graphite":["black","graphite","smoke"],
	"outrigger":["blue","silver","seafoam"], "outrigger#titanium":["pewter","champagne","graphite"],
	"avenue":["green","silver","pewter"], "avenue#blue":["seafoam","blue","smoke"],
	"madison":["black","smoke","graphite"], "madison#bronze":["graphite","bronze","pewter"],
	"clinic":["low_iron","silver","seafoam"], "clinic#warm":["low_iron","pewter","champagne"],
}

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
	var cols := {"a": [], "b": [], "c": [], "d": [], "e": [], "f": [], "g": [], "glazing": []}
	var finishes := GLAZING.keys()
	assert(finishes.size()==12)
	var filters := PackedVector3Array()
	var optics := PackedVector4Array()
	for finish in finishes:
		filters.append(GLAZING[finish][0])
		optics.append(GLAZING[finish][1])
	m.set_shader_parameter("glass_filters", filters)
	m.set_shader_parameter("glass_optics", optics)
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
		var picks := Vector4.ZERO
		if GLASS_BY_DESIGN.has(name):
			for i in 3:
				picks[i]=finishes.find(GLASS_BY_DESIGN[name][i])
				assert(picks[i]>=0)
		# Only apartment terraces have a frosted privacy apron.
		picks.w=1.0 if name.begins_with("terraces") else 0.0
		cols["glazing"].append(picks)
		var pal := []
		for h in r["pal"]:
			# the lightest paints and stones held under 0.8 sRGB luminance: whiter walls blow out in sun
			var sc := Color.html(h)
			var l := sc.get_luminance()
			if l > 0.8:
				sc = Color(sc.r * 0.8 / l, sc.g * 0.8 / l, sc.b * 0.8 / l)
			pal.append(sc.srgb_to_linear())
		info[name] = {"glass": g, "pal": pal, "trim": lin(r["trim"]), "para": r["para"], "corn": r["corn"], "awn": r["awn"],
			"curtain": r["k"] in [K_CURTAIN, K_FINS, K_DIAGRID], "bay": r["bay"], "ww": r["ww"], "wh": r["wh"], "kind": r["k"], "fh": r["fh"]}
	m.set_shader_parameter("ornate_base", Vector4i(ids["roman"],ids["beaux"],ids["gothic"],ids["artdeco"]))
	m.set_shader_parameter("ornate_alt", Vector4i(ids["roman#buff"],ids["beaux#park"],ids["gothic#red"],ids["artdeco#midnight"]))
	m.set_shader_parameter("district_range", Vector2i(ids["bayard"], ids["kent#smoke"]))
	m.set_shader_parameter("screen_ids", Vector4i(ids["screen"], ids["screen#graphite"], ids["outrigger"], ids["outrigger#titanium"]))
	m.set_shader_parameter("revival_ids", Vector2i(ids["brick"], ids["brick#tan"]))
	m.set_shader_parameter("frost_optics", Vector4(0.72,0.42,0.15,1.28))
	m.set_shader_parameter("frost_tint", Vector3(0.92,0.97,1.00))
	for k in cols:
		assert(cols[k].size() <= 100) # Match family tables in walls.gdshader.
		while cols[k].size() < 100:
			cols[k].append(Vector4.ZERO)
		m.set_shader_parameter("fam_" + k, cols[k])
	# the ghost signs' painted words (tools/bake-ghost-words.py)
	if ResourceLoader.exists("res://kit/ghost_words.png"):
		m.set_shader_parameter("ghost_atlas", load("res://kit/ghost_words.png"))
	return {"mat": m, "id": ids, "info": info}


# THE STREET FRONT THE PLAYER FITTED to an older wall (src/godot/streetSky.ts): shop canopies, an entrance or dock
# surrounds, with its metal, stone and canvas. All of it goes into the building's own mesh, in metres. The names and
# colours are the page's; an unknown one is the default.
const METALS := {"bronze":"78553c","black":"292c30","brass":"b29457","aluminum":"a6afb2","graphite":"4b5054"}
const STONES := {"limestone":"d5c7ac","sandstone":"bf9770","granite":"656564","travertine":"e5d6c1","brick":"874e3c"}
const CANVAS := {"forest":"2b5547","navy":"253e58","wine":"813b46","cream":"e1cda4","ochre":"bb873d","black":"303337"}
const ROOF_METAL := {"zinc":"828e95","slate":"444e5b","copper":"578c80","bronze":"79614b","charcoal":"35393b"}
const FRAMES := {"black":"2c3034","bronze":"745337","aluminum":"9da4a6","champagne":"c0aa82","white":"dcd8ce"}
const FRAME_CODE := {"black":1,"bronze":2,"aluminum":3,"champagne":4,"white":5}   # walls.gdshader reads these
const SHOPS_FITTED := ["canvas","metal","bronze","steel"]
const ENTRANCES := ["glass","stone","steel","stoop","portico"]

static func metal(style: Dictionary) -> Color:
	var fallback := "bronze" if style.get("frontage","") in ["bronze","stone","portico"] else "graphite"
	return lin(METALS.get(style.get("metalFinish",""),METALS[fallback]))


# a box standing on `at`: `size` along the wall, up, and out from it
static func piece(mb, mat, at: Vector3, right: Vector3, size: Vector3, color: Color) -> void:
	var x := right*size.x*0.5
	var z := right.cross(Vector3.UP)*size.z*0.5
	var h := Vector3.UP*size.y
	var flat := [Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO]
	var corners := [at-x-z,at+x-z,at+x+z,at-x+z]
	for i in 4:
		var a: Vector3 = corners[i]
		var b: Vector3 = corners[(i+1)%4]
		var out := Vector3.UP.cross(b-a).normalized()
		if out.dot((a+b)*0.5-at)<0.0: out=-out
		mb.quad(mat,a,b,b+h,a+h,out,flat,Vector2.ZERO,color)
	mb.quad(mat,corners[0]+h,corners[1]+h,corners[2]+h,corners[3]+h,Vector3.UP,flat,Vector2.ZERO,color)
	mb.quad(mat,corners[0],corners[1],corners[2],corners[3],Vector3.DOWN,flat,Vector2.ZERO,color)


# The entrance: its surround only. The wall shader keeps the door and the glass, so there is never a second door.
static func entry(world, mb, at: Vector3, t: Vector2, clearance: float, height: float, lobby: bool) -> void:
	var style: Dictionary = mb.desk_style
	var kind: String = style.frontage
	var steel = world.pier_metal
	var frame := metal(style)
	var stone := lin(STONES.get(style.get("baseStone",""),STONES.limestone))
	var x := Vector3(t.x,0,-t.y)
	var n := x.cross(Vector3.UP)
	var up := Vector3.UP
	# (a house door takes a narrow one, clear of the windows beside it)
	var w := minf(clearance-0.14,1.95 if not lobby or kind in ["stone","stoop"] else (3.8 if kind=="portico" else 3.25))
	if w<1.05: return
	var head := minf(height-0.36,3.05 if kind in ["stone","stoop"] else 3.38)
	var masonry := kind in ["stone","stoop","portico"]
	var face := stone if masonry else frame
	var mat = world.ceramic if masonry else steel   # (their paints as they are: the concrete darkens what it is given)
	if lobby and kind in ["glass","portico","steel"]:
		world._finish("LobbyPair",at,t,minf(1.0,w/3.15))
	for side in [-1,1]:
		var jamb: Vector3 = at+x*side*(w-0.20)
		piece(mb,mat,jamb+n*0.14,x,Vector3(0.38 if masonry else 0.16,head,0.44),face)
		piece(mb,steel,jamb+n*0.36,x,Vector3(0.09,head,0.06),frame)
		if masonry:
			piece(mb,mat,jamb+n*0.17,x,Vector3(0.46,0.54,0.54),stone*0.76)
			piece(mb,mat,jamb+n*0.17+up*(head-0.22),x,Vector3(0.50,0.22,0.6),stone)
		if kind=="portico":
			piece(mb,mat,jamb+n*1.64,x,Vector3(0.37,head,0.37),stone)
			piece(mb,steel,jamb+n*1.64,x,Vector3(0.52,0.44,0.52),frame)
		if kind=="stoop":
			for z in [0.48,1.5]:
				piece(mb,steel,jamb+n*z,x,Vector3(0.07,1.14,0.07),frame)
			piece(mb,steel,jamb+n+up*1.14,x,Vector3(0.09,0.08,1.18),frame)
	if kind=="stoop":
		for i in 3:
			var reach := 1.67-0.34*i
			piece(mb,mat,at+n*reach*0.5+up*(i*0.14),x,Vector3(w*2-0.24,0.14,reach),stone*(0.8+0.09*i))
	var depth := 1.98 if kind=="portico" else (0.74 if masonry else 1.75)
	var cap := at+up*head+n*(depth*0.5)
	piece(mb,mat,cap,x,Vector3(2*w+0.2,0.18,depth),face)
	piece(mb,steel,cap+up*0.18,x,Vector3(2*w+0.30,0.08,depth+0.1),frame)
	if kind=="glass":
		piece(mb,steel,cap+up*0.27,x,Vector3(2*w-0.06,0.05,depth-0.12),lin("83a7ad"))
		for rail in [-0.84,-0.42,0.0,0.42,0.84]:
			piece(mb,steel,cap+up*0.27+x*w*rail,x,Vector3(0.055,0.07,depth),frame)
	_guard(world,at-x*w,at+x*w,n,depth,head)


# Loading docks: one long canopy, or a steel jamb round each door.
static func dock_finish(mb, mat, p: Vector2, e: Vector2, height: float) -> void:
	var x := Vector3(e.x,0,-e.y).normalized()
	var n := x.cross(Vector3.UP)
	var at := Vector3(p.x,0,-p.y)
	var length := e.length()
	var head := minf(4.5,height-0.36)
	var frame := metal(mb.desk_style)
	var count := maxi(1,floori(length/4.6))
	if count<3: return
	var step := length/count
	if mb.desk_style.frontage=="metal":
		var mid := at+x*length*0.5+Vector3.UP*head
		piece(mb,mat,mid+n*0.93,x,Vector3(length-step,0.21,1.86),frame)
		piece(mb,mat,mid+n*1.85,x,Vector3(length-step,0.34,0.09),frame*0.78)
		return
	for j in range(1,count-1):
		if j%3==0: continue
		var center := at+x*(j+0.5)*step
		for side in [-1,1]:
			piece(mb,mat,center+x*side*1.91+n*0.18,x,Vector3(0.19,head,0.38),frame)
		piece(mb,mat,center+Vector3.UP*head+n*0.18,x,Vector3(4,0.22,0.38),frame)


# A flat canopy over each shop. `yi` is the underside of the sign band.
static func shop_canopies(world, mb, p: Vector2, t: Vector2, n: Vector2, nb: int, b: float, yi: float, front: String, color: Color) -> void:
	var width := b-0.24
	var depth := 1.68 if front=="metal" else (0.8 if front=="bronze" else 1.12)
	var axis := Vector3(t.x,0,-t.y)
	var out := Vector3(n.x,0,-n.y)
	for j in nb:
		var mid := p+t*((j+0.5)*b)
		var at: Vector3 = world.g3(mid.x,mid.y,yi)
		piece(mb,world.pier_metal,at+out*depth*0.5,axis,Vector3(width,0.12,depth),color)
		piece(mb,world.pier_metal,at+out*depth-Vector3.UP*0.1,axis,Vector3(width,0.23,0.08),color*1.16)
		if front=="steel":
			for side in [-1,1]:
				bar(world,mb,p,t,(j+0.5)*b+side*width*0.23,0.085,0.0,yi,0.19,color)
			bar(world,mb,p,t,(j+0.5)*b,width,0.74*yi,0.74*yi+0.095,0.22,color)
		elif front=="bronze":
			bar(world,mb,p,t,(j+0.5)*b,width,0.14,0.46,0.14,color*0.85)
		_guard(world,at-axis*width*0.5,at+axis*width*0.5,out,depth,yi-0.1)


# one bar of the front, as world.gd _relief sets them
static func bar(world, mb, p: Vector2, t: Vector2, x: float, width: float, low: float, high: float, depth: float, color: Color) -> void:
	var at := p+t*x+Vector2(t.y,-t.x)*depth*0.5
	piece(mb,world.pier_metal,Vector3(at.x,low,-at.y),Vector3(t.x,0,-t.y),Vector3(width,high-low,depth),color)


# the camera stays out from under it (world.gd eye_outside)
static func _guard(world, a: Vector3, b: Vector3, out: Vector3, depth: float, y: float) -> void:
	var p := Vector2(a.x,-a.z)
	var q := Vector2(b.x,-b.z)
	var o := Vector2(out.x,-out.z)*depth
	world.eye_boxes.append([PackedVector2Array([p,q,q+o,p+o]),y-0.1,y+0.4])
