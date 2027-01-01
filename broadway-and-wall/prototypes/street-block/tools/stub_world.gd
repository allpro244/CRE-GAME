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
const Town := preload("res://world.gd")      # (its materials are the town's own)
static func _tex(name: String) -> Dictionary: return Town._tex(name)
static func _std(name: String, scale_m: float, tint := Color.WHITE, rough := -1.0) -> ShaderMaterial: return Town._std(name, scale_m, tint, rough)
static func _flat(col: Color, rough: float, metal := 0.0, painted := false, both := false) -> ShaderMaterial: return Town._flat(col, rough, metal, painted, both)
static func _like_kit(way: String, more := "") -> Shader: return Town._like_kit(way, more)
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
