# Exercise delivered-building mesh data without a display or a simulation save.
extends SceneTree

const World = preload("res://world.gd")
const LOT := [[0,0],[36,0],[36,24],[0,24]]
const SHAFT := [[5,5],[31,5],[31,19],[5,19]]
var world = World.new()

func _initialize() -> void:
	run.call_deferred()

func draw(design: Dictionary, stepped := false) -> Dictionary:
	var item := {"bbl":"test","cls":"office","year":2026,"floors":12,"h":42.6,
		"cov":1.0,"fp":LOT,"design":design,"shops":false}
	if stepped:
		# A lower wing may follow the highest tier.
		item.tiers = [{"ring":LOT,"base":0,"top":14.2},{"ring":SHAFT,"base":14.2,"top":42.6},
			{"ring":[[0,0],[4,0],[4,20],[0,20]],"base":14.2,"top":21.3}]
	world.dyn.test = item
	world.finish_batch.clear()
	var mb = World.MB.new()
	world._dyn_building(mb,item)
	assert(mb.desk_trim==Color.TRANSPARENT)
	var surface: Dictionary = mb.surf[world.wall_mat]
	assert(surface.c0.size()==surface.v.size()*4 and surface.c1.size()==surface.c0.size())
	return surface

func extent(surface: Dictionary, family: String) -> Vector2:
	var limits := Vector2(INF,-INF)
	var id: int = world.fam_id[family]
	for i in surface.v.size():
		if surface.c0[4*i]!=id: continue
		var y: float = surface.v[i].y
		limits.x = minf(limits.x,y)
		limits.y = maxf(limits.y,y)
	return limits

func check_balconies(family: String, corner: String) -> void:
	draw({"facade":family,"depth":"balconies","corner":corner},true)
	var spans := world._tiers_of(world.dyn.test)
	for span in spans:
		span[0] = world._cornered(span[0],corner)
	var lower := 0
	var upper := 0
	for prop in world.dyn_props.test:
		if not prop[0].begins_with("balcony"): continue
		var at: Vector3 = prop[1]
		var point := Vector2(at.x,-at.z)
		var attached := false
		for span in spans:
			if at.y+1.0<span[1] or at.y+1.0>=span[2]: continue
			var ring: PackedVector2Array = span[0]
			for i in ring.size():
				var foot := Geometry2D.get_closest_point_to_segment(point,ring[i],ring[(i+1)%ring.size()])
				if point.distance_to(foot)<0.02: attached = true
			var outside := point+Vector2(sin(prop[2]),-cos(prop[2]))
			assert(not Geometry2D.is_point_in_polygon(outside,ring),"Balcony enters a wing at "+str(at))
		assert(attached,"Balcony detached at "+str(at))
		if at.y<14.19: lower+=1
		if at.y>21.31: upper+=1
	assert(lower>0 and upper>0)

func check_offices() -> void:
	for part in ["ArcadePier","OrielApron","OrielSeam"]:
		assert(world.finish_meshes.has(part),part)
	for key in ["civic","civic#ash","oriel","oriel#buff"]:
		var pier := "ArcadePier" if key.begins_with("civic") else "OrielSeam"
		var custom := draw({"facade":key,"depth":"flat"})
		assert(not world.finish_batch.has(pier))
		assert(extent(custom,key).x==0)
		draw({"facade":key,"depthAdd":["bays"]})
		assert(not world.finish_batch.has(pier))
		var stock := draw({"facade":key,"trim":1,"second":{"at":"top","facade":"harbor"}},true)
		assert(is_equal_approx(extent(stock,"harbor").x,35.5))
		assert(world.finish_batch.has(pier))
		for instance in world.finish_batch[pier]:
			var tr: Transform3D = instance[0]
			assert(tr.origin.y>=3.54 and tr.origin.y+tr.basis.y.y<=35.501)
			assert(instance[1].is_equal_approx(Color.html("5a7156")))
		if pier=="OrielSeam": assert(world.finish_batch.has("OrielApron"))
		draw({"facade":key,"depth":"loggias"})
		assert(not world.finish_batch.has(pier))
	# Stock heights have decimetre precision. Keep the last complete
	# precast module on the terrace and stop at its actual roof.
	world.finish_batch.clear()
	world._office_front(World.MB.new(),Vector2.ZERO,Vector2(14,0),24.8,31.5,"civic",0,
		Color.WHITE,Color.WHITE,Color.WHITE,Color.WHITE)
	var highest := 0.0
	for piece in world.finish_batch.ArcadePier:
		highest=maxf(highest,piece[0].origin.y+piece[0].basis.y.y)
	assert(is_equal_approx(highest+0.22,31.5))
	print("PASS office bays, plate edges, depth overrides, secondary finish and trim")


