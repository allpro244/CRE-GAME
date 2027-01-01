# The city hero (the Rigger): a cable courier who crosses town on wrist-cast lines.
# The model and its animations come from blender/hero_kit.py (assets/hero/hero.glb).
#
# In walk mode this is the body the player moves. The mouse looks (walk_camera.gd), and everything goes by the view:
#   WASD or arrows   move that way (Shift runs, Ctrl strolls)
#   Space            jump; on a wall, off it
#   right mouse      hold: cast a line to the wall ahead and swing; let go to fly
#   run or jump into a wall: hold on to it. Forward climbs, back climbs down, the sides go along; at the top, onto the roof
# Buildings are the city's own volumes (city.B: footprint ring, y0, y1); no physics engine.
extends Node3D

const Kinds := preload("res://car_kinds.gd")
const GLB := "res://hero/hero.glb"
const LOOPS := ["idle", "walk", "run", "sprint", "wall_run", "fall", "perch", "dive"]
const STATES := ["move", "jump", "fall", "land", "cast_R", "cast_L", "swing_R", "swing_L", "release_flip",
	"wall_run", "perch", "dive"]
const R := 0.32            # body radius against walls
const HEIGHT := 1.8
const G := 9.81 * 1.7      # a little more than Earth: hero games feel floaty at 1 g
const CELL := 16.0
const STEP := 1.0 / 120.0

enum { GROUND, AIR, SWING, WALL }

var model: Node3D
var player: AnimationPlayer
var skeleton: Skeleton3D
var tree: AnimationTree
var playback: AnimationNodeStateMachinePlayback
var city: Node      # city.gd (B, cam, yaw, walk_pitch, drag_r, _keys_blocked, _ground_y)
var active := false
var frozen := false        # posed for a picture: no controller

var pos := Vector3.ZERO    # feet
var vel := Vector3.ZERO
var state := GROUND
var facing := 0.0          # yaw the body faces (radians, Godot: 0 looks -Z)
var grid := {}             # Vector2i -> [volume indices]
var acc := 0.0
var _was := Vector3.ZERO   # pos a step ago
var at := Vector3.ZERO     # where the body is drawn (feet)

# swing
var anchor := Vector3.ZERO
var rope := 0.0
var rope_goal := 0.0       # the reel takes in line until the bottom of the arc clears the street
var side := "R"
var cast_t := 0.0          # seconds since the line left the wrist
var line_on := false
var swing_ok := false      # the line found a wall
var release_t := 9.0
# wall
var wall_n := Vector3.ZERO
var wall_top := 0.0
var wall_t := 0.0
var climbing := false
# landing / anim
var land_t := 9.0
var air_t := 0.0
var perch_check := 0.0
var perched := false
var perch_yaw := 0.0
var perch_gap := 0.0      # metres to the drop when perching: he steps up to the lip first
var bank := 0.0
var look_mod: Node = null
var look_target: Node3D = null
var arm_mods := {}
var arm_target: Node3D = null
var anim_state := "move"

# camera (walk_camera.gd)
var eye := preload("res://walk_camera.gd").new()
var meshes: Array[MeshInstance3D] = []
var _shown := 1.0

# visuals
var cable: MeshInstance3D
var cable_mesh: ImmediateMesh
var hook: MeshInstance3D
var trail: MeshInstance3D
var trail_mesh: ImmediateMesh
var trail_pts: Array = []     # [{p, t}] past wrist positions
var dust: CPUParticles3D
var blob: Decal
var speed_fx: ColorRect
var speed_mat: ShaderMaterial
var held := {}                # keys held by a script (pictures): "W", "jump", "swing" ...
var trace := OS.get_cmdline_user_args().has("--trace")
var ready_reported := false
var frozen_placed := false
var model_ms := 0.0
var sim_t := 0.0


func _ready() -> void:
	_load()


func _load() -> void:
	if model:
		return
	var t0 := Time.get_ticks_usec()
	# read the .glb itself when it is on disk (dev: always the latest build of hero_kit.py),
	# the imported scene otherwise (exported game)
	if FileAccess.file_exists(GLB):
		var doc := GLTFDocument.new()
		var st := GLTFState.new()
		if doc.append_from_file(ProjectSettings.globalize_path(GLB), st) == OK:
			model = doc.generate_scene(st)
	if not model and ResourceLoader.exists(GLB):
		model = (load(GLB) as PackedScene).instantiate()
	if not model:
		push_error("hero: cannot read " + GLB)
		return
	add_child(model)
	model_ms = (Time.get_ticks_usec() - t0) / 1000.0
	player = model.find_child("AnimationPlayer", true, false)
	skeleton = model.find_child("Skeleton3D", true, false)
	if player:
		for n in player.get_animation_list():
			var a := player.get_animation(n)
			a.loop_mode = Animation.LOOP_LINEAR if LOOPS.has(n) else Animation.LOOP_NONE
	for mi in model.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		meshes.append(m)
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		for s in m.mesh.get_surface_count():
			var sm := m.mesh.surface_get_material(s) as StandardMaterial3D
			if sm:
				m.set_surface_override_material(s, _dress(sm))


# the materials Blender exports are plain PBR; here they become the real thing:
# woven suit (hero_suit.gdshader), clearcoated shells, a mirror visor, brighter glow
func _dress(sm: StandardMaterial3D) -> Material:
	var n := sm.resource_name
	if n.begins_with("hero_suit") or n.begins_with("hero_glove"):
		var sh := ShaderMaterial.new()
		sh.shader = load("res://hero_suit.gdshader")
		if n.begins_with("hero_glove"):
			sh.set_shader_parameter("suit", Color(0.09, 0.09, 0.1))
			sh.set_shader_parameter("panels", 0.0)
		return sh
	sm = sm.duplicate()
	sm.rim_enabled = true
	sm.rim = 0.2
	sm.rim_tint = 0.4
	var arm := {
		# coated graphite shell (helmet, chest plate): worn to grey primer on the edges
		"hero_shell": {"base": Color(0.07, 0.08, 0.1), "worn": Color(0.32, 0.33, 0.35), "rough": 0.46, "coat": 0.18, "panel_lines": 1.0},
		# orange armour: chips to pale primer and a little bare metal
		"hero_armour": {"base": Color(0.86, 0.36, 0.1), "worn": Color(0.78, 0.72, 0.62), "rough": 0.48, "coat": 0.12},
		"hero_trim": {"base": Color(0.42, 0.44, 0.47), "worn": Color(0.7, 0.71, 0.72), "rough": 0.38, "metal": 0.3, "coat": 0.1},
		# brushed gunmetal casters and buckles
		"hero_metal": {"base": Color(0.42, 0.44, 0.47), "worn": Color(0.75, 0.76, 0.78), "rough": 0.3, "metal": 1.0, "worn_metal": 1.0, "coat": 0.0, "brushed": 1.0},
	}
	for k in arm:
		if n.begins_with(k):
			var sh := ShaderMaterial.new()
			sh.shader = load("res://hero_armour.gdshader")
			for p in arm[k]:
				sh.set_shader_parameter(p, arm[k][p])
			return sh
	if n.begins_with("hero_glow"):
		sm.emission_energy_multiplier = 3.0
	elif n.begins_with("hero_sole"):
		sm.roughness = 0.92      # rubber
		sm.rim_enabled = false
	elif n.begins_with("hero_visor"):
		sm.metallic = 1.0
		sm.roughness = 0.03
		sm.albedo_color = Color(0.1, 0.13, 0.16)
		sm.clearcoat_enabled = true
		sm.clearcoat = 1.0
		sm.clearcoat_roughness = 0.0
	return sm


func anim_names() -> Array:
	_load()
	return Array(player.get_animation_list()) if player else []


func anim_length(n: String) -> float:
	_load()
	return player.get_animation(n).length if player and player.has_animation(n) else 1.0


# hold one frame of one animation (pictures, contact sheets)
func pose(n: String, t: float) -> void:
	_load()
	if tree:
		tree.active = false
	if not player or not player.has_animation(n):
		return
	player.play(n)
	player.seek(min(t, anim_length(n) - 0.001), true)
	player.pause()


func pose_lift(_n: String) -> float:
	return 0.0


# ------------------------------------------------------------------ walk mode

