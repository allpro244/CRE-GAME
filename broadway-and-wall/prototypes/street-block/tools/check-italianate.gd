# godot --headless --path <imported shell project> --script /absolute/path/to/check-italianate.gd
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world = World.new()
	root.add_child(world)
	world.P = {"buildings": [], "parcels": []}
	world._make_materials()
	var count := 0
	for width in [5.6, 14.9, 30.0]:
		world.lot_ring["test"] = PackedVector2Array([
			Vector2.ZERO, Vector2(width,0), Vector2(width,9), Vector2(0,9)])
		for key in ["italianate", "italianate#limestone"]:
			for shop in [true, false]:
				for floors in [2, 4, 7]:
					var it := {"bbl":"test", "cls":"multifamily", "design":{"facade":key},
						"h":3.55*floors, "floors":floors, "year":2026, "shops":shop, "cov":1}
					world._dyn_building(World.MB.new(), it)
					assert(world.finish_batch.has("Portal") != shop)
					if not shop: assert(world.finish_batch.Portal.size() == (4 if width == 30.0 else 2 if width == 14.9 else 1))
					assert(world.finish_batch.has("Scroll") != shop)
					assert(world.finish_batch.has("Sash"))
					var chunk := MeshInstance3D.new()
					world.add_child(chunk)
					world.chunks.test = chunk
					world._finish_cell(chunk)
					assert(chunk.get_child_count() > 0)
					for quality in ["low", "medium", "high", "ultra"]:
						world.set_finish_quality(quality, false)
						for m in chunk.get_children():
							assert(m.visible == (quality in ["high","ultra"]))
							assert(m.multimesh.mesh != null)
							if quality == "high": assert(m.visibility_range_end <= 62)
							if quality == "ultra": assert(m.visibility_range_end > 62)
						count += 1
					world.set_finish_quality("ultra", true)
					for m in chunk.get_children():
						assert(m.visible != str(m.get_meta("italianate")).begins_with("Garden"))
					world.chunks.clear()
					chunk.free()
	print("PASS ",count," Italianate cases")
	quit()
