# WHOLE BUILDINGS FROM RULES in the city (broadway-and-wall/mason/README.md: what a design is and who draws it).
# The library (mason_gd, class BwMason) draws a block's designed buildings into shared surfaces on Godot's worker
# threads, at three levels of detail. This node holds them for the city:
#   far     every block, always there
#   middle  blocks within reach of the camera, and near  those close to it: drawn as the camera comes, dropped behind it
#   fine    the near level's smallest pieces, only right by the camera and without shadows
# A block that is being drawn again keeps what stands until the new one is whole. Where the library is missing (`on()`
# is false) nothing here runs and world.gd draws every building the way it did before.
extends Node3D

enum {NEAR, MIDDLE, FAR}
# metres from the camera to a block's middle: where near ends and where middle ends, and where the fine pieces end
const REACH := {"low": [170.0, 480.0, 0.0], "medium": [230.0, 620.0, 90.0], "high": [330.0, 900.0, 150.0], "max": [380.0, 1050.0, 170.0],
	"extreme": [440.0, 1200.0, 190.0], "ultra": [520.0, 1400.0, 230.0]}
const AHEAD := 110.0          # drawn this long before it is needed ...
const KEEP := 260.0           # ... and kept this long after
const LENS := 72.0            # the city camera's angle of view, which the distances above are for
const Layers := preload("res://layers.gd")
const LongFrames := preload("res://long_frames.gd")
const FAC := preload("res://facades.gd")

var lib: Object = null
var paint: ShaderMaterial
var world: Node3D
var blocks := {}              # key -> {list, box, mid (its middle), gen, node, m: [near, middle, far], fine, busy: [..]}
var _done: Array = []         # [key, level, gen, mesh, fine] handed over by the workers
var _lock := Mutex.new()
var _tasks := {}              # task id -> true
var _since := 1.0
var _lens := 1.0
var grain := 1.0              # how wide its picture is beside a screen's (the desk's cards need no more detail than they show)
var _gen := 0                 # every drawing order has a number of its own, so an old one is never taken for the new
var triangles := [0, 0, 0]    # drawn so far, by level (tests)


# Every city, and the Build desk's own little world, has one of these: `city` is the town's, whose lots and paint the
# desk's shares.
func begin(for_world: Node3D, city: Node3D = null) -> void:
	world = for_world
	if city != null:
		lib = city.lib
		paint = city.paint
		designs = city.designs
	elif ClassDB.class_exists(&"BwMason"):
		lib = ClassDB.instantiate(&"BwMason")
		paint = ShaderMaterial.new()
		paint.shader = load("res://mason.gdshader")
		var k: PackedVector3Array = lib.kinds()
		k.resize(128)
		paint.set_shader_parameter("kinds", k)
	else: print("MASON is not in this build (addons/mason): the older walls and roofs are drawn")


func on() -> bool:
	return lib != null


# ---------------------------------------------------------------------------------------------------- who gets one
# A lot's building and its rooftop are chosen once, as the town is built, from the lot itself: the same rules answer for
# a building the game puts up later, so nothing changes its looks because it was bought, renovated or drawn again.
var designs := {}             # the designs the library has -> true
var of := {}                  # bbl -> the building that stands there (a dictionary for BwMason.draw)
var roofs := {}               # bbl -> [the rooftops of the town's own building, the same way]
var mine := {}                # bbl -> the building on a lot the game changed (built)
var roofs_now := {}           # bbl -> [its rooftops], on a lot the game changed (crown)

# What a design can stand on: its least width and depth, its most, from how many floors to how many, and how many times its
# least side it may be tall. A longer lot has several of it side by side. (mason/tests/designs.rs builds each one all over
# its range.)
const FITS := {
	"mainst": [8.9, 46.0, 1, 4], "fold": [9.4, 60.0, 1, 3], "vaults": [9.0, 46.0, 1, 3], "saw": [10.4, 80.0, 1, 4], "sheds": [9.0, 54.0, 1, 4],
	"steps": [9.0, 54.0, 4, 10, 4.0], "liner": [9.0, 56.0, 1, 14, 5.0], "precast": [9.0, 54.0, 3, 30, 6.0],
	"frames": [13.0, 45.0, 5, 30, 4.5], "rods": [13.0, 45.0, 6, 90, 12.0], "arches": [13.0, 45.0, 5, 90, 12.0], "gothic": [13.0, 45.0, 9, 60, 12.0],
	"lofts": [8.9, 46.0, 1, 7], "ladies": [8.9, 45.0, 2, 5], "manor": [9.0, 45.0, 3, 22, 6.0],
	"flats": [9.0, 46.0, 3, 14, 4.5], "mansard": [9.0, 46.0, 4, 24, 5.0], "shades": [9.0, 45.0, 4, 40, 6.0],
	"deco": [13.0, 49.0, 9, 90, 12.0], "stairs": [13.0, 49.0, 6, 90, 12.0], "stone": [13.0, 49.0, 7, 90, 12.0], "bronze": [13.0, 49.0, 7, 90, 12.0],
}
const ANY := [8.5, 60.0, 1, 90]
# THE SIGNATURE TOWERS. One stands alone on its lot, upright, and what it leaves of the lot is its plaza: [its least side and
# its most, how many times as long as wide, from how many floors to how many, the least floors for each metre of its middle
# side and the most for each metre of its narrow one (else it is a block, or a needle), the years its kind was built].
const NOW := 9999
const TOWERS := {
	"t_gilt": [18.0, 50.0, 2.0, 18, 100, 0.9, 4.0, 1915, 1945], "t_spire": [19.0, 60.0, 2.5, 20, 100, 0.8, 3.5, 1924, 1955],
	"t_split": [18.0, 55.0, 2.5, 22, 90, 0.7, 3.75, 1972, NOW], "t_granite": [18.0, 55.0, 2.5, 22, 90, 0.7, 3.75, 1980, NOW],
	"t_lattice": [18.0, 55.0, 2.5, 22, 90, 0.7, 3.75, 1990, NOW], "t_bronze": [18.0, 90.0, 3.0, 30, 100, 0.85, 5.0, 2000, NOW],
}
# The street levels of a design that have shops (1 to 3), where some have none; the other designs trade on every one.
const SHOPS := {"saw": [2], "sheds": [2], "steps": [1, 2], "liner": [2, 3], "precast": [2], "frames": [2], "rods": [2], "arches": [2], "gothic": [2],
	"deco": [2], "stairs": [2], "stone": [2], "bronze": [2], "lofts": [2], "ladies": [2], "manor": [2], "flats": [2], "mansard": [2], "shades": [2]}

