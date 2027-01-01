# LEAVES ROUND THE GARDENS' SHRUBS (the photographic look, High and up). The building library draws a shrub or a garden tree as
# five or six flat sides (mason roofs.rs `clump`), and against the wall behind it one saw its corners and straight edges. Close to
# the camera each gets a shell of leaves: its sides bent out between the corners, its outline ragged (bushes.gdshader).
extends RefCounted

const PhotoLook := preload("res://photo_look.gd")
const SHELL := preload("res://bushes.gdshader")      # (not first on a worker thread, which would load it while the town is drawn)
const LEAF := 4.0             # the grain of a leafy face (mason/src/mats.rs GRAINS)
const BEND := 0.62            # with so much of the curve its corners' directions ask for, six sides make a circle
const LEAST := 0.12           # square metres: a smaller face is a flower or a low plant, whose corners nobody sees
const LARGE := 0.20           # ... and only from this size on is one bent, in four
static var paint: ShaderMaterial


# Adds the shell of the leafy faces among `arrays` (BwMason.draw) to a mesh. On a worker thread: a tenth of a second for a block.
static func add(to: ArrayMesh, arrays: Array, like: ShaderMaterial) -> void:
	if PhotoLook.lean or not PhotoLook.on: return
	var kinds: PackedVector3Array = like.get_shader_parameter("kinds")
	var v: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var n: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var c: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
	var at: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var pv := PackedVector3Array()
	var pn := PackedVector3Array()
	var pc := PackedColorArray()
	var pi := PackedInt32Array()
	for t in range(0, at.size(), 3):
		var tone := c[at[t]]
		if kinds[roundi(tone.a * 255.0)].z != LEAF: continue
		var a := at[t]
		var b := at[t + 1]
		var d := at[t + 2]
		var large := (v[b] - v[a]).cross(v[d] - v[a]).length() * 0.5
		if large < LEAST or n[a].dot(n[b]) > 0.995 and n[b].dot(n[d]) > 0.995: continue      # (flat: a green roof, the side of a box)
		var k := pv.size()
		for i in [a, b, d]:
			pv.append(v[i])
			pn.append(n[i])
			pc.append(tone)
		if large < LARGE:
			for i in 3: pi.append(k + i)
			continue
		for e in [[a, b], [b, d], [d, a]]:      # (each side's middle, by its own two ends alone, so that the next face has the same)
			var p := v[e[0]]
			var q := v[e[1]]
			var m := (p + q) * 0.5
			pv.append(m - BEND * 0.5 * ((m - p).dot(n[e[0]]) * n[e[0]] + (m - q).dot(n[e[1]]) * n[e[1]]))
			pn.append((n[e[0]] + n[e[1]] + Vector3(0.0, 0.001, 0.0)).normalized())
			pc.append(tone)
		for i in [0, 3, 5, 3, 1, 4, 5, 4, 2, 3, 4, 5]: pi.append(k + i)
	if pv.is_empty(): return
	var out := []
	out.resize(Mesh.ARRAY_MAX)
	out[Mesh.ARRAY_VERTEX] = pv
	out[Mesh.ARRAY_NORMAL] = pn
	out[Mesh.ARRAY_COLOR] = pc
	out[Mesh.ARRAY_INDEX] = pi
	to.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out)
	if paint == null:
		paint = ShaderMaterial.new()
		paint.shader = SHELL
		paint.set_shader_parameter("kinds", kinds)
	to.surface_set_material(to.get_surface_count() - 1, paint)
