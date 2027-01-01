# the streets' own code, but only the plants' and the lawn's shaders are read
extends "res://streets.gd"
const KEEP := ["foliage", "distant_tree", "shrub", "bedding", "ground", "bark", "kitpaint", "tree_shade"]
func _shader(path: String, params: Dictionary) -> ShaderMaterial:
	if not path.get_file().trim_suffix(".gdshader") in KEEP: return ShaderMaterial.new()
	return super(path, params)