# How often the town has each finish of a design, where not all three alike: the bold ones stay a surprise.
const COMMON := {"mainst": [5, 3, 2], "vaults": [3, 3, 2], "fold": [3, 3, 2], "liner": [5, 2, 3], "deco": [6, 3, 1], "frames": [4, 3, 2], "rods": [4, 3, 2], "bronze": [4, 2, 3], "lofts": [5, 3, 3], "ladies": [4, 2, 3],
	"flats": [5, 3, 3], "mansard": [4, 3, 2], "shades": [4, 3, 2],
	"t_gilt": [3, 2, 0], "t_spire": [3, 1, 0], "t_lattice": [3, 1, 0], "t_split": [1, 0, 0], "t_granite": [1, 0, 0], "t_bronze": [1, 0, 0]}


static func _one_of_three(share: Array, r: float) -> int:
	if share.is_empty(): return 1 + int(r * 3.0)
	r *= float(share[0] + share[1] + share[2])
	return 1 if r < share[0] else (2 if r < share[0] + share[1] else 3)


# The design that takes the place of a wall style (facades.gd key `fam`) on a building of the town, or "". Where several suit
# its age, use and height the lot decides, so no design stands on every corner.
func pick(cls: String, year: int, floors: int, fam: String, bbl: String) -> String:
	var k := fam.get_slice("#", 0)
	var r: float = world._h(bbl + ":mason")
	var homes := cls in ["multifamily", "residential", "mixed"]
	var key := ""
	match k:
		"strip", "streamline", "motel":
			if cls == "retail" and floors <= 3: key = "mainst" if year < 1946 or r < 0.30 or floors == 3 else ("fold" if year < 1982 and r < 0.72 else "vaults")
			elif k != "strip": key = "liner"
		"flex", "distribution", "ind4", "ind3", "ind2", "ind1":
			if cls == "industrial": key = "saw" if floors <= 2 or (floors <= 4 and r < (0.3 if year < 1946 else 0.6)) else "lofts"
		"queenanne", "roman", "bayard", "brick", "italianate", "federal":
			if cls == "retail" and floors <= 2: key = "mainst" if r < 0.6 else "ladies"
			elif homes and floors <= 4 and year >= 1950: key = "sheds" if r < 0.45 else ("mainst" if r < 0.8 or floors > 3 else "vaults")
			elif homes and floors <= 5 and year < 1926 and (k == "queenanne" or r < (0.6 if floors <= 3 else 0.2)): key = "ladies"
			elif homes and floors >= 5 and year < 1934 and r > (0.7 if k == "bayard" else 0.84): key = "mansard"
			elif homes and floors >= 4 and floors <= 14 and year < 1950 and r > 0.2: key = "flats"
		"veil":
			if floors <= 2 and cls == "retail": key = "vaults"
			elif floors <= 3 and cls != "retail": key = "sheds" if r < 0.3 else ("vaults" if r < 0.55 else "")
			elif floors < 12 and cls == "retail": key = "liner" if r < 0.36 else (["frames", "arches"][int(r * 50.0) % 2] if r < 0.66 and floors >= 5 else "")
		"garden": key = "sheds"
		"podium": key = "steps"
		"beaux":
			if cls != "office" and floors >= 4 and r < 0.6: key = "mansard"
		"lincoln", "parksouth":
			if homes and floors <= 24 and r < 0.5: key = "shades"
		"waffle", "breuer", "concrete":
			if floors < 4: key = ""
			elif homes and year < 1990 and floors <= 24 and r < 0.4: key = "shades"
			elif not homes or year < 1978 or r < 0.42: key = "precast"
			elif floors >= 7 and r > 0.80: key = "stone"
			elif floors >= 5 and r < 0.72: key = "frames"
			else: key = "steps" if floors <= 10 else "precast"
		"madison", "avenue", "exchange":
			if floors >= 7: key = "stairs" if year >= 1976 and r < 0.5 else "bronze"
		"harbor", "fluted", "facet":
			if cls in ["office", "hotel"] and year >= 1976 and year < 2004 and floors >= 6 and r < 0.4: key = "stairs"
			elif homes and year < 1990 and floors <= 24 and r < 0.35: key = "shades"
		"sutton", "rivercourt":
			if year >= 1978 and floors >= 7 and r < 0.35: key = "stone"
			elif floors <= 22 and r > 0.4: key = "manor"
			elif homes and year >= 1958 and r > 0.25: key = "shades"
		"parkstone": key = "stone" if floors >= 7 else "frames"
		"petal": key = "stone" if floors >= 7 else "frames"
		"artdeco": key = "deco" if floors >= 9 else ("liner" if year >= 1926 else ("mansard" if cls != "office" else ""))
		"postmodern": key = "stairs"
		"recessed", "terraces": key = "frames"
		"screen", "clinic": key = "rods"
		"vault": key = "arches"
		"gothic": key = "gothic"
	if key == "" and floors >= 12 and year >= 1996 and k in GLASSY: key = _of_now(cls, floors, world._h(bbl + ":now"))
	return key if designs.has(key) else ""


