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

func run() -> void:
	root.add_child(world)
	world.P = {"buildings":[],"parcels":[]}
	world._make_materials()
	world.lot_ring.test = World._ring2(LOT)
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
	# A bay must have only a front pane. No secondary mini-roof or
	# inverted boxes on the two-storey glass top of this existing office.
	var legacy := draw({"facade":"breuer","depthAdd":["bays"],"trim":3,"second":{"at":"top","facade":"harbor"}},true)
	var projections := 0
	for i in legacy.v.size():
		if legacy.c0[4*i]!=world.fam_id.harbor: continue
		var vertex: Vector3 = legacy.v[i]
		if vertex.y>35.51:
			assert(vertex.x>=5.0 and vertex.x<=31.0 and vertex.z<=-5.0 and vertex.z>=-19.0)
		if vertex.z>0:
			assert(is_equal_approx(vertex.z,0.58))
			projections+=1
	assert(projections>0)
	var top := {"facade":"brick","second":{"at":"top","facade":"exchange#carbon"}}
	var upper := extent(draw(top,true),"exchange#carbon")
	assert(is_equal_approx(upper.x,35.5) and upper.y>=42.6)
	top.corner = "tower"
	var corner := extent(draw(top,true),"exchange#carbon")
	assert(is_equal_approx(corner.x,14.2) and corner.y>=46.14)
	print("PASS paint swatches, recessed loggias, pop-out glass, stone, stepped cladding and corner tower")
	world.free()
	quit()
