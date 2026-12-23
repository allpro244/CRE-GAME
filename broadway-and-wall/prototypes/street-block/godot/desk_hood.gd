# THE BLOCK ROUND A SCHEME (desk_preview.gd): the real streets and buildings about one lot, all in grey, so that the scheme
# stands out among what is there already. Made once for a lot, a little a frame, and kept while the lot stays. Each
# neighbour is a piece by itself: one that stands before the scheme goes down into the ground while the view turns
# (clear_view).
extends Node3D
const World = preload("res://world.gd")
# how far it reaches beyond the lot, in metres, and how many neighbours
const REACH := {"low": [150.0, 45], "medium": [170.0, 60], "high": [240.0, 110]}
const SLICE := 10000          # microseconds a frame for making it
# The greys: the ground by the city's own names for its paints (streets.gd _M), the rest as PAVED. Lawns and water keep a breath of colour.
const PAVED := Color(0.72, 0.72, 0.71)
const GROUND := {"asphalt": Color(0.50, 0.51, 0.52), "alley": Color(0.55, 0.56, 0.56), "gutter": Color(0.55, 0.55, 0.55),
	"white": Color(0.80, 0.80, 0.79), "yellow": Color(0.74, 0.73, 0.68), "kerb": Color(0.80, 0.80, 0.79), "kerbstone": Color(0.80, 0.80, 0.79),
	"grass": Color(0.62, 0.67, 0.58), "marsh": Color(0.62, 0.66, 0.58)}
const WATER := Color(0.60, 0.67, 0.72)
const WALLS := Color(0.74, 0.74, 0.735)
const VEIL := 0.74            # how much of a neighbour is grey: its windows still show

var city: Node3D
var model := World.new()
var bbl := ""
var site := PackedVector2Array()
var middle := Vector2.ZERO    # of the lot, and
var round_lot := 0.0          # how far its corners are from there
var reach := 0.0
var made := false
var houses: Array = []        # [node, node or null, outline points, height, how far it is down now, outline, its roof's]
var plan := []
var _veil := StandardMaterial3D.new()
var _paints := {}


func setup(of: Node3D, lot: String, ring: PackedVector2Array) -> void:
	city = of
	bbl = lot
	site = ring
	for p in ring: middle += p / ring.size()
	for p in ring: round_lot = maxf(round_lot, p.distance_to(middle))
	_veil.albedo_color = Color(WALLS, VEIL)
	_veil.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_veil.cull_mode = BaseMaterial3D.CULL_DISABLED      # (a building site is seen from its inside too)
	_veil.roughness = 1.0
	_veil.metallic_specular = 0.0
	plan = REACH.get(city.finish_quality, REACH.high)
	reach = round_lot + plan[0]
	add_child(model)
	lend(model, city)
	lend_town(model, city)
	model.finish_winter = false
	city._load_sites()                # (a job near by has the city's own cranes, trucks and kerbs)
	for part in ["curb_cells", "site_mats"]: model.set(part, city.get(part))
	model.sites.posed = true
	model.sites.begin(city.sites)
	model.P["lines"] = city.P.get("lines", {})
	model.lot_ring = city.lot_ring
	model.landmark_bbls = city.landmark_bbls
	model.dyn = city.dyn.duplicate()
	if city.streets != null: _ground()
	await _neighbours(ring)
	if gone(): return
	model.mason.settle()          # (their far shapes: grey needs no more)
	while not model.mason._tasks.is_empty() or not model.mason._done.is_empty():      # (the library's workers)
		await get_tree().process_frame
		if gone(): return
	for h in houses:
		for node in [h[0]] + h[0].find_children("*", "GeometryInstance3D", true, false):
			if node is GeometryInstance3D: h[3] = maxf(h[3], (node.global_transform * node.get_aabb()).end.y)
		if h[1] != null:
			for node in h[1].get_children(): h[3] = maxf(h[3], node.mesh.get_aabb().end.y)
	made = true