# `exact`: at that very spot, a step aside at most (walk_drop.gd chose it); else on the pavement nearest it
func begin(c: Node, where: Vector3, exact := false) -> void:
	city = c
	things.hero = self
	var t0 := Time.get_ticks_usec()
	_load()
	var t1 := Time.get_ticks_usec()
	_build_grid()
	_build_props()
	var w = city.get("world")
	footway_ref = w.streets if w != null and w.get("streets") != null and w.streets.has_method("on_footway") else null
	_make_tree()
	_make_fx()
	_make_look()
	if not ready_reported:
		ready_reported = true
		print("HERO ready in %.0f ms (model .glb %.0f ms; grid, furniture, animation tree, effects %.0f ms)" % [
			model_ms + (Time.get_ticks_usec() - t0) / 1000.0, model_ms, (Time.get_ticks_usec() - t1) / 1000.0])
	pos = _clear_spot(where, not exact)
	if trace:
		var n := 0
		for k in props: n += props[k].size()
		print("TRACE begin: %d furniture obstacles; asked for %s, standing at %s" % [n, where, pos])
	_stand()
	_jump_was = false
	active = true
	visible = true
	city.walk_pitch = -0.18


func _stand() -> void:
	pos.y = _support(pos, 3.0)
	_was = pos
	at = pos
	vel = Vector3.ZERO
	_drop_line()
	state = GROUND
	facing = city.yaw
	perched = false
	eye.reset()


# put down somewhere else (walk_drop.gd, the corner map)
func move_to(where: Vector3) -> void:
	pos = _clear_spot(where, false)
	_stand()


func end() -> void:
	active = false
	visible = false
	things.close()
	line_on = false
	if speed_fx:
		speed_fx.visible = false
	if city:
		city.walk_pos = Vector3(pos.x, 0.0, pos.z)
		city.cam.fov = 72.0


func _build_grid() -> void:
	grid.clear()
	for i in city.B.size():
		var box: AABB = city.B[i]["aabb"]
		var c0 := Vector2i(floori(box.position.x / CELL), floori(box.position.z / CELL))
		var c1 := Vector2i(floori(box.end.x / CELL), floori(box.end.z / CELL))
		for cx in range(c0.x, c1.x + 1):
			for cz in range(c0.y, c1.y + 1):
				var k := Vector2i(cx, cz)
				if not grid.has(k):
					grid[k] = []
				grid[k].append(i)


# Street furniture as upright cylinders [centre, radius, base y, height] from streets.gd's
# placements (xf: kind -> cell -> [[Transform3D, Color]]), so the body, the camera and the
# spawn point know about kiosks, shelters, parked cars, trees and posts, not only buildings.
const PROP_SIZE := {   # kind: [radius, height] (metres)
	"subway": [2.4, 3.2], "shelter": [1.7, 2.7], "fountain": [3.0, 1.4], "terminal": [6.0, 6.0],
	"bench": [0.8, 0.9], "planter": [0.6, 0.9], "park_fir": [0.3, 9.0], "signal": [0.2, 4.5],
	"sign": [0.12, 2.8], "busstop": [0.12, 2.9], "post": [0.12, 3.0], "hydrant": [0.25, 0.8], "bin": [0.35, 1.0],
	"bikerack": [0.6, 0.9], "meter": [0.12, 1.3], "barrier": [0.8, 1.0], "bollard": [0.15, 1.0],
	"pile": [0.4, 2.0], "car_": [1.3, 1.5], "tree_": [0.3, 5.0], "namepost": [0.12, 3.4], "park_lantern": [0.2, 4.0], "can": [0.35, 0.8],
}
# a tree's leaves, which the eye goes round and the body walks under: [middle's height, half as wide, half as tall]
const CROWN := {"tree_plane": [5.6, 3.2, 2.5], "tree_plane_y": [4.6, 2.1, 1.8], "tree_locust": [5.4, 4.6, 2.8],
	"tree_locust_y": [4.2, 2.2, 2.1], "tree_pear": [5.7, 1.8, 2.2], "tree_pear_y": [4.2, 1.5, 1.4], "park_fir": [5.6, 2.0, 4.4]}
var crowns := {}          # Vector2i -> [[middle, half as wide, half as tall]]
var props := {}           # Vector2i -> [[Vector2, r, y0, h]]
var footway_ref = null    # streets.gd (on_footway), when the city has one
var things := preload("res://roof_things.gd").new()   # what stands on the roofs near by


# Where a building's volume ends for the walker. A designed one's (shell.gd _designed) goes up to its highest point, a crown or
# a parapet: its roofs lie lower, and what is over the lowest of them is in `things`.
func roof(x: Dictionary) -> float:
	if not x.has("m"):
		return x["y1"]
	var y = x.get("deck")
	if y == null:
		y = minf(float(x["y1"]), deck_of(x["m"]))
		x["deck"] = y
	return y if things.here.is_empty() else things.base_of(x["b"]["bbl"], y)


# the height of a design's main free roof (mason.gd trays), or of the one it finishes itself
static func deck_of(m: Dictionary) -> float:
	var trays: Array = m.get("trays", [])
	if trays.is_empty():
		return float(m.get("z", 0.0)) + (float(m["eaves"]) if float(m.get("eaves", 0.0)) > 0.0 else float(m["h"]))
	var most := 0.0
	for t in trays: most = maxf(most, (t[2] - t[0]) * (t[3] - t[1]))
	var z := 0.0
	for t in trays:
		if (t[2] - t[0]) * (t[3] - t[1]) > most * 0.3: z = maxf(z, t[4])
	return float(m.get("z", 0.0)) + z


var cars_in := 0          # which rows of parked cars those are (streets.gd)

func _build_props() -> void:
	props.clear()
	crowns.clear()
	var w = city.get("world")
	if w == null or w.get("streets") == null:
		return
	var xf: Dictionary = w.streets.xf.duplicate()
	for kind in w.streets.LIFE_CARS: xf[kind] = w.streets.parked(kind)
	var shore: Dictionary = w.streets.shore_xf()
	for kind in shore:
		var cells: Dictionary = xf.get(kind, {}).duplicate()
		for cell in shore[kind]: cells[cell] = cells.get(cell, []) + shore[kind][cell]
		xf[kind] = cells
	for s in w.streets._shore.solid if not shore.is_empty() else []:      # (a shed on a dock is its four walls, a steel box a row of circles)
		var c := Vector2(s[0].x, -s[0].y)
		var u := Vector2(s[1].x, -s[1].y)
		var v := u.orthogonal()
		if s[3] < 4.0: car_circles(c, u, s[2] * 0.5, s[3] * 0.5, s[4], s[5]); continue
		for e: float in [-1.0, 1.0]:
			car_circles(c + v * e * (s[3] * 0.5 - 0.5), u, s[2] * 0.5, 0.5, s[4], s[5])
			car_circles(c + u * e * (s[2] * 0.5 - 0.5), v, s[3] * 0.5, 0.5, s[4], s[5])
	cars_in = w.streets._cars_in
	for kind in xf:
		var size = PROP_SIZE.get(kind)
		if size == null and str(kind).begins_with("car_"):
			size = PROP_SIZE["car_"]
		elif size == null and str(kind).begins_with("tree_"):
			size = PROP_SIZE["tree_"]
		if size == null:
			continue
		for cell in xf[kind]:
			for i in xf[kind][cell].size():
				var it: Array = xf[kind][cell][i]
				var t: Transform3D = it[0]
				var sc: float = t.basis.get_scale().y
				var c := Vector2(t.origin.x, t.origin.z)
				if CROWN.has(kind):
					var leaf: Array = CROWN[kind]
					var k := Vector2i(floori(c.x / CELL), floori(c.y / CELL))
					if not crowns.has(k): crowns[k] = []
					crowns[k].append([t.origin + Vector3(0, leaf[0] * sc, 0), leaf[1] * sc, leaf[2] * sc])
				var entry := [c, float(size[0]) * max(sc, 0.5), t.origin.y, float(size[1]) * max(sc, 0.5)]
				if str(kind).begins_with("car_"):
					if not w.streets.taken_cars.has([kind, cell, i]):
						car_circles(c, Vector2(t.basis.z.x, t.basis.z.z).normalized(), 2.45, 0.93, t.origin.y, Kinds.of(kind)["high"])
				else:
					_add_prop(entry)


