# Traffic: cars that drive the town's own street network (the payload's centre lines).
#
# The centre lines are joined into a graph at their shared ends. A few hundred cars
# live in a pool near the camera: each drives its lane (a fixed offset to the right
# of the centre line), follows the car ahead, stops at junctions whose light is red
# (two phases a junction, by the streets' headings), and picks a street at random
# at each junction, favouring straight on. A car that falls out of the camera's
# circle is put back on a street inside it. Every car of a model is one MultiMesh,
# written as one buffer a frame. Work per frame scales with the pool, never the city.
#
# Frame: payload metres (x east, y north); Godot (x, up, -y).
extends Node3D

const MAX_CARS := 320
const CELL := 100.0
const SNAP := 1.0
const STOP_BACK := 5.5          # the stop line, metres back from the junction's centre
const GAP := 7.5                # bumper to bumper at a standstill, centre to centre
const CYCLE := 26.0             # seconds for both phases of a light
const MODELS := ["car_sedan", "car_suv", "car_taxi", "car_van", "car_bus", "car_truck", "car_bike", "car_hatch"]
const MODEL_W := [0.26, 0.2, 0.12, 0.1, 0.04, 0.07, 0.04, 0.17]
const MODEL_LEN := [4.85, 4.6, 5.0, 5.4, 12.0, 7.4, 1.8, 4.1]   # blender/car_body.py's bodies
const BUS := 4
const TRUCK := 5
const VAN := 3
const BIKE := 6
const DWELL := Vector2(10.0, 22.0)  # seconds a bus stands at a stop: boarding, by how many wait
const PAINTS := [
	Color(0.92, 0.92, 0.9), Color(0.05, 0.05, 0.06), Color(0.55, 0.56, 0.58), Color(0.3, 0.31, 0.33),
	Color(0.08, 0.14, 0.3), Color(0.5, 0.06, 0.05), Color(0.75, 0.74, 0.7), Color(0.12, 0.2, 0.14),
	Color(0.35, 0.25, 0.16), Color(0.92, 0.92, 0.9), Color(0.05, 0.05, 0.06), Color(0.55, 0.56, 0.58)]
# the fleet's colours as they are on the road (paint makers' global popularity surveys,
# e.g. Axalta 2023: white ~25%, black ~22%, grey ~19%, silver ~8%, blue ~9%, red ~8%,
# beige/brown ~4%, green ~2%, others ~3%) -- [colour, share]
const FLEET := [[Color(0.9, 0.9, 0.88), 0.25], [Color(0.035, 0.035, 0.04), 0.22], [Color(0.32, 0.33, 0.35), 0.13], [Color(0.16, 0.165, 0.17), 0.06],
	[Color(0.62, 0.63, 0.65), 0.08], [Color(0.08, 0.13, 0.3), 0.06], [Color(0.25, 0.38, 0.6), 0.03], [Color(0.45, 0.05, 0.04), 0.06],
	[Color(0.62, 0.1, 0.06), 0.02], [Color(0.45, 0.38, 0.28), 0.04], [Color(0.1, 0.22, 0.14), 0.02], [Color(0.55, 0.42, 0.1), 0.03]]

# the graph
var node_pos := PackedVector2Array()
var node_edges: Array = []          # node -> [edge ids]
var node_phase := PackedFloat32Array()
var node_axis := PackedFloat32Array()   # heading (mod PI) of the node's first street
var e_a := PackedInt32Array()
var e_b := PackedInt32Array()
var e_len := PackedFloat32Array()
var e_lanes := PackedInt32Array()   # lanes each way: 1 or 2
var e_v := PackedFloat32Array()     # speed limit, m/s
var cells: Dictionary = {}          # Vector2i -> [edge ids]

# the cars (struct of arrays)
var n := 0
var c_edge := PackedInt32Array()
var c_fwd := PackedInt32Array()     # 1 = a->b, 0 = b->a
var c_lane := PackedInt32Array()
var c_s := PackedFloat32Array()     # metres along the edge in its direction of travel
var c_v := PackedFloat32Array()
var c_vmax := PackedFloat32Array()
var c_model := PackedInt32Array()
var c_slot := PackedInt32Array()    # index inside its model's MultiMesh
var c_off := PackedVector3Array()   # position offset easing out after a turn
var c_yaw := PackedFloat32Array()
var c_col: Array = []

var mmi: Array = []                 # one MultiMeshInstance3D per model
var bufs: Array = []                # PackedFloat32Array per model (the detailed cars)
var mmi_lo: Array = []              # the light model (blender/car_loft.py *_lo) for all but the nearest
var bufs_lo: Array = []
var eye := Vector3.ZERO             # the camera (life.gd)
var clear_r := 0.0                   # --life-clear: no car dealt out within this of the eye
var dealing := false                 # dealing the whole pool out (a jump: nothing on screen yet)
const SEEN_M := 150.0                # the simulation treats a car further than this from the eye as unseen


# every car drawn now, for tools/check-cars.gd: [id, place (payload), how much of it shows 0-1, model]
func cars_drawn(_cam: Camera3D, _t: float) -> Array:
	var out := []
	if n == 0 or not active or not is_visible_in_tree():
		return out
	for i in n:
		if c_hash[i] <= density:
			var p: Vector2 = _place(i)[0]
			out.append(["near%d" % i, p + Vector2(c_off[i].x, -c_off[i].z), 1.0, MODELS[c_model[i]]])
	return out


# is p on the screen, however far off? (the pops counter's test; _seen gives up at SEEN_M, so a
# count made with it could never report the cars that come and go in plain view beyond that)
func _on_screen(p: Vector2) -> bool:
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	return cam != null and active and cam.is_position_in_frustum(Vector3(p.x, 1.0, -p.y))


# could the camera see a car at p? (in its view and within SEEN_M): the test the simulation deals
# cars out and takes them off by
func _seen(p: Vector2) -> bool:
	var q := Vector3(p.x, 1.0, -p.y)
	if q.distance_to(eye) > SEEN_M:
		return false
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	if cam == null:
		return true
	return cam.is_position_in_frustum(q) or q.distance_to(eye) < 12.0
const NEAR_CARS := 30               # this many nearest cars get the detailed model and cast shadows
var mat: ShaderMaterial
var clock := 0.0
var centre := Vector2.ZERO          # the camera's circle (payload frame)
var radius := 380.0
var active := true
var rng := RandomNumberGenerator.new()
var busy := 1.0                     # the market (life.set_market): share of people at work
var density := 1.0                  # life._density: the market times the hour; cars whose hash is over it stay home
var c_hash := PackedFloat32Array()
var c_dwell := PackedFloat32Array() # a bus's seconds left at its stop
var c_served := PackedInt32Array()  # the edge whose stop the bus has already made
var c_next := PackedInt32Array()    # the street a car will turn into at the end of this one (-1: not chosen yet)
var c_box := PackedInt32Array()     # the junction whose box a car is crossing (-1: none)
var c_stuck := PackedFloat32Array() # seconds a car has been held back from an overlap
var e_road := PackedFloat32Array()  # per edge and direction (2e + fwd): centre line to the kerb on its right, or -1
var e_kind: Array = []              # per edge and direction: "bus", "bike" or "" (streets.gd _lane_kind)
var c_prev := PackedInt32Array()    # the street a car came in by (its curve through the junction)
var c_prevf := PackedInt32Array()
var c_prevl := PackedInt32Array()
var c_hash0 := PackedFloat32Array() # the density hashes (c_hash is 9 while a car is off the street)
var box_in := {}                    # junction -> {car: its light's group}: who is in the box
const STREETS := preload("res://streets.gd")
const LM := preload("res://life_meshes.gd")   # cars.bin (a const, not a class_name: a bare parse check sees it)   # signal_state: the lamps' own phases
var placed_at := Vector2.INF        # where the pool was last dealt out


# where a street ends on the side of another that runs on past it (a T the payload left as one
# long segment), split the through street there: a junction, with its box and its light, not
# a side street whose cars come out on top of the through traffic
func _split_tees() -> void:
	var splits := 0
	for nd in node_pos.size():
		var p := node_pos[nd]
		var key := Vector2i(floori(p.x / CELL), floori(p.y / CELL))
		var done := false
		for dx in [-1, 0, 1]:
			if done:
				break
			for dy in [-1, 0, 1]:
				if done:
					break
				for e in cells.get(key + Vector2i(dx, dy), []).duplicate():
					if e_a[e] == nd or e_b[e] == nd:
						continue
					var a := node_pos[e_a[e]]; var b := node_pos[e_b[e]]
					var L := e_len[e]
					var t := (p - a).dot((b - a) / L)
					if t < 3.0 or t > L - 3.0 or _seg_dist(p, a, b) > 2.5:
						continue
					# e: a..nd, and a new edge nd..b
					var ib := e_b[e]
					var e2 := e_a.size()
					e_a.append(nd); e_b.append(ib); e_len.append(L - t)
					e_lanes.append(e_lanes[e]); e_v.append(e_v[e])
					e_b[e] = nd
					e_len[e] = t
					node_edges[ib].erase(e)
					node_edges[ib].append(e2)
					node_edges[nd].append(e)
					node_edges[nd].append(e2)
					var steps := int(ceil((L - t) / (CELL * 0.5))) + 1
					for s2 in steps + 1:
						var q := p.lerp(b, float(s2) / steps)
						var k2 := Vector2i(floori(q.x / CELL), floori(q.y / CELL))
						if not cells.has(k2):
							cells[k2] = []
						if not cells[k2].has(e2):
							cells[k2].append(e2)
					splits += 1
					done = true             # (one per node a pass: its edges just changed)
					break
	print("TRAFFIC %d streets split where a side street meets them" % splits)


