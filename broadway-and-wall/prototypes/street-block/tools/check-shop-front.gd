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
	quit()
