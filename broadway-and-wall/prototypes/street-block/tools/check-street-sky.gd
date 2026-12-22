# Native Build Desk and delivered facade path, with no simulation save.
extends SceneTree

const World = preload("res://world.gd")
var city = World.new()

func _initialize() -> void:
	run.call_deferred()

func draw(style: Dictionary, w := 36.0, d := 24.0, shops := false):
	var ring := [[0,0],[w,0],[w,d],[0,d]]
	var item := {"bbl":"look","cls":"multifamily","year":2003,"floors":6,"h":21.3,
		"fp":ring,"cov":1.0,"design":style,"shops":shops}
	city.lot_ring.look=World._ring2(ring)
	city.dyn.look=item
	city.finish_batch.clear()
	var mb = World.MB.new()
	city._dyn_building(mb,item)
	assert(mb.desk_style.is_empty() and mb.desk_trim==Color.TRANSPARENT)
	for surface in mb.surf.values():
		assert(surface.v.size()==surface.c.size() and surface.v.size()==surface.n.size())
		for idx in surface.idx: assert(idx>=0 and idx<surface.v.size())
	return mb.surf

func run() -> void:
	root.add_child(city)
	city.P={"buildings":[],"parcels":[]}
	city._make_materials()
	city._proc_props()
	for treatment in ["arcade","columns"]:
		var narrow=draw({"facade":"italianate","base":treatment},5.8,16.0)
		var foot := INF
		for p in narrow[city.wall_mat].v: foot=minf(foot,p.y)
		assert(foot==0.0,"No floating upper floor on a narrow lot")
	var normal=draw({"facade":"kent"})
	for feature in World.FAC.ROOF_SPACE:
		var deck=draw({"facade":"kent","roofFeature":feature})
		assert(deck[city.band_mat].v.size()>normal[city.band_mat].v.size(),feature)
		assert(deck.size()==normal.size(),"Reuse existing roof surfaces")
	var narrow_plate=World._ring2([[0,0],[6,0],[6,12],[0,12]])
	assert(not World.FAC.rooftop(city,World.MB.new(),narrow_plate,10.0,"pool"))
	var pitched=draw({"facade":"brick","roof":"gambrel"})
	var mansard=draw({"facade":"brick","roof":"mansard"})
	assert(pitched[city.band_mat].v!=mansard[city.band_mat].v)
	var sloped=draw({"facade":"harbor","crown":"slant"})
	var tip := 0.0
	for p in sloped[city.band_mat].v: tip=maxf(tip,p.y)
	assert(tip>24.0)
	var wine=draw({"facade":"kent","frontage":"canvas","awningColor":"wine"},36,24,true)
	var navy=draw({"facade":"kent","frontage":"canvas","awningColor":"navy"},36,24,true)
	assert(wine[city.awning_mat].c!=navy[city.awning_mat].c)
	assert(wine[city.wall_mat].c1==navy[city.wall_mat].c1)
	for paint in World.FAC.FRAME_CODE:
		var frames=draw({"facade":"kent","frameFinish":paint})
		assert(is_equal_approx(frames[city.wall_mat].c1[3]-normal[city.wall_mat].c1[3],8.0*World.FAC.FRAME_CODE[paint]))
	assert(draw({"facade":"kent"})[city.wall_mat].c1==normal[city.wall_mat].c1)
	print("PASS Street and Sky, fitted bases, roof features, crown, independent paints and state reset")
	city.free()
	quit()
