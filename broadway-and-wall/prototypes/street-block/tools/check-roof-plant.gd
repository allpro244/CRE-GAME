# Godot 4.8 headless. Check the actual generated roof equipment transforms.
extends SceneTree
const World = preload("res://world.gd")
const RING := [[0,0],[42,0],[42,28],[0,28]]

func _initialize() -> void:
	var w = World.new()
	w._make_materials()
	var ring := World._ring2(RING)
	var notch := World._ring2([[0,0],[8,0],[8,8],[5,8],[5,5],[3,5],[3,8],[0,8]])
	assert(not w._plant_fits(notch,Vector2(4,4),Vector2.RIGHT,Vector2(3,3)))
	var b := {"bbl":"service","cls":"office","floors":15,"height":53.25,"year":2012,
		"deco":"","tone":0,"roof":1,"ring":RING,"r2":ring,"base":0.0,"_i":0}
	w.P = {"buildings":[b],"parcels":[]}
	w._index_elevations([b])
	w.stacked_facades.service = "exchange"
	var plan: Dictionary = w._crown_plan(b,"exchange")
	assert(not plan.screen.is_empty())
	w.prop_owner = b.bbl
	w._roof_kit(b,ring)
	assert(w.prop_xf.has("cooling_tower") and w.prop_xf.has("machine_room"))
	var cells := []
	for kind in w.prop_xf:
		for group in w.prop_xf[kind].values():
			for xf in group:
				var pt := Vector2(xf.origin.x,-xf.origin.z)
				assert(is_equal_approx(xf.origin.y,plan.screen[1]))
				assert(Geometry2D.is_point_in_polygon(pt,plan.screen[0]))
				if kind=="cooling_tower":
					assert(w._plant_fits(plan.screen[0],pt,Vector2.RIGHT,Vector2(2.8,1.9)))
					cells.append(pt)
	assert(cells.size()>=2 and is_equal_approx(cells[0].y,cells[1].y))
	var first: Dictionary = w.prop_xf.duplicate(true)
	w.prop_xf.clear()
	w._roof_kit(b,ring)
	assert(w.prop_xf==first)
	for kind in w.prop_own:
		for group in w.prop_own[kind].values():
			for owner in group: assert(owner=="service")
	print("PASS screened rooftop service banks, plate clearance, stable placements and ownership")
	w.free()
	quit()
