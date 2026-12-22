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
	"fluted#steel": {"pal": ["303b46"], "trim": "718698", "glass": "344756", "frame": "233d51", "acc": "718698"},
	"sculpted": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.6, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.8, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["98a8b1"], "trim": "a1aeb8", "glass": "577589", "frame": "495866", "acc": "a1aeb8"},
	"sculpted#porcelain": {"pal": ["dad7ce"], "trim": "d5d5cd", "glass": "829fad", "frame": "647783", "acc": "d5d5cd"},
	"harbor": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.2, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.6, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["59859d"], "trim": "a5b9c3", "glass": "739fb9", "frame": "587686", "acc": "a5b9c3"},
	"harbor#smoke": {"pal": ["666969"], "trim": "b4a389", "glass": "74767a", "frame": "796e5e", "acc": "b4a389"},
	"veil": {"k": K_FINS, "tex": T_CONCRETE, "ts": 4.0, "bay": 2.25, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.125, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["93634d"], "trim": "987e6b", "glass": "4b636f", "frame": "403932", "acc": "987e6b"},
	"veil#aluminum": {"pal": ["989fa2"], "trim": "b1b7ba", "glass": "384b55", "frame": "313b43", "acc": "b1b7ba"},
	"facet": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 4.0, "bay": 3.8, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.15,
		"mull": 1.9, "rev": 0.48, "px": 1.0, "py": 1.0, "pal": ["759aaa"], "trim": "b5c6cb", "glass": "82adc5", "frame": "6a8392", "acc": "b5c6cb"},
	"facet#pewter": {"pal": ["475866"], "trim": "75838a", "glass": "4a6378", "frame": "33414b", "acc": "75838a"},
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
	"prism#ink": {"pal": ["364e60"], "trim": "98a4ad", "glass": "364e60", "frame": "293741", "acc": "98a4ad"},
	# Post-war, 3.6 m structural grid.
	"parksouth": {"k": K_CURTAIN, "tex": T_CONCRETE, "ts": 3.6, "bay": 3.6, "ww": 1.0, "wh": 0.83, "wc": 0.5, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"mull": 1.2, "rev": 0.32, "px": 1.0, "py": 1.0, "pal": ["70665c"], "trim": "bfb2a0", "glass": "4a535b", "frame": "64594d", "acc": "9e9080"},
	"parksouth#slate": {"pal": ["50616b"], "trim": "8d9da4", "glass": "496b7e", "frame": "263741", "acc": "9daeb1"},
	"sutton": {"k": K_BRICK, "tex": T_CLEANBRICK, "ts": 1.2, "bay": 3.6, "ww": 0.74, "wh": 0.79, "wc": 0.52, "lint": L_NONE, "corn": "cap", "para": 0.85,
		"rev": 0.22, "px": 3.0, "py": 1.0, "pal": ["c8c3b8"], "trim": "b2ab9e", "glass": "546775", "frame": "454b50", "acc": "394349"},
	"sutton#slate": {"pal": ["626970"], "trim": "a9a7a1", "glass": "465a67", "frame": "3c4147", "acc": "343f45"},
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
	"lincoln#pewter": {"pal": ["84898a"], "trim": "a7afb0", "glass": "375065", "frame": "313c43", "acc": "606d73"},
	"rivercourt": {"k": K_BRICK, "tex": T_CLEANBRICK, "ts": 1.2, "bay": 4.0, "ww": 0.67, "wh": 0.76, "wc": 0.50, "lint": L_NONE, "corn": "cap", "para": 0.72,
		"rev": 0.24, "px": 3.0, "py": 1.0, "pal": ["825547"], "trim": "b4a594", "glass": "445562", "frame": "393f41", "acc": "484644"},
	"rivercourt#buff": {"pal": ["ad976e"], "trim": "c9bca3", "glass": "4b6269", "frame": "454338", "acc": "58574d"},
	"screen": {"k": K_CURTAIN, "tex": T_METAL, "ts": 3.6, "bay": 3.05, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 0.95,
		"mull": 1.525, "rev": 0.38, "px": 2.0, "py": 1.0, "pal": ["87a3a7"], "trim": "c5c6bf", "glass": "71939b", "frame": "51646a", "acc": "a2b1af"},
	"screen#graphite": {"pal": ["52616b"], "trim": "92989b", "glass": "455b6a", "frame": "343e49", "acc": "7c898f"},
	"outrigger": {"k": K_CURTAIN, "tex": T_METAL, "ts": 4.0, "bay": 3.4, "ww": 1, "wh": 0.8, "lint": L_NONE, "corn": "cap", "para": 1.1,
		"mull": 1.7, "rev": 0.46, "px": 2.0, "py": 1.0, "pal": ["557491"], "trim": "bcc1c4", "glass": "4c6d8c", "frame": "344b62", "acc": "9dabb5"},
	"outrigger#titanium": {"pal": ["354552"], "trim": "8394a1", "glass": "324757", "frame": "233441", "acc": "778e9c"},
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
	# The headless dummy renderer cannot read back texture layers for ResourceSaver.
	# Never let a test run replace the real renderer cache with empty arrays.
	var cacheable := DisplayServer.get_name() != "headless"
	var tag := "user://wall_tex_v4_%d" % hash(sig)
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
	"smoke": [Vector3(0.77,0.85,0.89), Vector4(0.71,0.097,0.56,0.45)],
	"green": [Vector3(0.62,0.97,0.84), Vector4(0.85,0.072,0.86,0.74)],
	"champagne": [Vector3(1.00,0.86,0.65), Vector4(0.98,0.061,0.61,1.04)],
	"graphite": [Vector3(0.92,0.90,0.87), Vector4(0.63,0.108,0.46,0.42)],
	"emerald": [Vector3(0.38,0.86,0.70), Vector4(0.79,0.069,0.61,0.59)],
	"pewter": [Vector3(1.00,0.95,0.87), Vector4(0.80,0.094,0.80,0.72)],
	"black": [Vector3(0.72,0.74,0.76), Vector4(0.81,0.053,0.34,0.25)],
	"seafoam": [Vector3(0.76,1.00,0.95), Vector4(0.97,0.060,0.78,0.96)],
}
# Related finishes within each architectural design. The centre choice
# is most frequent. No changes to the facade, frame or player selection.
const GLASS_BY_DESIGN := {
	"terraces":["seafoam","low_iron","pewter"], "terraces#zinc":["seafoam","green","low_iron"],
	"fluted":["champagne","bronze","pewter"], "fluted#steel":["blue","silver","seafoam"],
	"sculpted":["seafoam","green","emerald"], "sculpted#porcelain":["silver","low_iron","seafoam"],
	"harbor":["seafoam","blue","silver"], "harbor#smoke":["graphite","smoke","black"],
	"veil":["pewter","bronze","champagne"], "veil#aluminum":["low_iron","silver","blue"],
	"facet":["blue","silver","seafoam"], "facet#pewter":["silver","pewter","smoke"],
	"exchange":["champagne","bronze","pewter"], "exchange#carbon":["black","graphite","smoke"],
	"prism":["seafoam","silver","blue"], "prism#ink":["emerald","blue","smoke"],
	"parksouth":["pewter","bronze","champagne"], "parksouth#slate":["silver","green","emerald"],
	"screen":["seafoam","low_iron","silver"], "screen#graphite":["black","graphite","smoke"],
	"outrigger":["blue","silver","seafoam"], "outrigger#titanium":["smoke","pewter","graphite"],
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


# Street and Sky. All the fittings share the building's mesh, in metres.
const UV0 := [Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO]

static func piece(mb, mat, at: Vector3, right: Vector3, size: Vector3, color: Color) -> void:
	var x := right*size.x*0.5
	var z := right.cross(Vector3.UP)*size.z*0.5
	var h := Vector3.UP*size.y
	var corners := [at-x-z,at+x-z,at+x+z,at-x+z]
	for i in 4:
		var a: Vector3 = corners[i]
		var b: Vector3 = corners[(i+1)%4]
		mb.quad(mat,a,b,b+h,a+h,Vector3.UP.cross(b-a).normalized(),UV0,Vector2.ZERO,color)
	mb.quad(mat,corners[0]+h,corners[1]+h,corners[2]+h,corners[3]+h,Vector3.UP,UV0,Vector2.ZERO,color)
	mb.quad(mat,corners[0],corners[1],corners[2],corners[3],Vector3.DOWN,UV0,Vector2.ZERO,color)


# The player arcade has shallow segmental arches in the spandrel. Preserve
# a clear 2.2 m path at the spring line even on a short ground storey.
static func arcade_span(mb, mat, a: Vector2, b: Vector2, height: float, col: Color) -> void:
	var dir := (b-a).normalized()
	var out := Vector3(dir.y,0,dir.x)
	var start := Vector3(a.x,height-0.4,-a.y)+0.34*out
	var span := Vector3(b.x-a.x,0,a.y-b.y)
	var rise := clampf(height-2.65,0.18,1.05)
	for j in 8:
		var l := j/8.0
		var r := (j+1)/8.0
		var p := start+span*l
		var q := start+span*r
		var x := p-Vector3.UP*(0.16+rise*pow(2*l-1,2))
		var y := q-Vector3.UP*(0.16+rise*pow(2*r-1,2))
		mb.quad(mat,p,q,y,x,out,UV0,Vector2.ZERO,col)
		var d := out*0.66
		mb.quad(mat,x,y,y-d,x-d,(y-x).cross(out).normalized(),UV0,Vector2.ZERO,col*0.75)
		mb.quad(mat,p-d,q-d,y-d,x-d,-out,UV0,Vector2.ZERO,col*0.8)


# A clipped roof follows even chamfered plates. A single plane across
# the short axis avoids collapsing long narrow footprints to an empty inset.
static func slope(mb, mat, ring: PackedVector2Array, top: float, fh: float, tint: Color) -> void:
	var indices := Geometry2D.triangulate_polygon(ring)
	if indices.is_empty(): return
	var edge := Vector2.ZERO
	for i in ring.size():
		var e := ring[(i+1)%ring.size()]-ring[i]
		if e.length_squared()>edge.length_squared(): edge=e
	var axis := edge.normalized().orthogonal()
	var lo := INF
	var hi := -INF
	for p in ring:
		lo=minf(lo,p.dot(axis))
		hi=maxf(hi,p.dot(axis))
	var pitch := minf(0.42,fh*1.75/maxf(0.1,hi-lo))
	var n := Vector3(-axis.x*pitch,1,axis.y*pitch).normalized()
	var rim := PackedVector3Array()
	for p in ring:
		rim.append(Vector3(p.x,top+1.1+(p.dot(axis)-lo)*pitch,-p.y))
	for i in ring.size():
		var a := rim[i]
		var b := rim[(i+1)%ring.size()]
		var out := (b-a).cross(Vector3.UP).normalized()
		var count := clampi(roundi(a.distance_to(b)/2.1),1,40)
		for j in count:
			var p := a.lerp(b,float(j)/count)
			var q := a.lerp(b,float(j+1)/count)
			var r := q.lerp(p,0.05)
			var low := Vector3(p.x,top,p.z)
			var foot := Vector3(r.x,top,r.z)
			mb.quad(mat,p,r,foot,low,out,UV0,Vector2.ZERO,tint*(0.92 if j%3==0 else 1.0))
			mb.quad(mat,r,q,Vector3(q.x,top,q.z),foot,out,UV0,Vector2.ZERO,tint*0.38)
		mb.quad(mat,a,b,b+Vector3.UP*0.18,a+Vector3.UP*0.18,out,UV0,Vector2.ZERO,tint*1.45)
	for j in range(0,indices.size(),3):
		mb.tri(mat,rim[indices[j]],rim[indices[j+1]],rim[indices[j+2]],n,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,tint*0.58)


static func helipad(mb, mat, at: Vector3, radius: float) -> void:
	var paint := lin("f6f1ce")
	piece(mb,mat,at,Vector3.RIGHT,Vector3(2*radius,0.32,2*radius),lin("465053"))
	at.y+=0.35
	for i in 32:
		var a := Vector3.RIGHT.rotated(Vector3.UP,TAU*i/32)*radius
		var b := Vector3.RIGHT.rotated(Vector3.UP,TAU*(i+1)/32)*radius
		mb.quad(mat,at+a*0.8,at+b*0.8,at+b*0.89,at+a*0.89,Vector3.UP,UV0,Vector2.ZERO,paint)
	for sign_x in [-1.0,1.0]:
		piece(mb,mat,at+Vector3.RIGHT*radius*0.24*sign_x,Vector3.RIGHT,Vector3(0.12*radius,0.03,0.85*radius),paint)
	piece(mb,mat,at,Vector3.RIGHT,Vector3(0.36*radius,0.03,0.12*radius),paint)


const METALS := {"bronze":"78553c","black":"292c30","brass":"b29457","aluminum":"a6afb2","graphite":"4b5054"}
const STONES := {"limestone":"d5c7ac","sandstone":"bf9770","granite":"656564","travertine":"e5d6c1","brick":"874e3c"}
const CANVAS := {"forest":"2b5547","navy":"253e58","wine":"813b46","cream":"e1cda4","ochre":"bb873d","black":"303337"}

static func metal(style: Dictionary) -> Color:
	var fallback := "bronze" if style.get("frontage","") in ["bronze","stone","portico"] else "graphite"
	return Color.html(METALS.get(style.get("metalFinish",""),METALS[fallback]))


# Model just the surround. The wall shader still owns the door, shop
# partitions and glass, so a finish can't create a second entrance.
static func entry(world, mb, at: Vector3, t: Vector2, clearance: float, height: float) -> void:
	var style: Dictionary = mb.desk_style
	var kind: String = style.frontage
	var mat = world.band_mat
	var frame := metal(style)
	var stone := Color.html(STONES.get(style.get("baseStone",""),STONES.limestone))
	var x := Vector3(t.x,0,-t.y)
	var n := x.cross(Vector3.UP)
	var up := Vector3.UP
	var w := minf(clearance-0.14,3.8 if kind=="portico" else (1.95 if kind in ["stone","stoop"] else 3.25))
	if w<1.05: return
	var head := minf(height-0.36,3.05 if kind in ["stone","stoop"] else 3.38)
	var masonry := kind in ["stone","stoop","portico"]
	var face := stone if masonry else frame
	if kind in ["glass","portico","metal","steel"]:
		world._finish("LobbyPair",at,t,minf(1.0,w/3.15))
	for side in [-1,1]:
		var jamb: Vector3 = at+x*side*(w-0.20)
		piece(mb,mat,jamb+n*0.14,x,Vector3(0.38 if masonry else 0.16,head,0.44),face)
		piece(mb,mat,jamb+n*0.36,x,Vector3(0.09,head,0.06),frame)
		if masonry:
			piece(mb,mat,jamb+n*0.17,x,Vector3(0.46,0.54,0.54),stone*0.76)
			piece(mb,mat,jamb+n*0.17+up*(head-0.22),x,Vector3(0.50,0.22,0.6),stone)
		if kind=="portico":
			piece(mb,mat,jamb+n*1.64,x,Vector3(0.37,head,0.37),stone)
			piece(mb,mat,jamb+n*1.64,x,Vector3(0.52,0.44,0.52),frame)
		if kind=="stoop":
			for z in [0.48,1.5]:
				piece(mb,mat,jamb+n*z,x,Vector3(0.07,1.14,0.07),frame)
			piece(mb,mat,jamb+n+up*1.14,x,Vector3(0.09,0.08,1.18),frame)
	if kind=="stoop":
		for i in 3:
			var reach := 1.67-0.34*i
			piece(mb,mat,at+n*reach*0.5+up*(i*0.14),x,Vector3(w*2-0.24,0.14,reach),stone*(0.8+0.09*i))
	var depth := 1.98 if kind=="portico" else (0.74 if masonry else 1.75)
	var cap := at+up*head+n*(depth*0.5)
	piece(mb,mat,cap,x,Vector3(2*w+0.2,0.18,depth),face)
	piece(mb,mat,cap+up*0.18,x,Vector3(2*w+0.30,0.08,depth+0.1),frame)
	if kind=="glass":
		piece(mb,mat,cap+up*0.27,x,Vector3(2*w-0.06,0.05,depth-0.12),Color("83a7ad"))
		for rail in [-0.84,-0.42,0.0,0.42,0.84]:
			piece(mb,mat,cap+up*0.27+x*w*rail,x,Vector3(0.055,0.07,depth),frame)


const ROOF_METAL := {"zinc":"828e95","slate":"444e5b","copper":"578c80","bronze":"79614b","charcoal":"35393b"}
const FRAME_CODE := {"black":1,"bronze":2,"aluminum":3,"champagne":4,"white":5}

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
	else:
		for j in range(1,count-1):
			if j%3==0: continue
			var center := at+x*(j+0.5)*step
			for side in [-1,1]:
				piece(mb,mat,center+x*side*1.91+n*0.18,x,Vector3(0.19,head,0.38),frame)
			piece(mb,mat,center+Vector3.UP*head+n*0.18,x,Vector3(4,0.22,0.38),frame)


const FRAMES := {"black":"2c3034","bronze":"745337","aluminum":"9da4a6","champagne":"c0aa82","white":"dcd8ce"}
const KIT_COLORS := {"steel":"41494f","chair":"343f46","canvas":"d7bf94","timber":"957151","foliage":"567445","coping":"b8b7b0"}

# Insert only the selected Blender parts into the existing concrete/trim
# surface. These rare player roofs need no persistent prop list or new batches.
static func kit(world, mb, name: String, at: Vector3, x: Vector3) -> void:
	var transform := Transform3D(Basis(x,Vector3.UP,x.cross(Vector3.UP)),at)
	var surf: Dictionary = mb._sp(world.band_mat,at)
	for part in world.prop_meshes.get(name,[]):
		var mesh: Mesh = part[0]
		var xf: Transform3D = transform*part[1]
		var arrays := mesh.surface_get_arrays(0)
		var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
		var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
		var first: int = surf.v.size()
		var paint := Color.html(KIT_COLORS.get(mesh.resource_name.trim_prefix(name+"_"),"888987"))
		surf.v.append_array(xf * verts)
		for i in verts.size():
			surf.n.append((xf.basis*normals[i]).normalized())
			surf.uv.append(Vector2.ZERO)
			surf.uv2.append(Vector2.ZERO)
			surf.c.append(paint)
		for i in indices: surf.idx.append(first+i)


const ROOF_SPACE := {"tank":Vector2(2.2,2.2),"screen":Vector2(4.5,2.6),"solar":Vector2(3.5,2.4),
	"terrace":Vector2(5.5,3.7),"pool":Vector2(7.8,4.3),"garden":Vector2(5.0,3.5)}

static func rooftop(world, mb, ring: PackedVector2Array, h: float, kind: String) -> bool:
	if not ROOF_SPACE.has(kind): return false
	# Align everything with the long edge. Reject clipped wings, corners
	# and light courts with the same clearance test as the city plant.
	var edge := Vector2.ZERO
	for i in ring.size():
		var e := ring[(i+1)%ring.size()]-ring[i]
		if e.length_squared()>edge.length_squared(): edge=e
	var u := edge.normalized()
	var frame := Transform2D(u,-u.orthogonal(),world._centroid(ring))
	var plate := frame.affine_inverse()*ring
	var pos := Vector2.ZERO
	var space: Vector2 = ROOF_SPACE[kind]
	if not world._roof_slot(pos,space,plate,[]):
		var fits := false
		for corner in plate:
			pos=corner*0.52
			if world._roof_slot(pos,space,plate,[]):
				fits=true
				break
		if not fits: return false
	var center := frame*pos
	var at := Vector3(center.x,h+0.05,-center.y)
	var x := Vector3(u.x,0,-u.y)
	var z := x.cross(Vector3.UP)
	var up := Vector3.UP
	var mat = world.band_mat
	# Keep roof access clear of the equipment. Contents are in the
	# building's local axes, so a rotated lot never turns the furniture.
	var taken := [Rect2(pos-space,space*2).grow(0.18)]
	if kind in ["terrace","garden","pool","tank"]:
		for gap in [Vector2(-space.x-3.25,0),Vector2(space.x+3.25,0),Vector2(0,space.y+2.85),Vector2(0,-space.y-2.85)]:
			if not world._roof_slot(pos+gap,Vector2(2.1,1.55),plate,taken): continue
			var landing: Vector3 = at+x*gap.x-z*gap.y
			piece(mb,mat,landing,x,Vector3(3.9,2.9,2.8),Color("8a8b84"))
			piece(mb,mat,landing+up*2.9,x,Vector3(4.15,0.18,3.06),Color("485052"))
			piece(mb,mat,landing+z*1.41,x,Vector3(1.22,2.22,0.1),Color("364348"))
			piece(mb,mat,landing+z*1.53+up*2.28,x,Vector3(1.62,0.13,0.57),Color("c2c0b8"))
			break
	if kind in ["terrace","garden","pool"]:
		# Group objects on a paved island, leaving a perimeter for access.
		piece(mb,mat,at,x,Vector3(2*space.x,0.1,2*space.y),Color("a99b89"))
		at+=up*0.1
		for i in [-1,1]:
			var strip: Vector3 = at+z*i*(space.y-0.1)
			piece(mb,mat,strip,x,Vector3(space.x*2,0.12,0.2),Color("594e46"))
		for i in [-1,1]:
			var delta := Vector2(0,(space.y+2.7)*i)
			if not world._roof_slot(pos+delta,Vector2(4.38,1.55),plate,taken): continue
			var row: Vector3 = at-z*delta.y-up*0.1
			kit(world,mb,"deck_planter",row+x*3.06,x)
			kit(world,mb,"deck_planter",row-x*3.06,x)
			kit(world,mb,"deck_planter" if kind=="garden" else "deck_umbrella",row,x)
	match kind:
		"tank":
			kit(world,mb,"tank",at,x)
		"screen":
			piece(mb,mat,at,x,Vector3(8.2,2.65,4.3),Color("454f55"))
			for j in 8:
				piece(mb,mat,at+up*(0.32+j*0.31),x,Vector3(8.48,0.15,4.58),Color("798387"))
			for i in range(-2,3):
				piece(mb,mat,at+x*i*2.1,x,Vector3(0.12,2.82,4.68),Color("adb5b6"))
			piece(mb,mat,at+up*2.82,x,Vector3(8.62,0.15,4.69),Color("858d90"))
		"solar":
			for j in range(-2,3):
				for k in range(-1,2):
					var delta := Vector2(k*7.55,j*5.42)
					if not world._roof_slot(pos+delta,space,plate,[]): continue
					var anchor := at+x*delta.x-z*delta.y
					for row in [-1,1]:
						var rack: Vector3 = anchor+z*row*1.21
						piece(mb,mat,rack-z*0.83,x,Vector3(6.3,0.69,0.16),Color("858c8a"))
						piece(mb,mat,rack+z*0.83,x,Vector3(6.3,0.21,0.16),Color("858c8a"))
						for col in 6:
							var a := rack+x*(col-3)*1.12+z+up*0.18
							var b := a+x*1.08
							var tilt := up*0.57-z*2
							mb.quad(mat,a,b,b+tilt,a+tilt,(up+z*0.285).normalized(),UV0,Vector2.ZERO,Color("2b4562"))
		"pool":
			piece(mb,mat,at,x,Vector3(12.3,0.64,6.2),Color("968f7b"))
			piece(mb,mat,at+up*0.64,x,Vector3(12.5,0.13,6.4),Color("e4dbc8"))
			piece(mb,mat,at+up*0.77,x,Vector3(11.7,0.04,5.6),Color("4f9caf"))
			for rail in [-1,1]:
				piece(mb,mat,at+x*5.75+z*0.43*rail+up*0.81,x,Vector3(0.06,0.62,0.06),Color("e8ebed"))
			for i in 3:
				piece(mb,mat,at-x*(6.37+i*0.18),x,Vector3(0.18,0.6-i*0.2,2.16),Color("cabda4"))
			for side in [-1,1]:
				kit(world,mb,"deck_planter",at+x*7*side+z*1.72,z)
				kit(world,mb,"bal_chairs",at+z*3.8*side,x*side)
		"terrace","garden":
			kit(world,mb,"deck_pergola",at-x*2.45,x)
			kit(world,mb,"bal_chairs",at-x*2.45,x)
			kit(world,mb,"deck_umbrella" if kind=="terrace" else "deck_planter",at+x*2.25,x)
			for side in [-1,1]:
				for j in ([-1,0,1] if kind=="garden" else [-1,1]):
					kit(world,mb,"deck_planter",at+x*j*3.04+z*side*2.94,x)
	return true


# A low, louvred mechanical penthouse spans the shaft below the antenna.
# Use parallel offsets so all sides follow the upper facade, including cuts.
static func crown_base(world, mb, ring: PackedVector2Array, top: float, side: float, wall: Color, stepped: bool) -> float:
	var level := 0.0
	var center: Vector2 = world._centroid(ring)
	var radius := INF
	for i in ring.size():
		var nearest := Geometry2D.get_closest_point_to_segment(center,ring[i],ring[(i+1)%ring.size()])
		radius=minf(radius,center.distance_to(nearest))
	if radius<2.0: return 0.0
	var finish := wall.linear_to_srgb().lerp(Color("737678"),0.28)
	for j in (2 if stepped else 1):
		var off := Geometry2D.offset_polygon(ring,-radius*(0.51+j*0.19))
		if off.size()!=1 or not Geometry2D.is_point_in_polygon(center,off[0]): break
		var plate: PackedVector2Array = world._ccw(off[0])
		var y := top+level
		var rise := clampf(minf(top*0.075,side*0.122),1.65,3.7)*(1.0-0.23*j)
		var all := []
		for point in plate: all.append(true)
		var indices := Geometry2D.triangulate_polygon(plate)
		for i in range(0,indices.size(),3):
			var a := plate[indices[i]]
			var b := plate[indices[i+1]]
			var c := plate[indices[i+2]]
			mb.tri(world.band_mat,Vector3(a.x,y+rise,-a.y),Vector3(b.x,y+rise,-b.y),Vector3(c.x,y+rise,-c.y),Vector3.UP,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Color("505759"))
		world._band(mb,plate,all,y,y+rise,0.07,finish*0.54)
		for k in 4:
			var h := y+rise*(0.19+0.18*k)
			world._band(mb,plate,all,h,h+0.10,0.15,finish)
		world._band(mb,plate,all,y+rise-0.18,y+rise+0.06,0.21,finish)
		level+=rise
	return level


static func shop_canopies(world, mb, p: Vector2, t: Vector2, n: Vector2, nb: int, b: float, yi: float, front: String, material: Color) -> void:
	var width := b-0.24
	var depth := 1.68 if front=="metal" else (0.8 if front=="bronze" else 1.12)
	for j in nb:
		var mid := p+t*((j+0.5)*b)
		var at: Vector3 = world.g3(mid.x,mid.y,yi)
		var axis := Vector3(t.x,0,-t.y)
		var out := Vector3(n.x,0,-n.y)
		piece(mb,world.band_mat,at+out*depth*0.5,axis,Vector3(width,0.12,depth),material)
		piece(mb,world.band_mat,at+out*depth-Vector3.UP*0.1,axis,Vector3(width,0.23,0.08),material*1.16)
		if front=="steel":
			for side in [-1,1]:
				var x: float = (j+0.5)*b+side*width*0.23
				world._relief(mb,p,t,x,0.085,0.0,yi,0.19,material)
			world._relief(mb,p,t,(j+0.5)*b,width,0.74*yi,0.74*yi+0.095,0.22,material)
		elif front=="bronze":
			world._relief(mb,p,t,(j+0.5)*b,width,0.14,0.46,0.14,material*0.85)


static func gable(world, mb, A: Vector3, B: Vector3, C: Vector3, E: Vector3, R0: Vector3, R1: Vector3, kind: String, col: Color, seed: float) -> void:
	var w := B.distance_to(C)
	# Vertical gable ends need outward normals. An up normal left one
	# triangle facing into the building when viewed from the street.
	var front := (B-A).normalized()
	if kind=="gambrel":
		var break_h := Vector3.UP*minf(3.1,w*0.24)
		var P := A.lerp(E,0.17)+break_h
		var Q := B.lerp(C,0.17)+break_h
		var S := E.lerp(A,0.17)+break_h
		var T := C.lerp(B,0.17)+break_h
		R0.y=A.y+break_h.y+minf(2.1,w*0.13)
		R1.y=R0.y
		world._metal_pitch(mb,A,B,Q,P,col,seed)
		world._metal_pitch(mb,C,E,S,T,col,seed)
		mb.quad(world.band_mat,A,E,S,P,-front,UV0,Vector2.ZERO,col*0.85)
		mb.quad(world.band_mat,B,C,T,Q,front,UV0,Vector2.ZERO,col*0.85)
		A=P
		B=Q
		C=T
		E=S
	world._metal_pitch(mb,A,B,R1,R0,col,seed)
	world._metal_pitch(mb,C,E,R0,R1,col,seed)
	if kind=="hip":
		world._metal_pitch(mb,B,C,R1,R1,col,seed)
		world._metal_pitch(mb,E,A,R0,R0,col,seed)
		return
	var right := (C-B).cross(R1-B).normalized()
	var left := (A-E).cross(R0-E).normalized()
	mb.tri(world.band_mat,B,C,R1,right if right.dot(front)>0 else -right,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,col)
	mb.tri(world.band_mat,E,A,R0,left if left.dot(front)<0 else -left,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,col)