# A car is long: circles along it (`way`), which go with it when it is driven off (drive.gd). The fifth entry says the eye
# looks over it (walk_camera.gd): a car or a van is hardly taller than a person, a truck or a bus is a wall.
func car_circles(c: Vector2, way: Vector2, half: float, wide: float, y: float, high: float) -> Array:
	var out := []
	var n := ceili(half / wide) + 1
	for i in n:
		out.append([c + way * (half - wide) * (2.0 * i / (n - 1) - 1.0), wide, y, high, high < 2.2])
		_add_prop(out[-1])
	return out


func drop_circles(list: Array) -> void:
	for e in list:
		props.get(Vector2i(floori(e[0].x / CELL), floori(e[0].y / CELL)), []).erase(e)


# those of the car parked at c
func drop_circles_at(c: Vector2) -> void:
	for dx in [-1, 0, 1]:
		for dz in [-1, 0, 1]:
			var k := Vector2i(floori(c.x / CELL) + dx, floori(c.y / CELL) + dz)
			if props.has(k): props[k] = props[k].filter(func(e): return e[1] != 0.93 or e[0].distance_to(c) > 1.6)


func _add_prop(e: Array) -> void:
	var k := Vector2i(floori(e[0].x / CELL), floori(e[0].y / CELL))
	if not props.has(k):
		props[k] = []
	props[k].append(e)


func _props_near(p: Vector3, r: float) -> Array:
	var out := []
	var c0 := Vector2i(floori((p.x - r) / CELL), floori((p.z - r) / CELL))
	var c1 := Vector2i(floori((p.x + r) / CELL), floori((p.z + r) / CELL))
	for cx in range(c0.x, c1.x + 1):
		for cz in range(c0.y, c1.y + 1):
			out.append_array(props.get(Vector2i(cx, cz), []))
	return out


# how far along o -> o + d * length the first tree's leaves are (length if none, or if it starts among them)
func _leaves(o: Vector3, d: Vector3, length: float) -> float:
	var best := length
	var mid := o + d * length * 0.5
	var r := length * 0.5 + 6.0
	var grown := Vector2(1.2, 1.1) if preload("res://photo_look.gd").has("tones") else Vector2.ONE      # (tree_form.gdshaderinc: each tree its own size, leaning)
	for cx in range(floori((mid.x - r) / CELL), floori((mid.x + r) / CELL) + 1):
		for cz in range(floori((mid.z - r) / CELL), floori((mid.z + r) / CELL) + 1):
			for e in crowns.get(Vector2i(cx, cz), []):
				# (the ball it would be if it were as tall as it is wide)
				var k := Vector3(1.0 / (e[1] * grown.x), 1.0 / (e[2] * grown.y), 1.0 / (e[1] * grown.x))
				var a: Vector3 = (o - e[0]) * k
				var b := d * k
				var c := a.length_squared() - 1.0
				if c <= 0.0: continue
				var h := a.dot(b)
				var q := h * h - b.length_squared() * c
				if q <= 0.0 or h >= 0.0: continue
				best = minf(best, (-h - sqrt(q)) / b.length_squared())
	return best


# is p inside a vehicle in the traffic (flow.gd), or a passer-by?
func _in_vehicle(p: Vector3) -> bool:
	if p.y > 4.0:
		return false
	var lf = city.get("life")
	if lf == null or lf.get("flow") == null:
		return false
	if lf.flow.car_near(p, 0.5):
		return true
	# and not inside a passer-by (people.gd: p_at, payload frame)
	if p.y < 2.3 and lf.get("people") != null:
		var at: PackedVector2Array = lf.people.p_at
		for i in min(at.size(), int(lf.people.n)):
			var q: Vector2 = at[i]
			var dx: float = q.x - p.x
			var dz: float = -q.y - p.z
			if dx * dx + dz * dz < 1.0:
				return true
	return false


# a clear spot of pavement near p: outside every building and clear of furniture
func _clear_spot(p: Vector3, pavement := true) -> Vector3:
	var w = city.get("world")
	var footway = w.streets if pavement and w != null and w.get("streets") != null and w.streets.has_method("on_footway") else null
	for ring in 30:
		var rad := ring * 1.5
		var n := 1 if ring == 0 else 8 + ring * 2
		for k in n:
			var a := TAU * k / n
			var q := Vector3(p.x + cos(a) * rad, 0, p.z + sin(a) * rad)
			q.y = _ground(q)
			var free := true
			if footway:   # on the pavement, a metre in from its edge (never the kerb or a lane)
				var pq := Vector2(q.x, -q.z)   # payload frame: y north = -z
				if not footway.on_footway(pq):
					continue
				var inner := true
				for off in [Vector2(1, 0), Vector2(-1, 0), Vector2(0, 1), Vector2(0, -1)]:
					if not footway.on_footway(pq + off):
						inner = false; break
				if not inner:
					continue
			for i in grid.get(Vector2i(floori(q.x / CELL), floori(q.z / CELL)), []):
				if Geometry2D.is_point_in_polygon(Vector2(q.x, q.z), city.B[i]["ring"]):
					free = false; break
			if free:
				var q2 := Vector2(q.x, q.z)
				for e in _props_near(q, 4.0):
					if q2.distance_to(e[0]) < float(e[1]) + 1.2:
						free = false; break
			if free:
				for i in _near(q, 2.0):   # a step back from walls, too
					var r: PackedVector2Array = city.B[i]["ring"]
					for j in r.size():
						if Geometry2D.get_closest_point_to_segment(Vector2(q.x, q.z), r[j], r[(j + 1) % r.size()]).distance_to(Vector2(q.x, q.z)) < 1.0:
							free = false; break
					if not free: break
			if free:
				return q
	return p


func _near(p: Vector3, r: float) -> Array:
	var out := {}
	var c0 := Vector2i(floori((p.x - r) / CELL), floori((p.z - r) / CELL))
	var c1 := Vector2i(floori((p.x + r) / CELL), floori((p.z + r) / CELL))
	for cx in range(c0.x, c1.x + 1):
		for cz in range(c0.y, c1.y + 1):
			for i in grid.get(Vector2i(cx, cz), []):
				out[i] = true
	return out.keys()


# the highest floor under p no higher than p.y + up: a roof, or the street
func _ground(p: Vector3) -> float:
	var g: float = city._ground_y(p)
	if footway_ref and footway_ref.on_footway(Vector2(p.x, -p.z)):
		g = max(g, 0.15)          # streets.gd KERB_H: pavements stand a kerb above the road
	return g


func _support(p: Vector3, up := 0.6) -> float:
	var best: float = _ground(p)
	var q := Vector2(p.x, p.z)
	for i in grid.get(Vector2i(floori(p.x / CELL), floori(p.z / CELL)), []):
		var x: Dictionary = city.B[i]
		var top := roof(x)
		if top > best and top <= p.y + up and Geometry2D.is_point_in_polygon(q, x["ring"]):
			best = top
	best = things.floor_at(p.x, p.z, p.y + up, best)
	for e in props.get(Vector2i(floori(p.x / CELL), floori(p.z / CELL)), []):   # stand on a kiosk or a car roof
		var top: float = float(e[2]) + float(e[3])
		if top > best and top <= p.y + up and q.distance_to(e[0]) < float(e[1]) * 0.8:
			best = top
	return best


# push the body out of every wall it overlaps; returns the last wall's outward normal (or zero)
func _collide() -> Vector3:
	var n := Vector3.ZERO
	var q := Vector2(pos.x, pos.z)
	for _iter in 3:
		var moved := false
		for i in grid.get(Vector2i(floori(q.x / CELL), floori(q.y / CELL)), []):
			var x: Dictionary = city.B[i]
			var top := roof(x)
			if float(x["y1"]) <= pos.y + 0.25 or float(x["y0"]) >= pos.y + HEIGHT:
				continue
			var r: PackedVector2Array = x["ring"]
			if top <= pos.y + 1.0:
				# at the roof's edge: a crown's wall goes on up from the facade
				if float(x["y1"]) > top + 0.5 and not Geometry2D.is_point_in_polygon(q, r):
					top = _lip(q, r, top)
				if top <= pos.y + 0.25:
					continue
			var inside := Geometry2D.is_point_in_polygon(q, r)
			var best := INF
			var near := q
			for j in r.size():
				var c := Geometry2D.get_closest_point_to_segment(q, r[j], r[(j + 1) % r.size()])
				var d := q.distance_to(c)
				if d < best:
					best = d; near = c
			if inside or best < R:
				var out := (near - q).normalized() if inside else (q - near).normalized()
				if best < 1e-5:
					out = Vector2.RIGHT
				q = near + out * R
				n = Vector3(out.x, 0, out.y)
				wall_top = top
				moved = true
		if not moved:
			break
	if pos.y > 2.0:
		q = things.push(q, pos.y + 0.35, pos.y + HEIGHT, R * 0.9, Vector2(_was.x, _was.z))
	for e in props.get(Vector2i(floori(q.x / CELL), floori(q.y / CELL)), []):
		var top: float = float(e[2]) + float(e[3])
		if top <= pos.y + 0.3 or float(e[2]) >= pos.y + HEIGHT:
			continue
		var d := q.distance_to(e[0])
		var rr: float = float(e[1]) + R * 0.8
		if d < rr:
			var out: Vector2 = (q - e[0]) / d if d > 1e-4 else Vector2.RIGHT
			q = e[0] + out * rr
	pos.x = q.x; pos.z = q.y
	return n