static func lend(to: Node3D, from: Node3D) -> void:
	to.P = {"buildings":[], "parcels":[]}
	for key in ["trim_mat","roof_mat","site_mat","wall_mat","wall_mats",
			"fam_id","style_info","roofs_mat","cornice_mat","band_mat","awning_mat",
			"lamp_mat","ceramic","pier_metal","prop_meshes","finish_quality","finish_winter"]:
		to.set(key,from.get(key))
	to.finish_meshes = from.finish_meshes.duplicate()
	if not from.bidx.is_empty(): to.bidx = from.bidx
	to.mason.begin(to,from.mason)

static func lend_town(to: Node3D, from: Node3D) -> void:
	for part in ["_block_families","skyline_roofs","top_of_bbl","finishes","lobby_walls","vols_of_bbl","rust_by_bbl","roof_clearance",
			"shop_vac","shop_trades"]: to.set(part,from.get(part))
	to.props_baked = true
	for part in ["of","roofs"]: to.mason.set(part,from.mason.get(part))

func gone() -> bool:
	return not is_inside_tree() or is_queued_for_deletion() or get_parent().is_queued_for_deletion() or not is_instance_valid(city)


var _t := 0
func _breathe() -> void:
	if Time.get_ticks_usec() - _t < SLICE: return
	await get_tree().process_frame
	_t = Time.get_ticks_usec()


# ---------------------------------------------------------------------------------------------------------- the ground
# The city's own ground, kerbs and markings, painted grey.
func _ground() -> void:
	for key in GROUND: _paints[city.streets._M.get(key)] = _grey(GROUND[key])
	for paint in city.water_mats: _paints[paint] = _grey(WATER)
	var paved := _grey(PAVED)
	var here := AABB(Vector3(middle.x - reach, -50.0, -middle.y - reach), Vector3(reach * 2.0, 100.0, reach * 2.0))
	for mi in city.streets.ground_mis:
		if not (mi.global_transform * mi.get_aabb()).intersects(here): continue
		var own := MeshInstance3D.new()
		own.mesh = mi.mesh
		own.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(own)
		own.transform = mi.global_transform
		for i in mi.mesh.get_surface_count():
			own.set_surface_override_material(i, _paints.get(mi.mesh.surface_get_material(i), paved))


static func _grey(tone: Color) -> StandardMaterial3D:
	var out := StandardMaterial3D.new()
	out.albedo_color = tone
	out.roughness = 1.0
	out.metallic_specular = 0.0
	return out


# the lots about, the nearest first
func _lots_within(far: float) -> Array:
	var out := []
	for lot in city.lot_ring:
		var ring: PackedVector2Array = city.lot_ring[lot]
		if ring.is_empty(): continue
		var d := INF
		for p in ring: d = minf(d, p.distance_to(middle))
		if d < far: out.append([d, lot])
	out.sort()
	return out.map(func(o): return o[1])


# ------------------------------------------------------------------------------------------------------ the neighbours
func _neighbours(ring: PackedVector2Array) -> void:
	_t = Time.get_ticks_usec()
	for lot in _lots_within(reach):
		if houses.size() >= int(plan[1]): break
		if lot == bbl: continue
		var theirs: PackedVector2Array = city.lot_ring[lot]
		var at := Vector2.ZERO
		for p in theirs: at += p / theirs.size()
		if Geometry2D.is_point_in_polygon(at, ring): continue      # (a site of several lots)
		_house(lot)
		await _breathe()
		if gone(): return
	for key in city.vols_by_cell:       # (what the town has on no lot: its civic buildings)
		for v in city.vols_by_cell[key]:
			if str(v.bbl) != "" or v.r2.is_empty() or v.r2[0].distance_to(middle) > reach: continue
			_piece("public%d" % houses.size(), [v], v.r2, float(v.height))
			await _breathe()
			if gone(): return


