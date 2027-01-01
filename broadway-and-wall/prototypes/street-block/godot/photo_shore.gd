# THE TOWN'S OWN SHORE IN THE PHOTOGRAPHIC LOOK (photo_look.gd), from High up. The town's plan lays beach, rock and marsh along the
# water in strips of one width and one tone: from the air a tan ribbon, a grey one, an olive one. Where New York meets its rivers the
# edge is built: straight walls of stone or concrete with a walk behind them, piers, broken stone in places, and
# sand only in a gap. Here a sheet lies over those strips, whose make changes along the water (photo_shore.gdshader paints it), with
# what grows, lies, stands and ties up on it.
# Drawing only: where one walks stays the plan's. streets.gd shows this or what the plain look has there.
extends RefCounted

enum { SAND, ROCKS, GREEN, WALL, REEDS }
const STEP := 3.0            # metres from one cross section to the next
const CHUNK := 84            # cross sections in a mesh: 250 m, each left out by itself when it is off screen
const TOP := 0.07            # the sheet lies this high, over the plan's strips and the line of wrack on them (0.045)
const WATER := -0.7
const COPING := 0.70         # the top of a bulkhead's coping, 1.4 m over the water

var S                        # streets.gd
var _ground := {}            # beach, rock and marsh of the town's plan
var _paved: Array = []       # its streets and blocks: a marsh ends at them
var chains: Array = []       # the shore in runs without a gap, each a list of cross sections (see _run)
var things: Array = []       # what stands on it, as streets.gd's shore_items: [kind, where, yaw, colour, size, height]
var jetties: Array = []      # [foot, way out, metres]
var solid: Array = []        # the docks' sheds, trailers and steel boxes, for who walks there: [middle, along, long, wide, foot, high]


# (the town's plan is let go once the town stands, and a player may choose this look later: the few pieces it needs are kept)
func _init(streets, ground: Dictionary) -> void:
	S = streets
	for kind: String in ["beach", "rock", "marsh"]: _ground[kind] = ground.get(kind, [])
	for poly in ground.get("pavement", []):
		var ring: PackedVector2Array = S.W._ring2(poly["r"][0])
		var box := Rect2(ring[0], Vector2.ZERO)
		for q in ring: box = box.expand(q)
		_paved.append([ring, box])


# The same noise as the shader's (snow.gdshaderinc csn_noise), so that grass stands where it paints grass.
static func _hash(x: float, y: float) -> float:
	var a := fposmod(x * 0.1031, 1.0); var b := fposmod(y * 0.1031, 1.0); var c := a
	var d := a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33)
	a += d; b += d; c += d
	return fposmod((a + b) * c, 1.0)

static func noise(p: Vector2) -> float:
	var i := p.floor(); var f := p - i
	f = f * f * (Vector2(3, 3) - 2.0 * f)
	return lerpf(lerpf(_hash(i.x, i.y), _hash(i.x + 1, i.y), f.x), lerpf(_hash(i.x, i.y + 1), _hash(i.x + 1, i.y + 1), f.x), f.y)


func plan() -> void:
	_mb = S.W.mesh_builder()
	_paint = S.W._flat(Color.WHITE, 0.9, 0.0, true, true)
	_wood = S.W._std("weathered_planks", 2.5, Color(1.52, 1.70, 1.82), 0.9)
	var pieces := []
	for kind: String in _ground:
		for poly in _ground[kind]:
			var flat: Array = poly["r"][0]
			if flat.size() != 8 and not (flat.size() == 10 and flat[0] == flat[8] and flat[1] == flat[9]): continue
			var r := PackedVector2Array()
			for i in range(0, 8, 2): r.append(Vector2(flat[i], flat[i + 1]))
			if S._on_ground((r[0] + r[1]) * 0.5 + r[3].direction_to(r[0]) * 1.5): continue      # (not at the water)
			pieces.append({"kind": kind, "r": r, "chair": kind == "beach" and pieces.size() % 37 == 19, "next": -1, "first": true})
	for i in pieces.size():
		var r: PackedVector2Array = pieces[i].r
		for j in pieces.size():
			var o: PackedVector2Array = pieces[j].r
			if i == j or absf(r[1].x - o[0].x) > 9.0 or r[1].distance_to(o[0]) > 9.0 or r[2].distance_to(o[3]) > 12.0: continue
			pieces[i].next = j
			pieces[j].first = false
			break
	var done := {}
	for turn in 2:
		for i in pieces.size():
			if done.has(i) or (turn == 0 and not pieces[i].first): continue
			var at := i
			var chain := []
			while at >= 0 and not done.has(at):
				done[at] = true
				_sections(chain, pieces[at])
				at = pieces[at].next
			if chain.size() > 3: chains.append(chain)
	var all := []
	for chain in chains:
		_run(chain)
		for s in _stretches(chain): all.append([chain] + s)
	for p in S.piers: _moored.append([p[0], p[0] + p[1] * 50.0, 8.0])
	for chain in chains: _moor(chain)
	for s in all: _dress(s[0], s[1], s[2], s[3])


func _sections(chain: Array, piece: Dictionary) -> void:
	var r: PackedVector2Array = piece.r
	var n := maxi(2, roundi(r[0].distance_to(r[1]) / STEP))
	var box := Rect2(r[0], Vector2.ZERO).expand(r[1]).expand(r[2]).expand(r[3])
	var near := _paved.filter(func(p): return p[1].intersects(box)) if piece.kind == "marsh" else []
	for m in n + 1:
		var f := float(m) / n
		var w := r[0].lerp(r[1], f)
		var end := r[3].lerp(r[2], f)
		var u := 1.0
		while u < w.distance_to(end) and not near.is_empty():
			var q := w.move_toward(end, u)
			if near.any(func(p): return Geometry2D.is_point_in_polygon(q, p[0])):
				end = w.move_toward(end, maxf(u - 3.0, 1.0)); break
			u += 1.0
		if not chain.is_empty() and chain[-1].w.distance_to(w) < 0.4: continue
		chain.append({"w": w, "in": end, "kind": piece.kind, "chair": piece.chair and absf(f - 0.5) * r[0].distance_to(r[1]) < 9.0})


# a cross section: `w` at the plan's water edge, `in` where its strip ends inland, `o` the way out to the water, `deep` from one to the
# other, `run` metres along the shore, `make` what it is, `e` how far out past the plan's edge the sheet begins to fall to the water
func _run(chain: Array) -> void:
	var run := 0.0
	for i in chain.size():
		var c: Dictionary = chain[i]
		if i > 0: run += c.w.distance_to(chain[i - 1].w)
		c.run = run
		c.deep = c.w.distance_to(c.in)
		c.o = (c.w - c.in) / maxf(c.deep, 0.1)
	# (a marsh that stops short of a street takes its neighbours with it, or its sheet would cut the street's corner)
	var deeps := chain.map(func(c): return c.deep)
	for i in chain.size():
		if chain[i].kind != "marsh": continue
		chain[i].deep = minf(deeps[i], minf(deeps[maxi(i - 1, 0)], deeps[mini(i + 1, chain.size() - 1)]))
		chain[i].in = chain[i].w - chain[i].o * chain[i].deep
	var ways := chain.map(func(c): return c.o)
	for i in chain.size(): chain[i].o = (ways[maxi(i - 1, 0)] + ways[i] + ways[mini(i + 1, chain.size() - 1)]).normalized()


