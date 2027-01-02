# LEAVES ROUND THE GARDENS' SHRUBS (the photographic look, High and up). The building library draws a shrub or a garden tree as
# five or six flat sides (mason roofs.rs `clump`), and against the wall behind it one saw its corners and straight edges. Close to
# the camera each gets a shell of leaves: its sides bent out between the corners, its outline ragged (bushes.gdshader).
extends RefCounted

const PhotoLook := preload("res://photo_look.gd")
const SHELL := preload("res://bushes.gdshader")
const LEAF := 4.0             # the grain of a leafy face (mason/src/mats.rs GRAINS)
const KIND := 127             # low seven bits, as in mason.gdshader (the high bit selects the paint encoding)
const BEND := 0.62            # with so much of the curve its corners' directions ask for, six sides make a circle
const LEAST := 3.0            # square metres of leaves: a smaller shrub keeps its plain sides. (Guessed from its first face, 0.7 to 1.6 times
                              # the truth: of the shrubs 1.3 to 1.6 m wide every second gets a shell, from 2 m on nearly all.)
static var kinds := PackedVector3Array()
static var paint: ShaderMaterial


# The library's kinds of face, before the first block is drawn. On the main thread, for the workers only read these two.
static func begin(k: PackedVector3Array) -> void:
	if paint != null: return
	kinds = k
	var p := ShaderMaterial.new()
	p.shader = SHELL
	p.set_shader_parameter("kinds", k)
	paint = p


# Adds the shells of the shrubs among `arrays` (BwMason.draw) to a mesh. On a worker thread.
static func add(to: ArrayMesh, arrays: Array) -> void:
	if paint == null or PhotoLook.lean or not PhotoLook.on: return
	var v: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var n: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var c: PackedColorArray = arrays[Mesh.ARRAY_COLOR]
	var at: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var pv := PackedVector3Array()
	var pn := PackedVector3Array()
	var pc := PackedColorArray()
	var pi := PackedInt32Array()
	# The library writes a shrub's faces in one run and welds its corners: a face whose corners are all new begins the next one.
	# Most faces are walls, so only every eighth is looked at until one is a leaf's.
	var size := at.size()
	var done := 0
	var t := 0
	while t < size:
		if kinds[c[at[t]].a8 & KIND].z != LEAF:
			t += 24
			continue
		while t > done and kinds[c[at[t - 3]].a8 & KIND].z == LEAF: t -= 3
		while t < size and kinds[c[at[t]].a8 & KIND].z == LEAF:
			var a := at[t]
			var b := at[t + 1]
			var d := at[t + 2]
			var from := t
			var low := mini(a, mini(b, d))
			var last := maxi(a, maxi(b, d))
			t += 3
			while t < size:
				var i := at[t]
				var j := at[t + 1]
				var k := at[t + 2]
				var least := mini(i, mini(j, k))
				if least > last: break
				if least < low: low = least
				last = maxi(last, maxi(i, maxi(j, k)))
				t += 3
			if n[a].dot(n[b]) > 0.995 and n[b].dot(n[d]) > 0.995: continue      # (flat: a green roof, the side of a box)
			if (v[b] - v[a]).cross(v[d] - v[a]).length() * (t - from) / 6.0 < LEAST: continue      # (as if all its faces were like the first)
			_shell(pv, pn, pi, at, from, t, low, last + 1, v, n)
			var tone := PackedColorArray()
			tone.resize(pv.size() - pc.size())
			tone.fill(c[a])
			pc.append_array(tone)
		done = t
	if pi.is_empty(): return
	var out := []
	out.resize(Mesh.ARRAY_MAX)
	out[Mesh.ARRAY_VERTEX] = pv
	out[Mesh.ARRAY_NORMAL] = pn
	out[Mesh.ARRAY_COLOR] = pc
	out[Mesh.ARRAY_INDEX] = pi
	to.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out)
	to.surface_set_material(to.get_surface_count() - 1, paint)


# One shrub, the faces `from` to `end` with the corners `low` to `high`: every face in four, its sides' middles moved out to where
# the directions of their two ends put them. (Godot hands packed arrays over as they are: what is added here stays added.)
static func _shell(pv: PackedVector3Array, pn: PackedVector3Array, pi: PackedInt32Array, at: PackedInt32Array, from: int, end: int, low: int, high: int, v: PackedVector3Array, n: PackedVector3Array) -> void:
	var to := pv.size() - low      # (its corners lie side by side: each keeps its place among them)
	pv.append_array(v.slice(low, high))
	pn.append_array(n.slice(low, high))
	var middles := {}              # a side, by its two corners -> its middle's place
	var m := PackedInt32Array([0, 0, 0])
	var w := pi.size()
	pi.resize(w + (end - from) * 4)
	for t in range(from, end, 3):
		for j in 3:
			var p := at[t + j]
			var q := at[t + (j + 1) % 3]
			var side := mini(p, q) * 0x1000000 + maxi(p, q)
			var k: int = middles.get(side, -1)
			if k < 0:
				k = pv.size()
				middles[side] = k
				var half := (v[q] - v[p]) * 0.5
				pv.append(v[p] + half - BEND * 0.5 * (half.dot(n[p]) * n[p] - half.dot(n[q]) * n[q]))
				pn.append((n[p] + n[q] + Vector3(0.0, 0.001, 0.0)).normalized())
			m[j] = k
		var a := at[t] + to
		var b := at[t + 1] + to
		var d := at[t + 2] + to
		pi[w] = a; pi[w + 1] = m[0]; pi[w + 2] = m[2]
		pi[w + 3] = m[0]; pi[w + 4] = b; pi[w + 5] = m[1]
		pi[w + 6] = m[2]; pi[w + 7] = m[1]; pi[w + 8] = d
		pi[w + 9] = m[0]; pi[w + 10] = m[1]; pi[w + 11] = m[2]
		w += 12