# the top of the wall at the edge of this roof nearest q
func _lip(q: Vector2, r: PackedVector2Array, deck: float) -> float:
	var best := INF
	var near := q
	for j in r.size():
		var c := Geometry2D.get_closest_point_to_segment(q, r[j], r[(j + 1) % r.size()])
		if q.distance_squared_to(c) < best:
			best = q.distance_squared_to(c); near = c
	if best > 1.0 or best < 1e-8:
		return deck
	var inward := (near - q).normalized()
	var top := deck
	for k in [0.15, 0.45, 0.75]:
		top = maxf(top, things.lip(near.x + inward.x * k, near.y + inward.y * k, deck))
	return top


# nearest wall or roof the segment o -> o + d*len meets: {t, p, n, top} or {}
func _ray(o: Vector3, d: Vector3, length: float, with_props := false, over_cars := false) -> Dictionary:
	var best := {}
	var bt := length
	if with_props:
		var o2p := Vector2(o.x, o.z)
		var d2p := Vector2(d.x, d.z)
		var dl := d2p.length()
		if dl > 1e-5:
			var dn := d2p / dl
			for e in _props_near(o + d * length * 0.5, length * 0.5 + 3.0):
				if over_cars and e.size() > 4 and e[4]: continue
				var c: Vector2 = e[0]
				var r: float = float(e[1]) + 0.2
				var proj := (c - o2p).dot(dn)
				var perp2 := (c - o2p).length_squared() - proj * proj
				if perp2 > r * r:
					continue
				var t2 := proj - sqrt(r * r - perp2)        # along the ground plane
				if t2 < 0:
					continue
				var t := t2 / dl
				if t < bt:
					var y := o.y + d.y * t
					if y >= float(e[2]) and y <= float(e[2]) + float(e[3]):
						bt = t; best = {"t": t, "p": o + d * t, "n": Vector3.UP, "top": float(e[2]) + float(e[3])}
		var free: float = things.ray(o, d, bt)
		if free < bt:
			bt = free; best = {"t": bt, "p": o + d * bt, "n": Vector3.UP, "top": o.y}
	var mid := o + d * length * 0.5
	var o2 := Vector2(o.x, o.z)
	var d2 := Vector2(d.x, d.z)
	for i in _near(mid, length * 0.5 + 2.0):
		var x: Dictionary = city.B[i]
		var box: AABB = x["aabb"]
		if box.intersects_segment(o, o + d * length) == null:
			continue
		var r: PackedVector2Array = x["ring"]
		var top: float = roof(x) if with_props else float(x["y1"])      # (a line holds anywhere on the wall)
		if abs(d.y) > 1e-6:   # roof
			var t: float = (top - o.y) / d.y
			if t > 0 and t < bt:
				var p := o + d * t
				if Geometry2D.is_point_in_polygon(Vector2(p.x, p.z), r):
					bt = t; best = {"t": t, "p": p, "n": Vector3.UP, "top": top}
		for k in r.size():
			var a: Vector2 = r[k]
			var e: Vector2 = r[(k + 1) % r.size()] - a
			var den := d2.cross(e)
			if abs(den) < 1e-9:
				continue
			var t: float = (a - o2).cross(e) / den
			var u: float = (a - o2).cross(d2) / den
			if t > 0 and t < bt and u >= 0 and u <= 1:
				var y: float = o.y + d.y * t
				if y >= float(x["y0"]) and y <= top:
					var nn := Vector3(e.y, 0, -e.x).normalized()
					if nn.dot(Vector3(d.x, 0, d.z)) > 0:
						nn = -nn
					bt = t; best = {"t": t, "p": o + d * t, "n": nn, "top": top}
	return best


# ------------------------------------------------------------------ input

func _key(k: Key, name: String, code: String) -> bool:
	return held.has(name) or city.walk_key(k, code)


func _wish() -> Vector3:
	var yaw: float = city.yaw
	var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	var v := Vector3.ZERO
	if _key(KEY_W, "W", "KeyW") or _key(KEY_UP, "W", "ArrowUp"): v += fwd
	if _key(KEY_S, "S", "KeyS") or _key(KEY_DOWN, "S", "ArrowDown"): v -= fwd
	if _key(KEY_D, "D", "KeyD") or city.walk_key(KEY_RIGHT, "ArrowRight"): v += right
	if _key(KEY_A, "A", "KeyA") or city.walk_key(KEY_LEFT, "ArrowLeft"): v -= right
	var pad: Vector2 = city.pad_stick(JOY_AXIS_LEFT_X, JOY_AXIS_LEFT_Y) if city.has_method("pad_stick") else Vector2.ZERO
	v = v.normalized() + right * pad.x - fwd * pad.y
	return v.limit_length(1.0) if v.length() > 0.01 else Vector3.ZERO


func _running() -> bool:
	return _key(KEY_SHIFT, "sprint", "ShiftLeft") or "ShiftRight" in city.walk_keys \
		or (city.has_method("pad_down") and (city.pad_down(JOY_BUTTON_B) or city.pad_down(JOY_BUTTON_LEFT_STICK)))


func _swing_held() -> bool:
	return held.has("swing") or bool(city.drag_r) or "MouseRight" in city.walk_keys or (city.has_method("pad_trigger") and city.pad_trigger())


# ------------------------------------------------------------------ the step

func step(delta: float) -> void:
	if not active:
		return
	if frozen:
		if not frozen_placed:   # a picture with no run before it: stand the body where it spawned
			frozen_placed = true
			global_transform = Transform3D(Basis(Vector3.UP, facing), pos)
		_animate(0.0)
		if tree: tree.advance(0.0)   # no rig loaded in pictures (chief of staff)
		_place_camera(delta, true)
		_update_fx(delta)
		return
	things.look(delta)
	acc += min(delta, 0.1)
	var jump_now: bool = _key(KEY_SPACE, "jump", "Space") or (city.has_method("pad_down") and city.pad_down(JOY_BUTTON_A))
	while acc >= STEP:
		acc -= STEP
		_was = pos
		_physics(STEP, jump_now)
		jump_now = false if state != GROUND else jump_now
	# drawn between the last two steps, so a frame rate that does not divide 120 shows no stutter
	at = _was.lerp(pos, acc / STEP) if _was.distance_to(pos) < 2.0 else pos
	_orient(delta)
	_animate(delta)
	if tree:
		tree.advance(minf(delta, 0.1) * (clampf(vel.length() / 5.0, 0.0, 1.5) if state == WALL else 1.0))   # (still on a wall: held still)
	_place_camera(delta, false)
	_update_fx(delta)


var _jump_was := false
var let_go := false               # what was held as the player got out of a car does nothing until it is let go (drive.gd)