# What the shore is made of, in lengths of 15 to 60 m, broken stone to 120 and a bulkhead to 260: by the plan's kind, and by how near
# the houses stand.
func _stretches(chain: Array) -> Array:
	var from := 0
	var was := -1
	var all := []
	while from < chain.size() - 1:
		var q: Vector2 = chain[from].w
		var long: float = 15.0 + 45.0 * S.hsh(q.y, q.x, 432)
		var to := from + 1
		while to < chain.size() - 1 and chain[to].run - chain[from].run < long and chain[to].kind == chain[from].kind: to += 1
		var what := _pick(chain, from, to, was)
		long = [0.0, 30.0, 30.0, 60.0, 0.0][what] + [0.0, 90.0, 50.0, 200.0, 0.0][what] * S.hsh(q.x, q.y, 435)
		if what in [ROCKS, GREEN, WALL] and chain[from].kind != "marsh":
			while to < chain.size() - 1 and chain[to].run - chain[from].run < long and chain[to].kind != "marsh" and not chain[to].chair: to += 1
		if chain.size() - 1 - to < 5: to = chain.size() - 1
		for i in range(from, to + 1):
			chain[i].what = what
			chain[i].make = _own(what)
		# (half of each where two meet, and each its own from 8 m on. What was built ends sooner)
		if was >= 0 and was != what:
			var reach := 3.0 if WALL in [was, what] else 8.0
			for i in range(maxi(from - 4, 0), mini(from + 5, chain.size())):
				var d: float = (chain[i].run - chain[from].run) / reach
				if absf(d) < 1.0: chain[i].make = _own(was).lerp(_own(what), 0.5 + 0.5 * d)
		all.append([from, to, what])
		was = what
		from = to
	for c in chain:
		var n := noise(c.w / 23.0 + Vector2(3.1, 7.7)); var m := noise(c.w / 6.5 + Vector2(9.3, 1.9))
		var k: Color = c.make
		# sand runs out in tongues, stone lies heaped, mud spreads; a bulkhead was built out to one line
		c.e = lerpf(0.3 + 4.2 * n * n + 1.1 * m, 1.4 + 3.0 * m, k.r)
		c.e = lerpf(c.e, 0.4 + 7.0 * n * n + 1.2 * m, k.a)
		c.e = lerpf(c.e, 2.7, smoothstep(0.3, 0.8, k.b))
	return all


static func _own(what: int) -> Color:
	var c := Color(0, 0, 0, 0)
	if what != SAND: c[what - 1] = 1.0
	return c


func _pick(chain: Array, from: int, to: int, was: int) -> int:
	var mid: Dictionary = chain[(from + to) / 2]
	for i in range(from, to + 1): if chain[i].chair: return SAND
	var close := _town_by(mid)
	var h: float = S.hsh(mid.w.x, mid.w.y, 433)
	var odds: Array = {"beach": [0.03, 0.24, 0.11, 0.62, 0.0] if close else [0.08, 0.36, 0.20, 0.36, 0.0],
		"rock": [0.03, 0.42, 0.12, 0.43, 0.0] if close else [0.06, 0.58, 0.16, 0.20, 0.0], "marsh": [0.0, 0.11, 0.20, 0.0, 0.69]}[mid.kind].duplicate()
	if chain[to].run - chain[from].run < 12.0: odds[WALL] = 0.0
	if was >= 0 and was != WALL and mid.kind != "marsh": odds[was] *= 0.25
	h *= odds.reduce(func(a, b): return a + b)
	for k in odds.size():
		h -= odds[k]
		if h < 0.0: return k
	return SAND


# where broken stone lies at a wall's foot
static func _heaped(p: Vector2) -> float: return noise(p / 41.0 + Vector2(7.1, 0.4))


# do houses stand near behind it?
func _town_by(c: Dictionary) -> bool:
	for d: float in [16.0, 26.0, 36.0, 46.0, 56.0, 66.0]: if S._built_at(c.in - c.o * d) > 0.0: return true
	return false


func _put(kind: String, at: Vector2, yaw: float, size := 1.0, z := 0.05, col := Color.WHITE) -> void:
	things.append([kind, at, yaw, col, size, z])


# what grows, lies and stands on a stretch
func _dress(chain: Array, from: int, to: int, what: int) -> void:
	for i in range(from, to):
		var c: Dictionary = chain[i]; var d: Dictionary = chain[i + 1]
		var t: Vector2 = c.w.direction_to(d.w)
		var h: float = S.hsh(c.w.x, c.w.y, 440); var g: float = S.hsh(c.w.y, c.w.x, 441)
		# bushes and young trees where the strip meets the walk, thick on a green stretch, here and there on the others
		for j in roundi(3.0 * c.deep / 14.0) if what == GREEN else roundi(c.deep / 14.0) if what == ROCKS else 1:
			var a: float = S.hsh(c.w.x + j * 3.3, c.w.y, 442); var b: float = S.hsh(c.w.y, c.w.x + j * 1.7, 443)
			var some: float = [0.10, 0.20, 0.62, 0.16, 0.13][what]
			if a > some: continue
			var u: float = c.deep - 1.5 - (c.deep - (1.0 if what == GREEN else 6.0)) * b * (0.95 if what == GREEN else 0.7 if what == ROCKS else 0.3)
			var tall: bool = S.hsh(c.w.y + j, c.w.x, 444) < (0.34 if what == GREEN else 0.45)
			_put(["tree_locust_y", "tree_plane_y", "tree_pear_y"][int((b if tall else a / some) * 2.99)], c.w - c.o * u + t * 3.0 * a / some, a * 90.0, 0.75 + 0.5 * b if tall else 0.42 + 0.3 * b,
				0.05 if tall else -0.55, Color(0.86 + 0.14 * b, 0.96, 0.78))
		if what == ROCKS or (what == WALL and _heaped(c.w) > 0.62) or (what != REEDS and what != WALL and h < 0.16):
			# broken stone, heaped from below the water up the bank; off a bulkhead only at its foot
			for j in 9 if what == ROCKS else 4 if what == WALL else 2:
				var a: float = S.hsh(c.w.x * 1.7 + j * 5.1, c.w.y, 445); var b: float = S.hsh(c.w.y * 1.3, c.w.x + j * 2.3, 446)
				var out_by := lerpf(-3.4, 4.6, b) if what == ROCKS else 3.0 + 1.9 * b if what == WALL else lerpf(-2.0, 3.5, b)
				var size := 0.55 + 1.25 * a * a
				_put("boulder_a" if g + 0.31 * j - floorf(g + 0.31 * j) < 0.6 else "boulder_c", c.w + c.o * out_by + t * 3.0 * S.hsh(a * 99.0, b * 99.0, 447), a * 40.0, size,
					(0.02 if out_by < 1.4 else lerpf(0.0, -0.85, (out_by - 1.4) / 3.4)) - 0.1 * size)
		if what == SAND:
			if h < 0.09: _put("driftwood", c.w - c.o * (2.2 + 3.0 * g), h * 500.0, 0.6 + 0.8 * g, TOP - 0.03)
		if what != WALL and what != REEDS:
			# beach grass from the walk down, as far as the shader paints it
			for j in 7:
				var a: float = S.hsh(c.w.x + j * 7.7, c.w.y, 448); var b: float = S.hsh(c.w.y + j * 3.9, c.w.x, 449)
				var u: float = c.deep - 0.4 - 8.0 * a * a
				var p: Vector2 = c.w - c.o * u + t * 3.0 * b
				if u > 2.0 and grass(p, u, c.deep, 1.0 if what == GREEN else 0.3 if what == ROCKS else 0.0) > 0.45:
					_put("weeddune", p, a * 90.0, 0.7 + 0.9 * b, TOP - 0.03, Color(0.20 + 0.04 * b, 0.215 + 0.03 * a, 0.10))
		if what == REEDS or c.kind == "marsh":
			for j in 18:
				var a: float = S.hsh(c.w.x + j * 7.7, c.w.y, 450); var b: float = S.hsh(c.w.y + j * 3.9, c.w.x, 451)
				var u := lerpf(-c.deep * 0.04, c.deep * 0.9, a)
				var p: Vector2 = c.w - c.o * u + t * 3.0 * b
				if reeds(p) < 0.5: continue
				# (tall ones in stands, low grass between)
				var tall := noise(p / 13.0 + Vector2(6.1, 2.9)) + 0.2 * (a - 0.5) > 0.56
				_put("weedreed" if tall else "weeddune", p, a * 60.0, 0.8 + 0.5 * b if tall else 0.9 + 0.6 * b, 0.03 if u > 0.0 else -0.15, Color(0.18 + 0.07 * b, 0.20 + 0.04 * a, 0.09))
		if what == WALL: _walk(c, d, t, h)
		if c.chair and not chain[maxi(i - 1, 0)].chair: _put("lifeguard", c.w - c.o * 6.5 + t * 8.0, S._yaw_of(-c.o) - PI * 0.5, 1.0, TOP)
	var c: Dictionary = chain[(from + to) / 2]
	var h: float = S.hsh(c.w.x, c.w.y, 455)
	if what == WALL or what == ROCKS:
		# what is left of a landing stage: posts in rows, some of them leaning or gone
		if h < 0.42 and _free(c.w, c.w + c.o * 40.0, 24.0):
			var t: Vector2 = c.o.orthogonal()
			for row in 2 + int(h * 7.0):
				for k in 5 + int(h * 16.0):
					var g: float = S.hsh(k * 1.7 + c.w.x, row * 2.9 + c.w.y, 456)
					if g < 0.22: continue
					_post(c.w + c.o * (6.0 + 2.7 * k + 0.5 * g) + t * (row * 3.1 - 4.0 + 0.5 * g), -0.45 + 1.4 * g * g, Vector2(g - 0.6, h - 0.2) * 0.12)
	elif what == SAND and h < 0.30 and c.kind == "beach" and not c.chair and not _town_by(c):
		var long := 24.0 + 60.0 * h
		jetties.append([c.w - c.o * 4.0, c.o, long])
		for e: Dictionary in chain:      # (the sand gathers on the side it drifts from, and is washed away on the other)
			var along: float = (e.run - c.run) * (1.0 if noise(c.w / 400.0) > 0.5 else -1.0)
			if e.what == SAND and along > -30.0 and along < 42.0: e.e += 8.5 * pow(1.0 - along / 42.0, 2.0) if along > 0.0 else maxf(-2.6 * (1.0 + along / 30.0), minf(0.3 - e.e, 0.0))
		var t: Vector2 = c.o.orthogonal()
		var s := 1.5
		while s < long:
			for side: float in [-1.7, 0.2, 1.9]:
				var a: float = S.hsh(c.w.x + s * 1.3, c.w.y + side * 7.0, 457); var b: float = S.hsh(c.w.y + s * 2.1, c.w.x + side * 3.0, 458)
				if a < 0.18: continue
				var size := 0.8 + 0.9 * b * b
				var high := lerpf(0.95, 0.35, s / long)
				high = lerpf(high, lerpf(WATER, high, 0.55), maxf(absf(side) - 1.1, 0.0) / 1.5)
				_put("boulder_a" if a < 0.6 else "boulder_c", c.w + c.o * (s - 4.0 + 1.2 * (a - 0.5)) + t * (side + 1.1 * (b - 0.5)), a * 60.0, size, high - 0.25 * size)
			s += 1.7


