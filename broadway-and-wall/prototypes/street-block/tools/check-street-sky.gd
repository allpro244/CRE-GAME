# The street front, window frames and roof metal of an older wall (src/godot/streetSky.ts), with no simulation save:
#   godot --headless --path <dev project> --script tools/check-street-sky.gd
extends SceneTree

const World = preload("res://world.gd")
var city = World.new()

func _initialize() -> void:
	run.call_deferred()

func draw(style: Dictionary, w := 36.0, d := 24.0, extra := {}) -> Dictionary:
	var ring := [[0,0],[w,0],[w,d],[0,d]]
	var item := {"bbl":"look","cls":"multifamily","year":2003,"floors":6,"h":21.3,"fp":ring,"cov":1.0,"design":style,"shops":false}
	item.merge(extra,true)
	city.lot_ring.look = World._ring2(ring)
	city.finish_batch.clear()
	var mb = World.MB.new()
	await city._dyn_building(mb,item)
	assert(mb.desk_style.is_empty() and mb.desk_trim==Color.TRANSPARENT)
	for surface in mb.surf.values():
		assert(surface.v.size()==surface.c.size() and surface.v.size()==surface.n.size())
		for i in surface.v.size(): assert(surface.v[i].is_finite() and surface.n[i].is_finite())
	return mb.surf

func run() -> void:
	root.add_child(city)
	city.P = {"buildings":[],"parcels":[]}
	city._make_materials()
	city._load_finish_meshes()
	var plain := await draw({"facade":"brick"})
	for front in World.FAC.ENTRANCES:
		var s := await draw({"facade":"brick","frontage":front})
		assert(s.has(city.pier_metal) and s.size()<=plain.size()+2,front)
		assert(is_equal_approx(lowest(s[city.wall_mat]),0.0))
	var shops := {"shops":true}
	for front in ["metal","bronze","steel"]:
		assert((await draw({"facade":"brick","frontage":front},36,24,shops)).has(city.pier_metal),front)
	var wine := await draw({"facade":"brick","frontage":"canvas","awningColor":"wine"},36,24,shops)
	var navy := await draw({"facade":"brick","frontage":"canvas","awningColor":"navy"},36,24,shops)
	assert(wine[city.awning_mat].c!=navy[city.awning_mat].c and wine[city.wall_mat].c1==navy[city.wall_mat].c1)
	var works := {"cls":"industrial","floors":2,"h":7.1}
	for front in ["metal","steel"]:
		assert((await draw({"facade":"ind1","frontage":front},48,30,works)).has(city.pier_metal),front)
	# frames ride above the grade in the walls' last number, and leave the rest of it alone
	for paint in World.FAC.FRAME_CODE:
		var c1: PackedFloat32Array = (await draw({"facade":"brick","frameFinish":paint}))[city.wall_mat].c1
		assert(is_equal_approx(c1[3]-plain[city.wall_mat].c1[3],8.0*World.FAC.FRAME_CODE[paint]))
	assert((await draw({"facade":"brick"}))[city.wall_mat].c1==plain[city.wall_mat].c1,"nothing is left on the next building")
	# every pitched roof takes the metal, in the seamed roof's own material
	for roof in ["gable","hip","shed","gambrel","mansard","sawtooth"]:
		var slate := await draw({"facade":"brick","roof":roof})
		var copper := await draw({"facade":"brick","roof":roof,"roofMetal":"copper"})
		assert(copper.has(city.roofs_mat) and is_equal_approx(highest(copper),highest(slate)),roof)
	# a gable and a shed are closed at the ends: something upright faces out over the walls at both
	for roof in ["gable","shed"]:
		for metal in [{},{"roofMetal":"zinc"}]:
			var faces := {}
			for s in (await draw({"facade":"kent","roof":roof}.merged(metal))).values():
				for i in s.v.size():
					if s.v[i].y>22.8 and absf(s.n[i].x)>0.99: faces[signf(s.n[i].x)]=true
			assert(faces.has(1.0) and faces.has(-1.0),roof)
	# a lot too narrow for a floor set back 3 m: the building stands on the ground
	for base in ["columns","arcade"]:
		assert(is_equal_approx(lowest((await draw({"facade":"brick","base":base},5.8,16.0))[city.wall_mat]),0.0),base)
		assert((await draw({"facade":"brick","base":base}))[city.band_mat].v!=plain[city.band_mat].v,base)
	print("PASS street fronts, awnings, docks, frames, roof metal, narrow bases and the state left behind")
	city.free()
	quit()

func lowest(s: Dictionary) -> float:
	var y := INF
	for p in s.v: y = minf(y,p.y)
	return y

func highest(surf: Dictionary) -> float:
	var y := -INF
	for s in surf.values():
		for p in s.v: y = maxf(y,p.y)
	return y