func run() -> void:
	root.add_child(world)
	world.P = {"buildings":[],"parcels":[]}
	world._make_materials()
	world.lot_ring.test = World._ring2(LOT)
	world._load_finish_meshes()
	check_offices()
	for length in [12.0,20.3,40.0]:
		for seed in [0.2,0.8]:
			var door: float = world._door_fraction(length,"garden",seed,Vector2.ZERO,Vector2.RIGHT)
			var bays := floori(length/float(world.style_info.garden.bay))
			assert(is_equal_approx(fposmod(door*bays,1.0),0.5))
	# The desk offers tops by base family, independent of the colourway.
	# Match the two streetFacade samples in design-cases.ts.
	assert(world._family("office",2002,17,0,"x","",60.35).get_slice("#",0)=="parkstone")
	assert(world._family("office",2002,17,0,"1234567890","",60.35).get_slice("#",0)=="screen")
	check_balconies("exchange","")
	check_balconies("prism","chamfer")
	for part in ["RetailTray","GardenPorch","FlexPortal","DockStripe","Transfer","Walkway","Brow","StepCrest","DropOff","BoulevardGuard","BoulevardChevron"]:
		assert(world.finish_meshes.has(part),part)
	var fitted := draw({"facade":"prism"},true)
	var transfer := false
	for i in range(0,fitted.c0.size(),4):
		var code: float = fitted.c0[i+1]
		if is_equal_approx(fposmod(code,1.0)*4096.0,14.2): transfer=true
	assert(transfer)
	var control := draw({"facade":"brick"})
	var colors := ["d6cebe","5a7156","403e3d","d2885f","aba598"]
	for i in colors.size():
		var wall := draw({"facade":"brick","trim":float(i)})
		var color := Color.html(colors[i]).srgb_to_linear()
		assert(Vector3(wall.c1[0],wall.c1[1],wall.c1[2]).is_equal_approx(Vector3(color.r,color.g,color.b)))
	assert(draw({"facade":"brick","trim":5}).c1==control.c1)
	var loggia := draw({"facade":"brick","depth":"loggias"})
	var recessed := false
	for point in loggia.v:
		if is_equal_approx(point.z,-1.35):
			assert(point.y>=7.09)
			recessed = true
	assert(recessed and world.dyn_props.test.is_empty())
	var bays := draw({"facade":"madison","depthAdd":["bays"]})
	assert(extent(bays,"harbor").x<4.0 and extent(bays,"brick").x==INF)
	assert(extent(draw({"facade":"madison","base":"stone"}),"beaux").x==0)
	assert(extent(draw({"facade":"madison","crown":"lantern"}),"harbor").y>42.6)
	var top := {"facade":"brick","second":{"at":"top","facade":"exchange#carbon"}}
	var upper := extent(draw(top,true),"exchange#carbon")
	assert(is_equal_approx(upper.x,35.5) and upper.y>=42.6)
	top.corner = "tower"
	var corner := extent(draw(top,true),"exchange#carbon")
	assert(is_equal_approx(corner.x,14.2) and corner.y>=46.14)
	print("PASS automatic families, stepped balconies, paint swatches, recessed loggias, pop-out glass, stone, stepped cladding and corner tower")
	world.free()
	quit()