# what stands behind a bulkhead: along a lawn a rail, trees in rows, seats and lamps (the shader paints it by the same number), else
# a yard with what lies about in one
func _walk(c: Dictionary, d: Dictionary, t: Vector2, h: float) -> void:
	var kept := _hash(floorf(c.run / 92.0), 27.0) >= 0.28
	var lawn: bool = absf(fposmod(c.run, 23.0) - 1.5) > 2.2 or _hash(floorf((c.run + 10.0) / 23.0), 41.0) < 0.62
	var n := roundi(c.run / 3.0)
	if roundi(d.run / 3.0) == n: n = -1      # (each number once)
	if c.get("open", false): return      # (the way onto a dock stays free)
	if kept:
		_put("rail", (c.w + d.w) * 0.5 + c.o * (c.e - 0.3), S._yaw_of(t), 1.0, COPING)
		# (trees: for three stretches in five two rows of grown ones, whose crowns meet as on photos of such banks; in the others a row
		# of young ones, one missing here and there, each grown its own way)
		var kind: String = "tree_locust" if _hash(floorf(c.run / 138.0), 8.0) < 0.5 else "tree_plane"
		if c.deep > 10.0 and _hash(floorf(c.run / 69.0), 31.0) < 0.6:
			if n % 3 in [0, 1] and lawn and h > 0.07: _put(kind, c.w - c.o * (c.deep * 0.58 + (5.0 * (n % 3) - 2.5) + 0.9 * (h - 0.5)), h * 300.0, 0.80 + 0.32 * h, 0.06, Color(0.92, 0.98, 0.84))
		elif n % 3 == 0 and lawn and h > 0.16: _put(kind + "_y", c.w - c.o * (c.deep * 0.5 + 0.4 * h), h * 300.0, 0.72 + 0.55 * h, 0.06, Color(0.92, 0.98, 0.84))
		if n % 4 == 1: _put("bench", c.w - c.o * 0.9, S._yaw_of(c.o) - PI * 0.5, 1.0, TOP)
		if n % 8 == 3: _put("lamp", c.w - c.o * 0.6, S._yaw_of(-c.o) + PI * 0.5, 1.0, TOP)
		return
	for row in 3:
		var a: float = S.hsh(c.w.x + row * 11.0, c.w.y, 459)
		var at: Vector2 = c.w - c.o * lerpf(4.5, c.deep - 1.8, (row + 0.5 + 0.5 * (h - 0.5)) / 3.0)
		var bay := 5.9 + 2.75 * row      # (boxes stand in rows, none in another)
		if a < 0.34 and n % 5 == row and bay < c.deep - 1.5: _goods(c.w - c.o * bay, t.rotated(0.04 * (h - 0.5)), TOP)
		elif a > 0.86: _put(["pallet", "tyrepile", "rubble"][int(a * 1000.0) % 3], at, a * 70.0, 1.2, TOP)
		elif a > 0.82 and row == 2: _put("tree_locust_y", at, a * 70.0, 0.9, 0.05)


# How much beach grass grows here, 0 to 1 (photo_shore.gdshader has the same): in drifts from the walk down
static func grass(p: Vector2, u: float, deep: float, green: float) -> float:
	var reach := -2.0 + 15.0 * noise(p / 17.0 + Vector2(5.3, 2.1)) * noise(p / 47.0 + Vector2(1.9, 8.8)) + 7.0 * green
	return smoothstep(-1.2, 1.2, reach - (deep - u) + 3.4 * (noise(p / 3.1) - 0.5))


# and how much reed, in beds of 10 to 30 m with open mud and water between
static func reeds(p: Vector2) -> float:
	var creek := absf(noise(p / 27.0 + Vector2(4.4, 9.7)) + 0.22 * noise(p / 7.0 + Vector2(2.2, 2.2)) - 0.60)
	return smoothstep(0.34, 0.41, 0.62 * noise(p / 19.0 + Vector2(2.7, 4.1)) + 0.38 * noise(p / 6.3 + Vector2(8.1, 3.3)) - 0.3 * (1.0 - smoothstep(0.03, 0.08, creek)))


# THE DOCKS, where the plain look has its own, all of a kind (streets.gd piers: [root, way out, along, length, ferry]). Real ones differ
# in length, width, age and use: a finger of planks with boats along it, a wharf with its shed and a barge, a pier made into a
# park, floats for small boats, and the posts of one that is gone. No two neighbours are alike, and each was built a little askew.
enum { FINGER, WHARF, OLD, PARK, FLOATS }
const DECK := 0.6
var _mb = null                # the docks' mesh, and what was built on the bulkheads
var _paint: Material          # a corner's own colour
var _wood: Material           # planks gone grey in the weather
var _x := Vector2.ZERO        # the dock in hand: its root, and its way out
var _way := Vector2.RIGHT

func docks(piers: Array) -> void:
	_fenders()
	_lighthouse()
	var was := -1
	for p in piers:
		_x = p[0]; _way = p[1]
		var h: float = S.hsh(_x.x, _x.y, 461); var g: float = S.hsh(_x.y, _x.x, 462); var k: float = S.hsh(_x.x, _x.y, 463)
		if p[4]:
			# (the ferry lies on the side away from the nearest other dock)
			var near := Vector2.INF
			for o in piers: if o[0] != p[0] and (near == Vector2.INF or _x.distance_to(o[0]) < _x.distance_to(near)): near = o[0]
			var berth := -1.0 if near != Vector2.INF and (near - _x).dot(_way.orthogonal()) > 0.0 else 1.0
			_finger(p[3], 3.5, h, p[3] - 16.0, berth)
			_put("terminal", _at(p[3] - 6.5), S._yaw_of(_way) - PI * 0.5, 1.0, DECK)
			_put("ferry", _at(p[3] - 18.0, 9.5 * berth), S._yaw_of(_way) - PI * 0.5, 1.0, -0.66)
			was = -1
			continue
		var odds := [0.27, 0.27, 0.17, 0.14, 0.15]
		var gap := 99.0
		for o in piers: if o[0] != p[0]: gap = minf(gap, _x.distance_to(o[0]))
		if gap < 40.0: odds = [0.6, 0.0, 0.4, 0.0, 0.0]      # (no room between them for a barge or floats)
		if was >= 0: odds[was] = 0.0
		h *= odds.reduce(func(a, b): return a + b)
		var what := 0
		while what < 4 and h > odds[what]:
			h -= odds[what]; what += 1
		_way = _way.rotated((g - 0.5) * 0.30 * clampf((gap - 15.0) / 25.0, 0.0, 1.0))
		match what:
			FINGER: _finger(24.0 + 32.0 * k, 1.5 + 1.9 * g, k, 99.0)
			WHARF: _wharf(44.0 + 26.0 * k, 6.2 + 2.0 * g, k, g)
			OLD: _old(30.0 + 34.0 * k, 3.2 + 3.0 * g, k)
			PARK: _park(38.0 + 24.0 * k, 4.6 + 2.0 * g)
			FLOATS: _floats(28.0 + 22.0 * k, g)
		was = what


