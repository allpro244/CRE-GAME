# Headless geometry checks, with optional -- payload.json [payload.json ...].
extends SceneTree

const Streets = preload("res://streets.gd")
const World = preload("res://world.gd")

class Paint:
	var quads := 0
	func quad(_m,_a,_b,_c,_d,_n):
		quads += 1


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
	var m := {"white": null}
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
	for file in OS.get_cmdline_user_args():
		s.P = JSON.parse_string(FileAccess.get_file_as_string(file))
		s.sw_cells.clear()
		s.crossings.clear()
		s._index_sidewalks()
		s._clean_faces()
		if s.P.lines.has("zebra"):
			seen.clear()
			for line in s.P.lines.zebra:
				var l := s._line(line)
				s._grid_crossing(paint,m,seen,l[0],l[-1])
		else:
			s._crossings(paint,m)
		print(s.P.source.name," crossings ",s.crossings.size())
	s.W.free()
	s.free()
	print("PASS kerb allowance, opposing sidewalks, complete and deduplicated crosswalk")
	quit()