# Tall buildings of our own time: more than half are a whole design, so the towers that go up in a game do not add glass box to
# glass box. [design, share, most floors]
const GLASSY := ["harbor", "facet", "prism", "outrigger", "fluted", "veil", "kent", "sculpted", "brooklyntower"]
const OF_NOW := {
	"office": [["rods", 0.26, 90], ["bronze", 0.18, 90], ["frames", 0.12, 24]],
	"hotel": [["arches", 0.18, 90], ["rods", 0.16, 90], ["bronze", 0.12, 90], ["frames", 0.12, 30]],
	"": [["arches", 0.20, 90], ["stone", 0.20, 90], ["frames", 0.16, 30]],
}
static func _of_now(cls: String, floors: int, r: float) -> String:
	for d in OF_NOW.get(cls, OF_NOW[""]):
		if floors > d[2]: continue
		if r < d[1]: return d[0]
		r -= d[1]
	return ""


# The signature tower of a tall building nobody designed, or "": the taller it is the likelier. Which one goes by the quarter
# it stands in, so two of a kind are never near each other, and none is one the town had from the start.
const QUARTER := 320.0        # metres

func _signature(bbl: String, ring: PackedVector2Array, floors: int, year: int, site: PackedVector2Array) -> String:
	if floors < 20 or world._h(bbl + ":signature") >= (0.55 if floors >= 40 else (0.30 if floors >= 30 else 0.12)): return ""
	var kinds := _of_their_time(year).filter(func(k): return not _landmarks.has(k))
	var at: Vector2 = world._centroid(ring) / QUARTER
	for i in kinds.size():
		var key: String = kinds[posmod(floori(at.x) + 3 * floori(at.y) + i, kinds.size())]
		if _room(key, _plot(key, bbl, ring, site), floors)[0] is Vector2i: return key
	return ""


func _of_their_time(year: int) -> Array:
	return TOWERS.keys().filter(func(k): return designs.has(k) and year >= int(TOWERS[k][7]) and year <= int(TOWERS[k][8]))


# The town's own signature towers, each at most once: its tallest buildings of the right years, a little over half of them.
# (src/godot/landmarks.ts has given some of the very tallest one of its forms by now: those lots are not in `vols`.)
var _landmarks := {}          # the tower -> the lot it stands on

func _towers(vols: Dictionary) -> void:
	var tall := []
	for bbl in vols:
		var g: Dictionary = vols[bbl][0]
		if int(g.floors) >= 18 and _single(vols[bbl]): tall.append(bbl)
	tall.sort_custom(func(a, b): return [int(vols[a][0].floors), a] > [int(vols[b][0].floors), b])
	for i in tall.size():
		var bbl: String = tall[i]
		var g: Dictionary = vols[bbl][0]
		if i > 0 and world._h(bbl + ":signature") >= 0.6: continue
		await world.breathe("signature towers")
		var kinds := _of_their_time(int(g.year)).filter(func(k): return not _landmarks.has(k))
		for j in kinds.size():
			var key: String = kinds[(int(world._h(bbl + ":kind") * kinds.size()) + j) % kinds.size()]
			var b := seat(key, bbl, g.r2, int(g.floors))
			if b.is_empty(): continue
			_landmarks[key] = bbl
			_own(bbl, b, g)
			break


# (separate buildings side by side on one lot keep their old walls)
func _single(vols: Array) -> bool:
	return not vols.any(func(v): return float(v.base) < 0.5 and not Geometry2D.is_point_in_polygon(world._centroid(v.r2), vols[0].r2))


func _own(bbl: String, b: Dictionary, g: Dictionary) -> void:
	b["year"] = int(g.year)
	b["roof"] = rooftop(str(g.cls), int(g.year), int(g.floors), float(b.w) * float(b.d), bbl, Vector2(b.x, b.y))
	of[bbl] = b


# The wall style drawn where no design stands: `fam` itself, or for one the designs took over the wall that is left for it.
func wall(fam: String) -> String:
	var k := fam.get_slice("#", 0)
	var left := str(FAC.RETIRED.get(k, k)) if lib != null else k
	if left == k: return fam
	return str(world._alternates.get(left, left)) if "#" in fam else left


# The rooftop a flat-topped building of the town has (mason/src/roofs.rs) and its number, which sets its layout and
# colours: "garden:48213". Most are a city's ordinary roofs, by the building's age and use. A few of the taller homes,
# hotels and offices have one that people use; which kind goes by the block of town it stands in, so two of a kind never
# stand side by side.
const USED := ["garden", "pool", "cafe", "court", "farm"]
const USED_CELL := 48.0       # metres

func rooftop(cls: String, year: int, floors: int, area: float, bbl: String, at: Vector2) -> String:
	var r: float = world._h(bbl + ":rooftop")
	var share := 0.0
	var can := ["garden", "cafe"]
	match cls:
		"multifamily", "residential", "mixed":
			share = (0.42 if floors >= 8 else 0.20) if year >= 1980 else (0.10 if floors >= 5 else 0.0)
			can = ["garden", "pool", "court", "farm"] if year >= 1980 else ["garden", "farm"]
		"hotel":
			share = 0.5 if floors >= 5 else 0.0
			can = ["pool", "cafe", "garden"]
		"office":
			share = 0.30 if year >= 1985 and floors >= 6 else (0.08 if floors >= 6 else 0.0)
			can = ["garden", "cafe", "court"]
		"retail":
			share = 0.06 if floors <= 3 else 0.12
			can = ["cafe", "farm"]
		"industrial":
			share = 0.05
			can = ["farm"]
	var kind := ""
	if r < share:
		var k: String = USED[posmod(floori(at.x / USED_CELL) + 2 * floori(at.y / USED_CELL), USED.size())]
		if k in can and not (k == "pool" and area < 420.0) and not (k == "court" and area < 700.0): kind = k
	return numbered(kind if kind != "" else _ordinary(cls, year, floors, area), bbl)


static func _ordinary(cls: String, year: int, floors: int, area: float) -> String:
	if cls == "industrial" or (cls == "retail" and area > 900.0): return "works"
	if cls in ["multifamily", "residential"] and floors <= 3: return "home"
	return "old" if year < 1942 else ("mid" if year < 1982 else "late")