# WHAT TIES UP ALONG A BULKHEAD. The plan has docks only along its quay; on the rest of its built shore lie these, 50 to 200 m apart where
# houses stand near and 160 to 460 m elsewhere: the same five, a yard of barges moored beside each other, a second ferry's slip and one
# heliport. To look at: where one walks ends at the wall, as it did at the water.
enum { BARGES = 5, SLIP, HELIPORT }
const LONGEST := 82.0           # (boats keep 92 m off: boats.gd OWN and BEND)
var _moored: Array = []         # [root, its far end, half its width]
var _once := {}                 # what a town has one of

# is there room for a dock from `a` to `b`, so far from any other?
func _free(a: Vector2, b: Vector2, off: float) -> bool:
	for m in _moored:
		if a.distance_to(m[0]) < off + m[2] or Geometry2D.get_closest_points_between_segments(a, b, m[0], m[1])[0].distance_to(Geometry2D.get_closest_points_between_segments(a, b, m[0], m[1])[1]) < off * 0.7 + m[2]: return false
	return true


func _moor(chain: Array) -> void:
	var next: float = 15.0 + 60.0 * S.hsh(chain[0].w.x, chain[0].w.y, 483)
	for i in range(4, chain.size() - 4):
		var c: Dictionary = chain[i]
		if c.run < next or c.what not in [WALL, ROCKS] or c.make[c.what - 1] < 0.95: continue
		var by := _town_by(c)
		var h: float = S.hsh(c.w.x, c.w.y, 484); var g: float = S.hsh(c.w.y, c.w.x, 485); var k: float = S.hsh(c.w.x * 1.3, c.w.y, 486)
		next = c.run + 9.0      # (no room here: a little further on)
		var odds := [0.20, 0.17, 0.20, 0.13, 0.13, 0.09, 0.04, 0.04] if by else [0.12, 0.10, 0.58, 0.06, 0.0, 0.14, 0.0, 0.0]
		if c.what == ROCKS: odds = [0.30, 0.0, 0.55, 0.15, 0.0, 0.0, 0.0, 0.0]
		if _once.has(HELIPORT): odds[HELIPORT] = 0.0
		if _once.has(SLIP): odds[SLIP] = 0.0
		if _once.has("was"): odds[_once.was] *= 0.15
		h *= odds.reduce(func(a, b): return a + b)
		var what := 0
		while what < 7 and h > odds[what]:
			h -= odds[what]; what += 1
		var long: float = [30.0 + 44.0 * k * k, 46.0 + 36.0 * k, 34.0 + 46.0 * k, 44.0 + 36.0 * k, 30.0 + 24.0 * k, 32.0 + 14.0 * k, 58.0, 64.0][what]
		var half: float = [1.5 + 1.9 * g, 6.2 + 4.0 * g, 3.2 + 4.0 * g, 4.6 + 4.5 * g, 9.5, 46.0, 14.0, 13.0][what]
		_way = c.o.rotated((g - 0.5) * 0.24 if what != BARGES else 0.0)
		_x = c.w + c.o * (c.e - 0.6)
		if not _free(_x, _at(long), 26.0): continue
		# (open water all the way, and some beyond)
		var ashore := false
		for f: float in [0.12, 0.4, 0.7, 1.0, 1.35]: for side: float in [-1.0, 0.0, 1.0]: ashore = ashore or S._on_ground(_at(maxf(long * f, 9.0), side * (half + 3.0)))
		if ashore: continue
		match what:
			FINGER: _finger(long, half, k, 99.0)
			WHARF: _wharf(long, half, k, g)
			OLD: _old(long, half, k)
			PARK: _park(long, half)
			FLOATS: _floats(long, g)
			BARGES: _yard(c, k, g)
			SLIP:
				_finger(long, 3.5, k, long - 16.0, 1.0 if g < 0.5 else -1.0)
				_put("terminal", _at(long - 6.5), S._yaw_of(_way) - PI * 0.5, 1.0, DECK)
				_put("ferry", _at(long - 18.0, 9.5 if g < 0.5 else -9.5), S._yaw_of(_way) - PI * 0.5, 1.0, -0.66)
			HELIPORT: _heliport(long, half)
		_once[what] = true
		_once.was = what
		_moored.append([_x, _at(long), half])
		if what != BARGES:
			for e: Dictionary in chain: if absf(e.run - c.run) < minf(half, 4.0) + 1.5: e.open = true
		next = c.run + (50.0 + 150.0 * S.hsh(c.w.y, c.w.x, 487) if by else 160.0 + 300.0 * S.hsh(c.w.y, c.w.x, 487))


# barges that wait for work, two or three abreast along the wall, tied to posts
func _yard(c: Dictionary, k: float, g: float) -> void:
	var t := _way.orthogonal()
	for row in 1 + int(k * 2.99):
		for s: float in [-1.0, 1.0]:
			var a: float = S.hsh(c.w.x + row * 13.0, c.w.y + s, 488)
			if a < 0.24 and (row > 0 or s > 0.0): continue
			var long := 27.0 + 15.0 * a
			_barge(_at(7.6 + 11.3 * row + a, s * (long * 0.5 + 1.6 + 2.0 * a)), t.rotated(0.02 * (a - 0.5)), long, fposmod(a * 7.3 + g, 1.0))
	for s: float in [-1.0, 0.0, 1.0]: for j in 3: _post(_at(1.4 + 0.25 * j, s * 40.0 + 0.4 * (j - 1)), 1.1 + 0.2 * j, (_way * 0.4 + t * 0.3 * (j - 1)) * 0.2)


# THE LIGHTHOUSE. The plan has one off the town's point, in stages of a few metres like a stack of boxes, each with its cornice: from
# the air a pile of orange lampshades in the river. Here it gets a coat of its own, a round tower of grey stone that draws in toward
# the top, a gallery, a dark lantern and its dome, on a foot of broken stone; of the boxes inside nothing shows.
func _lighthouse() -> void:
	var at := Vector2.INF
	var wide := 0.0
	var high := 0.0
	for b in S.P["buildings"]:
		if not str(b.get("deco", "")).begins_with("light"): continue
		if at == Vector2.INF:
			at = Vector2.ZERO
			for q in b.ring: at += Vector2(q[0], q[1]) / b.ring.size()
			for q in b.ring: wide = maxf(wide, at.distance_to(Vector2(q[0], q[1])))
		high = maxf(high, float(b.height))
	if at == Vector2.INF: return
	var u := high / 38.2
	var stone := Color(0.33, 0.315, 0.285); var iron := Color(0.060, 0.063, 0.060); var copper := Color(0.085, 0.080, 0.070)
	var foot: Array = range(21).map(func(e): return 0.85 + 0.35 * S.hsh(e % 20, 3.0, 484))
	_turn(at, [[wide + 6.5, -1.3], [wide + 2.6, 0.35], [wide + 1.2, 0.5]], Color(0.125, 0.118, 0.106), foot)
	var shell := []
	for k in 9: shell.append([(wide + 1.15) * (1.0 - 0.455 * k / 8.0), 32.0 * u * k / 8.0])
	_turn(at, shell, stone)
	var t := (wide + 1.15) * 0.545
	_turn(at, [[t, 30.6 * u], [6.0 * u, 31.9 * u], [6.0 * u, 34.0 * u], [3.5 * u, 34.05 * u]], stone * 0.9)
	_turn(at, [[5.9 * u, 34.0 * u], [5.9 * u, 35.0 * u]], iron * 1.5)
	_turn(at, [[3.5 * u, 34.0 * u], [3.5 * u, 37.0 * u]], iron)
	_turn(at, [[4.5 * u, 36.8 * u], [4.35 * u, 38.4 * u], [3.5 * u, 39.5 * u], [1.9 * u, 40.5 * u], [0.5 * u, 41.0 * u], [0.45 * u, 41.9 * u], [0.02, 42.3 * u]], copper)
	for k in 5:      # its windows, one over the other round the stair
		var w := Vector2.from_angle(1.3 + 1.1 * k); var z := (4.5 + 5.6 * k) * u
		var r := (wide + 1.15) * (1.0 - 0.455 * z / (32.0 * u)) + 0.04
		_side(_paint, at + w * r - w.orthogonal() * 0.45, at + w * r + w.orthogonal() * 0.45, z, z + 1.7, at, Color(0.03, 0.032, 0.035))