func _house(lot: String) -> void:
	var it: Dictionary = city.dyn.get(lot, {})
	if not it.is_empty() and float(it.get("h", 0.0)) <= 0.0: return
	if it.is_empty() and city.landmark_bbls.has(lot):
		for node in city.find_children("landmark_*_" + lot, "MeshInstance3D", true, false):
			var own := MeshInstance3D.new()
			own.mesh = node.mesh
			add_child(own)
			own.transform = node.global_transform
			_stands(own, null, city.lot_ring[lot], node.mesh.get_aabb().end.y)
		return
	var vols: Array = [] if not it.is_empty() else city.vols_by_cell.get(city.cell_of_bbl.get(lot, ""), []).filter(func(b): return str(b.bbl) == lot)
	if it.is_empty() and vols.is_empty(): return
	var tall := float(it.get("h", 0.0))
	for v in vols: tall = maxf(tall, float(v.height))
	model.cell_of_bbl[lot] = lot
	_piece(lot, vols, city.lot_ring[lot], tall)


# One building, a cell of its own in the little town.
func _piece(key: String, vols: Array, ring: PackedVector2Array, tall: float) -> void:
	model.vols_by_cell[key] = vols
	model.dyn_props.clear()
	model._build_cell(key)
	var chunk: MeshInstance3D = model.chunks[key]
	var whole: Node3D = null
	if model.mason.blocks.has(key): whole = model.mason.blocks[key].node
	_stands(chunk, whole, ring, tall)


func _stands(node: Node3D, whole: Node3D, ring: PackedVector2Array, tall: float) -> void:
	var line := PackedVector2Array()
	for i in ring.size():
		var a := ring[i - 1]
		var n := maxi(1, ceili(a.distance_to(ring[i]) / 5.0))
		for k in n: line.append(a.lerp(ring[i], float(k) / n))
	houses.append([node, whole, line, tall, 0.0, ring, tall])
	# (a finer shape of it is drawn once the eye comes near: that one comes in grey too)
	if whole != null: whole.child_entered_tree.connect(_grey_late.bind(whole), CONNECT_DEFERRED)


func _grey_late(part, whole) -> void:
	if is_instance_valid(part) and is_instance_valid(whole): _grey_over(part, whole.get_meta("sunlit", true))


func _grey_over(node: Node, casts: bool) -> void:
	for part in [node] + node.find_children("*", "GeometryInstance3D", true, false):
		if not part is GeometryInstance3D: continue
		if not part.has_meta("casts"):
			part.set_meta("casts", part.cast_shadow)
			part.material_overlay = _veil
		part.cast_shadow = part.get_meta("casts") if casts else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


# ------------------------------------------------------------------------------------------- NOTHING BEFORE THE BUILDING
# What stands between the eye and the scheme goes down until it is under the line of sight to the scheme's foot. It is a
# steady measure of where the eye is, so nothing jumps as the view turns: from the eye the scheme fills an angle, and in each
# direction of it begins at a distance. A neighbour that touches it goes little by little as the eye comes round to the wall
# behind it.
const SLITS := 72
var _near := PackedFloat32Array()     # metres to the scheme, by direction,
var _bare := PackedFloat32Array()     # and how squarely its wall is seen there: 0 along it, 1 from about 15 degrees on
var _from := Vector2.ZERO
var _eye := 0.0
var _ahead := 0.0             # the direction of its middle, and
var _lo := 0.0
var _hi := 0.0                # the angle it fills, from there