# `kind` with this lot's own number (its plan, colours, paving, planting); `plan`, from 1, is the player's own choice.
func numbered(kind: String, bbl: String, plan := 0) -> String:
	var n := int(world._h(bbl + ":roofno") * 999983.0)
	return "%s:%d" % [kind, n] if plan < 1 else "%s:%d:%d" % [kind, n, plan - 1]


# a player's pick ("pool", "pool3", "none") as the library reads it
func _picked(roof: String, bbl: String) -> String:
	if roof in ["", "none"]: return roof
	var kind := roof.rstrip("0123456789")
	return numbered(kind, bbl, int(roof.trim_prefix(kind)) if kind != roof else 1)


# its own batch of paint: a little lighter, darker, warmer or cooler than its neighbour of the same design
func _tone(bbl: String) -> Color:
	var v: float = 0.93 + 0.12 * world._h(bbl + ":light")
	var w: float = 0.035 * (world._h(bbl + ":warm") - 0.5)
	return Color(v * (1.0 + w), v, v * (1.0 - w))


# The town's lots, before any building asks which of its sides are streets.
func lots(rings: Dictionary) -> void:
	designs.clear()
	of.clear()
	roofs.clear()
	mine.clear()
	roofs_now.clear()
	_landmarks.clear()
	if lib == null: return
	for k in lib.designs(): designs[k] = true
	var ids := PackedStringArray()
	var all := []
	for bbl in rings:
		ids.append(bbl)
		all.append(rings[bbl])
	lib.set_lots(ids, all)


const PAVED := 0.155          # metres: the block's own paving lies at 0.14


const COVERED := 0.58         # the least share of its footprint a design covers: what is left of a wedge is planted
const PLAZA := 0.42           # the same of a signature tower, whose plaza is the rest
const SLIM := 5.0             # the most a design is as long as it is wide
const MOST := 6               # buildings on one lot


# Where design `key` stands on lot `bbl`, whose building may cover `ring`: lib.seat.
func _plot(key: String, bbl: String, ring: PackedVector2Array, site: PackedVector2Array) -> Dictionary:
	if not TOWERS.has(key): return lib.seat(bbl, ring, 0.15, site)
	return lib.tower(bbl, ring, 0.15, site, TOWERS[key][1], TOWERS[key][2])


# How many buildings of design `key` with `floors` floors stand on the plot `s`, across and deep: one, or on a lot too long
# for one several, with planted ways between them. Where it does not fit, what is in its way, for the Build desk
# (src/godot/masonDesign.ts Bar): ["from" or "to", floors], ["width", metres], ["large", metres] or ["shape", 0].
func _room(key: String, s: Dictionary, floors: int) -> Array:
	var tower: Array = TOWERS.get(key, [])
	var fit: Array = [tower[0], tower[1], tower[3], tower[4]] if not tower.is_empty() else FITS.get(key, ANY)
	if floors < int(fit[2]): return ["from", int(fit[2])]
	if floors > int(fit[3]): return ["to", int(fit[3])]
	if s.is_empty(): return ["shape", 0]
	if not tower.is_empty():
		var low := ceili(sqrt(s.w * s.d) * tower[5])
		var high := floori(minf(s.w, s.d) * tower[6])
		if minf(s.w, s.d) < tower[0]: return ["width", tower[0]]
		if s.fill < PLAZA: return ["large", tower[1]] if maxf(s.w, s.d) > tower[1] - 0.5 else ["shape", 0]
		return ["from", low] if floors < low else (["to", high] if floors > high else [Vector2i.ONE])
	if s.fill < COVERED: return ["shape", 0]
	var p: Dictionary = lib.parts(s.w, s.d, minf(fit[1], minf(s.w, s.d) * SLIM))
	var least := minf(p.w, p.d)
	if p.n.x * p.n.y > MOST: return ["large", fit[1]]
	if least < fit[0]: return ["width", fit[0]]
	if fit.size() > 4 and floors * 3.6 > least * float(fit[4]): return ["to", floori(least * float(fit[4]) / 3.6)]
	return [p.n]


# The designs and signature towers that stand on a lot at this height ("fits": their keys), and what is in the way of the
# others ("bars": key -> _room).
func fitting(bbl: String, ring: PackedVector2Array, floors: int, site := PackedVector2Array()) -> Dictionary:
	var out := {"fits": [], "bars": {}}
	if not on(): return out
	var asked := hash([bbl, ring, site])
	if _asked != asked:
		_asked = asked
		var plain: Dictionary = lib.seat(bbl, ring, 0.15, site)      # (one plot for every plain design)
		for k in FITS: _plots[k] = plain
		for k in TOWERS: _plots[k] = _plot(k, bbl, ring, site)
	for k in _plots:
		if not designs.has(k): continue
		var room := _room(k, _plots[k], floors)
		if room[0] is Vector2i: out.fits.append(k)
		else: out.bars[k] = room
	return out

var _asked := 0        # the lot last asked for (the desk asks again for every floor)
var _plots := {}       # and where each of them stands on it