# something round: `shape` [half its width, height] from the foot up, twenty sides
func _turn(at: Vector2, shape: Array, col: Color, ragged := []) -> void:
	for k in shape.size() - 1:
		var lo: Array = shape[k]; var hi: Array = shape[k + 1]
		var own: Color = col * (0.94 + 0.12 * S.hsh(k, lo[1], 485))
		for e in 20:
			var a := Vector2.from_angle(TAU * e / 20.0); var b := Vector2.from_angle(TAU * (e + 1) / 20.0)
			var ra: float = ragged[e] if not ragged.is_empty() else 1.0
			var rb: float = ragged[e + 1] if not ragged.is_empty() else 1.0
			var p := [at + a * lo[0] * ra, at + b * lo[0] * rb, at + b * hi[0] * rb, at + a * hi[0] * ra]
			var m := (a + b).normalized()
			var n := Vector3(m.x * (hi[1] - lo[1]), lo[0] - hi[0], -m.y * (hi[1] - lo[1])).normalized()
			_mb.quad(_paint, Vector3(p[0].x, lo[1], -p[0].y), Vector3(p[1].x, lo[1], -p[1].y), Vector3(p[2].x, hi[1], -p[2].y), Vector3(p[3].x, hi[1], -p[3].y), n, [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], Vector2.ZERO, own)


# A flat deck for helicopters, as three stand along Manhattan's rivers: a low house at its root, three circles to land on
func _heliport(long: float, half: float) -> void:
	_deck(-3.0, 15.0, half * 0.55, S._M["land"])
	_deck(14.5, long, half, S._M["land"])
	_shed(_at(6.0, half * 0.1), _way, 11.0, 6.4, 3.4, _paint, Color(0.43, 0.43, 0.41), 1.0)
	var line := Color(0.46, 0.45, 0.42)
	for e: Array in [[15.0, -1.0, long - 0.5, -1.0], [15.0, 1.0, long - 0.5, 1.0], [long - 0.5, -1.0, long - 0.5, 1.0]]:
		var a := _at(e[0], e[1] * (half - 0.5)); var b := _at(e[2], e[3] * (half - 0.5)); var n := (b - a).orthogonal().normalized() * 0.16
		_flat_quad(_paint, a - n, b - n, b + n, a + n, DECK + 0.02, Color(0.42, 0.29, 0.05))
	for j in 3:
		var mid := _at(23.0 + 16.0 * j, 0.0)
		for q in 28:
			var a := Vector2.from_angle(TAU * q / 28.0); var b := Vector2.from_angle(TAU * (q + 1) / 28.0)
			_flat_quad(_paint, mid + a * 6.3, mid + b * 6.3, mid + b * 6.8, mid + a * 6.8, DECK + 0.02, line)
		var u := _way; var v := _way.orthogonal()
		for bar: Array in [[-1.1, 0.0, 0.22, 1.9], [1.1, 0.0, 0.22, 1.9], [0.0, 0.0, 1.1, 0.22]]:
			var m: Vector2 = mid + v * bar[0]
			_flat_quad(_paint, m - v * bar[2] - u * bar[3], m + v * bar[2] - u * bar[3], m + v * bar[2] + u * bar[3], m - v * bar[2] + u * bar[3], DECK + 0.02, line)


# a spot on the dock in hand: metres out from its root, and to its side
func _at(out_by: float, side := 0.0) -> Vector2: return _x + _way * out_by + _way.orthogonal() * side


func _flat_quad(mat: Material, a: Vector2, b: Vector2, c: Vector2, d: Vector2, z: float, col := Color.WHITE) -> void:
	_mb.quad(mat, Vector3(a.x, z, -a.y), Vector3(b.x, z, -b.y), Vector3(c.x, z, -c.y), Vector3(d.x, z, -d.y), Vector3.UP, [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], Vector2.ZERO, col)


func _side(mat: Material, a: Vector2, b: Vector2, z0: float, z1: float, middle: Vector2, col := Color.WHITE) -> void:
	var n := (b - a).orthogonal().normalized()
	if n.dot((a + b) * 0.5 - middle) < 0.0: n = -n
	_mb.quad(mat, Vector3(a.x, z0, -a.y), Vector3(b.x, z0, -b.y), Vector3(b.x, z1, -b.y), Vector3(a.x, z1, -a.y), Vector3(n.x, 0, -n.y), [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], Vector2.ZERO, col)


# a deck from `from` to `to` metres out, `half` to either side of `side`, on posts
func _deck(from: float, to: float, half: float, top: Material, side := 0.0, z := DECK, thick := 0.45, posts := true) -> void:
	if from < 0.0:      # (from the walk a ramp goes up to it: cut off square it lay there like a box)
		var g := [_at(from - 0.6, side - half), _at(from - 0.6, side + half), _at(-0.7, side + half), _at(-0.7, side - half)]
		var v := []
		for i in 4: v.append(Vector3(g[i].x, TOP + 0.02 if i < 2 else z, -g[i].y))
		var flat := [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO]
		_mb.quad(top, v[0], v[1], v[2], v[3], Vector3(-_way.x * (z - TOP), -0.1 - from, _way.y * (z - TOP)).normalized(), flat, Vector2.ZERO, Color.WHITE)
		for s: float in [1.0, -1.0]:
			var low: Vector3 = v[1] if s > 0.0 else v[0]
			var high: Vector3 = v[2] if s > 0.0 else v[3]
			var aside := _way.orthogonal() * s
			_mb.quad(S._M["fascia"], low, Vector3(high.x, low.y, high.z), high, low, Vector3(aside.x, 0.0, -aside.y), flat, Vector2.ZERO, Color.WHITE)
		from = -0.7
	var r := [_at(from, side - half), _at(from, side + half), _at(to, side + half), _at(to, side - half)]
	_flat_quad(top, r[0], r[1], r[2], r[3], z)
	var mid := _at((from + to) * 0.5, side)
	for e in 4: _side(S._M["fascia"], r[e], r[(e + 1) % 4], z - thick, z, mid)
	if not posts: return
	var a := maxf(from, 0.0) + 2.0
	while a < to:
		for s: float in [-1.0, 1.0]: _put("pile", _at(a, side + s * (half - 0.25)), a * 3.1 + s, 1.0, z - 0.7)
		a += 3.6 + 0.9 * S.hsh(a, half, 464)


func _box(c: Vector2, along: Vector2, size: Vector3, z: float, col: Color, top := Color.TRANSPARENT, mat: Material = null, roof: Material = null) -> void:
	var u := along * size.x * 0.5; var v := along.orthogonal() * size.z * 0.5
	var r := [c - u - v, c + u - v, c + u + v, c - u + v]
	for e in 4: _side(_paint if mat == null else mat, r[e], r[(e + 1) % 4], z, z + size.y, c, col)
	_flat_quad(_paint if roof == null else roof, r[0], r[1], r[2], r[3], z + size.y, col if top == Color.TRANSPARENT else top)


# a steel box of goods, as ships and trucks carry them
func _goods(at: Vector2, along: Vector2, z: float) -> void:
	var b: float = S.hsh(at.y, at.x, 477)
	var col: Color = [Color(0.100, 0.032, 0.024), Color(0.022, 0.045, 0.088), Color(0.185, 0.185, 0.18), Color(0.205, 0.075, 0.026), Color(0.024, 0.062, 0.042)][int(b * 4.99)]
	var long := 12.2 if b < 0.5 else 6.1
	_box(at, along, Vector3(long, 2.6, 2.44), z + 0.05, col * 0.80, col)
	solid.append([at, along, long, 2.44, z, 2.6])
	# its sides are folded sheet: every other rib catches the light
	var n := roundi(long / 0.58)
	for s: float in [-1.0, 1.0]:
		var side := at + along.orthogonal() * 1.235 * s
		for k in range(0, n, 2): _side(_paint, side + along * (long * (float(k) / n - 0.5) + 0.08), side + along * long * ((k + 1.0) / n - 0.5), z + 0.22, z + 2.48, at, col * 1.15)


