# Godot 4.8 --headless --script <absolute path to this file>
extends SceneTree

const World = preload("res://world.gd")
const LOT := [[0,0],[36,0],[36,24],[0,24]]
const BRONZE := {"tint":3,"ratio":3}
var world = World.new()

func _initialize() -> void:
	run.call_deferred()

func face(mb, family: String, start: int, stop: int) -> void:
	world._tower_face(mb,Vector2.ZERO,Vector2(27,0),start*World.FLOOR_M,
		stop*World.FLOOR_M,family,Color.WHITE,Color.WHITE,Color.WHITE,Color.WHITE,
		true,71.0,0.0,stop<20)

func check_split(family: String) -> void:
	var full = World.MB.new()
	var split = World.MB.new()
	face(full,family,0,20)
	face(split,family,0,9)
	face(split,family,9,20)
	# Odd split bisects a two-storey fold. No extra caps or altered fins.
	var a := Array(full.surf[world.band_mat].v)
	var b := Array(split.surf[world.band_mat].v)
	a.sort()
	b.sort()
	assert(a==b)
	var surface: Dictionary = split.surf[world.wall_mat]
	for i in surface.v.size():
		assert(is_equal_approx(surface.uv2[i].y,71.0))
		# Extra vertices at the paint transition must lie on the original folds.
		var point: Vector3 = surface.v[i]
		if not is_equal_approx(point.y,9*World.FLOOR_M): continue
		point.y = (8 if family=="sculpted" else 2)*World.FLOOR_M
		assert(full.surf[world.wall_mat].v.has(point))

func run() -> void:
	root.add_child(world)
	world.P = {"buildings":[],"parcels":[],"lines":{}}
	world._make_materials()
	world.lot_ring.lot = World._ring2(LOT)
	check_split("facet")
	check_split("sculpted")
	var fluted = World.MB.new()
	face(fluted,"fluted",0,9)
	for v in fluted.surf[world.pier_metal].v: assert(v.y<=9*World.FLOOR_M+0.001)
	var d := {"facade":"exchange","corner":"tower","crown":"setback","sections":[
		{"end":9,"facade":"exchange","glass":{"tint":5,"ratio":0}},
		{"end":20,"facade":"exchange","glass":BRONZE}]}
	var it := {"bbl":"lot","cls":"office","year":2026,"floors":20,"h":71.0,
		"cov":1.0,"fp":LOT,"design":d,"shops":true}
	world.dyn.lot = it
	world._capture_field = true
	var mb = World.MB.new()
	world._dyn_building(mb,it)
	var surface: Dictionary = mb.surf[world.wall_mat]
	var found := false
	for i in surface.v.size():
		if surface.v[i].y<=71.1: continue
		found = true
		assert(int(surface.c0[i*4])==world.fam_id.exchange+96*World._glass_code(BRONZE))
	assert(found)
	assert(world._field_plates[0][2]!=world._field_plates[1][2])
	print("PASS split folded walls, fluted tips, crown glass and district proxy")
	world.free()
	quit()
