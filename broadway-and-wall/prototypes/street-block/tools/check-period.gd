# Run with godot --headless --path <imported project> --script <absolute path to this file>
extends SceneTree
const World = preload("res://world.gd")
const PARTS := {
	"parksouth":"PW1", "sutton":"PW2", "avenue":"PW3", "madison":"PW4",
	"waffle":"PW5", "breuer":"PW6", "ind1":"IND1", "ind2":"IND2",
	"ind3":"IND3", "ind4":"IND4",
}

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world = World.new()
	root.add_child(world)
	world.P = {"buildings": [], "parcels": []}
	world._make_materials()
	# A walk on one side and plant on the other leave a single curb.
	var flat := World._ring2([[-15,-10],[15,-10],[15,10],[-15,10]])
	var bounds2 := Rect2(-15,-10,30,20)
	var taken := [Rect2(-7,5,5,2)]
	var lights = world._roof_lights(flat,bounds2,taken,1.0,-5.6,2)
	assert(lights.size()==1 and lights[0].is_equal_approx(Vector2(4.05,5.6)))
	assert(world._roof_lights(flat,bounds2,taken,1.0,-5.6,2).is_empty())
	var court := World._ring2([[-15,-10],[15,-10],[15,10],[1,10],[1,1],[-1,1],[-1,10],[-15,10]])
	assert(world._roof_lights(court,bounds2,[],1.0,-5.6,1).is_empty())
	# Local paving coordinates must survive a rotated building and batching.
	var yard = World.MB.new()
	var start := Vector2(14,9)
	var axis := Vector2.from_angle(0.65)
	world._truck_court(yard,start,axis*52.0,15.0)
	var apron: Dictionary = yard.surf[world.apron_mat]
	assert(apron.v.size()==4 and apron.idx.size()==6)
	for j in apron.v.size():
		var pt: Vector3 = apron.v[j]
		var uv: Vector2 = apron.uv[j]
		var expected := start+axis*uv.x+axis.orthogonal()*uv.y
		assert(expected.distance_to(Vector2(pt.x,-pt.z))<0.001)
		assert(apron.uv2[j].distance_to(Vector2(52,15))<0.001)
	assert(world.apron_mat.get_shader_parameter("apron")==1.0)
	print("PASS dock paving orientation and dimensions")
	var plate := World._ring2([[0,0],[48,0],[48,22],[0,22]])
	var open := [true,true,true,true]
	var large := World._ring2([[-2,-38],[50,-38],[50,60],[-2,60]])
	assert(World._loading_faces(plate,large,open,true)=={0:36.0,2:36.0})
	assert(World._loading_faces(plate,large,open,false).size()==1)
	var shallow := World._ring2([[-2,-10],[50,-10],[50,23],[-2,23]])
	assert(World._loading_faces(plate,shallow,open,true)=={0:9.0})
	var notched := World._ring2([[-2,-38],[7,-38],[7,-7],[8,-7],[8,-38],[50,-38],[50,23],[-2,23]])
	assert(World._loading_faces(plate,notched,open,true)=={0:6.0})
	assert(World._loading_faces(plate,large,[false,false,true,false],true)=={2:36.0})
	for count in [1,2,6,12,40,85]:
		for steel in [true,false]:
			var prev := Vector3i.ZERO
			for step in 95:
				var levels := World._site_levels(step*0.01,count,steel)
				assert(levels.x>=levels.y and levels.y>=levels.z and levels.x<=count)
				assert(levels.x>=prev.x and levels.y>=prev.y and levels.z>=prev.z)
				prev=levels
			assert(prev==Vector3i.ONE*count)
	assert(World._open_site({"cons":true,"prog":0.94}))
	assert(not World._open_site({"cons":true,"prog":0.95}))
	print("PASS loading walls, concave lots and 1,140 construction stages")
	var cases := 0
	for style in PARTS:
		var keys := []
		for key in world.style_info:
			if key.get_slice("#",0) == style:
				keys.append(key)
		assert(keys.size() == 2 and style in keys, style)
		assert(world.fam_id[keys[0]] != world.fam_id[keys[1]], style)
		var industrial: bool = style.begins_with("ind")
		var floors := 4 if industrial else 16
		var residential: bool = style in ["parksouth","sutton"]
		var use := "industrial" if industrial else ("multifamily" if residential else "office")
		for key in keys:
			if industrial:
				assert(world._design_fam({"cls":"office","design":{"facade":key}},"brick")=="brick")
				assert(world._design_fam({"cls":"industrial","design":{"facade":key}},"brick")==key)
			for width in [17,46]:
				world.lot_ring["test"] = PackedVector2Array([Vector2.ZERO,Vector2(width,0),
					Vector2(width,24),Vector2(0,24)])
				for shops in [false,true]:
					var label := "%s width=%d shops=%s" % [key,width,shops]
					var mb = World.MB.new()
					world._dyn_building(mb, {"bbl":"test","cls":use,"design":{"facade":key},
						"h":floors*World.FLOOR_M,"floors":floors,"year":2026,"shops":shops,"cov":1})
					var attributes = mb.surf[world.wall_mat].c0
					var found := false
					for j in range(0,attributes.size(),4):
						if attributes[j] != world.fam_id[key]: continue
						var ground := int(attributes[j+1])
						if ground == World.G_NONE: continue
						if shops:
							assert(ground == World.G_SHOP,label)
						elif industrial:
							assert(ground in [World.G_DOOR,World.G_LOADING],label)
						elif residential:
							assert(ground in [World.G_LOBBY,World.G_DOOR],label)
						else:
							assert(ground == World.G_LOBBY,label)
						found = true
					assert(found,label)
					for surface in mb.surf.values():
						for point in surface.v: assert(point.is_finite(),label)
					assert(world.finish_batch.has(PARTS[style]),label)
					var suffix: String = PARTS[style].right(1)
					if industrial:
						assert(world.finish_batch.has("INDDock"+suffix)==(not shops),label)
					else:
						assert(world.finish_batch.has("PWLobby"+suffix)==(not shops),label)
						assert(world.finish_batch.has("PWRoof"+suffix),label)
						if style=="parksouth" and width==46:
							assert(world.finish_batch.has("PWLoggia1"),label)
					var chunk := MeshInstance3D.new()
					var expected := {}
					for part in world.finish_batch:
						expected[part] = world.finish_batch[part].size()
					var actual := {}
					world._finish_cell(chunk)
					for instance in chunk.get_children():
						var part: String = instance.get_meta("italianate")
						actual[part] = actual.get(part,0) + instance.multimesh.instance_count
						assert(instance.multimesh.mesh.get_surface_count() > 0,label)
						assert(instance.multimesh.instance_count > 0,label)
						for quality in ["low","medium","high","max","extreme","ultra"]:
							world.finish_quality = quality
							world._finish_range(instance)
							assert(instance.visible == (quality in ["high","max","extreme","ultra"]),label)
					assert(actual == expected,label)
					chunk.free()
					cases += 1
	var workshop = World.MB.new()
	world._dyn_building(workshop, {"bbl":"test","cls":"industrial","design":{"facade":"ind3","roof":"sawtooth"},
		"h":4*World.FLOOR_M,"floors":4,"year":2026,"shops":false,"cov":1})
	assert(workshop.surf.has(world.clerestory))
	for point in workshop.surf[world.clerestory].v:
		assert(point.is_finite() and point.y<=4*World.FLOOR_M+2.601)
	# The vertical end triangles must face the street on both sides.
	var roof = World.MB.new()
	world._north_lights(roof,Vector3.ZERO,Vector3(30,0,0),Vector3(30,0,-12),Vector3(0,0,-12))
	var skin = roof.surf[world.band_mat]
	for i in skin.v.size():
		var normal: Vector3 = skin.n[i]
		if absf(normal.z)>0.99:
			assert(normal.z*(skin.v[i].z+6.0)>0)
	# A generated residential slab with a shallow neighboring wing
	# touching only one corner of the proposed run.
	var part_name := "PWCityDeck1"
	world.finish_batch.clear()
	var deck = World.MB.new()
	var ob := World._ring2([[4,-2],[5,-2],[5,-1],[4,-1]])
	world.bidx = {Vector2i(0,-1):[[ob,0.0,10.6,"other",Rect2(4,-2,1,1),2]]}
	var code: int = world._city_decks(deck,Vector2.ZERO,Vector2(18,0),0,53.25,1,true)
	assert(code==4*8+2)
	assert(deck.surf[world.terrace_glass].v.size()==11*3*4)
	assert(world.finish_batch[part_name].size()==22)
	assert(deck.surf.has(world.band_mat) and not deck.surf.has(world.pier_metal))
	for item in world.finish_batch[part_name]:
		var xf: Transform3D = item[0]
		assert(xf.origin.y>10.9 and xf.origin.y+1.35<53.25)
		assert(xf.origin.x>=5.39 and xf.origin.x<=9.01)
	var cell := MeshInstance3D.new()
	world._finish_cell(cell)
	var panel: Mesh = world.finish_meshes[part_name]
	assert(panel.get_surface_count()==1 and panel.surface_get_material(0).get_shader_parameter("vcol"))
	var bounds := panel.get_aabb()
	assert(bounds.size.is_equal_approx(Vector3(3.6,1.35,1.35)))
	assert(bounds.position.is_equal_approx(Vector3(-1.8,0,0)))
	assert(panel.surface_get_arrays(0)[Mesh.ARRAY_INDEX].size()<=60*3)
	cell.free()
	world.finish_batch.clear()
	world._city_decks(deck,Vector2.ZERO,Vector2(7,0),0,53.25,1,false)
	assert(world.finish_batch.is_empty())
	# The street needs two connected bays and a full bay at both ends.
	code=world._city_decks(deck,Vector2.ZERO,Vector2(12,0),0,53.25,1,false)
	assert(code==0)
	assert(world.finish_batch.is_empty())
	code=world._city_decks(deck,Vector2.ZERO,Vector2(15,0),0,53.25,1,false)
	assert(code==4*8+5)
	assert(world.finish_batch[part_name].size()==22)
	for item in world.finish_batch[part_name]:
		var center: Vector3 = item[0].origin
		assert(absf(absf(center.x-7.5)-1.875)<0.001 and center.y>10.9)
	world.finish_batch.clear()
	for use in ["hotel","office","multifamily","mixed","residential"]:
		var b := {"bbl":"tower","base":0,"height":53.25,"cls":use,"deco":""}
		var homes: bool = use in ["multifamily","mixed","residential"]
		assert(world._has_gallery(b,"parksouth#slate")==homes)
		assert(world._has_gallery(b,"parksouth",{"tiers":[],"screen":[plate,53.25,57.75]})==homes)
		assert(not world._has_gallery(b,"parksouth",{"deck_ring":plate}))
	# A podium blocks the base of a street wall but leaves the upper
	# apartment floors clear. Detect regressions in the _volume gate.
	var lot := World._ring2([[0,0],[18,0],[18,18],[0,18]])
	var podium := World._ring2([[-2,-2],[20,-2],[20,20],[-2,20]])
	var neighbor := [podium,0.0,8.0,"podium",Rect2(-2,-2,22,22),2]
	for x in [-1,0]:
		for y in [-1,0]:
			world.bidx[Vector2i(x,y)] = [neighbor]
	world._volume(World.MB.new(),lot,0,53.25,"parksouth",Color.WHITE,false,false,true,World.G_SHOP,1999,"tower",1,true,false,false,false,false,true)
	assert(world.finish_batch.has(part_name))
	for item in world.finish_batch[part_name]:
		assert(item[0].origin.y>8.0)
	world.finish_batch.clear()
	world.bidx.clear()
	# A terrace replaces stacks even on an 18 m frontage. No fractional
	# balcony code can leak onto the shop face or the wall above it.
	var setback = World.MB.new()
	var rear := World._ring2([[0,3],[18,3],[18,18],[0,18]])
	world._volume(setback,lot,0,42.6,"parksouth",Color.WHITE,false,false,true,World.G_SHOP,1964,"tower",1,false,false,false,false,false,true,4,false,rear)
	world._volume(setback,rear,42.6,53.25,"parksouth",Color.WHITE,false,false,true,World.G_NONE,1964,"tower",1,true,false,false,false,false,false,-1,false,PackedVector2Array(),lot)
	assert(not world.finish_batch.has(part_name))
	var data = setback.surf[world.wall_mat].c0
	var exits := 0
	for j in range(0,data.size(),4):
		assert(is_equal_approx(data[j+1],roundf(data[j+1])))
		if is_equal_approx(data[j+2],-42.6): exits+=1
	assert(exits==4)
	for part in ["PWInfill","PWVisor","PWCoping"]:
		var kit: Mesh = world.finish_meshes[part]
		assert(kit.get_surface_count()==1 and kit.get_faces().size()<=3*160)
		assert(kit.get_aabb().size.x<=1.0 and kit.get_aabb().size.y<World.FLOOR_M)
	# One rolled stile per whole bay no matter how many floors are above the lobby.
	for stories in [6,24]:
		world.finish_batch.clear()
		world._period_face(World.MB.new(),Vector2.ZERO,Vector2(15,0),0,stories*World.FLOOR_M,"madison",World.G_LOBBY,false,true,false)
		assert(world.finish_batch["PWStile1"].size()==4)
		assert(world.finish_batch["PWCoping"].size()==4)
		for part in ["PWInfill","PWVisor"]:
			assert(world.finish_batch[part].size()==4*(stories-2))
			for inst in world.finish_batch[part]:
				assert(is_equal_approx(inst[0].basis.x.length(),3.75))
				assert(inst[0].origin.y>=2*World.FLOOR_M-0.0001 and inst[0].origin.y<stories*World.FLOOR_M)
		for inst in world.finish_batch["PWStile1"]:
			assert(is_equal_approx(inst[0].origin.y,2*World.FLOOR_M))
			assert(is_equal_approx(inst[0].basis.y.y,(stories-2)*World.FLOOR_M-0.10))
	for fam in ["madison","madison#bronze"]:
		world.finish_batch.clear()
		var edge := Vector2.LEFT if fam=="madison" else Vector2.RIGHT
		world._period_face(World.MB.new(),Vector2.ZERO,edge*15,3*World.FLOOR_M,6*World.FLOOR_M,fam,World.G_LOBBY,false,false,false)
		assert(world.finish_batch["PWInfill"].size()==12)
		assert(not world.finish_batch.has("PWVisor") and not world.finish_batch.has("PWCoping"))
		world.finish_batch.clear()
		world._period_face(World.MB.new(),Vector2.ZERO,edge*15,0,6*World.FLOOR_M,fam,World.G_LOBBY,false,true,true)
		assert(world.finish_batch.has("PW4") and not world.finish_batch.has("PWInfill"))
	assert(cases == 80)
	print("PASS ",cases," postwar and industrial facade cases")
	quit()