# A post of an old dock, or a fender along a quay: dark wood from under the water up to `top`, maybe leaning
func _post(at: Vector2, top: float, lean := Vector2.ZERO) -> void:
	var h: float = S.hsh(at.x * 3.0, at.y * 3.0, 478)
	var u := Vector2.from_angle(h * TAU) * (0.15 + 0.05 * h)
	var r := [u, u.orthogonal(), -u, -u.orthogonal()]
	var tone := Color(0.036, 0.030, 0.024) * (0.7 + 0.6 * h)
	var foot := at - lean * (top + 1.3)
	for e in 4:
		var a: Vector2 = r[e]; var b: Vector2 = r[(e + 1) % 4]; var m := (a + b).normalized()
		_mb.quad(_paint, Vector3(foot.x + a.x, -1.3, -foot.y - a.y), Vector3(foot.x + b.x, -1.3, -foot.y - b.y), Vector3(at.x + b.x, top, -at.y - b.y), Vector3(at.x + a.x, top, -at.y - a.y), Vector3(m.x, 0, -m.y), [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], Vector2.ZERO, tone)
	_flat_quad(_paint, at + r[0], at + r[1], at + r[2], at + r[3], top, tone * 2.6)


# Along a quay, timbers that keep the boats off its stone: a row, a gap, a few that lean together
func _fenders() -> void:
	var run := 0.0
	for e in S._sea_edges:
		var a: Vector2 = e[0]; var b: Vector2 = e[1]; var o: Vector2 = e[2]
		var long := a.distance_to(b)
		var s := 1.0
		while s < long:
			var at := run + s
			var g: float = S.hsh(a.x + s, a.y, 479)
			if noise(Vector2(at / 21.0, 6.0)) > 0.47:
				_post(a.lerp(b, s / long) + o * 0.28, 0.25 + 0.35 * g)
				s += 2.6
			elif g < 0.06:
				for k in 3: _post(a.lerp(b, s / long) + o * (1.0 + 0.25 * k) + a.direction_to(b) * 0.3 * (k - 1), 0.9 + 0.2 * k, (o * 0.5 - a.direction_to(b) * 0.35 * (k - 1)) * 0.25)
				s += 5.0
			else: s += 2.6
		run += long


# a finger of planks, launches along it (none on the side `kept`, nor over the town's ground), a lamp now and then
func _finger(long: float, half: float, h: float, boats_to: float, kept := 0.0) -> void:
	_deck(-2.0, long, half, _wood)
	var a := 7.0
	while a < minf(long - 3.0, boats_to):
		for s: float in [-1.0, 1.0]:
			var g: float = S.hsh(a + _x.x, s * 7.0 + _x.y, 465)
			if g < 0.42 and s != kept and not S._on_ground(_at(a + 3.0 * g, s * (half + 2.1 + g))): _put("boat", _at(a + 3.0 * g, s * (half + 2.1 + g)), S._yaw_of(_way if g < 0.25 else -_way) - PI * 0.5 + (g - 0.2) * 0.25, 0.75 + 0.7 * g, -0.66, S.HULLS[int(g * 97.0) % S.HULLS.size()])
		a += 9.0 + 3.0 * h
	a = 9.0
	while a < long - 2.0:
		_put("lamp", _at(a, half - 0.3), S._yaw_of(-_way.orthogonal()) + PI * 0.5, 1.0, DECK)
		a += 17.0 + 6.0 * h


# A wharf: a wide deck of concrete with a long shed on it, goods and trailers before the doors, and a barge alongside
func _wharf(long: float, half: float, h: float, g: float) -> void:
	_deck(-3.0, long, half, S._M["land"])
	_deck(long - 0.6, long, half - 0.1, _wood, 0.0, DECK + 0.25, 0.25, false)      # (a baulk along the head, for the trucks)
	var side := 1.0 if g < 0.5 else -1.0
	var w := half * 1.15                        # the shed: along one side, a way for trucks along the other
	var l := long * (0.46 + 0.2 * h)
	var c := _at(long * 0.5 + 3.0, side * (half - w * 0.5 - 0.5))
	var brick := h < 0.45
	var wall: Material = S.W._std("red_brick_03", 2.5, Color(0.85, 0.80, 0.76), 0.9) if brick else _paint
	var tint := Color(0.225, 0.225, 0.22) if g < 0.3 else Color(0.060, 0.078, 0.070) if g < 0.6 else Color(0.25, 0.225, 0.18)
	var high := 5.2 + 2.2 * g
	_shed(c, _way, l, w, high, wall, tint if not brick else Color.WHITE, -side)
	# what stands on the deck, one thing behind another
	var taken := 1.5
	for k in 5:
		var a: float = S.hsh(k * 3.1 + _x.x, _x.y, 466); var b: float = S.hsh(_x.y, k * 1.7 + _x.x, 467)
		var half_of := 6.1 if a < 0.40 else 6.9 if a < 0.62 else 1.3
		var x := maxf(5.0 + (long - 12.0) * (k + 0.8 * a) / 5.0, taken + half_of)
		if x + half_of > long - 1.0: continue
		taken = x + half_of + 0.7
		var at := _at(x, -side * (half - 1.9 - 0.7 * b))
		if a < 0.40: _goods(at, _way.rotated(0.04 * (b - 0.5)), DECK)
		elif a < 0.62:
			_box(at, _way, Vector3(13.6, 2.8, 2.55), DECK + 1.05, Color(0.40, 0.40, 0.39))      # (a trailer, on its wheels)
			_box(at - _way * 4.6, _way, Vector3(2.4, 1.0, 2.2), DECK, Color(0.03, 0.03, 0.03))
			solid.append([at, _way, 13.6, 2.55, DECK, 3.8])
		else: _put(["pallet", "tyrepile", "pallet", "rubble"][int(b * 3.99)], at, b * 7.0, 1.2, DECK)
	if h > 0.30: _barge(_at(long * 0.55, -side * (half + 6.4)), _way, 30.0 + 20.0 * g, g)
	for s: float in [-1.0, 1.0]: for k in 3: _put("pile", _at(long + 0.9 + 0.3 * k, s * (half - 1.0 - 0.35 * k)), k * 2.0, 1.25, 0.1)


# A shed with a low gabled roof, its doors on the side `open_to` of the way
func _shed(c: Vector2, along: Vector2, l: float, w: float, high: float, wall: Material, tint: Color, open_to: float) -> void:
	var u := along * l * 0.5; var v := along.orthogonal() * w * 0.5
	var r := [c - u - v, c + u - v, c + u + v, c - u + v]
	for e in 4: _side(wall, r[e], r[(e + 1) % 4], DECK, DECK + high, c, tint)
	solid.append([c, along, l, w, DECK, high])
	var ridge := DECK + high + w * 0.17
	var g3 := func(p: Vector2, z: float) -> Vector3: return Vector3(p.x, z, -p.y)
	for s: float in [-1.0, 1.0]:
		var end: Vector2 = c + u * s
		_mb.tri(wall, g3.call(end - v, DECK + high), g3.call(end + v, DECK + high), g3.call(end, ridge), Vector3(along.x * s, 0, -along.y * s), Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, tint)
		var eave := v * s * 1.06; var over := u * 1.015
		var up := Vector3(v.x * s, 0, -v.y * s).normalized() * 0.32 + Vector3.UP
		_mb.quad(_roof_of(tint), g3.call(c - over + eave, DECK + high - 0.06), g3.call(c + over + eave, DECK + high - 0.06), g3.call(c + over, ridge), g3.call(c - over, ridge), up.normalized())
		# sky lights, row by row
		var k := 4.0
		while k < l - 5.0:
			var a := c - u + along * k
			var lift := Vector3.UP * 0.05
			_mb.quad(_paint, g3.call(a + v * s * 0.72, lerpf(ridge, DECK + high, 0.72)) + lift, g3.call(a + along * 2.1 + v * s * 0.72, lerpf(ridge, DECK + high, 0.72)) + lift, g3.call(a + along * 2.1 + v * s * 0.30, lerpf(ridge, DECK + high, 0.30)) + lift,
				g3.call(a + v * s * 0.30, lerpf(ridge, DECK + high, 0.30)) + lift, up.normalized(), [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], Vector2.ZERO, Color(0.33, 0.35, 0.35))
			k += 6.4
	# doors along the open side, dark where one stands open, and a band of panes above the water on the other
	var out_to := v * open_to * 1.004
	var k := 3.0
	while k < l - 5.0:
		var a := c - u + along * k + out_to
		var g: float = S.hsh(a.x, a.y, 468)
		_side(_paint, a, a + along * 3.8, DECK, DECK + 4.1, c, Color(0.018, 0.018, 0.02) if g < 0.25 else Color(0.20, 0.215, 0.21) if g < 0.7 else Color(0.11, 0.15, 0.17))
		k += 7.2
	out_to = -out_to
	_side(_paint, c - u * 0.94 + out_to, c + u * 0.94 + out_to, DECK + high - 1.9, DECK + high - 0.7, c, Color(0.055, 0.065, 0.07))