func _physics(dt: float, jump_key: bool) -> void:
	var wish := _wish()
	var swing_key := _swing_held()
	if let_go:
		let_go = jump_key or swing_key
		_jump_was = true
		swing_key = false
	var jump_edge := jump_key and not _jump_was
	_jump_was = jump_key
	release_t += dt
	land_t += dt
	cast_t += dt

	# the line: start a cast when the key goes down, drop it when it comes up
	if swing_key and not line_on and release_t > 0.15 and state != WALL:
		_cast()
	elif not swing_key and line_on:
		_release()

	match state:
		GROUND:
			air_t = 0.0
			var walk: bool = _key(KEY_CTRL, "walk", "ControlLeft") or "ControlRight" in city.walk_keys
			var sprint := _running()
			if wish == Vector3.ZERO and perched and perch_gap > 0.75:
				# idle near a roof's edge: walk up to the lip to crouch there
				var f := Vector3(-sin(perch_yaw), 0, -cos(perch_yaw))
				wish = f * 0.6
				perch_gap -= 2.2 * 0.6 * dt
			var top := 1.8 if walk else (8.6 if sprint else 5.2)
			var target: Vector3 = wish * top
			var h := Vector3(vel.x, 0, vel.z)
			var a: float = 30.0 if target.length() > h.length() else 22.0
			h = h.move_toward(target, a * dt)
			if land_t < 0.35:      # a hard landing takes a moment to stand up from
				h *= 0.92
			vel = Vector3(h.x, 0, h.z)
			pos += vel * dt
			var n := _collide()
			if n != Vector3.ZERO and sprint and h.length() > 4.5 and wish.dot(-n) > 0.75 and land_t > 0.4:
				_start_wall(n, true)
				return
			var s := _support(pos, 0.6)
			if s < pos.y - 0.6:      # walked off a roof or a kerb drop
				state = AIR
			else:
				pos.y = s
			if jump_edge and land_t > 0.25:
				vel.y = 6.8
				state = AIR
				air_t = 0.0
				_anim("jump", true)
		AIR:
			air_t += dt
			vel.y -= G * dt
			vel += wish * 7.0 * dt                 # air control
			var hv := Vector3(vel.x, 0, vel.z)
			if hv.length() > 4.0 and wish != Vector3.ZERO:   # steer the heading, keep the speed
				var steer := hv.slerp(wish * hv.length(), min(1.0, 1.4 * dt))
				vel.x = steer.x; vel.z = steer.z
			vel.y = max(vel.y, -55.0)
			pos += vel * dt
			var n := _collide()
			if n != Vector3.ZERO and Vector3(vel.x, 0, vel.z).length() > 4.0 and air_t > 0.1:
				_start_wall(n, wish.dot(-n) > 0.75 or wish == Vector3.ZERO)
				return
			_landing()
		SWING:
			air_t += dt
			vel.y -= G * dt
			vel += wish * 9.0 * dt                 # pump the swing
			var grip := pos + Vector3(0, 2.0, 0)   # the casting hand, arm up
			if cast_t < 0.12:
				pos += vel * dt                    # the line is still flying
			else:
				# the reel pulls for the first half second: a strong tug toward the anchor that
				# turns a standing start into a swing and adds speed to a moving one
				var reel: float = clamp(1.0 - (cast_t - 0.12) / 0.5, 0.0, 1.0)
				if reel > 0.0:
					var to_a := (anchor - grip).normalized()
					vel += to_a * 26.0 * reel * dt
					rope = max(rope - 7.0 * reel * dt, 6.0)
				if rope > rope_goal:      # take in line fast enough that the arc never scrapes the street
					rope = max(rope - 14.0 * dt, rope_goal)
				pos += vel * dt
				grip = pos + Vector3(0, 2.0, 0)
				var d := grip - anchor
				if d.length() > rope:
					var nn := d.normalized()
					grip = anchor + nn * rope
					pos = grip - Vector3(0, 2.0, 0)
					var vr := vel.dot(nn)
					if vr > 0:
						vel -= nn * vr
			vel = vel.limit_length(48.0)
			var n := _collide()
			if n != Vector3.ZERO and vel.length() > 6.0:
				_drop_line()
				_start_wall(n, wish.dot(-n) > 0.3 or Vector3(vel.x, 0, vel.z).normalized().dot(-n) > 0.6)
				return
			if anchor.y < pos.y + 0.5 and cast_t > 0.4:   # swung above the anchor: let go
				_release()
			_landing()
		WALL:
			wall_t += dt
			if climbing:
				# held on to: forward goes up, back goes down, the sides go along, and letting go of the keys stops
				var ahead := Vector3(-sin(city.yaw), 0, -cos(city.yaw))
				var side_v := Vector3(cos(city.yaw), 0, -sin(city.yaw))
				var along := Vector3(-wall_n.z, 0, wall_n.x)
				if along.dot(side_v) < 0.0: along = -along
				var goal := Vector3.UP * wish.dot(ahead) * (9.0 if _running() else 5.5) + along * wish.dot(side_v) * 4.0
				vel = (vel + wall_n * vel.dot(-wall_n)).move_toward(goal, 40.0 * dt) - wall_n * 0.5
			else:
				var tan := Vector3(-wall_n.z, 0, wall_n.x)
				if tan.dot(Vector3(vel.x, 0, vel.z)) < 0:
					tan = -tan
				var sp: float = max(Vector3(vel.x, 0, vel.z).length(), 7.0)
				vel = tan * sp + Vector3(0, max(vel.y - G * 0.35 * dt, -4.0), 0) - wall_n * 0.5
			pos += vel * dt
			var n := _collide()
			if n == Vector3.ZERO:
				# ran off the wall's end, or over its top: vault onto the roof if it is there
				if climbing and pos.y + 0.8 < wall_top:
					# the wall ends here to the side: stay on it
					pos = Vector3(_was.x, pos.y, _was.z)
					vel = Vector3(0, vel.y, 0)
				elif pos.y + 0.8 >= wall_top:
					pos.y = wall_top
					pos -= wall_n * 0.7
					vel = -wall_n * 4.0
					state = GROUND
					land_t = 0.0
					_anim("land", true)
				else:
					state = AIR
				return
			wall_n = n
			if pos.y + 0.3 >= wall_top and climbing:
				pos.y = wall_top
				pos -= wall_n * (R + 0.35)
				vel = -wall_n * 2.0 + Vector3(0, 1.0, 0)
				state = AIR
				return
			if jump_edge:
				vel = wall_n * 8.5 + Vector3(0, 8.0, 0) + Vector3(vel.x, 0, vel.z) * 0.4
				pos += wall_n * 0.3
				state = AIR
				air_t = 0.0
				_anim("release_flip", true)
				return
			if not climbing and (wall_t > 2.2 or (wish == Vector3.ZERO and wall_t > 0.6)):
				vel = wall_n * 3.0
				pos += wall_n * 0.2
				state = AIR
				return
			var s := _support(pos, 0.2)
			if pos.y <= s and vel.y <= 0:
				pos.y = s
				state = GROUND


func _landing() -> void:
	# a falling body may have passed just below the roof this step: look a little above
	var s := _support(pos, 0.35 if vel.y < 0 else -0.5)
	if pos.y <= s and vel.y <= 0:
		pos.y = s
		if line_on:
			_drop_line()
		var hard := vel.y < -13.0
		state = GROUND
		land_t = 0.0 if hard else 1.0
		if hard:
			vel *= 0.35
			_anim("land", true)
			if dust:
				dust.global_position = pos + Vector3(0, 0.05, 0)
				dust.amount = 48
				dust.restart()
				dust.emitting = true
		vel.y = 0.0


func _start_wall(n: Vector3, climb: bool) -> void:
	wall_n = n
	climbing = climb
	wall_t = 0.0
	state = WALL
	if climb:
		vel = Vector3(0, max(vel.y, 6.0), 0)
	else:
		vel.y = max(vel.y, 3.0)      # kick up onto the wall: a run along it lasts a second or two


# ------------------------------------------------------------------ the line