func build(P: Dictionary) -> void:
	rng.seed = int(P["source"].get("seed", 1))
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--life-seed="):
			rng.seed = int(a.get_slice("=", 1))      # (beauty.sh: the same street every take)
		elif a.begins_with("--life-clear="):
			clear_r = float(a.get_slice("=", 1))     # no car dealt out this close to the eye
	var idx := {}
	var lines: Array = []
	for k in ["centerline0", "centerline1", "centerline2"]:
		for l in P["lines"].get(k, []):
			lines.append([l, k])
	# the payload lists some streets twice (the same segment in both directions, or a major
	# street over the minor segments it runs along): one edge per stretch of street, or two
	# cars drive in one place. The short (minor) segments first; a wide one lying along them
	# makes them wide instead of adding itself.
	lines.sort_custom(func(x, y): return (0 if x[1] == "centerline0" else 1) < (0 if y[1] == "centerline0" else 1))
	var seg_cells := {}
	for item in lines:
		var l: Array = item[0]
		var a := Vector2(l[0][0], l[0][1])
		var b := Vector2(l[l.size() - 1][0], l[l.size() - 1][1])
		var L := a.distance_to(b)
		if L < 4.0:
			continue
		var wide: bool = item[1] != "centerline0"
		var dup := _along(seg_cells, a, b)
		if not dup.is_empty():
			if wide:
				for e2 in dup:
					e_lanes[e2] = 2
					e_v[e2] = 12.5
			continue
		var ia := _node(idx, a)
		var ib := _node(idx, b)
		if ia == ib:
			continue
		var e := e_a.size()
		e_a.append(ia); e_b.append(ib); e_len.append(L)
		e_lanes.append(2 if wide else 1)
		e_v.append(12.5 if wide else 9.5)
		var nsm := int(ceil(L / 10.0)) + 1
		for k2 in nsm + 1:
			var q := a.lerp(b, float(k2) / nsm)
			var kk := Vector2i(floori(q.x / 20.0), floori(q.y / 20.0))
			if not seg_cells.has(kk):
				seg_cells[kk] = []
			if not seg_cells[kk].has(e):
				seg_cells[kk].append(e)
		node_edges[ia].append(e)
		node_edges[ib].append(e)
		# file the edge in every cell it crosses (sampled every half cell)
		var steps := int(ceil(L / (CELL * 0.5))) + 1
		for s in steps + 1:
			var p := a.lerp(b, float(s) / steps)
			var key := Vector2i(floori(p.x / CELL), floori(p.y / CELL))
			if not cells.has(key):
				cells[key] = []
			if cells[key].is_empty() or cells[key][-1] != e:
				cells[key].append(e)
	_split_tees()
	node_phase.resize(node_pos.size())
	node_axis.resize(node_pos.size())
	for i in node_pos.size():
		node_phase[i] = rng.randf() * CYCLE
		if not node_edges[i].is_empty():
			node_axis[i] = fposmod(_heading_out(i, node_edges[i][0]), PI)
	_kerbs(P)
	_make_meshes()
	n = MAX_CARS if e_a.size() > 0 else 0
	for arr in [c_edge, c_fwd, c_lane, c_model, c_slot]:
		arr.resize(n)
	for arr in [c_s, c_v, c_vmax, c_yaw]:
		arr.resize(n)
	c_off.resize(n)
	c_col.resize(n)
	c_hash.resize(n)
	c_dwell.resize(n)
	c_served.resize(n)
	c_served.fill(-1)
	c_next.resize(n)
	c_next.fill(-1)
	c_box.resize(n)
	c_box.fill(-1)
	c_stuck.resize(n)
	for arr in [c_prev, c_prevf, c_prevl]:
		arr.resize(n)
	c_prev.fill(-1)
	var counts := []
	counts.resize(MODELS.size()); counts.fill(0)
	for i in n:
		var r := rng.randf()
		var m := 0
		var acc := 0.0
		for k in MODEL_W.size():
			acc += MODEL_W[k]
			if r <= acc:
				m = k
				break
		c_model[i] = m
		c_slot[i] = counts[m]
		counts[m] += 1
		var col: Color = fleet_paint(rng)
		if MODELS[m] == "car_taxi":
			col = Color(0.95, 0.72, 0.06)
		elif MODELS[m] == "car_bus":
			col = Color(0.1, 0.3, 0.62) if rng.randf() < 0.6 else Color(0.85, 0.85, 0.82)
		c_col[i] = col
		c_vmax[i] = rng.randf_range(0.85, 1.1) if m != BIKE else rng.randf_range(0.4, 0.55)
		c_hash[i] = rng.randf()
	for m in MODELS.size():
		var b := PackedFloat32Array()
		# Without a coarse model every vehicle of this type uses the near buffer.
		var capacity: int = counts[m] if mmi_lo[m] == null else mini(counts[m], NEAR_CARS)
		b.resize(capacity * 20)
		bufs.append(b)
		var bl := PackedFloat32Array()
		bl.resize(counts[m] * 20)
		bufs_lo.append(bl)
		if mmi_lo[m] != null:
			mmi_lo[m].multimesh.instance_count = counts[m]
		if mmi[m] != null:
			mmi[m].multimesh.instance_count = capacity
	c_edge.fill(-1)
	dealing = true
	for i in n:
		_spawn(i)
	dealing = false


func _node(idx: Dictionary, p: Vector2) -> int:
	var k := Vector2i(roundi(p.x / SNAP), roundi(p.y / SNAP))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			var kk := k + Vector2i(dx, dy)
			if idx.has(kk):
				return idx[kk]
	idx[k] = node_pos.size()
	node_pos.append(p)
	node_edges.append([])
	return node_pos.size() - 1