var _roofs := {}
func _roof_of(tint: Color) -> Material:
	var which := 0 if tint == Color.WHITE else 1 if tint.r < 0.1 else 2
	if not _roofs.has(which): _roofs[which] = S.W._std("painted_metal_shutter", 3.2, [Color(0.66, 0.66, 0.65), Color(0.84, 0.83, 0.80), Color(0.52, 0.50, 0.47)][which], 0.75)
	return _roofs[which]


func _barge(c: Vector2, along: Vector2, l: float, g: float) -> void:
	var hull := Color(0.125, 0.050, 0.036) if g < 0.5 else Color(0.035, 0.036, 0.038)
	_box(c, along, Vector3(l, 2.4, 10.4), -1.0, hull, Color(0.17, 0.155, 0.135))
	for s: float in [-1.0, 1.0]: _box(c + along.orthogonal() * s * 4.9, along, Vector3(l - 2.0, 0.9, 0.35), 1.4, hull)
	# heaps of sand, stone or scrap down its middle
	var load: Color = [Color(0.27, 0.235, 0.18), Color(0.16, 0.155, 0.145), Color(0.075, 0.07, 0.068)][int(g * 2.99)]
	var k := 5.0
	while k < l - 4.0:
		var q := c + along * (k - l * 0.5)
		q += along.orthogonal() * (S.hsh(q.x, q.y, 481) - 0.5) * 2.2
		var r: float = 2.3 + 2.0 * S.hsh(q.x, q.y, 469); var high: float = (0.30 + 0.28 * S.hsh(q.y, q.x, 470)) * r
		for e in 9:
			var a := Vector2.from_angle(TAU * e / 9.0); var b := Vector2.from_angle(TAU * (e + 1) / 9.0)
			var m := (a + b).normalized()
			_mb.tri(_paint, Vector3(q.x + a.x * r, 1.42, -(q.y + a.y * r)), Vector3(q.x + b.x * r, 1.42, -(q.y + b.y * r)), Vector3(q.x, 1.42 + high, -q.y), Vector3(m.x, r / high, -m.y).normalized(), Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO,
				load * (0.8 + 0.4 * S.hsh(e + q.x, q.y, 471)))
		k += r * (0.75 + 0.6 * S.hsh(q.y, q.x, 482))


# One that is gone: a stump of its deck, then its posts in rows out into the water, some leaning on nothing, a few beams between them
func _old(long: float, half: float, h: float) -> void:
	var stump := 5.0 + 7.0 * h
	_deck(-2.0, stump, half * 0.8, _wood)
	var rows := 3 if half < 4.5 else 4
	for r in rows:
		var side := lerpf(-half, half, float(r) / (rows - 1))
		var a := stump + 1.5
		while a < long:
			var g: float = S.hsh(a * 1.9 + _x.x, r * 5.3 + _x.y, 472)
			if g > 0.10 + 0.5 * a / long * g:
				_post(_at(a + 0.8 * (g - 0.5), side + 0.6 * (S.hsh(a, r, 473) - 0.5)), lerpf(1.3, -0.5, g * minf(1.0, 0.4 + a / long)), Vector2(g - 0.5, S.hsh(r, a, 480) - 0.5) * 0.14)
				if g > 0.80 and r < rows - 1: _box(_at(a, side + half / (rows - 1)), _way.orthogonal(), Vector3(2.0 * half / (rows - 1) + 0.6, 0.3, 0.3), 0.15, Color(0.052, 0.045, 0.037))
			a += 2.9


# a pier made into a park: paving, a lawn down the middle with young trees, seats to the water
func _park(long: float, half: float) -> void:
	_deck(-3.0, long, half, S._M["esplanade"])
	var r := [_at(5.0, -half * 0.42), _at(5.0, half * 0.42), _at(long - 6.0, half * 0.42), _at(long - 6.0, -half * 0.42)]
	_flat_quad(S._M["grass"], r[0], r[1], r[2], r[3], DECK + 0.16)
	for e in 4: _side(S._M["granite"], r[e], r[(e + 1) % 4], DECK, DECK + 0.18, _at(long * 0.5))
	var a := 8.0
	while a < long - 7.0:
		var g: float = S.hsh(a + _x.x, _x.y, 474)
		_put("tree_locust_y" if g < 0.6 else "tree_pear_y", _at(a, (g - 0.5) * half * 0.5), g * 40.0, 0.8 + 0.3 * g, DECK + 0.16, Color(0.95 + 0.1 * g, 1.0, 0.85))
		for s: float in [-1.0, 1.0]: if S.hsh(a, s, 475) < 0.5: _put("bench", _at(a + 3.0, s * (half - 1.5)), S._yaw_of(_way.orthogonal() * s) - PI * 0.5, 1.0, DECK)
		a += 6.0 + 2.5 * g
	a = 1.7
	while a < long - 1.0:
		for s: float in [-1.0, 1.0]: _put("rail", _at(a, s * (half - 0.25)), S._yaw_of(_way), 1.0, DECK)
		a += 3.2
	a = -half + 1.7
	while a < half - 1.0:
		_put("rail", _at(long - 0.25, a), S._yaw_of(_way.orthogonal()), 1.0, DECK)
		a += 3.2


# floats for small boats: a gangway down to them, a walk of planks, fingers to either side
func _floats(long: float, g: float) -> void:
	_deck(-2.0, 5.0, 1.6, _wood)
	_deck(5.0, 14.0, 0.8, _wood, 0.0, 0.1, 0.25, false)
	_deck(13.5, long, 1.3, _wood, 0.0, -0.28, 0.5, false)
	var a := 16.5
	while a < long - 1.0:
		for s: float in [-1.0, 1.0]:
			var b: float = S.hsh(a * 1.3 + _x.x, s * 9.0 + _x.y, 476)
			_deck(a - 0.35, a + 0.35, 3.9, _wood, s * 5.2, -0.30, 0.4, false)
			_put("pile", _at(a, s * 9.3), a, 1.0, 0.2)
			if b < 0.72: _put("boat", _at(a + 2.3, s * 5.9), S._yaw_of(_way.orthogonal() * s) - PI * 0.5 + 0.05 * (b - 0.4), 0.62 + 0.42 * b, -0.66, S.HULLS[int(b * 131.0) % S.HULLS.size()])
		a += 4.7


# For the sea (sea.gdshader): where a wall or broken stone stands in it, 1 on a map of the whole shore, no surf rolls up and no sand
# shines through. The plan calls most of that a beach.
var _edge: ImageTexture
var _edge_at := Vector4.ZERO      # its corner, metres east and north, and its size
func tell_sea(mats: Array, shown: bool) -> void:
	if shown and _edge == null and not chains.is_empty():
		var box := Rect2(chains[0][0].w, Vector2.ZERO)
		for chain in chains: for c: Dictionary in chain: box = box.expand(c.w)
		box = box.grow(60.0)
		_edge_at = Vector4(box.position.x, box.position.y, box.size.x, box.size.y)
		var img := Image.create(512, 512, false, Image.FORMAT_L8)
		var half := Vector2(17.0, 17.0) / box.size * 512.0
		for chain in chains: for c: Dictionary in chain:
			if c.what in [WALL, ROCKS]: img.fill_rect(Rect2i((c.w + c.o * 7.0 - box.position) / box.size * 512.0 - half, half * 2.0), Color.WHITE)
		_edge = ImageTexture.create_from_image(img)
	for m: ShaderMaterial in mats:
		m.set_shader_parameter("shore_built", _edge if shown else null)
		m.set_shader_parameter("built_at", _edge_at if shown else Vector4.ZERO)