func _cast() -> void:
	line_on = true
	cast_t = 0.0
	swing_ok = false
	var look := _look_dir()
	var heading := Vector3(vel.x, 0, vel.z)
	if heading.length() < 2.0:
		heading = Vector3(look.x, 0, look.z)
	heading = heading.normalized()
	var o := pos + Vector3(0, 1.5, 0)
	var best := {}
	var best_s := -INF
	# fan of rays ahead and above: the best wall 15-50 m out, high up, on the way
	for ya in [-35.0, -18.0, 0.0, 18.0, 35.0]:
		for el in [32.0, 45.0, 58.0, 70.0]:
			var h := heading.rotated(Vector3.UP, deg_to_rad(ya))
			var d := (h * cos(deg_to_rad(el)) + Vector3(0, sin(deg_to_rad(el)), 0)).normalized()
			var hit := _ray(o, d, 75.0)
			if hit.is_empty():
				continue
			var p: Vector3 = hit["p"]
			var rise := p.y - o.y
			if rise < 5.0:
				continue
			var dist: float = hit["t"]
			var s: float = -abs(dist - 30.0) * 0.6 + rise * 0.8 - abs(ya) * 0.08 + look.dot(d) * 6.0
			if s > best_s:
				best_s = s; best = hit
	var right := Vector3(cos(facing), 0, -sin(facing))
	if best.is_empty():
		# nothing to hold: the line flies out and falls back
		anchor = o + (heading + Vector3(0, 1.2, 0)).normalized() * 30.0
		side = "R"
		_anim("cast_R", true)
		return
	swing_ok = true
	anchor = best["p"] + best["n"] * 0.05
	side = "R" if (anchor - pos).dot(right) >= 0 else "L"
	rope = (anchor - (pos + Vector3(0, 2.0, 0))).length()
	var floor_y := _support(Vector3(anchor.x, pos.y, anchor.z), 0.0)
	rope_goal = clamp(anchor.y - max(floor_y, city._ground_y(pos)) - 6.0, 6.0, rope)
	if state == GROUND:
		vel.y = max(vel.y, 5.0)          # a hop into the swing
		pos.y += 0.05
	state = SWING
	air_t = 0.0
	_anim("cast_" + side, true)


func _release() -> void:
	if state == SWING:
		var sp := vel.length()
		vel += vel.normalized() * 2.5 + Vector3(0, 4.5, 0)
		state = AIR
		air_t = 0.0
		if sp > 13.0:
			_anim("release_flip", true)
	_drop_line()


func _drop_line() -> void:
	line_on = false
	swing_ok = false
	release_t = 0.0
	if state == SWING:
		state = AIR


func _look_dir() -> Vector3:
	var yaw: float = city.yaw
	var pitch: float = city.walk_pitch
	return Vector3(-sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch)).normalized()


# ------------------------------------------------------------------ body, animation

func _orient(delta: float) -> void:
	var hv := Vector3(vel.x, 0, vel.z)
	var want := facing
	if state == GROUND and perched and hv.length() < 0.3:
		want = perch_yaw
	elif state == WALL and climbing:
		want = atan2(wall_n.x, wall_n.z)          # face the wall: -Z of the model toward it
	elif hv.length() > 0.4:
		want = atan2(-hv.x, -hv.z)
	var before := facing
	facing = lerp_angle(facing, want, min(1.0, delta * (14.0 if state == GROUND else 6.0)))
	# bank into turns: lean by the sideways acceleration a turn at this speed takes (v * yaw rate / g)
	var yaw_rate: float = wrapf(facing - before, -PI, PI) / max(delta, 1e-4)
	var lean: float = clamp(atan(hv.length() * yaw_rate / 9.81), -0.6, 0.6) if state != WALL else 0.0
	bank = lerp(bank, lean, min(1.0, delta * 6.0))
	var b := Basis(Vector3.UP, facing)
	if state == SWING and swing_ok and cast_t > 0.1:
		# hang from the line: the body's up points at the anchor
		var up := (anchor - (pos + Vector3(0, 1.0, 0))).normalized()
		var fwd := -b.z
		fwd = (fwd - up * fwd.dot(up)).normalized()
		if fwd.length() > 0.1:
			b = Basis(up.cross(-fwd).normalized(), up, -fwd)
	elif state == WALL:
		# feet on the wall: up is the wall's outward normal
		# climbing: square to the wall; running along it: tilted up off the wall ~30 degrees
		var up := wall_n if climbing else (wall_n + Vector3.UP * 0.58).normalized()
		var fwd := Vector3.UP if climbing else Vector3(vel.x, 0, vel.z).normalized()
		fwd = (fwd - up * fwd.dot(up)).normalized()
		b = Basis(up.cross(-fwd).normalized(), up, -fwd)
	elif state == AIR and vel.y < -16.0 and hv.length() < 10.0:
		b = b * Basis(Vector3.RIGHT, -1.2 * clamp((-vel.y - 16.0) / 10.0, 0.0, 1.0))   # head first
	if state == GROUND or state == AIR:
		b = b * Basis(Vector3(0, 0, 1), bank)
	elif state == SWING:
		b = b * Basis(Vector3(0, 0, 1), bank * 0.5)
	# the head turns toward where the player looks (and toward the anchor on a line)
	if arm_target:
		arm_target.global_position = anchor
		for sd in arm_mods:
			var want_k := 1.0 if line_on and swing_ok and sd == side and cast_t > 0.08 else 0.0
			var m: Node = arm_mods[sd]
			m.set("influence", lerp(float(m.get("influence")), want_k, min(1.0, delta * 12.0)))
	if look_mod and look_target:
		var aim := anchor if state == SWING and swing_ok else pos + Vector3(0, 1.6, 0) + _look_dir() * 10.0
		look_target.global_position = aim
	var cur := global_transform.basis.orthonormalized()
	var q := cur.get_rotation_quaternion().slerp(b.get_rotation_quaternion(), min(1.0, delta * 10.0))
	global_transform = Transform3D(Basis(q), at)


# the head follows the player's view, within what a neck can turn
func _make_look() -> void:
	if look_mod or not skeleton or not ClassDB.class_exists("LookAtModifier3D"):
		return
	look_target = Node3D.new()
	look_target.top_level = true
	add_child(look_target)
	look_mod = ClassDB.instantiate("LookAtModifier3D")
	skeleton.add_child(look_mod)
	look_mod.set("bone_name", "head")
	look_mod.set("forward_axis", 4)          # +Z: the face, in the head bone's frame (see hero_kit roll)
	look_mod.set("target_node", look_mod.get_path_to(look_target))
	look_mod.set("primary_rotation_axis", 1)   # turn about the neck's up axis first, then nod
	look_mod.set("use_secondary_rotation", true)
	look_mod.set("use_angle_limitation", true)
	look_mod.set("symmetry_limitation", true)
	look_mod.set("primary_limit_angle", deg_to_rad(120.0))
	look_mod.set("secondary_limit_angle", deg_to_rad(70.0))
	look_mod.set("duration", 0.25)
	look_mod.set("influence", 0.8)
	# the line arm points along the line (upper arm's +Y runs down the bone toward the elbow)
	for sd in ["L", "R"]:
		var m: Node = ClassDB.instantiate("LookAtModifier3D")
		skeleton.add_child(m)
		m.set("bone_name", "upper_arm." + sd)
		m.set("forward_axis", 2)
		m.set("target_node", m.get_path_to(look_target if false else _arm_target()))
		m.set("influence", 0.0)
		arm_mods[sd] = m


func _arm_target() -> Node3D:
	if not arm_target:
		arm_target = Node3D.new()
		arm_target.top_level = true
		add_child(arm_target)
	return arm_target


func _make_tree() -> void:
	if tree or not player:
		return
	tree = AnimationTree.new()
	model.add_child(tree)
	tree.anim_player = tree.get_path_to(player)
	var sm := AnimationNodeStateMachine.new()
	var bs := AnimationNodeBlendSpace1D.new()
	bs.min_space = 0.0
	bs.max_space = 10.0
	bs.sync = true
	for p in [["idle", 0.0], ["walk", 1.8], ["run", 5.2], ["sprint", 8.6]]:
		var an := AnimationNodeAnimation.new()
		an.animation = p[0]
		bs.add_blend_point(an, p[1], -1, p[0])
	sm.add_node("move", bs)
	for s in STATES:
		if s == "move":
			continue
		if s.begins_with("swing"):
			var bt := AnimationNodeBlendTree.new()
			var an := AnimationNodeAnimation.new()
			an.animation = s
			bt.add_node("anim", an)
			bt.add_node("seek", AnimationNodeTimeSeek.new())
			bt.connect_node("seek", 0, "anim")
			bt.connect_node("output", 0, "seek")
			sm.add_node(s, bt)
		else:
			var an := AnimationNodeAnimation.new()
			an.animation = s
			sm.add_node(s, an)
	for a in STATES:
		for b in STATES:
			if a != b:
				var tr := AnimationNodeStateMachineTransition.new()
				tr.xfade_time = 0.16
				sm.add_transition(a, b, tr)
	var st := AnimationNodeStateMachineTransition.new()
	st.advance_mode = AnimationNodeStateMachineTransition.ADVANCE_MODE_AUTO
	sm.add_transition("Start", "move", st)
	tree.tree_root = sm
	tree.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL   # advanced in step()
	tree.active = true
	playback = tree.get("parameters/playback")