# Design `key` on lot `bbl`, whose building may cover `ring`: its dictionary, or {} when it does not fit there.
# `site` is the outline of a site put together from several lots.
func seat(key: String, bbl: String, ring: PackedVector2Array, floors: int, picks := {}, site := PackedVector2Array()) -> Dictionary:
	if not on() or not designs.has(key): return {}
	var s := _plot(key, bbl, ring, site)
	var room := _room(key, s, floors)
	if not room[0] is Vector2i: return {}
	var parts: Vector2i = room[0]
	var out := {"key": key, "w": s.w, "d": s.d, "x": s.x, "y": s.y, "rot": s.rot, "quad": s.quad, "corner": s.corner, "floors": floors, "tone": _tone(bbl),
		"parts": parts, "mixed": not picks.has("shape"), "yards": s.rest}
	for part in ["shape", "ground", "finish"]:
		if TOWERS.has(key) and part != "finish": out[part] = 1      # (a signature tower has one shape and one street level)
		else: out[part] = int(picks[part]) if picks.has(part) else _one_of_three(COMMON.get(key, []) if part == "finish" else [], world._h(bbl + ":" + part))
	out["roof"] = str(picks.get("roof", "")).replace("none", "")
	var size: Dictionary = lib.measure(out)
	out["z"] = PAVED - float(size.get("pave", 0.0))              # its own paving just over the block's
	out["h"] = float(size.get("top", float(out.floors) * 3.6))   # its highest point
	out["trays"] = size.get("roofs", [])                         # its free roofs, in its own metres,
	out["eaves"] = float(size.get("eaves", 0.0))                 # or the height of the one it finishes itself
	out["doors"] = size.get("doors", PackedVector2Array())       # and its doors, the main one first,
	out["boards"] = size.get("boards", [])                       # and the boards over its shops [x, y, z, face, w, h]
	return out


# The designed building that stands on a lot now, or {}.
func stands(bbl: String) -> Dictionary:
	if not world.dyn.has(bbl): return of.get(bbl, {})
	return mine.get(bbl, {}) if float(world.dyn[bbl].get("h", 0.0)) > 0.0 else {}


# The upper edge of the design on a lot, for the gold line of a player's own (lot_marks.gd): runs of points in the city's
# own metres. Kept, as it is asked for every month.
var _edges := {}

func edge(b: Dictionary, bbl: String) -> Array:
	var was: Array = _edges.get(bbl, [])
	if was.is_empty() or was[0] != b:
		was = [b, lib.crest(b)]
		_edges[bbl] = was
	return was[1]


# The rooftops of the library's on a lot now, where the old walls stand under them.
func tops(bbl: String) -> Array:
	return roofs_now.get(bbl, []) if world.dyn.has(bbl) else roofs.get(bbl, [])


func topped(bbl: String) -> bool:
	return not tops(bbl).is_empty() or not stands(bbl).is_empty()


# A number that changes when a changed lot gets, moves or loses its rooftop (shell.gd _blocks_stand).
func tops_now() -> int:
	var n := 0
	for bbl in roofs_now:
		for r in roofs_now[bbl]: n += hash([bbl, r.z])
	return n


# a point of a design (its own metres from its middle) in the town, bent as mason/src/out.rs Place::stand bends it
static func spot(b: Dictionary, p: Vector2) -> Vector2:
	var s: float = p.x / b.w + 0.5
	var t: float = p.y / b.d + 0.5
	return b.quad[0] * (1.0 - s) * (1.0 - t) + b.quad[1] * s * (1.0 - t) + b.quad[2] * s * t + b.quad[3] * (1.0 - s) * t


# Its doors in the town, the main one first: [the middle of the threshold, which way the street runs there]. The middle of
# its front where the design names none.
static func doors(b: Dictionary) -> Array:
	var front: Vector2 = (b.quad[1] - b.quad[0]).normalized()
	if b.doors.is_empty(): return [[(b.quad[0] + b.quad[1]) * 0.5, front]]
	return Array(b.doors).map(func(p):
		var side: bool = b.corner and b.w * 0.5 - p.x < p.y + b.d * 0.5
		return [spot(b, p), (b.quad[2] - b.quad[1]).normalized() if side else front])


# The boards over its shops in the town: [middle, height, the way it looks, width, height of the board].
static func boards(b: Dictionary) -> Array:
	return b.boards.map(func(o):
		var at := Vector2(o[0], o[1])
		var along := Vector2(-sin(o[3]), cos(o[3])) * 0.25
		var t := (spot(b, at + along) - spot(b, at - along)).normalized()
		return [spot(b, at), float(b.z) + o[2], Vector2(t.y, -t.x), o[4], o[5]])


# The rooftop on a flat roof at height `top`, [] where none fits: one piece on a roof with four corners, up to three on an
# L or a U. `recipe` goes on the largest, `rest` on the others.
func dress(bbl: String, ring: PackedVector2Array, top: float, recipe: String, rest: String) -> Array:
	var out := []
	if lib == null or ring.size() < 3: return out
	var fill := 0.0
	for s in lib.seats(bbl, ring, 0.7, 3):   # (inside the parapet)
		if minf(s.w, s.d) < 5.5: continue
		fill += s.fill
		out.append({"key": "roof", "w": s.w, "d": s.d, "x": s.x, "y": s.y, "z": top + 0.02, "rot": s.rot, "quad": s.quad, "floors": 1,
			"roof": recipe if out.is_empty() else rest, "tone": _tone(bbl), "top": top + 8.0})
	return out if fill > 0.35 else []


# world.gd _roof_kit: this flat roof gets a rooftop of the library's in place of the old kit
func top(bbl: String, ring: PackedVector2Array, z: float, cls: String, year: int, floors: int) -> bool:
	if lib == null or bbl == "": return false
	var area: float = world._area(ring)
	var r := dress(bbl, ring, z, rooftop(cls, year, floors, area, bbl, world._centroid(ring)), numbered(_ordinary(cls, year, floors, area), bbl))
	if r.is_empty(): return false
	if not roofs.has(bbl): roofs[bbl] = []
	roofs[bbl].append_array(r)
	return true


func has_top(bbl: String, z: float) -> bool:
	for r in tops(bbl):
		if absf(float(r.z) - z) < 0.1: return true
	return false


# world.gd _cell_volume: what the library draws for a volume of the town goes to `whole`, the list of the cell being
# built, and its roof to the reflections' map (`plates`, or null). True when the library draws the volume's walls too.
func stock(b: Dictionary, whole: Array, plates) -> bool:
	var bbl := str(b.bbl)
	if of.has(bbl):
		if float(b.base) < 0.5 and not whole.has(of[bbl]):
			whole.append(of[bbl])
			if plates is Array: plates.append([_ring(of[bbl]), float(of[bbl].h)])
		return true
	for r in roofs.get(bbl, []):
		var off := absf(float(r.z) - float(b.height))
		if (off < 0.1 or (off < 6.0 and int(b.roof) == 1)) and not whole.has(r): whole.append(r)      # (a set-back top may lie lower)
	return false