# all of it as meshes, each with its materials: the sheets, and what was built (which throws shadows)
var meshes: Array = []
var built: ArrayMesh
func lay() -> void:
	var mat: ShaderMaterial = S._shader("res://photo_shore.gdshader", {})
	for k in [["sand_tex", "coast_sand_01"], ["grass_tex", "grass_ground"]]: mat.set_shader_parameter(k[0], load("res://tex/%s_diff.jpg" % k[1]))
	for m in sheets():
		m.surface_set_material(0, mat)
		meshes.append(m)
	built = _mb.commit()
	_mb = null


# THE SHEET. Nine points to a cross section: the toe under the water, the foot of the slope, the face of a bulkhead (where there is
# none its two points fall together), the top, and four on the flat. UV: metres inland from the top, and along the shore. UV2: how far
# inland the strip ends, and 1 on the face (and see _run_on). Colour: stone, bushes, bulkhead, reeds (what is left is sand).
func sheets() -> Array:
	var out := []
	for chain in chains: _run_on(chain)
	for chain in chains:
		var from := 0
		while from < chain.size() - 1:
			var to := mini(from + CHUNK, chain.size() - 1)
			if chain.size() - 1 - to < 12: to = chain.size() - 1
			var b := _Strip.new()
			for i in range(from, to + 1): _section(b, chain[i])
			out.append(b.mesh())
			from = to
	for n in range(0, jetties.size(), 4):      # (four neighbours to a mesh)
		var b := _Strip.new()
		for j in jetties.slice(n, n + 4): _jetty(b, j)
		out.append(b.mesh())
	return out


# Where a run ends at the next one (a marsh at a beach) the wider goes on over the other for some metres, and ends there in a broken
# line (UV2.y: how far past its end, as a minus). At a quay's corner, or as a bulkhead, it ends square.
func _run_on(chain: Array) -> void:
	for last: bool in [false, true]:
		var c: Dictionary = chain[-1 if last else 0]
		var over := false; var meets := false
		for o in chains: for d: Dictionary in [o[0], o[-1]]:
			if is_same(d, c) or d.w.distance_to(c.w) > (21.0 if d.has("past") else 12.0): continue
			meets = true
			over = c.deep > d.deep + 1.0 or (last and c.deep > d.deep - 1.0)
		if meets and not over:      # (this one a hand lower there, so that the two don't lie in one plane)
			for k in 3: chain[-1 - k if last else k].sunk = [0.022, 0.015, 0.008][k]
		if c.what == WALL or not over: continue
		var t: Vector2 = chain[-2 if last else 1].w.direction_to(c.w)
		for k in 3:
			var d: Dictionary = c.duplicate()
			d.past = 3.0 * (k + 1)
			d.w = c.w + t * d.past; d["in"] = c["in"] + t * d.past
			d.run = c.run + (d.past if last else -d.past)
			if last: chain.append(d)
			else: chain.push_front(d)


class _Strip:
	var v := PackedVector3Array(); var n := PackedVector3Array(); var uv := PackedVector2Array(); var uv2 := PackedVector2Array(); var c := PackedColorArray()
	var across := 0
	func add(p: Vector2, z: float, normal: Vector3, a: Vector2, b: Vector2, col: Color) -> void:
		v.append(Vector3(p.x, z, -p.y)); n.append(normal); uv.append(a); uv2.append(b); c.append(col)
	var ends := {}                      # after these corners another strip begins
	func mesh() -> ArrayMesh:
		var tris := PackedInt32Array()
		for r in range(0, v.size() - across, across):
			if ends.has(r + across): continue
			for k in across - 1:
				var i := r + k
				# (in Godot the front of a triangle goes round clockwise)
				if (v[i + 1] - v[i]).cross(v[i + across] - v[i]).dot(n[i]) < 0.0: tris.append_array([i, i + 1, i + across, i + 1, i + across + 1, i + across])
				else: tris.append_array([i, i + across, i + 1, i + 1, i + across, i + across + 1])
		var a := []; a.resize(Mesh.ARRAY_MAX)
		a[Mesh.ARRAY_VERTEX] = v; a[Mesh.ARRAY_NORMAL] = n; a[Mesh.ARRAY_TEX_UV] = uv; a[Mesh.ARRAY_TEX_UV2] = uv2; a[Mesh.ARRAY_COLOR] = c; a[Mesh.ARRAY_INDEX] = tris
		var m := ArrayMesh.new()
		m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
		return m


func _section(b: _Strip, c: Dictionary) -> void:
	b.across = 9
	var k: Color = c.make
	var wall := smoothstep(0.3, 0.8, k.b)
	var stone := maxf(k.r, wall)
	var e: float = c.e
	var top := lerpf(lerpf(TOP, 0.13, k.r), 0.36 if c.get("open", false) else COPING, wall)
	# (it goes straight down into the water, but where broken stone is heaped against it)
	var foot := lerpf(top, lerpf(-1.3, -0.42, smoothstep(0.58, 0.66, _heaped(c.w))), wall)
	var fall := lerpf(lerpf(0.25, 0.16, k.a), lerpf(0.45, 0.30, wall), stone)      # how steep it goes down from there
	fall /= 1.0 + k.a * (1.9 * noise(c.w / 9.0 + Vector2(1.3, 6.1)) - 0.62 + 0.25 * float(S.hsh(c.w.y, c.w.x, 434)))      # (a marsh's edge has bites and points)
	var toe := (foot + 1.9) / fall
	var o3 := Vector3(c.o.x, 0, -c.o.y)
	var slope := (Vector3.UP + o3 * fall).normalized()
	var deep: float = c.deep + e
	var q: Vector2 = c.w + c.o * e
	var past: float = c.get("past", 0.0)
	var low := Vector2(deep, -past); var face := Vector2(deep, 1)
	var lift: float = 0.012 * past - float(c.get("sunk", 0.0))                     # (over the one it runs on over)
	top += lift; foot += lift
	b.add(q + c.o * toe, -1.9, slope, Vector2(-toe, c.run), low, k)
	b.add(q + c.o * 0.01 * wall, foot, slope, Vector2(0.0, c.run), low, k)
	b.add(q + c.o * 0.01 * wall, foot, o3, Vector2(0.0, c.run), face, k)
	b.add(q, top, o3, Vector2(0.0, c.run), face, k)
	b.add(q, top, Vector3.UP, Vector2(0.0, c.run), low, k)
	b.add(q - c.o * 0.8, top, Vector3.UP, Vector2(0.8, c.run), low, k)
	for f: float in [lerpf(0.3, 0.006, wall), 0.65]:      # (behind a coping the walk lies lower)
		var u := lerpf(0.8, deep, f)
		b.add(q - c.o * u, TOP + lift, Vector3.UP, Vector2(u, c.run), low, k)
	b.add(q - c.o * (deep + 2.4), TOP + lift, Vector3.UP, Vector2(deep + 2.4, c.run), low, k)


# A jetty of broken stone, as they hold the sand of New York's beaches: a low bank out into the water, lower toward its end
func _jetty(b: _Strip, j: Array) -> void:
	b.across = 6
	b.ends[b.v.size()] = true
	var o: Vector2 = j[1]; var t := o.orthogonal(); var long: float = j[2]
	var n := maxi(4, roundi(long / 2.5))
	for i in n + 1:
		var s := long * i / n
		var q: Vector2 = j[0] + o * s
		var end := clampf((long - s) / 5.0, 0.12, 1.0)
		var high := (lerpf(0.95, 0.35, float(i) / n) + 0.35 * (noise(q / 3.0) - 0.5)) * end - 0.9 * (1.0 - end)
		for side: Array in [[-5.2, -1.9], [-2.6, lerpf(WATER, high, 0.55)], [-1.1, high], [1.1, high], [2.6, lerpf(WATER, high, 0.55)], [5.2, -1.9]]:
			var x: float = side[0] * (0.72 + 0.62 * noise(q / 5.0 + Vector2(side[0], 3.0)))
			var up := Vector3(t.x, 0, -t.y) * clampf(side[0] * 0.3, -0.8, 0.8) + Vector3.UP
			b.add(q + t * x, side[1], up.normalized(), Vector2(0.3, s), Vector2(60, 0), Color(1, 0, 0, 0))