func _anim(n: String, restart := false) -> void:
	if not playback:
		return
	if restart and anim_state == n:
		playback.start(n, true)
	elif anim_state != n:
		playback.travel(n)
	anim_state = n


func _animate(delta: float) -> void:
	if not tree:
		return
	var hv := Vector3(vel.x, 0, vel.z).length()
	tree.set("parameters/move/blend_position", hv)
	match state:
		GROUND:
			if anim_state == "land" and land_t < 0.55:
				pass
			elif anim_state == "jump" and land_t < 0.1:
				pass
			else:
				perch_check -= delta
				if perch_check <= 0.0:
					perch_check = 0.4
					perched = (hv < 0.3 or (perched and perch_gap > 0.75)) and _at_edge()
				_anim("perch" if perched and hv < 0.3 else "move")
		AIR:
			if anim_state in ["release_flip", "jump"] and air_t < 0.75:
				pass
			elif vel.y < -16.0 and hv < 10.0:
				_anim("dive")
			else:
				_anim("fall")
		SWING:
			if cast_t < 0.16:
				pass
			else:
				var n := "swing_" + side
				_anim(n)
				tree.set("parameters/%s/seek/seek_request" % n, _swing_phase() * anim_length(n))
		WALL:
			_anim("wall_run")


# 0 = behind the anchor reaching back, 0.5 = the bottom, 1 = ahead reaching forward
func _swing_phase() -> float:
	var h := Vector3(vel.x, 0, vel.z)
	if h.length() < 0.5:
		return 0.5
	var d := pos + Vector3(0, 2.0, 0) - anchor
	var ahead := Vector3(d.x, 0, d.z).dot(h.normalized())
	var ang := atan2(ahead, -d.y)
	return clamp(0.5 + ang / deg_to_rad(120.0), 0.0, 0.999)


# on a roof within a step of a drop: turn to face it (perch). Looks around the hero in 8 directions.
func _at_edge() -> bool:
	if pos.y < 3.0:
		return false
	var best := -1
	var gap := 0.0
	for step_m in [0.7, 1.2, 1.7, 2.2, 2.8, 3.4]:      # the nearest drop within a couple of strides
		for k in 8:
			var a := facing + k * PI / 4.0
			var f := Vector3(-sin(a), 0, -cos(a))
			if _support(pos + f * step_m, 0.2) < pos.y - 3.0:
				best = k
				gap = step_m
				break
		if best >= 0:
			break
	if best < 0:
		return false
	perch_yaw = facing + best * PI / 4.0
	perch_gap = gap
	return true


func hand_pos(s: String) -> Vector3:
	if not skeleton:
		return pos + Vector3(0, 1.4, 0)
	var i := skeleton.find_bone("hand." + s)
	if i < 0:
		i = skeleton.find_bone("hand_" + s)
	if i < 0:
		return pos + Vector3(0, 1.4, 0)
	var t := skeleton.global_transform * skeleton.get_bone_global_pose(i)
	return t * Vector3(0, 0.06, 0)


# ------------------------------------------------------------------ camera

func _place_camera(delta: float, snap: bool) -> void:
	# (the view is the player's: it only turns by itself once they have left it alone for a moment)
	var idle: bool = Time.get_ticks_msec() / 1000.0 - float(city.walk_looked) > 1.2 if city.get("walk_looked") != null else true
	if state == WALL and idle and not climbing:
		# on a wall the camera swings round to the open side, a little off square
		var back := Vector3(sin(city.yaw), 0, cos(city.yaw))
		if back.dot(wall_n) < 0.5:
			var wy := atan2(wall_n.x, wall_n.z)
			var side_k := 1.0 if back.cross(wall_n).y > 0 else -1.0
			city.yaw = lerp_angle(city.yaw, wy - side_k * 0.45, min(1.0, delta * 3.0))
	# flying fast and not steering the camera: it swings round behind the travel and a little
	# above, so the line, the hero and where he is going are all in the frame
	if not snap and (state == SWING or state == AIR) and vel.length() > 9.0 and idle and not city.drag_l:
		var hv := Vector3(vel.x, 0, vel.z)
		if hv.length() > 4.0:
			var k := 1.0 - exp(-delta * 1.6)
			city.yaw = lerp_angle(city.yaw, atan2(-hv.x, -hv.z), k)
			city.walk_pitch = lerp(float(city.walk_pitch), -0.2, k)
	eye.hero = self
	eye.place(delta, snap)


# Led by a car (drive.gd): at `to` this frame, walking there, or facing `face`. Not his own legs: nothing he meets stops him.
func led(delta: float, to: Vector3, face := NAN, look := true) -> void:
	var d := Vector3(to.x - pos.x, 0.0, to.z - pos.z)
	vel = d / delta if delta > 1e-5 and is_nan(face) else Vector3.ZERO
	pos = Vector3(to.x, (_ground(to) if is_nan(face) else lerpf(pos.y, _ground(to) + to.y, 0.5)), to.z)
	_was = pos
	at = pos
	acc = 0.0
	state = GROUND
	perched = false
	_drop_line()
	if not is_nan(face): facing = lerp_angle(facing, face, 1.0 - exp(-delta * 9.0))
	_orient(delta)
	_animate(delta)
	if tree: tree.advance(minf(delta, 0.1))
	if look: _place_camera(delta, false)
	else: show_body(1.0)
	_update_fx(delta)


# in a car: where he is for the map and for everything that asks
func carry(to: Vector3) -> void:
	pos = to
	_was = to
	at = to
	vel = Vector3.ZERO


# the floor or roof under p, and nothing that stands on it (the eye goes round a kiosk, not over it)
func _floor(p: Vector3) -> float:
	var best := _ground(p)
	for i in grid.get(Vector2i(floori(p.x / CELL), floori(p.z / CELL)), []):
		var top := roof(city.B[i])
		if top > best and top <= p.y and Geometry2D.is_point_in_polygon(Vector2(p.x, p.z), city.B[i]["ring"]):
			best = top
	return best


# how much of the body is drawn: 1 all, 0 none. Its shadow stays on the ground either way.
var veil := 1.0           # (1 but for the moment he gets into a car)
func show_body(share: float) -> void:
	share *= veil
	if RenderingServer.get_current_rendering_method() != "forward_plus":
		share = roundf(share)      # (the other renderers cannot draw a mesh half through)
	if is_equal_approx(share, _shown):
		return
	_shown = share
	for m in meshes:
		m.transparency = clampf(1.0 - share, 0.0, 1.0)
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY if share < 0.02 else GeometryInstance3D.SHADOW_CASTING_SETTING_ON


# ------------------------------------------------------------------ visuals