# A LOT THE GAME CHANGED (a dyn item: src/godot/dynItems.ts). Its building, where a design draws it: the one the player
# picked (`it.mason`), or for a building nobody designed the one a building of the town like it has (`fam`, its wall
# style). {} where the old walls stand.
func built(it: Dictionary, ring: PackedVector2Array, fam: String) -> Dictionary:
	var bbl := str(it.bbl)
	mine.erase(bbl)
	roofs_now.erase(bbl)
	if lib == null: return {}
	var own: Dictionary = it.mason if it.get("mason") is Dictionary else {}
	var floors := int(it.get("floors", 1))
	var key := str(own.get("key", ""))
	var picks := own.duplicate()
	var site: PackedVector2Array = world.lot_ring[bbl] if it.has("site") else PackedVector2Array()
	var was: Dictionary = of.get(bbl, {})
	var same: bool = not was.is_empty() and was.floors == floors and was.year == int(it.get("year", 0))
	if key == "":
		if it.get("sig") is Dictionary or it.get("tiers") is Array or _reworked(it.get("design")) or _named(it.get("design")): return {}
		if same and TOWERS.has(was.key): key = was.key
		else: key = _signature(bbl, ring, floors, int(it.get("year", 2000)), site)
		if key == "": key = pick(str(it.cls), int(it.get("year", 2000)), floors, fam, bbl)
		if key == "": return {}
	# (nobody chose its street level: one with shops or without, as its plan has it; a building of the town keeps its own)
	if not picks.has("ground") and it.has("shops") and not (same and was.key == key): picks["ground"] = street(key, bool(it.shops), bbl)
	picks["roof"] = _picked(str(own.get("roof", "")), bbl)
	if picks.roof == "": picks["roof"] = rooftop(str(it.cls), int(it.get("year", 2000)), floors, world._area(ring), bbl, world._centroid(ring))
	var b := seat(key, bbl, ring, floors, picks, site)
	if not b.is_empty(): mine[bbl] = b
	elif str(own.get("key", "")) != "":
		# (the player's design has no room here: the street's choice stands, as the Build desk says)
		var street_s := it.duplicate()
		street_s["mason"] = {"roof": own.get("roof", "")}
		return built(street_s, ring, fam)
	return b


# a street level of design `key` with shops, or without, by the lot
func street(key: String, shops: bool, bbl: String) -> int:
	var all: Array = SHOPS.get(key, [1, 2, 3])
	if not shops and all.size() < 3: all = [1, 2, 3].filter(func(g): return not SHOPS[key].has(g))
	return all[mini(int(world._h(bbl + ":ground") * all.size()), all.size() - 1)]


# What stands on a lot the game changed, for the Build desk's page (src/godot/masonDesign.ts Stands): a design with its
# options and its largest open roof in metres (none where it finishes every roof itself), or the wall style `fam`.
func shown(bbl: String, fam: String) -> Dictionary:
	var b: Dictionary = mine.get(bbl, {})
	if b.is_empty(): return {"wall": fam}
	var out := {"key": b.key, "shape": b.shape, "ground": b.ground, "finish": b.finish}
	var most := 0.0
	for r in b.trays:
		var w: float = r[2] - r[0]
		var d: float = r[3] - r[1]
		if w * d > most:
			most = w * d
			out["tray"] = [snappedf(w, 0.1), snappedf(d, 0.1)]
	return out


# the parts of an older design that belong to its own walls: such a building keeps them
static func _reworked(d) -> bool:
	return d is Dictionary and d.keys().any(func(k): return k != "facade")


# walls the player picked by name, of a style the game still draws: they stand as picked (one the designs took over goes to
# the design that did)
static func _named(d) -> bool:
	var fam := str(d.get("facade", "")).get_slice("#", 0) if d is Dictionary else ""
	return fam != "" and not FAC.RETIRED.has(fam)


# The rooftop of such a lot where the old walls stand, on its highest flat roof: the player's pick (`it.mason.roof`), or
# what a building of the town like it has. Before the walls are drawn: their roof leaves room for it (has_top). Nothing on
# a lot that was cleared.
func crown(it: Dictionary, ring: PackedVector2Array, z: float, any: bool) -> Array:
	if lib == null or z < 2.0: return []
	var bbl := str(it.bbl)
	var own: Dictionary = it.mason if it.get("mason") is Dictionary else {}
	var recipe := _picked(str(own.get("roof", "")), bbl)
	var area: float = world._area(ring)
	var cls := str(it.cls)
	var year := int(it.get("year", 2000))
	var floors := int(it.get("floors", 1))
	if recipe == "" and any: recipe = rooftop(cls, year, floors, area, bbl, world._centroid(ring))
	if recipe in ["", "none"]: return []
	var r := dress(bbl, ring, z, recipe, numbered(_ordinary(cls, year, floors, area), bbl))
	if not r.is_empty(): roofs_now[bbl] = r
	return r


# Its floors from the ground up as world.gd has a form's tiers: [ring, from, to] in metres of the game's storeys.
func tiers(b: Dictionary, h: float) -> Array:
	var out := []
	var storey: float = h / float(b.floors)
	var all: Array = lib.plates(b, height(b) / float(b.floors))
	for i in all.size():
		var p: Dictionary = all[i]
		# (the first plate of each building on the lot reaches the ground, its last the top)
		var first: bool = i == 0 or int(all[i - 1].to) > int(p.from)
		var last: bool = i == all.size() - 1 or int(all[i + 1].from) < int(p.to)
		out.append([world._ccw(p.ring), 0.0 if first else float(p.from) * storey, h if last else float(p.to) * storey])
	return out


