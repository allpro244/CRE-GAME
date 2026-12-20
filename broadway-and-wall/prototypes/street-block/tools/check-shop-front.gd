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
	quit()
