# what streets.gd and atmosphere.gd ask of the town, without a town
extends Node3D
var P := {"ground": {}, "points": {}, "lines": {}, "parcels": []}
var bidx := {1: 1}
var props := []
var reflection_field
var PROP_DETAILED := 1000000
func _clock() -> int: return Time.get_ticks_usec()
func breathe(_w: String) -> void: pass
func at_home() -> bool: return true
func _tex(name: String) -> Dictionary:
	return {"diff": load("res://tex/%s_diff.jpg" % name), "nor": load("res://tex/%s_nor.jpg" % name), "arm": load("res://tex/%s_arm.jpg" % name)}
func _std(name: String, scale_m: float, tint := Color.WHITE, rough := -1.0) -> StandardMaterial3D:
	var t := _tex(name)
	var m := StandardMaterial3D.new()
	m.albedo_texture = t["diff"]
	m.albedo_color = tint
	m.normal_enabled = true
	m.normal_texture = t["nor"]
	m.orm_texture = t["arm"]
	m.uv1_triplanar = true
	m.uv1_world_triplanar = true
	m.uv1_scale = Vector3.ONE / scale_m
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	if rough >= 0.0: m.roughness = rough
	return m
func _flat(col: Color, rough: float, metal := 0.0, painted := false) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://kit.gdshader")
	m.set_shader_parameter("tint", col)
	m.set_shader_parameter("rough", rough)
	m.set_shader_parameter("metal", metal)
	m.set_shader_parameter("vcol", painted)
	m.set_shader_parameter("snowy", false)
	return m
func _load_prop(path: String) -> Array:
	var out := []
	var scene = load(path)
	if scene == null: return out
	var root: Node = scene.instantiate()
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		var x := Transform3D.IDENTITY
		var p: Node = mi
		while p != null and p != root:
			if p is Node3D: x = (p as Node3D).transform * x
			p = p.get_parent()
		out.append([mi.mesh, x])
	root.free()
	return out
func _near_prop(m: Mesh) -> Mesh: return m
func _far_prop(_m: Mesh) -> Mesh: return null
func _tris(_m: Mesh) -> int: return 0
func _slim(_m: Mesh, _n: int) -> Mesh: return null
func _water_mat(_s: float) -> ShaderMaterial: return ShaderMaterial.new()
func _filled(mm: MultiMesh, mesh: Mesh, buf: PackedFloat32Array) -> void:
	mm.instance_count = buf.size() / (12 + (4 if mm.use_colors else 0) + (4 if mm.use_custom_data else 0))
	mm.mesh = mesh
	mm.buffer = buf
func _twin(mm: MultiMesh, mesh: Mesh, buf: PackedFloat32Array) -> MultiMesh:
	var out := MultiMesh.new()
	out.transform_format = MultiMesh.TRANSFORM_3D
	out.use_colors = mm.use_colors
	out.use_custom_data = mm.use_custom_data
	_filled(out, mesh, buf)
	return out