# metres to its highest floor's roof
func height(b: Dictionary) -> float:
	if float(b.get("eaves", 0.0)) > 0.0: return b.eaves
	var z := 0.0
	for r in b.trays: z = maxf(z, r[4])
	return float(b.h) if z <= 0.0 else maxf(z, minf(float(b.h), float(b.floors) * 3.55))


# world.gd _job_site: the walls of a building going up, as far as `up` of `h` metres
func rising(b: Dictionary, up: float, h: float) -> Dictionary:
	var part := b.duplicate()
	part["upto"] = height(b) * up / h
	part["roof"] = ""
	return part


static func _ring(b: Dictionary) -> PackedVector2Array:
	if b.has("quad"): return b.quad
	var f := Transform2D(b.rot, Vector2(b.x, b.y))
	var h := Vector2(b.w, b.d) * 0.5
	return PackedVector2Array([f * -h, f * Vector2(h.x, -h.y), f * h, f * Vector2(-h.x, h.y)])


# The generated town: `vols` is every lot's volumes (world.gd P.buildings, with their rings), lowest first.
func plan(vols: Dictionary) -> void:
	if lib == null or designs.is_empty(): return
	await _towers(vols)
	for bbl in vols:
		if of.has(bbl): continue
		await world.breathe("designs")
		var g: Dictionary = vols[bbl][0]
		var top := 0.0
		for v in vols[bbl]: top = maxf(top, float(v.height))
		var fam: String = world._stock_family(str(g.cls), int(g.year), int(g.floors), int(g.tone), bbl, "", top)
		var key := pick(str(g.cls), int(g.year), int(g.floors), fam, bbl) if _single(vols[bbl]) else ""
		var b := seat(key, bbl, g.r2, int(g.floors)) if key != "" else {}
		if b.is_empty():
			var left := wall(fam)
			if left != fam: world._block_families[bbl] = left
			continue
		_own(bbl, b, g)


# The lower roofs of a stepped building: the open part beside what stands on them, once it is large enough to use.
func decks(vols: Dictionary) -> void:
	if lib == null: return
	for bbl in vols:
		if vols[bbl].size() < 2 or of.has(bbl): continue
		await world.breathe("lower roofs")
		for v in vols[bbl]:
			if int(v.roof) == 1: continue
			var open := [v.r2]
			for u in vols[bbl]:
				if is_same(u, v) or float(u.height) < float(v.height) + 1.0 or float(u.base) > float(v.height) + 0.6: continue
				var left := []
				for p in open: left.append_array(Geometry2D.clip_polygons(p, u.r2))
				open = left
			# (a tower in the middle of its base leaves a ring, which has no room for much)
			if open.is_empty() or open.any(func(p): return Geometry2D.is_polygon_clockwise(p)): continue
			open.sort_custom(func(a, c): return world._area(a) > world._area(c))
			if world._area(open[0]) > 120.0: top(bbl, open[0], float(v.height), str(v.cls), int(v.year), int(v.floors))


# A job that is finished or given up: its own block `from` stays until the block of the town it now belongs to shows what
# stands there, so the building never blinks.
var _leaving := {}

func hand_over(from: String, to: String) -> void:
	if blocks.has(from): _leaving[from] = to


# The buildings of a block: dictionaries for BwMason.draw. An empty list clears it.
func place(key: String, list: Array) -> void:
	_leaving.erase(key)
	if list.is_empty():
		if blocks.has(key):
			if is_instance_valid(blocks[key].node): blocks[key].node.queue_free()
			blocks.erase(key)
		return
	var b: Dictionary = blocks.get(key, {})
	if not b.is_empty() and b.list == list: return      # (only the old walls beside them changed)
	if b.is_empty():
		var node := Node3D.new()
		add_child(node)
		b = {"node": node, "gen": 0, "m": [null, null, null], "fine": null, "mirror": null, "busy": [-1, -1, -1], "old": [false, false, false]}
		blocks[key] = b
	b.list = list
	_gen += 1
	b.gen = _gen
	b.old = [true, true, true]
	var box := AABB()
	for i in list.size():
		var s: Dictionary = list[i]
		var r: float = Vector2(s.w, s.d).length() * 0.5 + 1.5
		var one := AABB(Vector3(s.x - r, 0.0, -s.y - r), Vector3(2.0 * r, float(s.get("top", float(s.get("h", 0.0)) + 14.0)), 2.0 * r))
		for y in s.get("yards", []):
			for p in y: one = one.merge(AABB(Vector3(p.x - 2.0, 0.0, -p.y - 2.0), Vector3(4.0, 9.0, 4.0)))      # (its trees too)
		box = one if i == 0 else box.merge(one)
	b.box = box
	b.mid = box.get_center()
	# (what the camera is close to is drawn again at once, and what stands is seen until then)
	for l in [FAR, MIDDLE, NEAR]:
		if l == FAR or b.m[l] != null: _ask(key, l)


func _ask(key: String, level: int) -> void:
	var b: Dictionary = blocks[key]
	if b.busy[level] == b.gen: return
	b.busy[level] = b.gen
	var id := WorkerThreadPool.add_task(_draw_block.bind(key, level, b.gen, b.list), level == FAR, "a block's designed buildings")
	_tasks[id] = true


# on a worker thread
func _draw_block(key: String, level: int, gen: int, list: Array) -> void:
	var mesh := ArrayMesh.new()
	var fine := ArrayMesh.new()
	for s in lib.draw(list, level):
		var to := fine if s.fine else mesh
		to.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, s.arrays)
		to.surface_set_material(to.get_surface_count() - 1, paint if s.fam == "" else world.wall_mats.get(s.fam, world.wall_mat))
	_lock.lock()
	_done.append([key, level, gen, mesh, fine if fine.get_surface_count() > 0 else null])
	_lock.unlock()


func _node(b: Dictionary, mesh: Mesh) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.custom_aabb = b.box
	b.node.add_child(mi)
	return mi