func clear_view(eye: Vector3, scheme: PackedVector2Array) -> void:
	var inside := _look(eye, scheme)
	for h in houses:
		var tall: float = h[3]
		var up := tall
		if not inside:
			for p in h[2]: up = minf(up, _under(p, tall))
			# (the eye itself is never in a house)
			var off: float = 0.0 if Geometry2D.is_point_in_polygon(_from, h[5]) else INF
			for p in h[2]: off = minf(off, _from.distance_to(p))
			if off < 24.0: up = minf(up, lerpf(maxf(0.0, _eye - 4.0), tall, smoothstep(5.0, 24.0, off)))
		# (a roof on the ground, or a tank by itself, is no house: one that has begun to go is gone before that)
		up *= lerpf(1.0, smoothstep(3.5, 9.0, up - (tall - h[6])), smoothstep(0.0, 0.2, 1.0 - up / maxf(tall, 0.1)))
		up *= smoothstep(0.15, 0.5, up / maxf(tall, 0.1))      # (and no row of roofs lies before the scheme)
		var down := up - tall if up > 0.05 else -tall - 30.0
		if absf(down - h[4]) < 0.01: continue
		h[4] = down
		for node in [h[0], h[1]]:
			if node == null: continue
			node.position.y = down
			node.visible = up > 0.05


# true when the eye is over the scheme itself
func _look(eye: Vector3, scheme: PackedVector2Array) -> bool:
	_from = Vector2(eye.x, -eye.z)
	_eye = eye.y
	var inside := Geometry2D.is_point_in_polygon(_from, scheme)
	var mid := Vector2.ZERO
	for p in scheme: mid += p / scheme.size()
	_ahead = (mid - _from).angle()
	_lo = INF
	_hi = -INF
	for p in scheme:
		var a := angle_difference(_ahead, (p - _from).angle())
		_lo = minf(_lo, a)
		_hi = maxf(_hi, a)
	_near.resize(SLITS)
	_bare.resize(SLITS)
	for i in SLITS:
		var way := Vector2.from_angle(_ahead + lerpf(_lo, _hi, (i + 0.5) / SLITS))
		_near[i] = INF
		for k in scheme.size():
			var hit = Geometry2D.segment_intersects_segment(_from, _from + way * 2000.0, scheme[k - 1], scheme[k])
			if hit == null or _from.distance_to(hit) > _near[i]: continue
			_near[i] = _from.distance_to(hit)
			_bare[i] = smoothstep(0.0, 0.26, absf(way.cross((scheme[k] - scheme[k - 1]).normalized())))
	return inside


# how high something of `tall` metres may stand at `p`
func _under(p: Vector2, tall: float) -> float:
	var r := maxf(0.1, _from.distance_to(p))
	var a := angle_difference(_ahead, (p - _from).angle())
	var at := clampf((a - _lo) / maxf(0.0001, _hi - _lo) * SLITS - 0.5, 0.0, SLITS - 1.001)
	var d := lerpf(_near[int(at)], _near[int(at) + 1], fmod(at, 1.0))
	if not is_finite(d) or r >= d: return tall
	var before := (d - r) / d                              # 0 at the scheme, 1 at the eye
	var within := minf(a - _lo, _hi - a)                    # how far inside the angle it fills
	var w := smoothstep(-before * (0.2 + 0.3 * before), 0.06 * (1.0 - before) + 0.001, within) * lerpf(_bare[int(at)], 1.0, before)
	return lerpf(tall, minf(tall, _eye * before), w)


# The sun reaches the scheme: what would shade it throws no shadow. `sun` is the way to it. The neighbours get their grey here
# too, over whatever has been drawn of them.
func let_sun(sun: Vector3, scheme: PackedVector2Array) -> void:
	var way := Vector2(sun.x, -sun.z)
	var rise := sun.y / maxf(0.01, way.length())
	way = way.normalized()
	var across := Vector2(-way.y, way.x)
	var lo := INF
	var hi := -INF
	var far := -INF
	for p in scheme:
		lo = minf(lo, p.dot(across))
		hi = maxf(hi, p.dot(across))
		far = maxf(far, p.dot(way))
	for h in houses:
		var casts := true
		for p in h[2]:
			var s: float = p.dot(across)
			if s > lo - 1.0 and s < hi + 1.0 and p.dot(way) > far - 40.0 and h[3] > (p.dot(way) - far) * rise: casts = false
		for node in [h[0], h[1]]:
			if node == null: continue
			node.set_meta("sunlit", casts)
			_grey_over(node, casts)
