# Run headless against an imported street-block project with the street kit.
extends SceneTree
const World = preload("res://world.gd")
const Streets = preload("res://streets.gd")

func _initialize() -> void:
	var world = World.new()
	var streets = Streets.new()
	world.add_child(streets)
	streets.W = world
	for species in ["plane","locust","pear"]:
		streets._mats["leaves_"+species] = streets._shader("res://foliage.gdshader",{"leaf":Color.FOREST_GREEN})
	for kind in Streets.TREES:
		var key: String = kind+"_lod"
		streets._kit[key] = streets._kit_part("res://props/street_kit/"+key+".glb")
		var source: Mesh = streets._merged(key)
		assert(source != null)
		var mesh: ArrayMesh = streets._far_tree(source)
		assert(mesh == streets._far_tree(source) and mesh.get_surface_count() == 1)
		assert(mesh.surface_get_material(0).get_shader_parameter("leaf") == Color.FOREST_GREEN)
		var data := mesh.surface_get_arrays(0)
		var points: PackedVector3Array = data[Mesh.ARRAY_VERTEX]
		var uv: PackedVector2Array = data[Mesh.ARRAY_TEX_UV]
		var indices: PackedInt32Array = data[Mesh.ARRAY_INDEX]
		assert(indices.size() <= 3*52)
		var limbs := 0
		var leaves := 0
		for i in range(0,indices.size(),3):
			# No triangle can bridge the fixed limbs and the seasonal vertices.
			var a := indices[i]
			var b := indices[i+1]
			var c := indices[i+2]
			assert(uv[a].x == uv[b].x and uv[a].x == uv[c].x)
			assert((points[b]-points[a]).cross(points[c]-points[a]).length() > 0.0001)
			if uv[a].x > 0.5:
				leaves += 1
			else:
				limbs += 1
		assert(limbs >= 12 and leaves >= 12)
		assert(absf(mesh.get_aabb().position.y-source.get_aabb().position.y) < 0.01)
	world.free()
	print("PASS distant crowns, independent bare limbs and triangle budget across six tree models")
	quit()
