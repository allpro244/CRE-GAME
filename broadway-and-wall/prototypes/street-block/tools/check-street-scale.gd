# Headless geometry checks, with optional -- payload.json [payload.json ...].
extends SceneTree

const Streets = preload("res://streets.gd")
const World = preload("res://world.gd")

class Paint:
	var quads := 0
	var yellow := []
	var ages := []
	func tri(_m,_a,_b,_c,_n,_ua=null,_ub=null,_uc=null): pass
	func quad(m,a,b,c,d,_n,_uv=null,uv2=Vector2.ZERO):
		quads += 1
		if m == "yellow":
			assert(uv2 == Vector2.ZERO)
			yellow.append([Vector2(a.x+d.x,-a.z-d.z)*0.5,Vector2(b.x+c.x,-b.z-c.z)*0.5])
		elif m == "white":
			assert(uv2.x > 0.0 and uv2.x < 1.0)
			ages.append(uv2.x)


# Test actual yellow quads against the three-metre pedestrian strip.
func _check_paint(s,paint) -> void:
	var cells: Dictionary = s._crossing_cells()
	for pair in paint.yellow:
		var mid: Vector2 = (pair[0] + pair[1]) * 0.5
		var cell := Vector2i((mid / Streets.CROSSING_CELL).floor())
		for cr in cells.get(cell,[]):
			var span: Vector2 = cr[1] * cr[2]
			var nearest := Geometry2D.get_closest_points_between_segments(pair[0],pair[1],cr[0]-span,cr[0]+span)
			assert(nearest[0].distance_to(nearest[1]) >= 1.56, str("Yellow overlaps zebra at ",cr[0]))


func _plan(s) -> void:
	if s.plan != null: s.plan.net.free()
	s.medians.clear()
	s.plan = Streets.StreetPlan.new(s)
	s.plan.plan()


func _initialize() -> void:
	# A 22 m street has 4.4 m footways. Two travelling lanes on
	# either side cannot fit once the parking/bus lane is deducted.
	var road := Streets._paved_half(22.0)
	assert(is_equal_approx(road,6.6))
	assert(road - Streets._reserved_width(road,"") < 5.6)
	assert(road - Streets._reserved_width(road,"bus") < 5.6)
	assert(is_equal_approx(Streets._paved_half(30.0),10.0))
	assert(10.0 - Streets._reserved_width(10.0,"bus") >= 5.6)
	var s := Streets.new()
	s.W = World.new()
	var paint := Paint.new()
	var seen := {}
	var m := {"white": "white", "yellow": "yellow", "avenue": "avenue", "kerb": "kerb", "granite": "granite", "grass": "grass", "plazapave": "plazapave"}
	var a := Vector2(-35,11)
	var v := Vector2(-11,11)
	var b := Vector2(-11,35)
	s.P = {"ground":{"sidewalk":[{"r":[[-11,6.6,-6.6,6.6,-6.6,35,-11,35]]}]}}
	s._index_sidewalks()
	s._crossing_leg(paint,m,seen,a,v,b,4.4,4.4,11.0)
	assert(s.crossings.is_empty())
	s.P.ground.sidewalk.append({"r":[[6.6,6.6,11,6.6,11,35,6.6,35]]})
	s.sw_cells.clear()
	s._index_sidewalks()
	s._crossing_leg(paint,m,seen,a,v,b,4.4,4.4,11.0)
	s._crossing_leg(paint,m,seen,a*Vector2(-1,1),v*Vector2(-1,1),b*Vector2(-1,1),4.4,4.4,11.0)
	assert(s.crossings.size()==1)
	assert(is_equal_approx(s.crossings[0][2],6.2))
	assert(paint.quads==12)
	for age in paint.ages: assert(age == paint.ages[0])
	# One half supplied by each block must yield a single full
	# crossing. A lone half with no far sidewalk must disappear.
	seen.clear()
	s.crossings.clear()
	s._grid_crossing(paint,m,seen,Vector2(-6,14),Vector2(-0.25,14))
	s._grid_crossing(paint,m,seen,Vector2(6,14),Vector2(0.25,14))
	assert(s.crossings.size()==1)
	assert(absf(s.crossings[0][0].x)<0.25 and s.crossings[0][2]>5.8)
	s._grid_crossing(paint,m,seen,Vector2(-6,23),Vector2(-3.8,23))
	assert(s.crossings.size()==1)
	# This street still has a sidewalk beside the zebra. The centre
	# stripe should end before it while remaining visible mid-block.
	s.crossings.clear()
	s.P.lines = {"zebra":[[[-6,14],[-0.25,14]]],"centerline1":[[[0,6.6],[0,35]]]}
	s.P.linew = {"centerline1":[22]}
	_plan(s)
	s._markings(paint,m)
	assert(s.crossings.size()==1 and paint.yellow.size() >= 4)
	_check_paint(s,paint)
	for file in OS.get_cmdline_user_args():
		s.P = JSON.parse_string(FileAccess.get_file_as_string(file))
		s.sw_cells.clear()
		s.crossings.clear()
		s._index_sidewalks()
		s._clean_faces()
		paint = Paint.new()
		_plan(s)
		s._markings(paint,m)
		_check_paint(s,paint)
		print(s.P.source.name," crossings ",s.crossings.size()," yellow quads ",paint.yellow.size())
	s.plan.net.free()
	s.W.free()
	s.free()
	print("PASS kerb allowance, opposing sidewalks, complete and deduplicated crosswalk, clear centre paint")
	quit()
