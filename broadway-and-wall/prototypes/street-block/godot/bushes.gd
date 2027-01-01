# LEAVES ROUND THE GARDENS' SHRUBS (the photographic look, High and up). The building library draws a shrub or a garden tree as
# five or six flat sides (mason roofs.rs `clump`), and against the wall behind it one saw its corners and straight edges. Close to
# the camera each gets a shell of leaves: its sides bent out between the corners, its outline ragged (bushes.gdshader).
extends RefCounted

const PhotoLook := preload("res://photo_look.gd")
const SHELL := preload("res://bushes.gdshader")      # (not first on a worker thread, which would load it while the town is drawn)
const LEAF := 4.0             # the grain of a leafy face (mason/src/mats.rs GRAINS)
const BEND := 0.62            # with so much of the curve its corners' directions ask for, six sides make a circle
const LEAST := 1.5            # square metres of leaves: a smaller one, under 90 cm wide, is a flower or a low plant
static var paint: ShaderMaterial


# Adds the shells of the shrubs among `arrays` (BwMason.draw) to a mesh. On a worker thread: up to a tenth of a second for a block.
static func add(to: ArrayMesh, arrays: Array, like: ShaderMaterial) -> void:
	if PhotoLook.lean or not PhotoLook.on: return
	var kinds: PackedVector3Array = like.get_shader_parameter("kinds")
	var v: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var n: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var c: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
	var at: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var out := []
	out.resize(Mesh.ARRAY_MAX)
	out[Mesh.ARRAY_VERTEX] = PackedVector3Array()
	out[Mesh.ARRAY_NORMAL] = PackedVector3Array()
	out[Mesh.ARRAY_COLOR] = PackedColorArray()
	out[Mesh.ARRAY_INDEX] = PackedInt32Array()
	# The library welds a shrub's corners and writes its faces in one run: a face whose corners are all new begins the next one.
	var faces := PackedInt32Array()
	var skin := 0.0
	var last := -1
	for t in range(0, at.size(), 3):
		var a := at[t]
		if kinds[roundi(c[a].a * 255.0)].z != LEAF: continue
		var b := at[t + 1]
		var d := at[t + 2]
		if n[a].dot(n[b]) > 0.995 and n[b].dot(n[d]) > 0.995: continue      # (flat: a green roof, the side of a box)
		if mini(a, mini(b, d)) > last:
			if skin >= LEAST: _shell(out, faces, v, n, c)
			faces.clear()
			skin = 0.0
		faces.append(a)
		faces.append(b)
		faces.append(d)
		skin += (v[b] - v[a]).cross(v[d] - v[a]).length() * 0.5
		last = maxi(last, maxi(a, maxi(b, d)))
	if skin >= LEAST: _shell(out, faces, v, n, c)
	if out[Mesh.ARRAY_VERTEX].is_empty(): return
	to.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out)
	if paint == null:
		var p := ShaderMaterial.new()
		p.shader = SHELL
		p.set_shader_parameter("kinds", kinds)
		paint = p
	to.surface_set_material(to.get_surface_count() - 1, paint)


# One shrub: every face in four, its sides' middles moved out to where the directions of their two ends put them.
static func _shell(out: Array, faces: PackedInt32Array, v: PackedVector3Array, n: PackedVector3Array, c: PackedColorArray) -> void:
	var pv: PackedVector3Array = out[Mesh.ARRAY_VERTEX]
	var pn: PackedVector3Array = out[Mesh.ARRAY_NORMAL]
	var pc: PackedColorArray = out[Mesh.ARRAY_COLOR]
	var pi: PackedInt32Array = out[Mesh.ARRAY_INDEX]
	var tone := c[faces[0]]
	var order := faces.duplicate()
	order.sort()
	var low := order[0]
	var end := order[order.size() - 1] + 1
	var to := pv.size() - low      # (its corners lie side by side: each keeps its place among them)
	pv.append_array(v.slice(low, end))
	pn.append_array(n.slice(low, end))
	pc.append_array(c.slice(low, end))
	var middles := {}              # a side, by its two corners -> its middle's place
	var m := PackedInt32Array([0, 0, 0])
	for t in range(0, faces.size(), 3):
		for j in 3:
			var p := faces[t + j]
			var q := faces[t + (j + 1) % 3]
			var side := mini(p, q) * 0x1000000 + maxi(p, q)
			var k: int = middles.get(side, -1)
			if k < 0:
				k = pv.size()
				middles[side] = k
				var half := (v[p] + v[q]) * 0.5
				pv.append(half - BEND * 0.5 * ((half - v[p]).dot(n[p]) * n[p] + (half - v[q]).dot(n[q]) * n[q]))
				pn.append((n[p] + n[q] + Vector3(0.0, 0.001, 0.0)).normalized())
				pc.append(tone)
			m[j] = k
		var a := faces[t] + to
		var b := faces[t + 1] + to
		var d := faces[t + 2] + to
		pi.append_array([a, m[0], m[2], m[0], b, m[1], m[2], m[1], d, m[0], m[1], m[2]])
	out[Mesh.ARRAY_VERTEX] = pv
	out[Mesh.ARRAY_NORMAL] = pn
	out[Mesh.ARRAY_COLOR] = pc
	out[Mesh.ARRAY_INDEX] = pi
