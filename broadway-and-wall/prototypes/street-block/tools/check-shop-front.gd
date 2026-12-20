# Run with godot --headless --path godot --script ../tools/check-shop-front.gd
extends SceneTree

const World = preload("res://world.gd")
var world = World.new()

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	root.add_child(world)
	world.P = {"buildings":[],"parcels":[]}
	world._make_materials()
	var trades := World.pack_trades([[0,2],[2,6],[4,4],[5,7]],6)
	assert(PackedFloat32Array([-1.0-trades])[0]==-1.0-trades)
	assert((trades&4095)==(2|(6<<3)|(4<<6)|(7<<9)))
	assert((trades>>12)==0x542)
	world._load_finish_meshes()
	assert(world.finish_meshes.has("cafe_pair"))
	var checks := 0
	assert(World.unit_count(11.198) == 1)
	assert(World.unit_count(Vector2(11.2,0).length()) == 2)
	var seed := 0.32
	for length in [4.0, 5.6, 11.2, 32.0, 67.0]:
		var count := World.unit_count(length)
		var bay: float = length / count
		for height in [3.0, 3.55, 4.8]:
			for share in [0.0, 0.5, 1.0]:
				for vacancy in [0.0, 0.4, 1.0]:
					var mb = World.MB.new()
					world.eye_boxes.clear()
					var style := {"fh":height,"awn":share}
					world._shop_front(mb,Vector2.ZERO,Vector2(length,0),style,Color.WHITE,vacancy,seed)
					var eligible := 0
					for i in count:
						if height > 3.0 and not World._unit_vacant(vacancy,seed,i):
							eligible += 1
					assert(world.eye_boxes.size() <= eligible)
					if share == 1.0: assert(world.eye_boxes.size() == eligible)
					if share == 0.0: assert(world.eye_boxes.is_empty())
					var previous := -1
					for box in world.eye_boxes:
						var unit := floori(box[0][0].x / bay)
						assert(unit > previous and unit < count)
						assert(not World._unit_vacant(vacancy,seed,unit))
						assert(box[0][0].x >= unit*bay+0.49)
						assert(box[0][1].x <= (unit+1)*bay-0.49)
						assert(box[1] >= 2.359)
						previous = unit
					if mb.surf.has(world.awning_mat):
						for point in mb.surf[world.awning_mat].v:
							assert(point.y >= 2.35 and point.y < height*0.79)
					checks += 1
	print("PASS storefront width, clearance and tenancy in ",checks," cases")
	# A short street wall beats the long wall facing the next lot.
	var street = preload("res://streets.gd").new()
	world.add_child(street)
	world.streets=street
	street.W=world
	var ring := PackedVector2Array([Vector2(2,5),Vector2(18,5),Vector2(18,31),Vector2(2,31)])
	world.lot_ring["entry"]=ring
	street.sw_cells[Vector2i.ZERO]=[[PackedVector2Array([Vector2(0,3),Vector2(20,3),Vector2(20,5),Vector2(0,5)])]]
	assert(world._street_lobby("entry",ring,[[26,1],[16,0]])==0)
	assert(world._street_lobby("entry",ring,[[26,1]])==-1)
	assert(not world._drum_fits("entry",Vector2(10,5),Vector2.RIGHT))
	assert(world._drum_fits("entry",Vector2(10,8),Vector2.RIGHT))
	world._approach("entry",Vector2(10,5),Vector2.RIGHT,16,0)
	assert(not world.prop_xf.has("entry_garden"))
	assert(street.near_door(Vector2(10,3.3)))
	street.sw_cells[Vector2i.ZERO]=[[PackedVector2Array([Vector2(0,1),Vector2(20,1),Vector2(20,5),Vector2(0,5)])]]
	world._approach("entry",Vector2(10,5),Vector2.RIGHT,16,0)
	assert(world.prop_xf.entry_garden.values()[0].size()==2)
	print("PASS sidewalk orientation, lobby drum setback, narrow and wide approaches")
	var lot := World._ring2([[0,0],[64,0],[64,46],[0,46]])
	world.lot_ring["plaza"]=lot
	world.dyn["plaza"]={"cls":"office","h":24,"fp":[[4,18],[60,18],[60,42],[4,42]],"cons":true,"prog":0.97}
	var front := [lot[0],lot[1],Vector2.UP,18.0]
	world.lobby_points["old"]=[Vector2(21,18),Vector2(33,44)]
	assert(street._walk_origin("old",front)==Vector2(21,0))
	world.lobby_points["plaza"]=world.lobby_points.old
	assert(street._walk_origin("plaza",front)==Vector2(32,0))
	var items: Array = street._plaza_items("plaza",[[lot[0],lot[1],Vector2.UP,18.0]])
	var planting := [0,0]
	for item in items:
		if item[0] in ["entry_garden","plazaplanter","granitebench"]:
			var center: Vector3 = item[1].origin
			assert(absf(center.x-32)>4.0 and -center.z<18)
			if item[0]!="granitebench": planting[int(center.x>32)]+=1
	assert(planting==[2,2])
	street.sw_cells[Vector2i.ZERO]=[[World._ring2([[0,9],[38,9],[38,14],[0,14]])]]
	for code in [2,6,7]:
		for vacancy in [0.0,1.0]:
			world.finish_batch.clear()
			world._shop_front(World.MB.new(),Vector2(20,14),Vector2(28,14),{"fh":3.55,"awn":0.0},Color.WHITE,vacancy,0.5,World.pack_trades([[0,code]],1))
			assert(world.finish_batch.has("cafe_pair")==(code!=7 and vacancy==0.0))
	print("PASS planted plaza approach and occupied cafe seating")
	quit()
