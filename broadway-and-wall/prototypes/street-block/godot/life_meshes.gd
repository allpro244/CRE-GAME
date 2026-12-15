# The life step's vehicles as meshes, read straight from assets/life/cars.bin (blender/life_kit.py
# writes it beside the glbs): raw triangles with the part colours and UV, made into ArrayMeshes
# here. Not through the resource loader: the city's other steps load their assets on threads while
# the world builds, and the first load() of a glb waited ~0.45 s behind them.
class_name LifeMeshes
extends RefCounted

static var _cache: Dictionary = {}
static var _index: Dictionary = {}         # name -> [offset of its vertices, count]
static var _file: FileAccess = null


static func mesh(name: String) -> Mesh:
	if _cache.has(name):
		return _cache[name]
	if _file == null:
		_open("res://life/cars.bin")
	if not _index.has(name):
		return null
	# each model is read the first time it is asked for (flow wants the light ones only)
	var at: Array = _index[name]
	_file.seek(at[0])
	var nv: int = at[1]
	# Variant-encoded packed arrays (blender/life_kit.py _write_bin): one bytes_to_var each
	var pos: PackedVector3Array = bytes_to_var(_file.get_buffer(8 + nv * 12))
	var nrm: PackedVector3Array = bytes_to_var(_file.get_buffer(8 + nv * 12))
	var col: PackedColorArray = bytes_to_var(_file.get_buffer(8 + nv * 16))
	var uv: PackedVector2Array = bytes_to_var(_file.get_buffer(8 + nv * 8))
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = pos
	arr[Mesh.ARRAY_NORMAL] = nrm
	arr[Mesh.ARRAY_COLOR] = col
	arr[Mesh.ARRAY_TEX_UV] = uv
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	_cache[name] = m
	return m


static func _open(path: String) -> void:
	_file = FileAccess.open(path, FileAccess.READ)
	if _file == null or _file.get_buffer(4).get_string_from_ascii() != "CAR2":
		_file = null
		return
	var nm := _file.get_32()
	for k in nm:
		var name := _file.get_buffer(_file.get_32()).get_string_from_utf8()
		var nv := _file.get_32()
		_index[name] = [_file.get_position(), nv]
		_file.seek(_file.get_position() + 32 + nv * 48)
