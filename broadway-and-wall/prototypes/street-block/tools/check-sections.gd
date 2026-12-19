# Godot 4.8, --headless --script <absolute path to this file>
# Inspect actual mesh vertices, including the attributes used by walls.gdshader.
extends SceneTree

const World = preload("res://world.gd")
const LOT := [[0,0],[36,0],[36,24],[0,24]]
const SHAFT := [[6,4],[30,4],[30,20],[6,20]]
const WING := [[0,0],[5,0],[5,16],[0,16]]
const PLATES := [
	{"ring":LOT,"base":0,"top":28.4},
	{"ring":SHAFT,"base":28.4,"top":71.0},
	{"ring":WING,"base":28.4,"top":35.5},
]
const GLASS := {"tint":3,"reflect":2,"clarity":1,"ratio":2,"frame":1,
	"metal":2,"pattern":1,"bands":1,"fins":1,"recess":1}
const DESIGN := {"facade":"parkstone","trim":0,"sections":[
	{"end":5,"facade":"parkstone","trim":0},
	{"end":12,"facade":"exchange#carbon","glass":GLASS},
	{"end":20,"facade":"beaux"}],
	"second":{"facade":"kent","at":"top"},"crown":"none"}
var world = World.new()

func _initialize() -> void:
	run.call_deferred()

func draw(d: Dictionary, plates: Array, construction := false):
	var it := {"bbl":"lot","cls":"office","year":2026,"floors":20,"h":71.0,"cov":1.0,
		"fp":LOT,"tiers":plates,"design":d,"shops":true,"cons":construction,"prog":0.96}
	var original := it.duplicate(true)
	world.dyn.lot = it
	world.finish_batch.clear()
	var mb = World.MB.new()
	world._dyn_building(mb,it)
	assert(it==original and mb.desk_trim==Color.TRANSPARENT)
	return mb

func inspect(surface: Dictionary, site: bool) -> void:
	var ranges := {}
	var count: int = surface.v.size()
	assert(count>0 and surface.c0.size()==4*count)
	for i in count:
		var packed := int(surface.c0[i*4])
		var id := packed%96
		var y: float = surface.v[i].y
		var kind := int(surface.c0[i*4+1])
		var bounds: Vector2 = ranges.get(id,Vector2(INF,-INF))
		ranges[id] = Vector2(minf(y,bounds.x),maxf(y,bounds.y))
		if id==world.fam_id.parkstone:
			assert(kind==world.G_SHOP and packed<96)
			assert(is_equal_approx(surface.c1[i*4],World._lin("d6cebe").r))
		else:
			assert(kind==world.G_NONE)
			if id==world.fam_id["exchange#carbon"]:
				assert(packed==id+96*World._glass_code(GLASS))
			else: assert(packed<96)
	assert(ranges.size()==3)
	assert(ranges[world.fam_id.parkstone].is_equal_approx(Vector2(0,17.75)))
	assert(ranges[world.fam_id["exchange#carbon"]].is_equal_approx(Vector2(17.75,42.6)))
	var upper: Vector2 = ranges[world.fam_id.beaux]
	assert(is_equal_approx(upper.x,42.6) and upper.y>50.0)
	if not site: assert(upper.y>=71.0)

func run() -> void:
	root.add_child(world)
	world.P = {"buildings":[],"parcels":[],"lines":{}}
	world._make_materials()
	world.lot_ring.lot = World._ring2(LOT)
	var plain = draw({"facade":"parkstone","crown":"none"},PLATES)
	# Exercise the number representation arriving over the JSON bridge.
	var mb = draw(JSON.parse_string(JSON.stringify(DESIGN)),PLATES)
	assert(mb.surf[world.roofs_mat].v==plain.surf[world.roofs_mat].v)
	inspect(mb.surf[world.wall_mat],false)
	inspect(draw(DESIGN,PLATES,true).surf[world.wall_mat],true)
	var short_base := {"base":"columns","facade":"parkstone","crown":"none",
		"sections":[{"end":2,"facade":"parkstone"},{"end":20,"facade":"exchange"}]}
	var entry = draw(short_base,[])
	for v in entry.surf[world.roofs_mat].v: assert(v.y>=71.0)
	var storefront: Dictionary = entry.surf[world.wall_mat]
	for i in storefront.v.size():
		if storefront.c0[i*4]==world.fam_id.exchange:
			assert(storefront.v[i].y>=7.09 and storefront.c0[i*4+1]==world.G_NONE)
		else:
			assert(storefront.v[i].y<=7.11 and storefront.c0[i*4+1]==world.G_SHOP)
	var single = draw(DESIGN,[])
	for v in single.surf[world.roofs_mat].v: assert(v.y>=71.0)
	var spans := [[World._ring2(LOT),0.0,85.2]]
	var runs: Array = world._finish_spans({"design":DESIGN,"cls":"office"},spans,"brick")
	assert(runs.size()==3 and runs.back().top==85.2)
	assert(runs[1].finish.paint==Color.TRANSPARENT and runs[2].finish.glass==0)
	# Max code must remain exact through GPU mesh upload. A following
	# default wall must retain its ordinary family id.
	var max_glass := {"tint":5,"reflect":2,"clarity":2,"ratio":3,"frame":2,
		"metal":3,"pattern":2,"bands":2,"fins":2,"recess":1}
	assert(World._glass_code(max_glass)==139968)
	for i in World.GLASS_FIELDS.size():
		var probe := {}
		for key in World.GLASS_FIELDS: probe[key] = 0
		probe[World.GLASS_FIELDS[i]] = 1
		assert(World._glass_code(probe)==1+[1,6,18,54,216,648,2592,7776,23328,69984][i])
	var custom = draw({"facade":"exchange","glass":max_glass,"crown":"none"},[])
	var mesh: ArrayMesh = custom.commit()
	var found := false
	for i in mesh.get_surface_count():
		if mesh.surface_get_material(i)!=world.wall_mat: continue
		var data = mesh.surface_get_arrays(i)[Mesh.ARRAY_CUSTOM0]
		assert(int(data[0])==world.fam_id.exchange+96*139968)
		found = true
	assert(found)
	assert(draw({"facade":"exchange","sections":[]},[]).surf[world.wall_mat].c0[0]==world.fam_id.exchange)
	print("PASS facade sections, setbacks, wing, construction, roof vertices, independent paint and packed glass")
	world.free()
	quit()
