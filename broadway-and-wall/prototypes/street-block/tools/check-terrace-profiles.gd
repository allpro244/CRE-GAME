# Synthetic tests and optional audit of a game payload supplied through --city=.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var w = World.new()
	root.add_child(w)
	w._make_materials()
	var stock := []
	for i in 128:
		stock.append({"bbl":str(i),"height":124.25,"floors":35,"base":0.0,"cls":"office","year":1986,
			"roof":1,"deco":"","tone":0,"ring":[[0,0],[45,0],[45,32],[0,32]]})
	var count := 0
	var asymmetric := 0
	var multiple := 0
	var actual := false
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--city="):
			stock=JSON.parse_string(FileAccess.get_file_as_string(a.trim_prefix("--city="))).buildings
			actual=true
	w._index_elevations(stock)
	var start := Time.get_ticks_usec()
	for b in stock:
		if b.deco!="" or b.roof!=1: continue
		var ring := World._ccw(World._ring2(b.ring))
		b.r2=ring
		var fam: String = w._stock_family(b,b.bbl)
		if not w._skyline_profile(b,ring,fam).is_empty(): continue
		var plan: Dictionary = w._crown_plan(b,fam)
		if not plan.has("lot"): continue
		count+=1
		assert(plan==w._crown_plan(b,fam))
		assert(plan.cut>b.base and plan.cut<b.height)
		if plan.tiers.size()>1: multiple+=1
		if World._centroid(plan.tiers.back()[0]).distance_to(World._centroid(ring))>0.5: asymmetric+=1
		var base: float = plan.cut
		for t in plan.tiers:
			assert(is_equal_approx(base,t[1]) and t[2]>base)
			assert(World._area(t[0])<World._area(ring))
			assert(Geometry2D.triangulate_polygon(t[0]).size()==3*(t[0].size()-2))
			for point in t[0]:
				if Geometry2D.is_point_in_polygon(point,ring): continue
				var d := INF
				for j in ring.size():
					d = minf(d,point.distance_to(Geometry2D.get_closest_point_to_segment(point,ring[j-1],ring[j])))
				assert(d<0.015)
			ring=t[0]
			base=t[2]
		assert(is_equal_approx(base,float(b.height)))
	if not actual: assert(count>32 and asymmetric>12 and multiple>12)
	print("PASS fitted lots=",count," off-centre=",asymmetric," multiple=",multiple," audit ms=",(Time.get_ticks_usec()-start)/1000.0)
	w.queue_free()
	quit()