# heading (radians, payload frame) of the edge leaving node i
# the edges a segment a-b would lie along (parallel, and a middle on the other within 4 m: two
# real streets side by side are a block apart): the duplicate it would be
func _along(seg_cells: Dictionary, a: Vector2, b: Vector2) -> Array:
	var out := []
	var d := (b - a).normalized()
	var m := (a + b) * 0.5
	var seen := {}
	for q in [a, m, b]:
		var kk := Vector2i(floori(q.x / 20.0), floori(q.y / 20.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for e in seg_cells.get(kk + Vector2i(dx, dy), []):
					if seen.has(e):
						continue
					seen[e] = true
					var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
					var de := (pb - pa).normalized()
					if absf(d.cross(de)) > 0.12:
						continue
					# either one's middle on the other's line, within both's spans
					var me := (pa + pb) * 0.5
					if _seg_dist(m, pa, pb) < 4.0 or _seg_dist(me, a, b) < 4.0:
						out.append(e)
	return out


static func _seg_dist(p: Vector2, a: Vector2, b: Vector2) -> float:
	var ab := b - a
	var t := clampf((p - a).dot(ab) / maxf(1e-9, ab.length_squared()), 0.0, 1.0)
	return p.distance_to(a + ab * t)


func _heading_out(i: int, e: int) -> float:
	var o: int = e_b[e] if e_a[e] == i else e_a[e]
	var d := node_pos[o] - node_pos[i]
	return atan2(d.y, d.x)


func _make_meshes() -> void:
	mat = ShaderMaterial.new()
	mat.shader = load("res://life_car.gdshader")
	for m in MODELS:
		var parts: Array = _load_mesh("res://life/%s.glb" % m)
		if parts.is_empty():
			mmi.append(null)
			mmi_lo.append(null)
			continue
		var lo: Array = _load_mesh("res://life/%s_lo.glb" % m)
		for k in 2:
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_custom_data = true
			# an instance colour too (white): without one the GL compatibility renderer feeds the
			# custom data in as COLOR and the vertex colours' part codes are lost
			mm.use_colors = true
			mm.mesh = parts[0] if k == 0 or lo.is_empty() else lo[0]
			var mi := MultiMeshInstance3D.new()
			mi.multimesh = mm
			mi.material_override = mat
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if k == 0 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			mi.visibility_range_end = 900.0
			mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED   # moving: not in the GI's static scene (flow.gd)
			add_child(mi)
			(mmi if k == 0 else mmi_lo).append(mi)


static func _load_mesh(path: String) -> Array:
	# cars.bin first (life_meshes.gd: no resource loader), the glb if it is not there
	var bm: Mesh = LM.mesh(path.get_file().get_basename())
	if bm != null:
		return [bm]
	if LM._file != null:
		return []                       # cars.bin is there and has no such model (no *_lo)
	if not ResourceLoader.exists(path):
		return []
	var scene = load(path)
	if scene == null:
		return []
	var root: Node = scene.instantiate()
	var out := []
	for c in root.find_children("*", "MeshInstance3D", true, false):
		out.append((c as MeshInstance3D).mesh)
		break
	root.free()
	return out


func _edges_near(p: Vector2, r: float) -> Array:
	var out := []
	var k0 := Vector2i(floori((p.x - r) / CELL), floori((p.y - r) / CELL))
	var k1 := Vector2i(floori((p.x + r) / CELL), floori((p.y + r) / CELL))
	for x in range(k0.x, k1.x + 1):
		for y in range(k0.y, k1.y + 1):
			var l = cells.get(Vector2i(x, y))
			if l != null:
				out.append(l)
	return out


var guard_log := 0 if OS.get_environment("LIFE_OVERLAP") != "" else 8   # (the overlap check logs a few)
var pops := 0                       # cars taken off the street while on the screen, at any distance
var seen_touch := 0                 # ... and the steps one stayed touching in sight
var cleared := 0                    # cars taken off the street by the separation's last check
var spawned_now := {}              # cars dealt out afresh this step (no earlier place to go back to)
func _spawn(i: int) -> void:
	# a random street inside the circle (a random cell's random edge), on a free stretch
	# of its lane and clear of the junctions at either end
	var lists := _edges_near(centre, radius * 0.9)
	var placed := false
	if not dealing and c_edge[i] >= 0 and c_hash[i] <= density and _on_screen(_place(i)[0]):
		pops += 1
	_leave_box(i)
	for attempt in 10:
		var e := 0
		if lists.is_empty():
			e = rng.randi() % e_a.size()
		else:
			var l: Array = lists[rng.randi() % lists.size()]
			e = l[rng.randi() % l.size()]
		var L := e_len[e]
		var hl: float = MODEL_LEN[c_model[i]] * 0.5
		var fwd := rng.randi() % 2
		if e < e_one.size() and e_one[e] >= 0:
			fwd = e_one[e]
		var sb0 := _sb(e, fwd == 0); var sb1 := _sb(e, fwd == 1)   # its start's and its end's
		if L < sb0 + sb1 + 2.0 * hl + 2.0:
			continue
		# (a bus or a bike keeps to the kerb lane: checked for room there, where it will be)
		var lane := rng.randi() % e_lanes[e] if c_model[i] != BUS and c_model[i] != BIKE else e_lanes[e] - 1
		var s := rng.randf_range(minf(sb0 + hl + 1.0, L * 0.5), maxf(L - sb1 - hl - 1.0, L * 0.5))
		var clear := true
		for j in n:
			if j != i and c_edge[j] == e and c_fwd[j] == fwd and c_lane[j] == lane and absf(c_s[j] - s) < (MODEL_LEN[c_model[i]] + MODEL_LEN[c_model[j]]) * 0.5 + 3.0:
				clear = false
				break
		if not clear:
			continue
		# nor on top of anything else there (another lane's car round a bend, a parked car)
		if _box_hits(i, e, fwd, lane, s):
			continue
		# nor where it would be seen to appear (dealing out after a jump: only clear of the eye)
		var lp: Array = _lane_pt(e, fwd, lane, s, 0.0)
		if dealing:
			if clear_r > 0.0 and Vector3(lp[0].x, 1.0, -lp[0].y).distance_to(eye) < clear_r + MODEL_LEN[c_model[i]] * 0.5:
				continue
		elif _seen(lp[0]):
			continue
		c_edge[i] = e
		c_fwd[i] = fwd
		c_lane[i] = lane
		c_s[i] = s
		placed = true
		var pq: Array = _place(i)
		_grid_add([pq[0], Vector2(cos(pq[1]), sin(pq[1])), MODEL_LEN[c_model[i]] * 0.5, 1.0, i])
		break
	# nowhere free in ten tries: off the street for now (tried again in a while)
	if c_hash0.is_empty():
		c_hash0 = c_hash.duplicate()
	c_hash[i] = c_hash0[i] if placed else 9.0
	spawned_now[i] = true
	if not placed:
		if c_edge[i] < 0:
			c_edge[i] = 0
		return
	c_v[i] = e_v[c_edge[i]] * 0.6
	c_dwell[i] = 0.0
	c_served[i] = -1
	c_next[i] = -1
	c_prev[i] = -1
	c_stuck[i] = 0.0
	_leave_box(i)
	c_off[i] = Vector3.ZERO
	c_yaw[i] = INF


# where car i is (payload frame) and its heading
func _place(i: int) -> Array:
	# along its lane; within STOP_BACK of a junction, on a curve from the lane it came in by to
	# the lane it leaves by (no jump at the node, the body turning with the curve)
	var e := c_edge[i]
	var s := c_s[i]
	var L := e_len[e]
	var bike := 1.2 if c_model[i] == BIKE else (-1.0 if c_model[i] == BUS else 0.0)
	var m := c_model[i]
	if model_hw.is_empty():
		for mm in MODELS.size():
			model_hw.append(mmi[mm].multimesh.mesh.get_aabb().size.x * 0.5 - 0.1 if mmi[mm] != null else 0.95)
	wide_hw = maxf(model_hw[m], 1.28 if m == BUS else (1.2 if m == TRUCK else (1.0 if m == VAN else 0.95)))
	# (the curve starts as the front crosses the stop line, not the middle: a bus steers early)
	var sb1 := minf(_sb(e, c_fwd[i] == 1) + MODEL_LEN[c_model[i]] * 0.25, L * 0.45)
	if s > L - sb1 and c_next[i] >= 0 and c_next[i] != e:
		var nd: int = e_b[e] if c_fwd[i] == 1 else e_a[e]
		var nx := c_next[i]
		var fn := 1 if e_a[nx] == nd else 0
		var ln := e_lanes[nx] - 1 if (c_model[i] == BUS or c_model[i] == BIKE) else mini(c_lane[i], e_lanes[nx] - 1)
		# (the curve runs on till the whole body is past the far side's stop line, straight
		# by the time it draws level with the cars waiting there)
		var sbx := minf(_sb(nx, fn == 0) + MODEL_LEN[c_model[i]] * 0.5, e_len[nx] * 0.45)
		return _arc(_lane_pt(e, c_fwd[i], c_lane[i], L - sb1, bike), _lane_pt(nx, fn, ln, sbx, bike), (s - (L - sb1)) / (sb1 + sbx))
	var sb0 := minf(_sb(e, c_fwd[i] == 0) + MODEL_LEN[c_model[i]] * 0.5, L * 0.45)
	if s < sb0 and c_prev[i] >= 0 and c_prev[i] != e:
		var pe := c_prev[i]
		var sbp := minf(_sb(pe, c_prevf[i] == 1) + MODEL_LEN[c_model[i]] * 0.25, e_len[pe] * 0.45)
		return _arc(_lane_pt(pe, c_prevf[i], c_prevl[i], e_len[pe] - sbp, bike), _lane_pt(e, c_fwd[i], c_lane[i], sb0, bike), (sbp + s) / (sbp + sb0))
	var q := _lane_pt(e, c_fwd[i], c_lane[i], s, bike)
	return [q[0], atan2(q[1].y, q[1].x)]


# a point on a lane, and the way the lane runs there
func _lane_pt(e: int, fwd: int, lane: int, s: float, extra: float) -> Array:
	var a := node_pos[e_a[e]]
	var b := node_pos[e_b[e]]
	if fwd == 0:
		var t := a; a = b; b = t
	var d := (b - a) / e_len[e]
	var right := Vector2(d.y, -d.x)
	return [a + d * s + right * _lane_off(e, fwd, lane, extra), d]


# how far right of the centre line a lane runs: lanes are laid from the kerb inward, past what
# the kerb side holds (streets.gd: a 2.4 m parking lane, or a bus lane 0.3-3.6 m out, or a bike
# lane 0.3-2.0 m out); a bus in its bus lane, a bike in its bike lane. extra > 0: a bike
var model_hw := PackedFloat32Array()  # each model's half width as the overlap check has it
var wide_hw := 0.95                  # set by _place: the half width of the vehicle being placed
func _lane_off(e: int, fwd: int, lane: int, extra: float) -> float:
	var k := e * 2 + fwd
	var ko := e * 2 + 1 - fwd
	if k >= e_road.size() or e_road[k] <= 0.0:
		if k < e_clear.size() and e_clear[k] > 0.0 and e_clear[ko] > 0.0 and e_one[e] >= 0:
			return (e_clear[k] - e_clear[ko]) * 0.5
		return 1.75 + 3.1 * lane + maxf(extra, 0.0)
	var road := e_road[k]
	var kind: String = e_kind[k]
	if extra > 0.0 and kind == "bike":
		return road - 1.15
	if extra < 0.0 and kind == "bus":
		return road - 1.95
	if k < e_clear.size() and e_clear[k] > 0.0 and e_clear[ko] > 0.0:
		# the clear road between the two kerbs' parked rows (or bus and bike lanes) is shared out:
		# two-way, each way gets its half; one-way, the lane runs down the middle of it
		var r := e_clear[k]; var ro := e_clear[ko]
		var mid := (r - ro) * 0.5
		if e_one[e] >= 0:
			return mid
		var nl0 := e_lanes[e]
		var lw0 := (r - mid) / nl0
		var off0 := r - (nl0 - mini(lane, nl0 - 1) - 0.5) * lw0
		if r - mid < 2.0 * wide_hw + 0.2:
			# too narrow a half for this one (a truck on a side street): it keeps off the parked
			# row and straddles the line, as they do
			return minf((r + mid) * 0.5, r - wide_hw - 0.15)
		return clampf(off0, mid + wide_hw + 0.05, r - wide_hw - 0.15)
	var reserved := 3.75 if kind == "bus" else (2.12 if kind == "bike" else (2.45 if road >= 4.2 else 0.3))
	# the traffic lanes fill from that edge in towards the centre line; on a street too narrow
	# for a full lane each way the cars keep just right of the line (two pass with ~0.3 m spare)
	var inner := road - reserved
	var nl := e_lanes[e]
	var lw := clampf(inner / nl, 2.2, 3.3)
	var off := inner - (nl - mini(lane, nl - 1) - 0.5) * lw
	# a wide vehicle (a truck, a bus out of a bus lane) keeps its whole body off the kerb side
	off = maxf(1.08, minf(off, inner - wide_hw - 0.2))
	if k < e_park.size() and e_park[k] < INF:
		off = minf(off, e_park[k] - wide_hw - 0.2)    # and off the parked row streets.gd laid
	return off


# the kerbs: for every edge and direction, the distance from the centre line to the kerb on the
# right and what runs along it there (streets.gd's block faces: half-street, footway, _lane_kind)
func _kerbs(P: Dictionary) -> void:
	e_road.resize(e_a.size() * 2)
	e_road.fill(-1.0)
	e_kind.resize(e_a.size() * 2)
	e_kind.fill("")
	var w = get_parent().get_parent() if get_parent() else null
	var st = w.streets if w != null and "streets" in w else null
	if st == null or not st.has_method("_lane_kind"):
		print("TRAFFIC kerbs: no streets node (lanes from the centre line)")
		return
	var segs := {}
	for f in P.get("faces", []):
		var pts: Array = f["p"]
		var hw: Array = f["hw"]; var sw: Array = f["sw"]
		for i in pts.size() - 1:
			var a := Vector2(pts[i][0], pts[i][1]); var b := Vector2(pts[i + 1][0], pts[i + 1][1])
			var L := a.distance_to(b)
			if L < 3.0:
				continue
			var swi := float(sw[i]) if i < sw.size() else 0.0
			var hwi := float(hw[i]) if i < hw.size() else 0.0
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var mid := (a + b) * 0.5
			if not st.on_footway(mid + nrm * swi * 0.5):
				nrm = -nrm
			var road := hwi - swi
			var kind: String = st._lane_kind(a, road) if road > 0.0 else ""
			var ka := a + nrm * swi; var kb := b + nrm * swi
			var item := [ka, kb, nrm, kind]
			var n2 := int(ceil(L / 20.0)) + 1
			for u in n2 + 1:
				var q := ka.lerp(kb, float(u) / n2)
				var key := Vector2i(floori(q.x / 30.0), floori(q.y / 30.0))
				if not segs.has(key):
					segs[key] = []
				segs[key].append(item)
	for e in e_a.size():
		var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
		var m := (pa + pb) * 0.5
		var nl := 2
		for fwd in 2:
			var d := (pb - pa).normalized() if fwd == 1 else (pa - pb).normalized()
			var right := Vector2(d.y, -d.x)
			var best := INF; var bk := ""
			var key := Vector2i(floori(m.x / 30.0), floori(m.y / 30.0))
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					for it in segs.get(key + Vector2i(dx, dy), []):
						var kn: Vector2 = it[2]
						if kn.dot(right) > -0.7:
							continue               # a kerb facing the other way (the far side)
						var dd := _seg_dist(m, it[0], it[1])
						var side: float = (it[0] - m).dot(right)
						if side > 0.5 and dd < best and dd < 25.0:
							best = dd; bk = it[3]
			if best < INF:
				e_road[e * 2 + fwd] = best
				e_kind[e * 2 + fwd] = bk
				var reserved := 3.75 if bk == "bus" else (2.12 if bk == "bike" else (2.45 if best >= 4.2 else 0.3))
				nl = mini(nl, clampi(int(floor((best - reserved) / 2.8)), 1, 2))
		e_lanes[e] = mini(e_lanes[e], nl)
	var found := 0
	for v in e_road:
		if v > 0.0: found += 1
	print("TRAFFIC kerbs found for %d of %d lane sides" % [found, e_road.size()])



# the curve through a junction from p (a point and its way) to q, at u (0..1): its point, heading
static func _arc(p: Array, q: Array, u: float) -> Array:
	u = clampf(u, 0.0, 1.0)
	# (it leaves the turn already lined up with its new lane: the far end's handle is the longer)
	var k: float = p[0].distance_to(q[0])
	var p0: Vector2 = p[0]; var p1: Vector2 = p[0] + p[1] * k * 0.35
	var p2: Vector2 = q[0] - q[1] * k * 0.75; var p3: Vector2 = q[0]
	var w := 1.0 - u
	var pt := p0 * w * w * w + p1 * 3.0 * w * w * u + p2 * 3.0 * w * u * u + p3 * u * u * u
	var dv := (p1 - p0) * 3.0 * w * w + (p2 - p1) * 6.0 * w * u + (p3 - p2) * 3.0 * u * u
	if dv.length_squared() < 1e-8:
		dv = q[1]
	return [pt, atan2(dv.y, dv.x)]


func _green(node: int, e: int) -> bool:
	return _signal(node, e) == 0


func _group(node: int, e: int) -> int:
	var h := _heading_out(node, e)
	return 1 if fposmod(h + PI * 0.25, PI) >= PI * 0.5 else 0


func _leave_box(i: int) -> void:
	var b := c_box[i]
	if b >= 0 and box_in.has(b):
		box_in[b].erase(i)
		if box_in[b].is_empty():
			box_in.erase(b)
	c_box[i] = -1


# the junction's light for traffic arriving along e: streets.gd's signal_state (0 green, 1 amber,
# 2 red), so the cars and the lamps on the masts agree; a junction of fewer than three streets
# has no light
func _signal(node: int, e: int) -> int:
	if node_edges[node].size() < 3:
		return 0
	return STREETS.signal_state(_heading_out(node, e))


func set_view(focus_xz: Vector3, cam_h: float) -> void:
	# sized so its 320 cars run as close together as flow.gd's (a car every ~12 m of street)
	radius = clampf(cam_h * 0.6 + 140.0, 160.0, 240.0)
	centre = Vector2(focus_xz.x, -focus_xz.z)
	# a jump (a fly-to, the first frame): deal the whole pool out round the new spot
	if placed_at == Vector2.INF or centre.distance_to(placed_at) > radius * 0.8:
		if placed_at != Vector2.INF:
			for i in n:
				if c_hash[i] <= density and c_edge[i] >= 0 and _on_screen(_place(i)[0]):
					pops += 1
		placed_at = centre
		box_grid = {}
		_read_parked()
		for q in _parked:
			if (q[0] - centre).length_squared() < (radius + 20.0) * (radius + 20.0):
				_grid_add([q[0], q[1], q[2], q[3], -1])   # the parked cars: none dealt out on top of them
		c_edge.fill(-1)
		dealing = true
		for i in n:
			_spawn(i)
		dealing = false
	var on := cam_h < 900.0
	if on != active:
		active = on
		for m in mmi + mmi_lo:
			if m != null:
				m.visible = on


func _process(delta: float) -> void:
	if n == 0 or not active:
		return
	var t0 := Time.get_ticks_usec()
	_step(delta)
	var lf := get_parent()
	if lf and lf.prof:
		lf.prof_us[0] += Time.get_ticks_usec() - t0


var sep_us := 0                     # time spent in _separate (profiling)
var step_dt := 0.016                 # this step's simulated seconds (the body's turn eases by it)


func _step(delta: float) -> void:
	delta = minf(delta, 0.1)
	step_dt = delta
	spawned_now = {}
	clock += delta
	# the queue on each lane: (edge, direction, lane) -> cars sorted by s
	var lanes := {}
	for i in n:
		if c_hash[i] > density:
			continue
		var key := (c_edge[i] * 2 + c_fwd[i]) * 2 + c_lane[i]
		if lanes.has(key):
			lanes[key].append(i)
		else:
			lanes[key] = [i]
	var ahead := PackedInt32Array()
	ahead.resize(n)
	ahead.fill(-1)
	for key in lanes:
		var l: Array = lanes[key]
		if l.size() > 1:
			l.sort_custom(func(x, y): return c_s[x] < c_s[y])
			for k in l.size() - 1:
				ahead[l[k]] = l[k + 1]
	var r2 := radius * radius
	var respawns := 0
	var prev_s := c_s.duplicate()
	var prev_e := c_edge.duplicate()
	var prev := [c_fwd.duplicate(), c_lane.duplicate(), c_next.duplicate(), c_off.duplicate(), c_box.duplicate(), c_prev.duplicate(), c_prevf.duplicate(), c_prevl.duplicate()]
	for i in n:
		if c_hash[i] > density:
			if c_box[i] >= 0:
				_leave_box(i)
			if c_hash[i] > 5.0 and rng.randf() < 0.01:
				_spawn(i)              # off the street: try for a free place again
			continue
		var e := c_edge[i]
		var L := e_len[e]
		var vmax := e_v[e] * c_vmax[i]
		var target := vmax
		var j := ahead[i]
		if j >= 0:
			# bumper to bumper: half of each one's length and a couple of metres between
			var gap: float = c_s[j] - c_s[i] - (MODEL_LEN[c_model[i]] + MODEL_LEN[c_model[j]]) * 0.5 - 2.2
			target = minf(target, maxf(0.0, gap * 0.9))
		# buses make the stop a little past the middle of every other street they run
		if c_model[i] == BUS and L > 45.0 and e % 2 == 0 and c_served[i] != e:
			var to_bus := L * 0.55 - c_s[i]
			if c_dwell[i] > 0.0:
				c_dwell[i] -= delta
				target = 0.0
				if c_dwell[i] <= 0.0:
					c_served[i] = e
			elif to_bus > -0.5 and to_bus < 30.0:
				target = minf(target, maxf(0.0, to_bus * 0.45))
				if to_bus < 0.6 and c_v[i] < 0.4:
					c_dwell[i] = rng.randf_range(DWELL.x, DWELL.y)
		var end_node: int = e_b[e] if c_fwd[i] == 1 else e_a[e]
		var half_i: float = MODEL_LEN[c_model[i]] * 0.5
		var line_s := L - _sb(e, c_fwd[i] == 1) - half_i       # its centre's s with the front bumper on the line
		var to_stop := line_s - c_s[i]
		var hold := false              # stop at the line
		var exit_s := INF              # the s (on the exit street) of the last car there
		var exit_len := 0.0
		var turn_m2 := 0.0
		if to_stop < 45.0:
			# where it will go next, decided before the line: is there room over there?
			if c_next[i] < 0:
				c_next[i] = _choose_exit(i, end_node, e)
			var nx := c_next[i]
			var fn := 1 if e_a[nx] == end_node else 0
			var turn_m := 0.0
			var ln := e_lanes[nx] - 1 if (c_model[i] == BUS or c_model[i] == BIKE) else mini(c_lane[i], e_lanes[nx] - 1)
			var lst = lanes.get((nx * 2 + fn) * 2 + ln)
			if lst != null and not lst.is_empty() and nx != e:
				var l0: int = lst[0]
				exit_s = c_s[l0]
				exit_len = MODEL_LEN[c_model[l0]]
				turn_m2 = turn_m
				if j < 0:
					# the car ahead is already round the corner: follow it there
					# (round a corner the lanes' lines cut inside the path's length: more room)
					var gx: float = (L - c_s[i]) + exit_s - (MODEL_LEN[c_model[i]] + exit_len) * 0.5 - 2.2 - turn_m
					target = minf(target, maxf(0.0, gx * 0.9))
				# never into the box unless there is room to come out of it
				if exit_s - exit_len * 0.5 - 1.5 < _sb(nx, fn == 0) + MODEL_LEN[c_model[i]]:
					hold = true
			if to_stop > -1.0:
				var sig := _signal(end_node, e)
				# red; amber unless too close to stop
				if sig == 2 or (sig == 1 and to_stop > 6.0):
					hold = true
				# the box still holds someone crossing the other way (the end of their amber):
				# wait till it is clear
				# (only cars from its own approach share the box with it: a turn across the
				# oncoming lane, or the tail of the other light, would meet it in there)
				if c_box[i] != end_node and box_in.has(end_node):
					# (and only from its own lane: two lanes turning cut across each other)
					var mine := e * 4 + c_lane[i]
					for o in box_in[end_node]:
						if box_in[end_node][o] != mine:
							hold = true
							break
		if hold and to_stop > -0.5:
			target = minf(target, maxf(0.0, to_stop * 0.55))
		# accelerate gently, brake hard
		var v := c_v[i]
		v = minf(v + 2.2 * delta, target) if target > v else maxf(target, v - 7.0 * delta)
		c_v[i] = v
		var s := c_s[i] + v * delta
		# never closer than 1.5 m to the car ahead, never past a line it must stop at
		var len_i: float = MODEL_LEN[c_model[i]]
		if j >= 0:
			s = minf(s, maxf(c_s[i], c_s[j] - (len_i + MODEL_LEN[c_model[j]]) * 0.5 - 1.5))
		elif exit_s < INF:
			s = minf(s, maxf(c_s[i], L + exit_s - (len_i + exit_len) * 0.5 - 1.5 - turn_m2))
		if hold and c_s[i] <= line_s:
			s = minf(s, line_s)
		# over the line: in the box till it is well out on the next street
		if c_box[i] < 0 and c_s[i] <= line_s and s > line_s and node_edges[end_node].size() >= 3:
			c_box[i] = end_node
			if not box_in.has(end_node):
				box_in[end_node] = {}
			box_in[end_node][i] = e * 4 + c_lane[i]
		if s < c_s[i] + v * delta - 0.001:
			c_v[i] = minf(c_v[i], (s - c_s[i]) / maxf(delta, 1e-4))
		if s >= L and node_edges[end_node].size() == 1:
			# the end of a dead end (or of the streets laid out): out of sight it pulls in off the
			# street (another car takes the road elsewhere); in sight it waits there, parked up
			if _seen(_place(i)[0]):
				c_v[i] = 0.0
			else:
				_spawn(i)
		elif s >= L:
			c_prev[i] = e
			c_prevf[i] = c_fwd[i]
			c_prevl[i] = c_lane[i]
			_turn(i, end_node, e)
			c_s[i] = s - L
		else:
			c_s[i] = s
		if c_box[i] >= 0 and c_box[i] != end_node and c_s[i] > _sb(c_edge[i], c_fwd[i] == 0) + MODEL_LEN[c_model[i]] * 0.5:
			_leave_box(i)
		if c_off[i] != Vector3.ZERO:
			c_off[i] *= exp(-delta * 12.0)
			if c_off[i].length_squared() < 0.0004:
				c_off[i] = Vector3.ZERO
		var pl: Array = _place(i)
		var p: Vector2 = pl[0]
		if (p - centre).length_squared() > r2 and respawns < 6 and not _seen(p):
			respawns += 1
			_spawn(i)
	var tsep := Time.get_ticks_usec()
	_separate(prev_s, prev_e, prev, delta)
	sep_us += Time.get_ticks_usec() - tsep
	_write()


func _turn(i: int, node: int, from_e: int) -> void:
	var e := c_next[i] if c_next[i] >= 0 else _choose_exit(i, node, from_e)
	c_next[i] = -1
	# a dead end: turn round on the same street
	c_edge[i] = e
	c_fwd[i] = 1 if e_a[e] == node else 0
	c_lane[i] = mini(c_lane[i], e_lanes[e] - 1)
	if c_model[i] == BUS or c_model[i] == BIKE:
		c_lane[i] = e_lanes[e] - 1


func _choose_exit(i: int, node: int, from_e: int) -> int:
	var opts: Array = node_edges[node]
	var e := from_e
	if opts.size() > 1:
		# straight on is likelier: weight each exit by how little it turns
		var hin := _heading_out(node, from_e) + PI
		var best := -1
		var tot := 0.0
		var w := []
		for o in opts:
			if o == from_e:
				w.append(0.0)
				continue
			if o < e_one.size() and e_one[o] >= 0 and e_one[o] != (1 if e_a[o] == node else 0):
				w.append(0.0)
				continue               # a one-way street coming this way
			var dh := absf(wrapf(_heading_out(node, o) - hin, -PI, PI))
			var wt := 0.25 + 2.0 * maxf(0.0, cos(dh)) if dh < PI * 0.85 else 0.05
			w.append(wt)
			tot += wt
		var r := rng.randf() * tot
		for k in opts.size():
			r -= w[k]
			if r <= 0.0 and w[k] > 0.0:
				best = k
				break
		if best < 0:
			# nowhere to go the right way but back (or, where one-ways meet head on, the wrong way)
			for k in opts.size():
				if opts[k] != from_e:
					best = k
			if from_e < e_one.size() and (e_one[from_e] < 0 or e_one[from_e] == (1 if e_a[from_e] == node else 0)):
				best = opts.find(from_e)
			wrong_way += 1
		e = opts[best]
	return e


func _write() -> void:
	# the nearest NEAR_CARS on the road get the detailed model; the rest the light one
	var order := []
	for i in n:
		if c_hash[i] <= density:
			var pl: Array = _place(i)
			var p: Vector2 = pl[0]
			order.append([eye.distance_squared_to(Vector3(p.x, 1.0, -p.y)), i, pl])
	order.sort_custom(func(a, b): return a[0] < b[0])
	var nh := []; var nl := []
	for m in MODELS.size():
		nh.append(0); nl.append(0)
	for r in order.size():
		var i: int = order[r][1]
		var pl: Array = order[r][2]
		var p: Vector2 = pl[0]
		var hd: float = pl[1]
		# ease the body round a turn rather than snap it
		var yaw := hd
		if c_yaw[i] != INF:
			yaw = c_yaw[i] + wrapf(hd - c_yaw[i], -PI, PI) * minf(1.0, step_dt * 6.0)
		c_yaw[i] = yaw
		# Godot: the model faces -z; heading hd in payload frame -> rotation about up
		var basis := Basis(Vector3.UP, yaw - PI * 0.5)
		var o := Vector3(p.x, 0.04, -p.y) + c_off[i]   # (the carriageway is 0.04 m up: streets.gd)
		var m := c_model[i]
		var near := r < NEAR_CARS or mmi_lo[m] == null
		var b: PackedFloat32Array = bufs[m] if near else bufs_lo[m]
		var k: int = (nh[m] if near else nl[m]) * 20
		if near: nh[m] += 1
		else: nl[m] += 1
		b[k + 0] = basis.x.x; b[k + 1] = basis.y.x; b[k + 2] = basis.z.x; b[k + 3] = o.x
		b[k + 4] = basis.x.y; b[k + 5] = basis.y.y; b[k + 6] = basis.z.y; b[k + 7] = o.y
		b[k + 8] = basis.x.z; b[k + 9] = basis.y.z; b[k + 10] = basis.z.z; b[k + 11] = o.z
		var col: Color = c_col[i]
		# custom: paint colour, and whether it is braking (alpha)
		b[k + 12] = 1.0; b[k + 13] = 1.0; b[k + 14] = 1.0; b[k + 15] = 1.0
		b[k + 16] = col.r; b[k + 17] = col.g; b[k + 18] = col.b
		# (0.5 and up: a moving car, its brake lamps lit at 1; streets' parked cars carry 0)
		b[k + 19] = 1.0 if c_v[i] < 2.0 else 0.5
	var box := AABB(Vector3(centre.x - radius - 40.0, -5.0, -centre.y - radius - 40.0), Vector3(2.0 * radius + 80.0, 30.0, 2.0 * radius + 80.0))
	for m in mmi.size():
		if mmi[m] != null and bufs[m].size() > 0:
			if nh[m] > 0:
				mmi[m].multimesh.buffer = bufs[m]
			mmi[m].multimesh.visible_instance_count = nh[m]
			mmi[m].custom_aabb = box
		if mmi_lo[m] != null and bufs_lo[m].size() > 0:
			if nl[m] > 0:
				mmi_lo[m].multimesh.buffer = bufs_lo[m]
			mmi_lo[m].multimesh.visible_instance_count = nl[m]
			mmi_lo[m].custom_aabb = box

static func fleet_paint(r: RandomNumberGenerator) -> Color:
	var x := r.randf()
	for f in FLEET:
		x -= float(f[1])
		if x <= 0.0:
			return f[0]
	return FLEET[0][0]


# ------------------------------------------------------------------ the overlap check
# Every pair of vehicles whose footprints (oriented rectangles, as drawn: the eased position and
# heading) overlap: the moving ones, and streets.gd's parked cars (its MultiMeshes in the life
# car material). LIFE_OVERLAP=1 with LIFE_WARP runs it through the warp (life.gd). Must be none.
var _parked: Array = []
var _parked_read := false
var _pk: Array = []                 # the parked cars round the circle (re-cut when it moves)
var _pk_at := Vector2.INF


# one car's body: [centre, unit heading, half length, half width, tag]
func _box_of(i: int, idx: bool) -> Array:
	var pl: Array = _place(i)
	var p: Vector2 = pl[0] + Vector2(c_off[i].x, -c_off[i].z)
	var yaw: float = c_yaw[i] if c_yaw[i] != INF else pl[1]
	if idx and c_yaw[i] != INF:
		# (the separation: the heading the body will be drawn with after this step's easing)
		yaw = c_yaw[i] + wrapf(pl[1] - c_yaw[i], -PI, PI) * minf(1.0, step_dt * 6.0)
	var m := c_model[i]
	var hw := 0.95
	if mmi[m] != null:
		hw = mmi[m].multimesh.mesh.get_aabb().size.x * 0.5 - 0.1   # (the body: mirrors fold past)
	var tag = i if idx else "%s#%d e%d f%d l%d/%d s%.1f/%.1f" % [MODELS[m], i, c_edge[i], c_fwd[i], c_lane[i], e_lanes[c_edge[i]], c_s[i], e_len[c_edge[i]]]
	return [p, Vector2(cos(yaw), sin(yaw)), MODEL_LEN[m] * 0.5, hw, tag]


func _boxes(idx := false) -> Array:
	var out := []
	for i in n:
		if c_hash[i] > density:
			continue
		out.append(_box_of(i, idx))
	_read_parked()
	if idx:
		if _pk_at != centre:
			_pk_at = centre
			_pk = []
			for q in _parked:
				if (q[0] - centre).length_squared() < (radius + 20.0) * (radius + 20.0):
					_pk.append([q[0], q[1], q[2], q[3], -1])
		return out + _pk
	return out + _parked


# the parked cars (streets.gd's MultiMesh), read once; and for every edge side, how far out from
# the centre line the parked row's inner flank runs, so no traffic lane is laid over it
var e_park := PackedFloat32Array()
func _read_parked() -> void:
	if _parked_read:
		return
	_parked_read = true
	var t0 := Time.get_ticks_msec()
	var w = get_parent().get_parent() if get_parent() else null
	if w != null and "streets" in w and w.streets != null and "_car_mat" in w.streets:
		for mi in w.streets.find_children("*", "MultiMeshInstance3D", true, false):
			if mi.material_override != w.streets._car_mat or mi.multimesh == null:
				continue
			var mm: MultiMesh = mi.multimesh
			var bb := mm.mesh.get_aabb()
			for k in mm.instance_count:
				var xf: Transform3D = mi.global_transform * mm.get_instance_transform(k)
				var fwd := xf.basis * Vector3(0, 0, -1)
				_parked.append([Vector2(xf.origin.x, -xf.origin.z), Vector2(fwd.x, -fwd.z).normalized(), bb.size.z * 0.5, bb.size.x * 0.5 - 0.1, "parked", mm, k, false])

	e_park.resize(e_a.size() * 2)
	e_park.fill(INF)
	var eg := {}
	for e in e_a.size():
		var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
		var nn := int(ceil(e_len[e] / 20.0)) + 1
		for u in nn + 1:
			var q := pa.lerp(pb, float(u) / nn)
			var key := Vector2i(floori(q.x / 30.0), floori(q.y / 30.0))
			if not eg.has(key):
				eg[key] = []
			if not eg[key].has(e):
				eg[key].append(e)
	for q in _parked:
		var p: Vector2 = q[0]
		var key := Vector2i(floori(p.x / 30.0), floori(p.y / 30.0))
		var best := INF; var be := -1
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for e in eg.get(key + Vector2i(dx, dy), []):
					var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
					var d := (pb - pa) / e_len[e]
					if absf(d.dot(q[1])) < 0.9:
						continue               # parked across this street, not along it
					var dd := _seg_dist(p, pa, pb)
					if dd < best:
						best = dd; be = e
		if be < 0 or best > 14.0:
			continue
		var pa := node_pos[e_a[be]]; var pb := node_pos[e_b[be]]
		var d := (pb - pa) / e_len[be]
		var right := Vector2(d.y, -d.x)
		var side := (p - pa).dot(right)
		var k := be * 2 + (1 if side > 0.0 else 0)
		if absf(side) - float(q[3]) - 0.1 < 1.3:
			q[7] = true                # out in the carriageway, where nothing could pass it
			continue
		e_park[k] = minf(e_park[k], absf(side) - float(q[3]) - 0.1)
	_settle_ways()
	print("TRAFFIC parked rows, ways and stop lines settled in %d ms" % (Time.get_ticks_msec() - t0))


# each street's clear road (kerb to kerb, less its parked rows, bus and bike lanes) decides its
# lanes: room for two cars side by side (~5 m) and it runs both ways, split down the middle;
# less, and it is one-way, as a city's narrow side streets are, alternating street by street
# (like Manhattan's: neighbouring parallel streets run opposite ways)
var e_clear := PackedFloat32Array()
# the stop line at each end of each street (e*2: at e_a, e*2+1: at e_b), metres back from the
# junction's centre: where streets.gd painted it, 3.7 m behind its zebra; else just past the
# crossing street's kerb
var e_sb := PackedFloat32Array()
func _sb(e: int, at_b: bool) -> float:
	var k := e * 2 + (1 if at_b else 0)
	return e_sb[k] if k < e_sb.size() else STOP_BACK
var e_one := PackedInt32Array()
var wrong_way := 0                  # turns with no lawful exit (counted for the overlap check)
func _stop_lines() -> void:
	e_sb.resize(e_a.size() * 2)
	e_sb.fill(STOP_BACK)
	var w = get_parent().get_parent() if get_parent() else null
	var cr: Array = w.streets.crossings if w != null and "streets" in w and w.streets != null and "crossings" in w.streets else []
	# Both plans paint a stop bar 3.7 m back from each complete
	# crossing. Raw grid lines are half crossings and may be rejected.
	var cg := {}
	for c in cr:
		var key := Vector2i(floori(c[0].x / 30.0), floori(c[0].y / 30.0))
		if not cg.has(key):
			cg[key] = []
		cg[key].append(c)
	var painted := 0
	for e in e_a.size():
		for at_b in [false, true]:
			var nd: int = e_b[e] if at_b else e_a[e]
			if node_edges[nd].size() < 3:
				continue                   # a bend, not a junction
			var np := node_pos[nd]
			var other := node_pos[e_a[e]] if at_b else node_pos[e_b[e]]
			var d := (other - np) / e_len[e]
			var best := INF
			var key := Vector2i(floori(np.x / 30.0), floori(np.y / 30.0))
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					for c in cg.get(key + Vector2i(dx, dy), []):
						var v: Vector2 = c[0] - np
						var along := v.dot(d)
						if absf(Vector2(d.y, -d.x).dot(v)) < 6.0 and along > 2.0 and along < 25.0 and absf(d.dot(c[1])) < 0.5:
							best = minf(best, along + 3.7)
			var sb := best
			if best == INF:
				# no zebra: just past the widest crossing street's kerb
				sb = STOP_BACK
				for o in node_edges[nd]:
					if o != e and o * 2 + 1 < e_road.size():
						sb = maxf(sb, maxf(e_road[o * 2], e_road[o * 2 + 1]) + 1.5)
			else:
				painted += 1
			e_sb[e * 2 + (1 if at_b else 0)] = minf(sb, e_len[e] * 0.4)
	print("TRAFFIC stop lines: %d at painted lines, the rest past the kerb" % painted)
	_clear_corners()


# no parking in a junction or ahead of its stop line (as the law has it: clear of crosswalks and
# intersections): a car streets.gd parked there is taken away (hidden, and out of the check)
func _clear_corners() -> void:
	var w = get_parent().get_parent() if get_parent() else null
	if w == null or not "streets" in w or w.streets == null or not "_car_mat" in w.streets:
		return
	var ng := {}
	for nd in node_pos.size():
		if node_edges[nd].size() < 2:
			continue
		if node_edges[nd].size() == 2:
			# a bend (the lanes swing across it): a corner too, unless the street runs straight on
			var e0: int = node_edges[nd][0]; var e1: int = node_edges[nd][1]
			if cos(_heading_out(nd, e0) - _heading_out(nd, e1)) < -0.996:
				continue
		var r := 6.0 if node_edges[nd].size() == 2 else 0.0
		for e in node_edges[nd]:
			r = maxf(r, _sb(e, e_b[e] == nd))
		var key := Vector2i(floori(node_pos[nd].x / 30.0), floori(node_pos[nd].y / 30.0))
		if not ng.has(key):
			ng[key] = []
		ng[key].append([node_pos[nd], r, nd])
	# (and any left standing out in the carriageway, where no car could get by)
	var gone := 0
	var keep := []
	for q in _parked:
		if q[7] or _in_mouth(ng, q[0], float(q[2])):
			# (streets lays none there now: counted as a warning only; kept, drawn and checked)
			gone += 1
			keep.append(q)
		else:
			keep.append(q)
	_parked = keep
	print("TRAFFIC WARNING %d parked cars in junction mouths or the carriageway (streets should lay none there)" % gone)


# is a car of half length hl at p inside a junction's stop-line ring and on one of its streets
# (not over on the footway side of a wide junction)?
func _in_mouth(ng: Dictionary, p: Vector2, hl: float) -> bool:
	var key := Vector2i(floori(p.x / 30.0), floori(p.y / 30.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for it in ng.get(key + Vector2i(dx, dy), []):
				var np: Vector2 = it[0]
				if p.distance_to(np) >= it[1] + hl:
					continue
				for e in node_edges[it[2]]:
					var o := node_pos[e_a[e]] if e_b[e] == it[2] else node_pos[e_b[e]]
					var d := (o - np).normalized()
					var v := p - np
					if v.dot(d) > 0.0 and v.dot(d) < _sb(e, e_b[e] == it[2]) + hl and absf(Vector2(d.y, -d.x).dot(v)) < 9.0:
						return true
	return false


# can a car arrive at this junction by some street and find no other to leave by?
func _trapped(nd: int) -> bool:
	if node_edges[nd].size() < 2:
		return false
	var ins := 0; var outs := 0; var both := 0
	for o in node_edges[nd]:
		var out_ok := e_one[o] < 0 or e_one[o] == (1 if e_a[o] == nd else 0)
		var in_ok := e_one[o] < 0 or not out_ok
		if out_ok and in_ok:
			both += 1
		elif out_ok:
			outs += 1
		else:
			ins += 1
	return (ins + both > 0) and (outs + both == 0 or (outs == 0 and both == 1))


static func _root(uf: PackedInt32Array, e: int) -> int:
	while uf[e] != e:
		uf[e] = uf[uf[e]]
		e = uf[e]
	return e


func _settle_ways() -> void:
	e_clear.resize(e_a.size() * 2)
	e_clear.fill(-1.0)
	e_one.resize(e_a.size())
	e_one.fill(-1)
	var ones := 0
	for e in e_a.size():
		for f in 2:
			var k := e * 2 + f
			if k >= e_road.size() or e_road[k] <= 0.0:
				if k < e_park.size() and e_park[k] < INF:
					e_clear[k] = maxf(e_park[k], 0.01)   # no kerb read, but a parked row there
				continue
			var kind: String = e_kind[k]
			var r := e_road[k] - (3.75 if kind == "bus" else (2.12 if kind == "bike" else 0.3))
			if e_park[k] < INF:
				r = minf(r, e_park[k])
			e_clear[k] = maxf(r, 0.01)
	# a street runs on through its straight joints as one: its lanes keep the narrowest clear road
	# along it, and it is one-way or two-way the whole length
	var uf := PackedInt32Array()
	uf.resize(e_a.size())
	for e in e_a.size():
		uf[e] = e
	for nd in node_pos.size():
		if node_edges[nd].size() == 2:
			var e0: int = node_edges[nd][0]; var e1: int = node_edges[nd][1]
			if cos(_heading_out(nd, e0) - _heading_out(nd, e1)) < -0.996:
				var r0 := _root(uf, e0); var r1 := _root(uf, e1)
				if r0 != r1:
					uf[r1] = r0
	var cr := {}; var cl := {}
	var rk := PackedInt32Array(); rk.resize(e_a.size() * 2)   # per edge: its right, its left side
	for e in e_a.size():
		var d := (node_pos[e_b[e]] - node_pos[e_a[e]]).normalized()
		var cd := d if (d.y > 0.0 or (d.y == 0.0 and d.x > 0.0)) else -d
		var kr := e * 2 + (1 if d.dot(cd) > 0.0 else 0)
		var kl := e * 2 + 1 - (kr - e * 2)
		rk[e * 2] = kr; rk[e * 2 + 1] = kl
		var r := _root(uf, e)
		if e_clear[kr] > 0.0:
			cr[r] = minf(cr.get(r, INF), e_clear[kr])
		if e_clear[kl] > 0.0:
			cl[r] = minf(cl.get(r, INF), e_clear[kl])
	# a street that ends in a dead end runs both ways (what comes in has to come out)
	var dead := {}
	for e in e_a.size():
		if node_edges[e_a[e]].size() == 1 or node_edges[e_b[e]].size() == 1:
			dead[_root(uf, e)] = true
	var way_of := {}
	for e in e_a.size():
		var r := _root(uf, e)
		if not cr.has(r) or not cl.has(r):
			continue
		e_clear[rk[e * 2]] = cr[r]
		e_clear[rk[e * 2 + 1]] = cl[r]
		var wd: float = cr[r] + cl[r]
		if wd >= 5.0 or dead.has(r):
			e_lanes[e] = mini(e_lanes[e], clampi(int(floor(wd * 0.5 / 2.7)), 1, 2))
			continue
		e_lanes[e] = 1
		var pa := node_pos[e_a[e]]; var pb := node_pos[e_b[e]]
		var d := (pb - pa).normalized()
		if not way_of.has(r):
			# alternating street by street, as neighbouring parallel streets run opposite ways
			var cd := d if (d.y > 0.0 or (d.y == 0.0 and d.x > 0.0)) else -d
			var nrm := Vector2(-cd.y, cd.x)
			var band := int(floor(((pa + pb) * 0.5).dot(nrm) / 90.0))
			way_of[r] = cd if band % 2 == 0 else -cd
		e_one[e] = 1 if d.dot(way_of[r]) > 0.0 else 0
		ones += 1
	# no junction a car can drive into and not out of: where every street at a junction is a
	# one-way coming in, the one that turns least from the others runs out instead
	var flips := 0
	var opened := 0
	for it in 80:
		var changed := false
		for nd in node_pos.size():
			if not _trapped(nd):
				continue
			# turn an incoming one-way round; past a few rounds (they can chase each other round
			# a block), open it both ways instead, which always settles
			for k in node_edges[nd].size():
				var o: int = node_edges[nd][(k + nd + it) % node_edges[nd].size()]
				if e_one[o] >= 0 and e_one[o] != (1 if e_a[o] == nd else 0):
					if it < 8:
						e_one[o] = 1 if e_a[o] == nd else 0
						flips += 1
					else:
						e_one[o] = -1
						e_lanes[o] = 1
						opened += 1
						ones -= 1
					changed = true
					break
		if not changed:
			break
	_stop_lines()
	print("TRAFFIC %d one-way streets turned round, %d opened both ways, so no junction is a trap" % [flips, opened])
	print("TRAFFIC %d of %d streets one-way (too narrow between their parked rows for two)" % [ones, e_a.size()])


static func _sat(a: Array, b: Array) -> bool:
	# two oriented rectangles [centre, unit dir, half length, half width]: separated on an axis?
	var axes := [a[1], Vector2(-a[1].y, a[1].x), b[1], Vector2(-b[1].y, b[1].x)]
	var d: Vector2 = b[0] - a[0]
	for ax: Vector2 in axes:
		var ra: float = a[2] * absf(ax.dot(a[1])) + a[3] * absf(ax.dot(Vector2(-a[1].y, a[1].x)))
		var rb: float = b[2] * absf(ax.dot(b[1])) + b[3] * absf(ax.dot(Vector2(-b[1].y, b[1].x)))
		if absf(d.dot(ax)) > ra + rb:
			return false
	return true


func overlaps() -> Array:
	var bx := _boxes()
	var grid := {}
	for k in bx.size():
		var c: Vector2 = bx[k][0]
		var key := Vector2i(floori(c.x / 15.0), floori(c.y / 15.0))
		if not grid.has(key):
			grid[key] = []
		grid[key].append(k)
	var out := []
	for k in bx.size():
		var a: Array = bx[k]
		if a[4] == "parked" and (a[0] - centre).length() > radius:
			continue
		var key := Vector2i(floori(a[0].x / 15.0), floori(a[0].y / 15.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for j in grid.get(key + Vector2i(dx, dy), []):
					if j <= k:
						continue
					var b: Array = bx[j]
					if a[4] == "parked" and b[4] == "parked" and false:
						continue
					if _sat(a, b):
						out.append([a[4] + " @%s %s" % [a[0], a[1]], b[4] + " @%s %s" % [b[0], b[1]], a[0]])
	return out


# The last word on overlaps: any car whose body (as drawn) overlaps another's or a parked car's
# after this step's move goes back to where it was and stops; one held like that for 1 s (two
# dealt out on top of each other, a knot at a corner) is dealt out again elsewhere.
func _separate(prev_s: PackedFloat32Array, prev_e: PackedInt32Array, prev: Array, delta: float) -> void:
	var bx := _boxes(true)
	var grid := {}
	for k in bx.size():
		var c: Vector2 = bx[k][0]
		var key := Vector2i(floori(c.x / 15.0), floori(c.y / 15.0))
		if not grid.has(key):
			grid[key] = []
		grid[key].append(k)
	var held := {}
	for k in bx.size():
		var a: Array = bx[k]
		if a[4] < 0:
			continue
		var key := Vector2i(floori(a[0].x / 15.0), floori(a[0].y / 15.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for j in grid.get(key + Vector2i(dx, dy), []):
					if j == k:
						continue
					var b: Array = bx[j]
					var rr: float = a[2] + a[3] + b[2] + b[3]   # (corner to corner: the half lengths and widths)
					if (b[0] - a[0]).length_squared() > rr * rr:
						continue               # too far apart to touch whatever their headings
					if _sat(a, b):
						held[a[4]] = true
	box_grid = {}
	for b in bx:
		_grid_add(b)
	for i in n:
		if held.has(i) and spawned_now.has(i):
			# dealt out onto something after all: off the street, to try again later (its old
			# place, from before it was dealt, may be taken by now)
			_leave_box(i)
			c_hash[i] = 9.0
			continue
		if held.has(i):
			# the whole move undone (a turn too)
			if c_edge[i] != prev_e[i] or c_box[i] != prev[4][i]:
				_leave_box(i)
			c_edge[i] = prev_e[i]
			c_s[i] = prev_s[i]
			c_fwd[i] = prev[0][i]
			c_lane[i] = prev[1][i]
			c_next[i] = prev[2][i]
			c_off[i] = prev[3][i]
			c_prev[i] = prev[5][i]
			c_prevf[i] = prev[6][i]
			c_prevl[i] = prev[7][i]
			if prev[4][i] >= 0 and c_box[i] < 0:
				c_box[i] = prev[4][i]
				if not box_in.has(c_box[i]):
					box_in[c_box[i]] = {}
				box_in[c_box[i]][i] = c_edge[i] * 4 + c_lane[i]
			c_v[i] = 0.0
			c_stuck[i] += delta
			if c_stuck[i] > 1.0 and not _seen(_place(i)[0]):
				_spawn(i)
		else:
			c_stuck[i] = 0.0
	if held.is_empty():
		return
	# a car put back where it was can still be touching something (its neighbour was put back
	# too, or eased round since): it is taken off the street and dealt out again elsewhere
	var g2 := {}
	var now := {}
	for k in bx.size():
		var b: Array = bx[k]
		if b[4] is int and held.has(b[4]):
			continue
		var key := Vector2i(floori(b[0].x / 15.0), floori(b[0].y / 15.0))
		if not g2.has(key):
			g2[key] = []
		g2[key].append(b)
	for i in held:
		if c_hash[i] > density:
			continue
		var a: Array = _box_of(i, true)
		now[i] = a
		var key := Vector2i(floori(a[0].x / 15.0), floori(a[0].y / 15.0))
		if not g2.has(key):
			g2[key] = []
		g2[key].append(a)
	for i in now:
		var a: Array = now[i]
		var key := Vector2i(floori(a[0].x / 15.0), floori(a[0].y / 15.0))
		var hit := false
		var hb: Array = []
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for b in g2.get(key + Vector2i(dx, dy), []):
					if b[4] is int and b[4] == i:
						continue
					var rr: float = a[2] + a[3] + b[2] + b[3]
					if (b[0] - a[0]).length_squared() <= rr * rr and _sat(a, b):
						hit = true
						hb = b
		if hit and _seen(a[0]):
			seen_touch += 1          # in sight: it stays where it is, stopped, till it clears
		elif hit:
			if guard_log < 8:
				guard_log += 1
				var b2 := _box_of(i, false)
				var ot: String = _box_of(hb[4], false)[4] if hb[4] is int else "parked"
				print("TRAFFIC guard %s x %s held %s, stuck %.1f" % [b2[4], ot, hb[4] is int and held.has(hb[4]), c_stuck[i]])
			_leave_box(i)
			if _on_screen(a[0]):
				pops += 1
			c_hash[i] = 9.0          # off the street (the hidden cars retry a place every so often)
			a[0] = Vector2(INF, INF)
			cleared += 1


# would car i, placed at (e, fwd, lane, s), overlap any car or parked car? (against box_grid:
# the bodies as of the last step, and those dealt out since)
var box_grid := {}


func _grid_add(b: Array) -> void:
	var key := Vector2i(floori(b[0].x / 12.0), floori(b[0].y / 12.0))
	if not box_grid.has(key):
		box_grid[key] = []
	box_grid[key].append(b)


func _box_hits(i: int, e: int, fwd: int, lane: int, s: float) -> bool:
	var se := c_edge[i]; var sf := c_fwd[i]; var sl := c_lane[i]; var ss := c_s[i]; var sn := c_next[i]; var sp := c_prev[i]
	c_edge[i] = e; c_fwd[i] = fwd; c_lane[i] = lane; c_s[i] = s; c_next[i] = -1; c_prev[i] = -1
	var pl: Array = _place(i)
	c_edge[i] = se; c_fwd[i] = sf; c_lane[i] = sl; c_s[i] = ss; c_next[i] = sn; c_prev[i] = sp
	var me := [pl[0], Vector2(cos(pl[1]), sin(pl[1])), MODEL_LEN[c_model[i]] * 0.5 + 1.0, 1.3, i]
	var key := Vector2i(floori(me[0].x / 12.0), floori(me[0].y / 12.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for b in box_grid.get(key + Vector2i(dx, dy), []):
				if b[4] != i and _sat(me, b):
					return true
	return false