func _make_fx() -> void:
	if cable:
		return
	var glow := StandardMaterial3D.new()
	glow.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	glow.albedo_color = Color(0.45, 1.0, 0.9)
	glow.emission_enabled = true
	glow.emission = Color(0.2, 1.0, 0.85)
	glow.emission_energy_multiplier = 4.0
	glow.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	glow.cull_mode = BaseMaterial3D.CULL_DISABLED
	glow.vertex_color_use_as_albedo = true
	cable_mesh = ImmediateMesh.new()
	cable = MeshInstance3D.new()
	cable.mesh = cable_mesh
	cable.material_override = glow
	cable.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	cable.top_level = true
	add_child(cable)
	hook = MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 0.12; sp.height = 0.24
	hook.mesh = sp
	hook.material_override = glow
	hook.top_level = true
	add_child(hook)
	trail_mesh = ImmediateMesh.new()
	trail = MeshInstance3D.new()
	trail.mesh = trail_mesh
	var tm := glow.duplicate() as StandardMaterial3D
	tm.emission_energy_multiplier = 1.5
	trail.material_override = tm
	trail.top_level = true
	trail.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(trail)
	# dust: kicked up by hard landings and by sprinting feet
	dust = CPUParticles3D.new()
	dust.top_level = true
	dust.emitting = false
	dust.one_shot = true
	dust.amount = 48
	dust.lifetime = 1.1
	dust.explosiveness = 0.9
	dust.direction = Vector3(0, 0.3, 0)
	dust.spread = 90.0
	dust.initial_velocity_min = 1.5
	dust.initial_velocity_max = 4.5
	dust.gravity = Vector3(0, -1.0, 0)
	dust.damping_min = 2.0
	dust.damping_max = 3.0
	dust.scale_amount_min = 0.4
	dust.scale_amount_max = 1.1
	var dq := QuadMesh.new()
	dq.size = Vector2(0.45, 0.45)
	var dm := StandardMaterial3D.new()
	dm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	dm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	dm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	dm.albedo_texture = _soft_dot()
	dm.albedo_color = Color(0.62, 0.58, 0.52, 0.55)
	dm.vertex_color_use_as_albedo = true
	dq.material = dm
	dust.mesh = dq
	var ramp := Gradient.new()
	ramp.set_color(0, Color(1, 1, 1, 0.8))
	ramp.set_color(1, Color(1, 1, 1, 0.0))
	dust.color_ramp = ramp
	var sc := Curve.new()
	sc.add_point(Vector2(0, 0.5)); sc.add_point(Vector2(1, 1.6))
	dust.scale_amount_curve = sc
	add_child(dust)
	# contact shadow: a soft dark spot straight below, on whatever floor is there
	blob = Decal.new()
	blob.size = Vector3(1.3, 80.0, 1.3)
	blob.texture_albedo = _soft_dot(true)
	blob.modulate = Color(0, 0, 0, 0.75)
	blob.upper_fade = 0.02
	blob.lower_fade = 0.5
	blob.top_level = true
	add_child(blob)
	# speed lines: a screen-space streak overlay that fades in at speed
	var layer := CanvasLayer.new()
	layer.layer = 5
	add_child(layer)
	speed_fx = ColorRect.new()
	speed_fx.set_anchors_preset(Control.PRESET_FULL_RECT)
	speed_fx.mouse_filter = Control.MOUSE_FILTER_IGNORE
	speed_mat = ShaderMaterial.new()
	speed_mat.shader = load("res://hero_speed.gdshader")
	speed_fx.material = speed_mat
	speed_fx.visible = false
	layer.add_child(speed_fx)


func _soft_dot(dark := false) -> ImageTexture:
	var n := 64
	var img := Image.create(n, n, false, Image.FORMAT_RGBA8)
	for y in n:
		for x in n:
			var d := Vector2(x - n / 2.0 + 0.5, y - n / 2.0 + 0.5).length() / (n / 2.0)
			var a: float = clamp(1.0 - d, 0.0, 1.0)
			a = a * a * (3.0 - 2.0 * a)
			img.set_pixel(x, y, Color(0, 0, 0, a) if dark else Color(1, 1, 1, a))
	return ImageTexture.create_from_image(img)


func _update_fx(delta: float) -> void:
	if not cable:
		return
	var cam: Camera3D = city.cam
	# the line: a glowing tapered ribbon, flying out, then taut with a little sag
	cable_mesh.clear_surfaces()
	hook.visible = false
	if line_on:
		var hand := hand_pos(side)
		var reach: float = clamp(cast_t / 0.12, 0.0, 1.0)
		var tip := hand.lerp(anchor, reach)
		if not swing_ok and cast_t > 0.12:
			tip = anchor.lerp(hand, clamp((cast_t - 0.12) / 0.3, 0.0, 1.0)) + Vector3(0, -6.0 * (cast_t - 0.12), 0)
			if cast_t > 0.45:
				_drop_line()
		var taut: float = clamp((anchor - (pos + Vector3(0, 2.0, 0))).length() / max(rope, 0.1), 0.0, 1.0) if swing_ok else 0.0
		var sag: float = (1.0 - taut) * 0.06 + (1.0 - reach) * 0.05
		_ribbon(hand, tip, sag * hand.distance_to(tip), cam.global_position)
		hook.visible = reach >= 1.0 and swing_ok
		hook.global_position = anchor
	# wrist trail at speed
	var speed := vel.length()
	var now := Time.get_ticks_msec() / 1000.0
	if speed > 14.0 and state != GROUND:
		trail_pts.push_front({"p": hand_pos("L" if side == "R" else "R"), "t": now})
	while trail_pts.size() > 0 and now - float(trail_pts.back()["t"]) > 0.35:
		trail_pts.pop_back()
	trail_mesh.clear_surfaces()
	if trail_pts.size() > 2:
		trail_mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
		for i in trail_pts.size():
			var p: Vector3 = trail_pts[i]["p"]
			var age: float = (now - float(trail_pts[i]["t"])) / 0.35
			var nxt: Vector3 = trail_pts[min(i + 1, trail_pts.size() - 1)]["p"]
			var along: Vector3 = (nxt - p) if i + 1 < trail_pts.size() else (p - trail_pts[i - 1]["p"])
			var side_v: Vector3 = along.cross(cam.global_position - p).normalized() * 0.05 * (1.0 - age)
			var c := Color(0.3, 1.0, 0.85, 0.6 * (1.0 - age))
			trail_mesh.surface_set_color(c); trail_mesh.surface_add_vertex(p + side_v)
			trail_mesh.surface_set_color(c); trail_mesh.surface_add_vertex(p - side_v)
		trail_mesh.surface_end()
	# running dust
	if state == GROUND and Vector3(vel.x, 0, vel.z).length() > 7.5 and not dust.emitting:
		dust.global_position = pos + Vector3(0, 0.05, 0)
		dust.amount = 10
		dust.restart()
		dust.emitting = true
	# contact shadow, a little bigger and fainter the higher the hero is
	var floor_y := _support(pos, 0.1)
	var h: float = max(0.0, pos.y - floor_y)
	blob.global_position = Vector3(pos.x, pos.y + 0.6, pos.z)
	blob.size = Vector3(1.1 + h * 0.05, (h + 3.0) * 2.0, 1.1 + h * 0.05)
	blob.modulate = Color(0, 0, 0, clamp(0.7 - h * 0.012, 0.2, 0.7))
	# speed lines
	var amt: float = clamp((speed - 20.0) / 20.0, 0.0, 1.0)
	speed_fx.visible = amt > 0.01
	if speed_fx.visible:
		speed_mat.set_shader_parameter("amount", amt)


func _ribbon(a: Vector3, b: Vector3, sag: float, eye: Vector3) -> void:
	var n := 28
	cable_mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
	for i in n + 1:
		var u := float(i) / n
		var p := a.lerp(b, u) + Vector3(0, -4.0 * sag * u * (1.0 - u), 0)
		var nx := a.lerp(b, min(u + 0.02, 1.0)) - a.lerp(b, max(u - 0.02, 0.0))
		var w: float = lerp(0.035, 0.012, u)
		var off := nx.cross(eye - p).normalized() * w
		var c := Color(0.55, 1.0, 0.92, 1.0).lerp(Color(0.2, 0.9, 0.8, 0.8), u)
		cable_mesh.surface_set_color(c); cable_mesh.surface_add_vertex(p + off)
		cable_mesh.surface_set_color(c); cable_mesh.surface_add_vertex(p - off)
	cable_mesh.surface_end()


# ------------------------------------------------------------------ pictures and scripted runs

# run the controller for `seconds` with keys held (pictures of the mechanics), then freeze
func simulate(seconds: float, keys: Array, look_yaw: float = NAN) -> void:
	held.clear()
	for k in keys:
		held[k] = true
	var t := 0.0
	var us := Time.get_ticks_usec()
	var n := 0
	while t < seconds:
		n += 1
		if not is_nan(look_yaw):
			city.yaw = look_yaw
		step(1.0 / 60.0)
		t += 1.0 / 60.0
		sim_t += 1.0 / 60.0
		if trace and fmod(sim_t, 0.25) < 1.0 / 60.0:
			print("TRACE t=%.2f %s anim=%s pos=(%.1f %.1f %.1f) vel=(%.1f %.1f %.1f) |v|=%.1f line=%s rope=%.1f anchor_y=%.1f" % [
				sim_t, ["GROUND", "AIR", "SWING", "WALL"][state], anim_state, pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, vel.length(),
				str(line_on and swing_ok), rope, anchor.y])
	if trace:
		print("TRACE hands side=%s L=%s R=%s anchor=%s pos=%s" % [side, hand_pos("L"), hand_pos("R"), anchor, pos])
		print("TRACE end xf=%s cam=%s fwd=%s" % [global_transform, city.cam.global_position, -city.cam.global_transform.basis.z])
		print("TRACE cost: %.3f ms a frame (controller, camera, effects; %d frames)" % [(Time.get_ticks_usec() - us) / 1000.0 / max(n, 1), n])
	held.clear()
