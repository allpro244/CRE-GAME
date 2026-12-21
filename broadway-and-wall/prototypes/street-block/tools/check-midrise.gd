# Run in an imported developer project. Check both the complete floor grid
# and a delivered Build Desk project, including its actual Blender meshes.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var w := World.new()
	root.add_child(w)
	w.P={"buildings":[],"parcels":[]}
	w._make_materials()
	w._load_finish_meshes()
	var parts := {"brick":"CourtPier","ind1":"MillColumn","ind2":"MillColumn","roman":"LoftPanel",
		"veil":"SunShelf","clinic":"SunShelf","vault":"LoggiaPost","podium":"LoggiaPost"}
	var axes := Vector2(0.8,0.6)
	w.lot_ring.test=World._ring2([[0,0],[36,0],[36,21],[0,21]])
	# Fitted above a double height lobby, including a 2.25 m frieze.
	for part in ["PWCastFlute","PWCastApron","PWCastVent","PWBeam"]:
		var mesh: Mesh = w.finish_meshes[part]
		assert(mesh.get_surface_count()==1 and mesh.get_faces().size()<=300)
	for fam in ["waffle","waffle#ash","breuer","breuer#graphite"]:
		w.finish_batch.clear()
		assert(not w._cast_front(Vector2.ZERO,axes*18,0,27.1,fam,World.G_LOBBY,Color.WHITE,Color.WHITE,0.1))
		assert(not w._cast_front(Vector2.ZERO,axes*4,0,27.1,fam,World.G_LOBBY,Color.WHITE,Color.WHITE,0.7))
		assert(w.finish_batch.is_empty())
		assert(w._cast_front(Vector2.ZERO,axes*18.1,0,27.1,fam,World.G_LOBBY,Color.WHITE,Color.WHITE,0.7))
		if fam.begins_with("waffle"):
			assert(w.finish_batch.PWCastFlute.size()==6 and w.finish_batch.PWCastVent.size()==5)
			assert(w.finish_batch.PWCastApron.size()==20)
		else:
			assert(w.finish_batch.PWBeam.size()==25)
		for part in w.finish_batch:
			for item in w.finish_batch[part]:
				var aabb: AABB = item[0]*w.finish_meshes[part].get_aabb()
				assert(aabb.position.y>=7.099 and aabb.end.y<=27.1)
		w.finish_batch.clear()
		w._cast_front(Vector2.ZERO,axes*18.1,3*World.FLOOR_M,7*World.FLOOR_M,fam,World.G_LOBBY,Color.WHITE,Color.WHITE,0.26)
		assert(not w.finish_batch.has("PWCastVent"))
		if fam.begins_with("breuer"): assert(w.finish_batch.PWBeam.size()==10)
	var cases := 0
	for fam in w.style_info:
		var key := str(fam).get_slice("#",0)
		if key not in parts: continue
		for floors in [5,10,15,25,35,50,70]:
			var top: float = floors*World.FLOOR_M
			w.finish_batch.clear()
			w._midrise_face(fam,Vector2.ZERO,axes*2,0,top,World.G_SHOP,true,Color.WHITE,Color.WHITE,0.1)
			assert(w.finish_batch.is_empty())
			w._midrise_face(fam,Vector2.ZERO,axes*36,0,top,World.G_SHOP,true,Color.WHITE,Color.WHITE,0.1)
			assert(w.finish_batch.has(parts[key]),fam)
			for part in w.finish_batch:
				assert(w.finish_meshes.has(part),part)
				for item in w.finish_batch[part]:
					var tr: Transform3D = item[0]
					assert(tr.is_finite() and tr.basis.determinant()>0)
					var box: AABB = tr*w.finish_meshes[part].get_aabb()
					assert(box.position.y>=World.FLOOR_M-0.01 and box.end.y<=top+(1.5 if part=="CourtGable" else 0.01),part)
			cases+=1
		w.finish_batch.clear()
		w._midrise_face(fam,Vector2.ZERO,axes*36,0,24,World.G_LOADING,false,Color.WHITE,Color.WHITE,0.9)
		assert(not w.finish_batch.has("CourtGable"))
		if key in ["ind1","ind2"]: assert(w.finish_batch.is_empty())
		w.finish_batch.clear()
		w._dyn_building(World.MB.new(),{"bbl":"test","cls":"industrial" if key in World.WORKS else "office","h":24.85,"floors":7,"year":2026,
			"shops":true,"cov":1.0,"design":{"facade":fam}})
		assert(w.finish_batch.has(parts[key]),"Delivery "+fam)
		if key=="podium": assert(w.finish_batch.has("ShopHood"))
		if key=="vault": assert(w.finish_batch.has("LoggiaBrow"))
	# A flat roof must end at the coping. A mansard carries the upper
	# row of windows. Do not count the separate equipment instances.
	for roof in ["flat","mansard",""]:
		var mb := World.MB.new()
		w.finish_batch.clear()
		w._dyn_building(mb,{"bbl":"test","cls":"multifamily","h":24.85,"floors":7,"year":2026,
			"shops":false,"cov":1.0,"design":{"facade":"beaux#park","roof":roof}})
		var peak := 0.0
		for surface in mb.surf.values():
			for vertex in surface.v: peak=maxf(peak,vertex.y)
		assert(peak>=24.84 and (peak<26.5)==(roof=="flat"),str([roof,peak]))
	print("PASS ",cases," height cases, delivered facade choices, angled fronts and mesh bounds")
	w.free()
	quit()