# what the workers finished takes its place; at most `most` blocks a frame, so none is felt
func _stand(most: int) -> void:
	_lock.lock()
	var got := _done.slice(0, most)
	_done = _done.slice(most)
	_lock.unlock()
	for d in got:
		var b: Dictionary = blocks.get(d[0], {})
		if b.is_empty(): continue
		var level: int = d[1]
		if b.busy[level] == d[2]: b.busy[level] = -1
		if d[2] != b.gen: continue
		for m in [d[3], d[4]]:
			if m != null:
				for i in m.get_surface_count(): triangles[level] += m.surface_get_array_index_len(i) / 3
		if b.m[level] != null: b.m[level].queue_free()
		b.m[level] = _node(b, d[3])
		b.old[level] = false
		b.m[level].gi_mode = GeometryInstance3D.GI_MODE_STATIC if level == FAR else GeometryInstance3D.GI_MODE_DISABLED
		b.m[level].layers = Layers.SMALL
		if level == NEAR:
			if b.fine != null: b.fine.queue_free()
			b.fine = null
			if d[4] != null:
				b.fine = _node(b, d[4])
				b.fine.layers = Layers.SMALL
				b.fine.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				b.fine.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		if level == FAR:
			# the city's reflection has the far shape of every building, near ones too (layers.gd)
			if b.mirror != null: b.mirror.queue_free()
			b.mirror = _node(b, d[3])
			b.mirror.layers = Layers.REFLECTION_ONLY
			b.mirror.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			b.mirror.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			# a finer level of the old list that nobody is drawing again goes with it
			for l in [NEAR, MIDDLE]:
				if b.old[l] and b.m[l] != null and b.busy[l] != b.gen: _drop(b, l)
		_range(b)


func _drop(b: Dictionary, level: int) -> void:
	if b.m[level] != null: b.m[level].queue_free()
	b.m[level] = null
	if level == NEAR and b.fine != null:
		b.fine.queue_free()
		b.fine = null


func _reach() -> Array:
	return REACH.get(world.finish_quality, REACH["high"])


# Each level is drawn from where the finer one ends, as long as the finer one is there. No margins: inside a margin Godot
# keeps what it showed before, and a block that has just been made there showed nothing.
func _range(b: Dictionary) -> void:
	var r := _reach()
	var ends := [r[NEAR] * _lens, r[MIDDLE] * _lens, 0.0]
	var from := 0.0
	for l in 3:
		var mi: MeshInstance3D = b.m[l]
		if mi == null: continue
		mi.visibility_range_begin = from
		mi.visibility_range_end = ends[l]
		from = ends[l]
	if b.fine != null:
		b.fine.visible = r[2] > 0.0
		b.fine.visibility_range_end = maxf(1.0, r[2] * _lens)


func requality() -> void:
	for key in blocks: _range(blocks[key])


func _want(cam: Camera3D) -> void:
	var lens := clampf(grain * tan(deg_to_rad(LENS) * 0.5) / maxf(0.01, tan(deg_to_rad(_wide(cam)) * 0.5)), 0.05, 6.0)
	if absf(lens - _lens) > 0.03 * _lens:
		_lens = lens
		requality()
	var r := _reach()
	var eye := cam.global_position
	var asks := []
	for key in blocks:
		var b: Dictionary = blocks[key]
		var d: float = eye.distance_to(b.mid)
		b.due = b.m[FAR] == null or b.old[FAR]
		for l in [NEAR, MIDDLE]:
			var end: float = r[l] * _lens
			if d < end + AHEAD:
				if b.m[l] == null or b.old[l]:
					b.due = true
					if b.busy[l] != b.gen: asks.append([d + 500.0 * l, key, l])
			elif d > end + KEEP and b.m[l] != null:
				_drop(b, l)
				_range(b)
	for from in _leaving.keys():
		if not blocks.has(_leaving[from]) or not blocks[_leaving[from]].due: place(from, [])
	if asks.is_empty(): return
	asks.sort_custom(func(a, c): return a[0] < c[0])
	var room := maxi(2, OS.get_processor_count() - 2) * 2 - _tasks.size()
	for a in asks:
		if room <= 0: break
		_ask(a[1], a[2])
		room -= 1


static func _wide(cam: Camera3D) -> float:
	if cam.keep_aspect == Camera3D.KEEP_WIDTH: return cam.fov
	var s := cam.get_viewport().get_visible_rect().size
	return rad_to_deg(2.0 * atan(tan(deg_to_rad(cam.fov) * 0.5) * s.x / maxf(1.0, s.y)))


func _reap() -> void:
	for id in _tasks.keys():
		if WorkerThreadPool.is_task_completed(id):
			WorkerThreadPool.wait_for_task_completion(id)
			_tasks.erase(id)


func _process(delta: float) -> void:
	if lib == null or blocks.is_empty(): return
	var t := Time.get_ticks_usec()
	_turn(delta)
	LongFrames.add("designed buildings", t)


func _turn(delta: float) -> void:
	_reap()
	_stand(3)
	_since += delta
	if _since < 0.12: return
	_since = 0.0
	var cam := get_viewport().get_camera_3d()
	if cam != null: _want(cam)
	var gain = world.wall_mat.get_shader_parameter("room_gain")
	if gain is float: paint.set_shader_parameter("lamp_gain", gain)


# Everything the camera needs is there when this returns (the first picture of a town, tests).
func settle(cam: Camera3D = null) -> void:
	if lib == null: return
	for _k in 60:
		for id in _tasks.keys(): WorkerThreadPool.wait_for_task_completion(id)
		_tasks.clear()
		_stand(1 << 20)
		if cam == null: return
		_want(cam)
		if _tasks.is_empty(): return


# The box round what a block shows, for the Build desk's camera.
func bounds(key: String) -> AABB:
	return blocks[key].m[FAR].mesh.get_aabb() if blocks.has(key) and blocks[key].m[FAR] != null else AABB()


func _exit_tree() -> void:
	for id in _tasks.keys(): WorkerThreadPool.wait_for_task_completion(id)
	_tasks.clear()
