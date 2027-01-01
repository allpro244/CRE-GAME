# Loops: where every car in the town drives, worked out once when the town is built.
#
# Every lane of every street is joined at each junction to exactly one lane leaving it, so the lanes
# close into LOOPS and a car goes round its own for ever: it never has to appear or leave, and
# no two loops share a lane. Straight on where it can; where a street ends on another, the lanes
# turn right into each other, so no two ways that are green together cross.
#
# The lamps repeat every CYCLE seconds (streets.gd signal_state), so the cars can too: a PLATOON of
# a few cars leaves a loop's home light as it turns green, stops at every red on the way
# round, keeps its distance, and is back in line at the same light a whole number of cycles
# later. That lap is driven once here, a second at a time, and written down. The loop then
# holds one platoon per cycle of the lap, each driving the same lap a cycle behind the last: the
# spacing, the stops and the queues hold for ever, and where a car is depends on the clock alone.
#
# route: the loops' paths, a point (payload x, y) every STEP metres
# drive: the laps, (metres along the path, m/s) every second
# slots: one place in one loop's platoon each, a dictionary (see _drive_loop)
extends RefCounted

const CYCLE := 60.0
const STEP := 2.0
const GREEN := 24.0
const ACC := 1.9                     # m/s2, pulling away
const BRAKE := 2.8                   # m/s2, stopping
const CLEAR := 2.1                   # metres, bumper to bumper at a standstill
const HEADWAY := 2.1                 # seconds between the cars of a platoon through a green
const STOPS_M := 250.0               # metres from one bus stop to the next, at the least
const LONG := 3000.0                 # metres
const SHORT := 9.0                   # metres: a stretch between two junctions no car could stand in

var G                                # traffic.gd
var alive := PackedByteArray()       # per lane ((edge * 2 + fwd) * 2 + lane): cars use it
var next := PackedInt32Array()       # lane -> the lane it runs into
var ins: Array = []                  # node -> lanes arriving, and leaving
var outs: Array = []
var loops: Array = []                # each an Array of lanes, in order
var demand := PackedFloat32Array()   # per edge, 0-1
var route := PackedFloat32Array()
var drive := PackedFloat32Array()
var slots: Array = []
var limit := PackedFloat32Array()    # per point of route: how fast its cars go there, m/s
var lamps := {}                      # loop -> its lights: [where they stop, its group's start in the cycle, its green, where they are past it]
var waits: Array = []                # where the buses wait, out of traffic.gd's stops
var stats := {}
var _cross: Array = []
var _open := PackedByteArray()       # per lane: a car could drive it (a one-way street: either way, until one is taken)
var _solo := PackedByteArray()       # per edge: only one way at a time
var _right := {}                     # junction -> [its four arriving lanes, the lane on the right of each]
var back := PackedFloat32Array()     # per lane: how much further back than its line the first car stops
var part := PackedByteArray()        # per lane: the half of the green it has, 1 or 2; 0: all of it
var _out: Array = []                 # one result per loop (filled on a worker thread)
var _seed := 1
var _plan = null                     # street_plan.gd: where the plazas and medians are
var share := 0.36                    # cars, as a share of one every 17 to 42 m of lane by the demand (flow.gd sets it)


func plan(g, dem: PackedFloat32Array, sd: int) -> void:
	G = g
	demand = dem
	var town = G.get_parent().get_parent() if G.get_parent() else null
	if town != null and "streets" in town and town.streets != null:
		_plan = town.streets.plan
		_plan.file_medians()
	_seed = sd
	var t0 := Time.get_ticks_msec()
	_lanes()
	_fill()
	for pass2 in 8:
		_join()
		if _cross.is_empty() and pass2 < 7:
			_cross = _in_the_way()
		if _cross.is_empty():
			break
		for l in _cross:
			_open[l] = 0                     # (not to be tried again)
			if alive[l]:
				_kill(l)
		_even()
		if pass2 < 5:
			_fill()
	_break_up()
	_follow()
	stats["plan_ms"] = Time.get_ticks_msec() - t0
	_out.resize(loops.size())


# (on a worker thread: reads the plan, writes only its own place in _out)
func drive_loop(i: int) -> void:
	_out[i] = _drive_loop(i)


# ------------------------------------------------------------------ no two bodies in one place
# The laps are laid out loop by loop; where two loops come near each other (a truck on a narrow street, a bus that swings
# out, a queue that stands in the way round a corner) two bodies could still meet. Every laps' second of the one cycle there is
# is looked at here, once. What would touch becomes a smaller vehicle, and only if that is not enough does it stay at home.
var body := {}                       # model -> [half its length, half its width, half its wheelbase, how far left it keeps] (flow.gd)
const AIR := 0.12                    # metres kept between any two
const SMALLER := {"car_truck": ["car_van", "car_van"], "car_bus": ["car_van", "car_van"], "car_van": ["car_sedan", "car_hatch"], "car_sedan": ["car_hatch", "car_hatch"]}

func settle() -> void:
	var t0 := Time.get_ticks_msec()
	var all := []                        # [the slot, its loop's path, metres round, half as long and as wide as the larger of its two models]
	for li in _out.size():
		var o = _out[li]
		if o == null or o.is_empty():
			continue
		for s: Dictionary in o["slots"]:
			all.append([s, o["path"], o["len"], maxf(body[s["a"]][0], body[s["b"]][0]), maxf(body[s["a"]][1], body[s["b"]][1]), li])
	var tight := _tight()
	# whoever comes near enough, each second: the bodies as long as the way they go in it
	var near := {}                       # Vector2i(slot, slot) -> [the seconds, with each one's second of its lap]
	for sec in int(CYCLE):
		var cells := {}
		for i in all.size():
			var it: Array = all[i]
			var s: Dictionary = it[0]
			var path: PackedFloat32Array = it[1]
			var lap: PackedFloat32Array = s["lap"]
			var hot: PackedByteArray = tight[it[5]]
			var ph := fposmod(sec - s["t0"], CYCLE)
			for w: int in s["n"]:
				var k := w * int(CYCLE) + ph
				var j := int(k) * 2
				var at := fposmod(lerpf(lap[j], lap[j + 2], k - int(k)), it[2]) / STEP
				if hot[int(at)] == 0:
					continue
				var b := int(at) * 2
				var p := Vector2(path[b], path[b + 1])
				var d := Vector2(path[b + 2], path[b + 3]) - p
				p += d * (at - int(at))
				var me := [i, k, p, d.normalized(), it[3] + 0.6 + (lap[j + 2] - lap[j]) * 0.5, it[4] + 0.45, at * STEP]
				var cx := floori(p.x / 16.0); var cy := floori(p.y / 16.0)
				for dx in 3:
					for dy in 3:
						var there = cells.get((cx + dx - 1) * 100003 + cy + dy - 1)
						if there != null:
							for o: Array in there:
								var v: Vector2 = o[2] - p
								var r: float = me[4] + o[4]
								if v.length_squared() >= r * r + 4.0:
									continue
								if all[o[0]][5] == it[5] and (o[3] as Vector2).dot(me[3]) > 0.8:
									# (in one line, a step apart: no need to look closer)
									var gap := absf(o[6] - me[6])
									gap = minf(gap, it[2] - gap)
									if gap < 30.0 and gap > it[3] + all[o[0]][3] + 1.2:
										continue
								if G._sat([p, me[3], me[4], me[5]], [o[2], o[3], o[4], o[5]]):
									var key := Vector2i(o[0], i)
									if not near.has(key):
										near[key] = []
									near[key].append([o[1], k])
				var c := cx * 100003 + cy
				if cells.has(c): cells[c].append(me)
				else: cells[c] = [me]
	# those that do touch
	var bad := []
	for key: Vector2i in near:
		if _touch(all[key.x], all[key.y], near[key]):
			bad.append(key)
	stats["touching"] = bad.size()
	stats["smaller"] = 0
	var left := []                       # the pairs that no smaller vehicle gets by
	for key: Vector2i in bad:
		var a: Array = all[key.x]; var b: Array = all[key.y]
		while _touch(a, b, near[key]):
			# (the longer of the two first)
			var one: Array = a if a[3] >= b[3] else b
			if not SMALLER.has(one[0]["a"]):
				one = b if one == a else a
			if not SMALLER.has(one[0]["a"]) or key.x == key.y and a[0]["a"] == "car_bike":
				left.append(key)
				break
			var to: Array = SMALLER[one[0]["a"]]
			one[0]["a"] = to[0]; one[0]["b"] = to[1]
			one[3] = maxf(body[to[0]][0], body[to[1]][0]); one[4] = maxf(body[to[0]][1], body[to[1]][1])
			stats["smaller"] += 1
	var out := {}
	while true:
		left = left.filter(func(key): return not out.has(key.x) and not out.has(key.y))
		if left.is_empty():
			break
		var worst := {}                  # slot -> how many it cannot get by
		for key in left:
			for i in ([key.x, key.y] if key.x != key.y else [key.x]):
				worst[i] = worst.get(i, 0.0) + 1.0 / all[i][0]["n"]
		var most := -1
		for i in worst:
			if most < 0 or worst[i] > worst[most] or (worst[i] == worst[most] and i > most):
				most = i
		out[most] = true
	var gone := 0
	for i in out:
		gone += all[i][0]["n"]
		all[i][0]["out"] = true
	for o in _out:
		if o != null and not o.is_empty():
			o["slots"] = o["slots"].filter(func(s): return not s.has("out"))
	stats["at_home"] = gone
	stats["settle_ms"] = Time.get_ticks_msec() - t0


# Per loop, per step of its path: is another way, or the same one on another stretch, so near that the widest two could touch?
# (or will the nose of a bus be there within the second)
const TIGHT := 3.0                   # metres
const SWING := 4.6                   # the same in a bend: a bus cuts across it
func _tight() -> Array:
	var cells := {}                      # SWING's cell -> [loop, step, loop, step...]
	var out := []
	for li in _out.size():
		var hot := PackedByteArray()
		var o = _out[li]
		if o != null and not o.is_empty() and not o["slots"].is_empty():
			var path: PackedFloat32Array = o["path"]
			hot.resize(path.size() / 2)
			for t in path.size() / 2 - 3:
				var c := floori(path[t * 2] / SWING) * 100003 + floori(path[t * 2 + 1] / SWING)
				if cells.has(c): cells[c].append_array([li, t])
				else: cells[c] = [li, t]
		out.append(hot)
	var marks := []                      # loop, step: the ones found
	for li in _out.size():
		if out[li].is_empty():
			continue
		var path: PackedFloat32Array = _out[li]["path"]
		var nt: int = out[li].size() - 3
		for t in nt:
			var x := path[t * 2]; var y := path[t * 2 + 1]
			var a := posmod(t - 4, nt) * 2; var b := (t + 4) % nt * 2
			var ux := x - path[a]; var uy := y - path[a + 1]; var wx := path[b] - x; var wy := path[b + 1] - y
			var r := SWING * SWING if absf(ux * wy - uy * wx) > 6.0 or ux * wx + uy * wy < 0.0 else TIGHT * TIGHT
			var c := floori(x / SWING) * 100003 + floori(y / SWING)
			var found := r > TIGHT * TIGHT     # (in a bend even two of one platoon come nearer than their way round tells)
			for n: int in [c, c - 1, c + 1, c - 100003, c + 100003, c - 100004, c + 100004, c - 100002, c + 100002]:
				var there = cells.get(n)
				if there == null:
					continue
				for k in range(0, there.size(), 2):
					var far := absi(there[k + 1] - t)
					if there[k] == li and mini(far, nt - far) < 7:
						continue
					var o: PackedFloat32Array = _out[there[k]]["path"]
					var dx := o[there[k + 1] * 2] - x; var dy := o[there[k + 1] * 2 + 1] - y
					if dx * dx + dy * dy < r:
						found = true
						if r > TIGHT * TIGHT:
							marks.append(there[k]); marks.append(there[k + 1])
						else:
							break
				if found and r <= TIGHT * TIGHT:
					break
			if found:
				marks.append(li); marks.append(t)
	var by := {}
	for i in range(0, marks.size(), 2):
		if not by.has(marks[i]):
			by[marks[i]] = {}
		by[marks[i]][marks[i + 1]] = true
	for li in by:
		var hot: PackedByteArray = out[li]
		var nt := hot.size() - 3
		for t in by[li]:
			for k in range(-6, 7):
				hot[posmod(t + k, nt)] = 1
		for k in 3:
			hot[nt + k] = hot[k]
		out[li] = hot
	return out


# do two slots' bodies meet at any of these moments, or within half a second of one?
func _touch(a: Array, b: Array, when: Array) -> bool:
	for w in when:
		for q in 5:
			var dt := (q - 2) * 0.25
			if G._sat(_box(a, w[0] + dt), _box(b, w[1] + dt)):
				return true
	return false


# where the body of a slot is at second k of its lap (flow.gd place_at)
func _box(it: Array, k: float) -> Array:
	var s: Dictionary = it[0]
	var lap: PackedFloat32Array = s["lap"]
	k = fposmod(k, s["n"] * CYCLE)
	var u := k - int(k)
	var j := int(k) * 2
	var u2 := u * u; var u3 := u2 * u
	var at := lap[j] * (2.0 * u3 - 3.0 * u2 + 1.0) + lap[j + 1] * (u3 - 2.0 * u2 + u) + lap[j + 2] * (3.0 * u2 - 2.0 * u3) + lap[j + 3] * (u3 - u2)
	var size: Array = body[s["a"]]
	var q1 := _spot(it, at + size[2]); var q0 := _spot(it, at - size[2])
	var d := (q1 - q0).normalized()
	return [(q0 + q1) * 0.5 - Vector2(d.y, -d.x) * size[3], d, it[3] + AIR * 0.5, it[4] + AIR * 0.5]


func _spot(it: Array, at: float) -> Vector2:
	var path: PackedFloat32Array = it[1]
	var f := fposmod(at, it[2]) / STEP
	var b := int(f) * 2
	return Vector2(path[b], path[b + 1]).lerp(Vector2(path[b + 2], path[b + 3]), f - int(f))


# the loops' paths and laps, one after the other, into route and drive
func gather() -> void:
	for i in _out.size():
		var o: Dictionary = _out[i]
		if o.is_empty():
			continue
		var rb := route.size() / 2
		route.append_array(o["path"])
		limit.append_array(o["limit"])
		for k in 3: limit.append(o["limit"][k])
		lamps[i] = o["lamps"]
		for s: Dictionary in o["slots"]:
			s["route"] = rb
			s["len"] = o["len"]
			s["loop"] = i
			s["drive"] = drive.size() / 2
			drive.append_array(s["lap"])
			s.erase("lap")
			slots.append(s)
		if o.has("waits") and o["slots"].any(func(q): return q["a"] == "car_bus"):
			waits.append_array(o["waits"])
		for k in o["stats"]:
			stats[k] = stats.get(k, 0) + o["stats"][k]
	_out = []


# ------------------------------------------------------------------ the lanes in use
func _head(l: int) -> int:           # the node a lane runs to
	return G.e_b[l >> 2] if l & 2 else G.e_a[l >> 2]


func _tail(l: int) -> int:
	return G.e_a[l >> 2] if l & 2 else G.e_b[l >> 2]


func _kill(l: int) -> void:
	alive[l] = 0
	ins[_head(l)].erase(l)
	outs[_tail(l)].erase(l)
	_moved[_head(l)] = true
	_moved[_tail(l)] = true


func _lanes() -> void:
	var ne: int = G.e_a.size()
	alive.resize(ne * 4)
	next.resize(ne * 4)
	next.fill(-1)
	_open.resize(ne * 4)
	_solo.resize(ne)
	for i in G.node_pos.size():
		ins.append([])
		outs.append([])
	var km := 0.0
	var stood := {}                      # 20 m cell -> the cars parked in it
	for q in G._parked:
		var c := Vector2i(floori(q[0].x / 20.0), floori(q[0].y / 20.0))
		if not stood.has(c):
			stood[c] = []
		stood[c].append(q)
	for e in ne:
		var way: int = G.e_one[e]
		if way < 0 and G._lane_off(e, 0, 0, 0.0) + G._lane_off(e, 1, 0, 0.0) < 2.1:
			# (a two-way street with no room for two to pass: one way after all)
			var d: Vector2 = G.node_pos[G.e_b[e]] - G.node_pos[G.e_a[e]]
			way = 1 if d.y > 0.0 or (d.y == 0.0 and d.x > 0.0) else 0
		_solo[e] = 1 if way >= 0 else 0
		for f in 2:
			for k in G.e_lanes[e]:
				var l: int = (e * 2 + f) * 2 + k
				if _blocked(l, stood):
					continue
				_open[l] = 1
				if way >= 0 and way != f:
					continue
				alive[l] = 1
				ins[_head(l)].append(l)
				outs[_tail(l)].append(l)
				km += G.e_len[e]
	stats["lane_km"] = km / 1000.0
	_even()


# does a car stand parked in this lane (or so near that one driving there would touch it)?
func _blocked(l: int, stood: Dictionary) -> bool:
	var e: int = l >> 2; var f: int = (l >> 1) & 1
	var L: float = G.e_len[e]
	var p0: Array = G._lane_pt(e, f, l & 1, 0.0, 0.0)
	var seen := {}
	for k in int(L / 10.0) + 2:
		var q: Vector2 = p0[0] + p0[1] * minf(k * 10.0, L)
		var c := Vector2i(floori(q.x / 20.0), floori(q.y / 20.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				var cc := c + Vector2i(dx, dy)
				if seen.has(cc):
					continue
				seen[cc] = true
				for car in stood.get(cc, []):
					if G._sat([p0[0] + p0[1] * L * 0.5, p0[1], L * 0.5 - 2.0, 0.92], car):
						return true
	return false


# as many lanes must leave a junction as arrive, and none may have to turn back on itself
func _even() -> void:
	while true:
		_prune()
		if not _balance():
			break
	var km := 0.0
	for l in alive.size():
		if alive[l]:
			km += G.e_len[l >> 2]
	stats["used_km"] = km / 1000.0


func _revive(l: int) -> void:
	alive[l] = 1
	ins[_head(l)].append(l)
	outs[_tail(l)].append(l)


# may cars start using this lane? (on a street with room for one way only, not against those that use it)
func _spare(l: int) -> bool:
	return _open[l] == 1 and alive[l] == 0 and (_solo[l >> 2] == 0 or (alive[l ^ 2] == 0 and alive[l ^ 3] == 0))


# Lanes left empty are put to use: any way round that closes, over empty lanes and back along ones in use (those are then
# given up), leaves every junction with as many lanes in as out. It is taken where it wins more metres than it gives up.
# So a one-way street runs whichever way its neighbours need it to.
func _fill() -> void:
	if _dead.is_empty():
		_dead_ends()
	var order := []
	for l in _open.size():
		if _spare(l) and _dead[l >> 2] == 0 and (_tried[l] == 0 or _moved.has(_head(l)) or _moved.has(_tail(l))):
			order.append(l)
			_tried[l] = 1
	_moved = {}
	order.sort_custom(func(a, b): return G.e_len[a >> 2] > G.e_len[b >> 2] or (G.e_len[a >> 2] == G.e_len[b >> 2] and a < b))
	for round2 in 2:
		var won := false
		for l in order:
			if _spare(l) and _close(l):
				won = true
		if not won:
			break
	var km := 0.0
	for l in alive.size():
		if alive[l]:
			km += G.e_len[l >> 2]
	stats["used_km"] = km / 1000.0


var _dead := PackedByteArray()       # per edge: it leads nowhere but back
var _tried := PackedByteArray()      # per lane: _fill has been there
var _moved := {}                     # junctions that lost a lane since
func _dead_ends() -> void:
	_dead.resize(_solo.size())
	_tried.resize(_open.size())
	var left := PackedInt32Array()
	var todo := []
	for v in G.node_edges.size():
		left.append(G.node_edges[v].size())
		if left[v] == 1:
			todo.append(v)
	while not todo.is_empty():
		var v: int = todo.pop_back()
		for e: int in G.node_edges[v]:
			if _dead[e] == 0:
				_dead[e] = 1
				var w: int = G.e_b[e] if G.e_a[e] == v else G.e_a[e]
				left[w] -= 1
				if left[w] == 1:
					todo.append(w)


# the cheapest way back from the end of lane l0 to its start, taken if it is worth it
const FILL_STEP := 25.0              # metres: how finely the ways back are told apart
const FILL_MOST := 60                # steps: no way back longer than this is looked for
func _close(l0: int) -> bool:
	var goal := _tail(l0)
	var from := {_head(l0): l0}          # junction -> the lane it was reached by
	var at := {_head(l0): 0}
	var ring := []
	ring.resize(FILL_MOST + 1)
	for i in ring.size():
		ring[i] = []
	ring[0].append(_head(l0))
	var done := {}
	var found := false
	for far in FILL_MOST + 1:
		var i := 0
		while i < ring[far].size() and not found:
			var v: int = ring[far][i]
			i += 1
			if done.has(v):
				continue
			done[v] = true
			if v == goal:
				found = true
				break
			var by: int = from[v]
			for e: int in G.node_edges[v]:
				if e == by >> 2 or _dead[e] == 1:
					continue
				var b_end: bool = G.e_b[e] == v
				var w: int = G.e_a[e] if b_end else G.e_b[e]
				if done.has(w):
					continue
				var best := -1
				var cost := 1 + int(G.e_len[e] * 0.2 / FILL_STEP)
				for k in 2:                  # an empty lane out of here ...
					var l: int = (e * 2 + (0 if b_end else 1)) * 2 + k
					if best < 0 and _spare(l):
						best = l
				if best < 0:                 # ... or one that comes in, given up
					cost = 1 + int(G.e_len[e] * 1.2 / FILL_STEP)
					for k in [1, 0]:
						var l: int = (e * 2 + (1 if b_end else 0)) * 2 + k
						if best < 0 and alive[l]:
							best = l
				if best < 0 or far + cost > FILL_MOST or at.get(w, 9999) <= far + cost:
					continue
				from[w] = best
				at[w] = far + cost
				ring[far + cost].append(w)
		if found:
			break
	if not found:
		return false
	var way := [l0]
	var v := goal
	var gain: float = G.e_len[l0 >> 2]
	while v != _head(l0):
		var l: int = from[v]
		way.append(l)
		gain += -G.e_len[l >> 2] if alive[l] else G.e_len[l >> 2]
		v = _head(l) if alive[l] else _tail(l)
	if gain < 20.0:
		return false
	for l in way:
		if alive[l]: _kill(l)
		else: _revive(l)
	for l in way:
		if not _flows(_head(l)) or not _flows(_tail(l)):
			for m in way:
				if alive[m]: _kill(m)
				else: _revive(m)
			return false
	return true


# can everything that comes to this junction go on without turning back on itself?
func _flows(v: int) -> bool:
	for l in ins[v]:
		var a := 0; var b := 0
		for m in ins[v]: a += int(m >> 2 == l >> 2)
		for m in outs[v]: b += int(m >> 2 != l >> 2)
		if a > b:
			return false
	return true


# a lane that could only turn back at its end (a dead end), or be come into by turning back, is
# left to the parked cars; so is one lane more than the others at a corner can take
func _prune() -> void:
	var todo := range(ins.size())
	while not todo.is_empty():
		var v: int = todo.pop_back()
		var again := true
		while again:
			again = false
			for side in 2:
				var here: Array = ins[v] if side == 0 else outs[v]
				var there: Array = outs[v] if side == 0 else ins[v]
				var per := {}
				for l in here:
					per[l >> 2] = per.get(l >> 2, 0) + 1
				for e in per:
					var other := 0
					for l in there:
						if l >> 2 != e:
							other += 1
					if per[e] > other:
						var worst := -1
						for l in here:
							if l >> 2 == e and l > worst:
								worst = l
						todo.append(_tail(worst) if side == 0 else _head(worst))
						_kill(worst)
						again = true
						break
				if again:
					break


# where more lanes arrive than leave, the shortest run of lanes that brings the extra one is
# taken out, from a junction with one to spare
func _balance() -> bool:
	var changed := false
	for v in ins.size():
		while ins[v].size() > outs[v].size():
			var from := {v: -1}
			var q := [v]
			var at := 0
			var found := -1
			while at < q.size() and found < 0:
				var u: int = q[at]
				at += 1
				var best: Array = ins[u].duplicate()
				best.sort_custom(func(a, b): return (a & 1) > (b & 1))
				for l in best:
					var w := _tail(l)
					if from.has(w):
						continue
					from[w] = l
					if outs[w].size() > ins[w].size():
						found = w
						break
					q.append(w)
			changed = true
			if found < 0:
				_kill(ins[v].back())
				continue
			while found != v:
				var l: int = from[found]
				found = _head(l)
				_kill(l)
	return changed


# ------------------------------------------------------------------ which lane runs into which
func _join() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = _seed
	var crossing := 0
	_cross = []
	_right = {}
	next.fill(-1)
	part.resize(next.size())
	part.fill(0)
	for v in ins.size():
		var a: Array = ins[v]
		var b: Array = outs[v].duplicate()
		var n := a.size()
		if n == 0:
			continue
		if n != b.size():
			stats["unbalanced"] = stats.get("unbalanced", 0) + 1
			continue
		var pa := []; var pb := []
		for l in a:
			var e: int = l >> 2; var f: int = (l >> 1) & 1
			pa.append(G._lane_pt(e, f, l & 1, G.e_len[e] - G._sb(e, f == 1), 0.0))
		for l in b:
			var e: int = l >> 2; var f: int = (l >> 1) & 1
			pb.append(G._lane_pt(e, f, l & 1, G._sb(e, f == 0), 0.0))
		var lit: bool = G.node_edges[v].size() >= 3
		var one := []                    # what each arriving lane pays for each leaving one
		for i in n:
			var row := PackedFloat32Array()
			for j in n:
				var turn := wrapf(atan2(pb[j][1].y, pb[j][1].x) - atan2(pa[i][1].y, pa[i][1].x), -PI, PI)
				var c := 0.0
				if a[i] >> 2 == b[j] >> 2:
					c = 1000.0
				elif absf(turn) > 0.5:
					c = (1.0 if turn < 0.0 else 3.0) + (20.0 if absf(turn) > 2.4 else 0.0)
				elif lit:
					c = absf(turn) * 0.5
				if (a[i] & 1) != (b[j] & 1):
					c += 0.4
				row.append(c)
			one.append(row)
		var to := range(n)
		var cost := _cost(v, a, pa, pb, one, to, lit)
		for attempt in 3 if n > 2 else 1:
			var t2 := to.duplicate()
			if attempt > 0:
				for i in range(n - 1, 0, -1):
					var j := rng.randi() % (i + 1)
					var x: int = t2[i]; t2[i] = t2[j]; t2[j] = x
			var c2 := _cost(v, a, pa, pb, one, t2, lit)
			var better := true
			while better and c2 > 0.0:
				better = false
				for i in n:
					for j in range(i + 1, n):
						var x: int = t2[i]; t2[i] = t2[j]; t2[j] = x
						var c3 := _cost(v, a, pa, pb, one, t2, lit)
						if c3 < c2 - 1e-4:
							c2 = c3
							better = true
						else:
							t2[j] = t2[i]; t2[i] = x
			if c2 < cost:
				cost = c2
				to = t2
		if lit and cost >= 30.0:
			crossing += 1
			# two ways green together that cross: the one that turns goes in the second half of
			# the green, the other in the first
			for i in n:
				for j in range(i + 1, n):
					if not _meet(v, a, pa, pb, to, i, j):
						continue
					var x: int = a[i]; var y: int = a[j]
					if one[i][to[i]] < one[j][to[j]]:
						x = a[j]; y = a[i]
					if part[x] == 1 or part[y] == 2:
						var z := x; x = y; y = z
					if part[x] == 1 or part[y] == 2:
						_cross.append(a[i])      # (three ways across each other: one is given up)
						continue
					part[x] = 2; part[y] = 1
		for i in n:
			next[a[i]] = b[to[i]]
		# (where all four could turn right instead: _break_up)
		if lit and n == 4 and cost < 30.0:
			var r := []
			for i in n:
				for j in n:
					var turn := wrapf(atan2(pb[j][1].y, pb[j][1].x) - atan2(pa[i][1].y, pa[i][1].x), -PI, PI)
					if turn < -0.9 and turn > -2.2 and one[i][j] < 900.0 and not r.has(b[j]):
						r.append(b[j])
						break
			if r.size() == n:
				_right[v] = [a.duplicate(), r]
	stats["crossing"] = crossing


# Junctions a few metres apart, and streets that part at a narrow angle, know nothing of each other's lights. Where a way
# round one comes within a body's width of a lane or a way round another, one of the two has to go: the lane of the shorter
# street. Only a car that would stand at its stop line in somebody's way round moves back to where it does not.
const BODY := 1.3                   # metres between the middles of two lanes, at the least
func _in_the_way() -> Array:
	var cells := {}                      # 12 m cell -> [[a, b, lane, how far it is to the lane's stop line (< 0: past it, in the junction)]]
	back.resize(next.size())
	back.fill(0.0)
	var out := {}
	var pushed := 0
	for pass3 in 2:                      # (the lanes first, then the ways round against them and each other)
		for l in next.size():
			if not alive[l] or next[l] < 0:
				continue
			var e: int = l >> 2; var f: int = (l >> 1) & 1
			var L: float = G.e_len[e]
			var s0: float = minf(_round(e, f == 0) + 2.3, L * 0.45)
			var s1: float = L - minf(_round(e, f == 1) + 1.2, L * 0.45)
			var p1: Array = G._lane_pt(e, f, l & 1, s1, 0.0)
			var pts := PackedVector2Array()
			if pass3 == 0:
				var n := maxi(1, int(ceil((s1 - s0) / 10.0)))
				for i in n + 1:
					pts.append((p1[0] as Vector2) - (p1[1] as Vector2) * (s1 - s0) * (1.0 - float(i) / n))
			else:
				var e2: int = next[l] >> 2; var f2: int = (next[l] >> 1) & 1
				var p2: Array = G._lane_pt(e2, f2, next[l] & 1, minf(_round(e2, f2 == 0) + 2.3, G.e_len[e2] * 0.45), 0.0)
				for i in 6:
					pts.append(_bend(p1, p2, i / 5.0))
			for i in pts.size() - 1:
				var a := pts[i]; var b := pts[i + 1]
				var mid := (a + b) * 0.5
				var to_go := (s1 - s0) * (1.0 - float(i + 1) / (pts.size() - 1)) if pass3 == 0 else -1.0 - i
				var c := Vector2i(floori(mid.x / 12.0), floori(mid.y / 12.0))
				for dx in [-1, 0, 1]:
					for dy in [-1, 0, 1]:
						for o: Array in cells.get(c + Vector2i(dx, dy), []):
							var m: int = o[2]
							if m == l or out.has(l) or out.has(m) or m >> 2 == e or next[l] == m or next[m] == l:
								continue
							if pass3 == 1 and _head(m) == _head(l) and o[3] < 0.0 and G.node_edges[_head(l)].size() >= 3:
								continue     # (the lights, or the halves of a green, keep these apart)
							if pass3 == 1 and next[l] >> 2 == m >> 2 and o[3] >= 0.0:
								continue     # (beside the lane it turns into)
							var q := Geometry2D.get_closest_points_between_segments(a, b, o[0], o[1])
							if q[0].distance_to(q[1]) >= BODY:
								continue
							if pass3 == 1 and o[3] >= 0.0:
								if _tail(m) == _head(l):
									continue     # (out of the same junction: they wait for each other's green)
								# a lane in the way round of l: can what waits in it wait further back?
								var far: float = o[3] + (q[1] as Vector2).distance_to(o[1]) + 2.4
								var len2: float = G.e_len[m >> 2]
								if _head(m) == _head(l) and far < 16.0 and len2 * 0.55 - far > 12.0:
									if far > back[m]:
										pushed += 1
										back[m] = far
									continue
							out[l if G.e_len[e] <= G.e_len[m >> 2] else m] = true
				if not cells.has(c):
					cells[c] = []
				cells[c].append([a, b, l, to_go])
	stats["in_the_way"] = stats.get("in_the_way", 0) + out.size()
	stats["set_back"] = pushed
	return out.keys()


func _cost(v: int, a: Array, pa: Array, pb: Array, one: Array, to: Array, lit: bool) -> float:
	var c := 0.0
	var n := to.size()
	for i in n:
		c += one[i][to[i]]
	if lit:
		for i in n:
			for j in range(i + 1, n):
				if _meet(v, a, pa, pb, to, i, j):
					c += 30.0
	return c


# do the ways of arriving lanes i and j cross, green together?
func _meet(v: int, a: Array, pa: Array, pb: Array, to: Array, i: int, j: int) -> bool:
	return G._group(v, a[i] >> 2) == G._group(v, a[j] >> 2) and Geometry2D.segment_intersects_segment(pa[i][0], pb[to[i]][0], pa[j][0], pb[to[j]][0]) != null


# A long loop is only as good as its worst junction: every platoon on it has to get round whole. So one
# longer than LONG is cut in pieces, at crossroads where all four ways turn right instead of going on.
func _break_up() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = _seed
	var spots := _right.keys()
	for i in range(spots.size() - 1, 0, -1):
		var j := rng.randi() % (i + 1)
		var x = spots[i]; spots[i] = spots[j]; spots[j] = x
	var turned := 0
	for v in spots:
		var a: Array = _right[v][0]; var r: Array = _right[v][1]
		var was := _longest(a)
		if was < LONG:
			continue
		var old := a.map(func(l): return next[l])
		for i in 4:
			next[a[i]] = r[i]
		if _longest(a) < was * 0.96:
			turned += 1
		else:
			for i in 4:
				next[a[i]] = old[i]
	stats["turned"] = turned
	var done := {}
	stats["split"] = 0
	for l in next.size():
		if alive[l] and next[l] >= 0 and not done.has(l):
			for m in _ring_of(l):
				done[m] = true
			_split(l)


func _ring_of(l0: int) -> PackedInt32Array:
	var out := PackedInt32Array([l0])
	var l := next[l0]
	while l >= 0 and l != l0 and out.size() < next.size():
		out.append(l)
		l = next[l]
	return out


# What is still too long is cut where it comes through one junction twice: the two ways through swap where they lead to,
# if neither then crosses a way that is green with it, and it is two loops. As near the middle as can be, then again.
func _split(l0: int) -> void:
	var todo := [l0]
	while not todo.is_empty():
		var lp := _ring_of(todo.pop_back())
		var upto := PackedFloat32Array([0.0])
		for l in lp:
			upto.append(upto[-1] + G.e_len[l >> 2])
		var all := upto[lp.size()]
		if all < LONG:
			continue
		var here := {}                   # junction -> where in the loop it is come to
		for i in lp.size():
			var v := _head(lp[i])
			if not here.has(v):
				here[v] = []
			here[v].append(i)
		var tries := []
		for v in here:
			var h: Array = here[v]
			for x in h.size():
				for y in range(x + 1, h.size()):
					var half: float = upto[h[y] + 1] - upto[h[x] + 1]
					if minf(half, all - half) > maxf(300.0, all * 0.04):
						tries.append([absf(half - all * 0.5), lp[h[x]], lp[h[y]], v])
		tries.sort_custom(func(p, q): return p[0] < q[0] or (p[0] == q[0] and p[1] < q[1]))
		for t in tries:
			if _swap(t[3], t[1], t[2]):
				stats["split"] += 1
				todo.append(t[1]); todo.append(t[2])
				break


# arriving lanes a and b of junction v take each other's way out, if both can
func _swap(v: int, a: int, b: int) -> bool:
	if part[a] > 0 or part[b] > 0:
		return false
	var li: Array = ins[v]
	var pa := []; var pb := []
	var to := range(li.size())
	for l in li:
		var e: int = l >> 2; var f: int = (l >> 1) & 1
		pa.append(G._lane_pt(e, f, l & 1, G.e_len[e] - G._sb(e, f == 1), 0.0))
		var n: int = next[l]
		if l == a: n = next[b]
		elif l == b: n = next[a]
		e = n >> 2; f = (n >> 1) & 1
		pb.append(G._lane_pt(e, f, n & 1, G._sb(e, f == 0), 0.0))
	var lit: bool = G.node_edges[v].size() >= 3
	for l in [a, b]:
		var i := li.find(l)
		var n: int = next[b] if l == a else next[a]
		if n >> 2 == l >> 2 or absf((pa[i][1] as Vector2).angle_to(pb[i][1])) > 2.2:
			return false
		for j in li.size():
			# (where there is no light, no two ways may cross at all)
			if j != i and (_meet(v, li, pa, pb, to, i, j) if lit else Geometry2D.segment_intersects_segment(pa[i][0], pb[i][0], pa[j][0], pb[j][0]) != null):
				return false
	var x := next[a]; next[a] = next[b]; next[b] = x
	return true


# metres round the longest of the loops these lanes are on
func _longest(a: Array) -> float:
	var best := 0.0
	for l0 in a:
		var m := 0.0
		var l: int = l0
		while true:
			m += G.e_len[l >> 2]
			l = next[l]
			if l < 0 or l == l0:
				break
		best = maxf(best, m)
	return best


func _follow() -> void:
	var seen := PackedByteArray()
	seen.resize(alive.size())
	var dropped := 0
	for l0 in alive.size():
		if not alive[l0] or seen[l0] or next[l0] < 0:
			continue
		var lp := []
		var l := l0
		var ok := true
		while l >= 0 and not seen[l]:
			seen[l] = 1
			lp.append(l)
			ok = ok and next[l] >= 0 and next[l] >> 2 != l >> 2
			l = next[l]
		if ok and l == l0:
			loops.append(lp)
		else:
			dropped += 1
	stats["loops"] = loops.size()
	stats["dropped"] = dropped


# ------------------------------------------------------------------ one loop
func _drive_loop(li: int) -> Dictionary:
	var lp: Array = loops[li]
	var rng := RandomNumberGenerator.new()
	rng.seed = _seed * 7919 + li
	# the path: along each lane, and round each junction on a curve from one to the next
	var pts := PackedVector2Array()
	var lim := PackedFloat32Array()      # the speed there
	var g_at := []                       # [index of the stop line's point, when it turns green, index past the box, for how long]
	var want := 0.0
	var room := INF
	var halts := PackedFloat32Array()    # where a bus stops: metres along the path, its middle
	var h_by := []                       # (its place in G.stops)
	var h_at := PackedInt32Array()       # (and the point it is that far past)
	for k in lp.size():
		var l: int = lp[k]
		var nx: int = lp[(k + 1) % lp.size()]
		var e: int = l >> 2; var f: int = (l >> 1) & 1
		var L: float = G.e_len[e]
		var v: float = G.e_v[e]
		var s0: float = minf(_round(e, f == 0) + 2.3, L * 0.45)
		var s1: float = L - minf(_round(e, f == 1) + 1.2, L * 0.45)
		var p0: Array = G._lane_pt(e, f, l & 1, s0, 0.0)
		var p1: Array = G._lane_pt(e, f, l & 1, s1, 0.0)
		var wait := back[l] if back[l] < s1 - s0 - 6.0 else 0.0
		pts.append(p0[0]); lim.append(v)
		var stop = G.stops.get(l >> 1) if l & 1 == G.e_lanes[e] - 1 else null      # (the lane along the kerb)
		if stop != null and stop[0] > s0 + 1.0 and stop[0] < s1 - 14.0:
			pts.append((p0[0] as Vector2) + (p0[1] as Vector2) * (stop[0] - s0)); lim.append(v)
			h_by.append(stop)
			h_at.append(pts.size() - 1)
		if wait > 0.0:
			pts.append((p1[0] as Vector2) - (p1[1] as Vector2) * wait); lim.append(v)
		pts.append(p1[0]); lim.append(v)
		var nd := _head(l)
		if G.node_edges[nd].size() >= 3:
			var half := part[l]
			g_at.append([pts.size() - (2 if wait > 0.0 else 1), G._group(nd, e) * 30.0 + (13.0 if half == 2 else 0.0), 0, [GREEN, 11.0, 12.0][half]])
		var e2: int = nx >> 2; var f2: int = (nx >> 1) & 1
		var p2: Array = G._lane_pt(e2, f2, nx & 1, minf(_round(e2, f2 == 0) + 2.3, G.e_len[e2] * 0.45), 0.0)
		var bend := absf(p1[1].angle_to(p2[1]))
		var span: float = p1[0].distance_to(p2[0])
		var vb := minf(v, G.e_v[e2])
		if bend > 0.12:
			vb = clampf(sqrt(2.6 * span / bend), 3.2, vb)
		for u in range(1, 10):
			pts.append(_bend(p1, p2, u / 10.0)); lim.append(vb)
		if not g_at.is_empty() and g_at[-1][2] == 0:
			g_at[-1][2] = pts.size()
		want += L / lerpf(42.0, 17.0, clampf(demand[e], 0.1, 1.0)) * share
		if e * 2 + 1 < G.e_clear.size() and G.e_clear[e * 2] > 0.0 and G.e_clear[e * 2 + 1] > 0.0:
			room = minf(room, (G.e_clear[e * 2] + G.e_clear[e * 2 + 1]) * (1.0 if G.e_one[e] >= 0 else 0.5 / G.e_lanes[e]))
			if G.e_med[l >> 1] > -INF:      # (beside a median: its own side only)
				room = minf(room, (G.e_clear[l >> 1] - G.e_med[l >> 1]) / G.e_lanes[e] - 0.2)
	# laid out again every STEP metres; the lap is a whole number of steps, so the path closes
	var cum := PackedFloat32Array([0.0])
	for k in pts.size():
		cum.append(cum[k] + pts[k].distance_to(pts[(k + 1) % pts.size()]))
	var L1 := cum[pts.size()]
	var nt := maxi(4, int(round(L1 / STEP)))
	var fit := nt * STEP / L1            # (the path's own metres are this much off true: under 1%)
	var path := PackedFloat32Array()
	path.resize((nt + 3) * 2)
	var vl := PackedFloat32Array()
	vl.resize(nt)
	var seg := 0
	for t in nt:
		var s := t * STEP / fit
		while seg < pts.size() - 1 and s > cum[seg + 1]:
			seg += 1
		var q := pts[seg].lerp(pts[(seg + 1) % pts.size()], clampf((s - cum[seg]) / maxf(cum[seg + 1] - cum[seg], 0.001), 0.0, 1.0))
		path[t * 2] = q.x; path[t * 2 + 1] = q.y
		vl[t] = minf(lim[seg], lim[(seg + 1) % pts.size()])
	if _plan != null: _keep_off(path, nt)
	for t in 3:                          # (the start again past the end: the shader reads on)
		path[(nt + t) * 2] = path[t * 2]; path[(nt + t) * 2 + 1] = path[t * 2 + 1]
	# slow in time for each bend
	for round2 in 2:
		for t in range(nt - 1, -1, -1):
			vl[t] = minf(vl[t], sqrt(vl[(t + 1) % nt] * vl[(t + 1) % nt] + 2.0 * 1.8 * STEP))
	var L := nt * STEP
	if L < 80.0:
		return {}                        # (round a traffic island: no car drives that)
	for i in h_at:
		halts.append(cum[i] * fit)
	var line := PackedFloat32Array(); var grp := PackedFloat32Array(); var green := PackedFloat32Array(); var past := PackedFloat32Array()
	for g in g_at:
		var at := (cum[g[0]] + 1.0) * fit
		if not past.is_empty() and at - past[-1] < SHORT:
			past[-1] = cum[g[2]] * fit       # (two halves of one wide junction: no room to stop between)
			continue
		line.append(at)
		grp.append(g[1])
		green.append(g[3])
		past.append(cum[g[2]] * fit)
	var out := {"path": path, "len": L, "slots": [], "stats": {"path_km": L / 1000.0}}
	var pace := rng.randf_range(0.9, 1.06)
	for t in nt:
		vl[t] *= pace
	out["limit"] = vl                    # (for a car that falls behind its lap: flow_live.gd)
	out["lamps"] = [line, grp, green, past]
	if line.is_empty():
		_ring(out, vl, want, rng)
		return out
	# as many to a platoon as the street's share asks for, or the most below that which hold together
	var ask := clampi(int(round(want / maxf(1.0, L / 3.4 / CYCLE))), 1, 7)
	for g in green:
		ask = mini(ask, 1 + int((g - 2.0) / HEADWAY))
	var got := {}
	for n in range(ask, 0, -1):
		if not got.is_empty() and got["xs"].size() * got["n"] >= n * L / 3.4 / CYCLE:
			break
		var kinds := []
		for j in n:
			kinds.append(_kinds(rng, room))
		if n > 1 and room > 2.55 and not halts.is_empty():
			kinds[-1] = ["car_bus", "car_bus", 12.0]      # (a bus where there are stops: it can wait at them, and hold nobody up)
		elif n > 1 and rng.randf() < 0.5:
			kinds[-1] = ["car_bike", "car_bike", 1.9]     # (a cyclist brings up the rear, and holds nobody up)
		var g := _platoon(line, grp, green, past, vl, L, kinds, halts)
		if got.is_empty() or g["xs"].size() * g["n"] > got["xs"].size() * got["n"]:
			got = g
	# far from enough: again with short cars only, which get through a green sooner
	if got["xs"].size() * got["n"] < want * 0.85:
		for n in range(ask, got["xs"].size(), -1):
			var kinds := []
			for j in n:
				kinds.append(_kinds(rng, 0.0))
				if kinds[j][2] > 5.0:
					kinds[j] = ["car_sedan", "car_hatch", 5.0]
			var g := _platoon(line, grp, green, past, vl, L, kinds, halts)
			if g["xs"].size() * g["n"] > got["xs"].size() * got["n"]:
				got = g
	if got["xs"].is_empty():
		return out
	# a bus that never gets time to wait anywhere is a van instead; where the others wait there is to be a stop
	if got["kinds"][got["xs"].size() - 1][2] > 10.0:
		out["waits"] = _waits(got["xs"][-1], halts, h_by, L)
		if out["waits"].is_empty():
			got["kinds"][got["xs"].size() - 1] = ["car_van", "car_van", 5.4]
	var xs: Array = got["xs"]; var n_c: int = got["n"]; var h: int = got["home"]; var kinds: Array = got["kinds"]
	out["stats"]["wanted"] = want
	out["stats"]["cars"] = xs.size() * n_c
	for j in xs.size():
		out["slots"].append({"n": n_c, "t0": grp[h], "a": kinds[j][0], "b": kinds[j][1], "hl": kinds[j][2] * 0.5,
			"lap": _lap(xs[j], n_c * int(CYCLE), L), "rank": float(j) / xs.size(), "of": xs.size()})
	return out


# the stops of these at which a bus with this lap stands for four seconds or more
func _waits(x: PackedFloat32Array, halts: PackedFloat32Array, by: Array, L: float) -> Array:
	var out := []
	for i in halts.size():
		var secs := 0
		for k in x.size() - 1:
			if x[k + 1] - x[k] < 0.05 and absf(fposmod(x[k] - halts[i] + L * 0.5, L) - L * 0.5) < 1.0:
				secs += 1
		if secs >= 4:
			out.append(by[i])
	return out


# one lap of a platoon of these cars: {xs: each one's metres every second, n: the cycles it takes,
# home: the light it starts from, kinds}. Some at the tail may be left out.
func _platoon(line: PackedFloat32Array, grp: PackedFloat32Array, green: PackedFloat32Array, past: PackedFloat32Array, vl: PackedFloat32Array, L: float, kinds: Array, halts: PackedFloat32Array) -> Dictionary:
	# the first car stops for a green too far gone to let the whole platoon through: the rest would
	# fall a cycle behind it, onto the next platoon
	var rest := HEADWAY * (kinds.size() - 1)
	# the home light: one where the first car away, left alone, is stopped by the red a lap later too
	var h := _home(line, grp, green, past, vl, L, rest, kinds.size() * 6.6)
	# and with room to queue there without standing in the junction behind
	var m := mini(kinds.size(), maxi(1, int((line[h] - (past[h - 1] if h > 0 else past[-1] - L)) / 6.6)))
	var x0 := PackedFloat32Array([line[h] - kinds[0][2] * 0.5])
	for j in range(1, m):
		x0.append(x0[j - 1] - (kinds[j - 1][2] + kinds[j][2]) * 0.5 - CLEAR)
	var xs := []
	var n := 0
	# The first car has the last one of the platoon before it ahead, a cycle on in this same lap:
	# driven alone first, then behind that, till all of them fit
	for attempt in 4:
		var ys := []
		for j in m:
			var lead := PackedFloat32Array(); var lead_h := 0.0
			if j > 0:
				lead = ys[j - 1]; lead_h = kinds[j - 1][2] * 0.5
			elif attempt > 0:
				lead = _cycle_on(xs[-1], L); lead_h = kinds[xs.size() - 1][2] * 0.5
			var r := _run(line, grp, green, past, vl, L, h, x0[j], kinds[j][2] * 0.5, lead, lead_h, n * int(CYCLE), rest if j == 0 else 0.0, null, 7.5 if kinds[j][2] < 2.0 else 99.0, halts if kinds[j][2] > 10.0 else PackedFloat32Array())
			if r[1] == INF:
				break
			if j == 0 and attempt == 0:
				n = int(ceil(r[1] / CYCLE))
			if r[1] > n * CYCLE:
				break                    # this one would miss the light: the platoon ends before it
			var x: PackedFloat32Array = r[0]
			while x.size() <= n * int(CYCLE):
				x.append(x[-1])
			ys.append(x)
		if ys.is_empty():
			break
		xs = ys
		m = xs.size()
		if _apart(xs[-1], kinds[m - 1][2] * 0.5, xs[0], kinds[0][2] * 0.5, L):
			break
	while xs.size() > 1 and not _apart(xs[-1], kinds[xs.size() - 1][2] * 0.5, xs[0], kinds[0][2] * 0.5, L):
		xs.pop_back()
	return {"xs": xs, "n": n, "home": h, "kinds": kinds}


# how far from the end of a street (at_b: the b end) the way round begins: at a junction its stop line; at a
# sharp corner of one street far enough back that a long car keeps off the other side of the road
func _round(e: int, at_b: bool) -> float:
	var v: int = G.e_b[e] if at_b else G.e_a[e]
	var es: Array = G.node_edges[v]
	if es.size() == 2 and cos(G._heading_out(v, es[0]) - G._heading_out(v, es[1])) > -0.85:
		return maxf(G._sb(e, at_b), 9.0)
	return G._sb(e, at_b)


# round a junction from p to q (each a point and the way it runs there), u 0..1: an even bend, the
# handles those of a circle's arc of that turn, so the two ways round one corner keep apart
static func _bend(p: Array, q: Array, u: float) -> Vector2:
	var a := absf(p[1].angle_to(q[1]))
	var k: float = p[0].distance_to(q[0]) * (2.0 / 3.0 * tan(a * 0.25) / sin(a * 0.5) if a > 0.01 else 1.0 / 3.0)
	return (p[0] as Vector2).bezier_interpolate(p[0] + p[1] * k, q[0] - q[1] * k, q[0], u)


# a loop past no light at all (round one bend after another): an even drive, a whole number of cycles long
func _ring(out: Dictionary, vl: PackedFloat32Array, want: float, rng: RandomNumberGenerator) -> void:
	var tt := PackedFloat32Array([0.0])
	for t in vl.size():
		tt.append(tt[t] + STEP / vl[t])
	var n_c := maxi(1, int(ceil(tt[-1] / CYCLE)))
	var m := maxi(1, int(round(want / n_c)))
	if want < 0.5:
		return
	var x := PackedFloat32Array()
	var k := 0
	for s in n_c * int(CYCLE) + 1:
		var t := s * tt[-1] / (n_c * CYCLE)
		while k < vl.size() - 1 and t > tt[k + 1]:
			k += 1
		x.append((k + clampf((t - tt[k]) / (tt[k + 1] - tt[k]), 0.0, 1.0)) * STEP)
	for j in m:
		var kd := _kinds(rng, 0.0)
		out["slots"].append({"n": n_c, "t0": j * CYCLE / m, "a": kd[0], "b": kd[1], "hl": kd[2] * 0.5,
			"lap": _lap(x, n_c * int(CYCLE), vl.size() * STEP), "rank": float(j) / m, "of": m})
	out["stats"]["cars"] = m * n_c
	out["stats"]["wanted"] = want


# what drives in one place of a platoon: two models that take the same room (each car is one or
# the other), and that room's length
func _kinds(rng: RandomNumberGenerator, room: float) -> Array:
	var r := rng.randf()
	if room > 2.7 and r < 0.14:
		return ["car_truck", "car_mixer", 7.6]
	if r < 0.26:
		return ["car_van", "car_suv", 5.4]
	var w := [["car_sedan", 0.3], ["car_hatch", 0.2], ["car_suv", 0.24], ["car_taxi", 0.2]]
	var got := []
	for k in 2:
		var x := rng.randf() * 0.94
		for it in w:
			x -= it[1]
			if x <= 0.0 or it == w[-1]:
				got.append(it[0])
				break
	return [got[0], got[1], 5.0]


# the first light where a car alone waits at the red on two laps running: from there its lap
# repeats by itself (and where a platoon `space` metres long has room to queue, if there is such a one)
func _home(line: PackedFloat32Array, grp: PackedFloat32Array, green: PackedFloat32Array, past: PackedFloat32Array, vl: PackedFloat32Array, L: float, rest: float, space: float) -> int:
	var log := []                        # [light passed, time it moved off after stopping at the line]
	_run(line, grp, green, past, vl, L, 0, line[0] - 2.5, 2.5, PackedFloat32Array(), 0.0, 0, rest, log)
	var first := {}
	var best := 0; var wait := 0.0
	for it in log:
		if first.has(it[0]):
			var h: int = it[0]
			var score: float = it[2] + (50.0 if green[h] >= GREEN else 0.0) + (100.0 if line[h] - (past[h - 1] if h > 0 else past[-1] - L) >= space else 0.0)
			if score > wait and fmod(it[1] - first[it[0]] + 0.5, CYCLE) < 1.0:
				best = h; wait = score
		first[it[0]] = it[1]
	return best


# drive one car round: from standing with its middle at x0 when light h turns green, a second at a
# time, behind the car whose lap is `lead`, back to its place in line at h (there it waits
# whatever the light shows). Returns [metres each second, the seconds it took]. With `log` it drives
# two laps, minding every light, and notes where the red stopped it.
func _run(line: PackedFloat32Array, grp: PackedFloat32Array, green: PackedFloat32Array, past: PackedFloat32Array, vl: PackedFloat32Array, L: float, h: int, x0: float, hl: float, lead: PackedFloat32Array, lead_h: float, limit: int, rest: float, log, top := 99.0, halts := PackedFloat32Array()) -> Array:
	var xs := PackedFloat32Array([x0])
	var x := x0
	var v := 0.0
	var ng := line.size()
	var g := h                           # the light ahead, and the metres of the laps already done
	var off := 0.0
	var t := grp[h]
	var t_h := t
	var nt := vl.size()
	var goal := x0 + L
	var behind := not lead.is_empty()
	var most := limit + 60 if limit > 0 else 40000
	var laps_left := 4                   # (with log: the first may be spent falling into step)
	var stop_t := -1.0
	var k := 0
	var waits := -1
	var h_i := 0                         # a bus: the stop ahead, and until when it stands there
	var h_off := 0.0
	var h_till := -1
	var h_last := -INF                   # (where it last stood: no two stops nearer than STOPS_M)
	while h_i < halts.size() and halts[h_i] < x0 + 1.0:
		h_i += 1
	var first := true
	while k < most:
		var w := minf(minf(v + ACC, vl[int(x / STEP) % nt if x >= 0.0 else posmod(int(floor(x / STEP)), nt)]), top)
		var d := off + line[g] - x - hl
		var at_home := g == h and not first and log == null
		var p := fposmod(t - grp[g], CYCLE)
		var shut := green[g]
		if p < 1.0 or waits != g:
			waits = -1
		var hold := at_home or waits == g    # (once it means to stop at a line it does)
		if not hold:
			if p >= shut:
				hold = p >= shut + 3.0 or d > v * v / 6.0 + 0.5
				if p >= shut + 3.0 and d < v * v / 12.0 - 0.5:
					hold = false         # (over the line already)
			elif p > shut - 3.0 and v < 3.0:
				hold = true              # too late to pull away: it would be left standing in the box
			elif rest > 0.0 and d > v * v / 5.6 - 0.2 and d < v * v / 5.6 + v + 3.0:
				# the first of a platoon: will the last of it still get through behind this one? and
				# where the next light stands too near for all of them to wait there, through that too?
				var q := p + d / maxf(v, 4.0)
				hold = q >= shut - rest
				var g2 := (g + 1) % ng
				var near := line[g2] - past[g] if g2 > g else line[g2] + L - past[g]
				if not hold and near < rest * 2.9 + 7.5 and grp[g2] == grp[g]:
					hold = q + (line[g2] - line[g] if g2 > g else line[g2] + L - line[g]) / 7.0 >= shut - rest
			if behind and not hold:
				# no room to come out the other side: it waits this side
				var tail := lead[mini(k, lead.size() - 1)] - lead_h
				if tail < off + past[g] + 2.0 * hl and mini(k + 1, lead.size() - 1) > k and lead[k + 1] - lead[k] < 3.0:
					hold = true
			elif hold and d > 0.0:
				waits = g
		if hold:
			if d <= 0.0:
				w = 0.0
			elif d < 1.0:
				w = minf(w, d)
			else:
				w = minf(w, sqrt(BRAKE * BRAKE + 2.0 * BRAKE * d) - BRAKE)
		if behind and not halts.is_empty():
			if h_i == halts.size():
				h_i = 0
				h_off += L
			var dh := h_off + halts[h_i] - x
			if h_till < 0 and dh < v * v / (2.0 * BRAKE) + v + 2.0:
				# the car ahead will stand at the next light till when? the bus stands here for as much
				# of that as it can and still be in line behind it: never late for the light
				var k2 := k
				while k2 < k + 100 and k2 < lead.size() - 1 and lead[k2] + lead_h <= off + line[g] + 0.1:
					k2 += 1
				var spare := k2 - k - 4 - int(maxf(0.0, off + line[g] - h_off - halts[h_i]) / 5.0 + dh / 5.0)
				h_till = k + mini(spare, 20) if spare >= 7 and h_off + halts[h_i] - h_last > STOPS_M and dh > -0.5 and off + line[g] > h_off + halts[h_i] + 14.0 else 0
			if h_till > k:
				w = minf(w, 0.0 if dh < 0.02 else (dh if dh < 1.0 else sqrt(BRAKE * BRAKE + 2.0 * BRAKE * dh) - BRAKE))
			elif dh < 0.5:
				if h_till > 0:
					h_last = h_off + halts[h_i]
				h_i += 1                 # (stood its time, or going by)
				h_till = -1
		if behind:
			var now := lead[mini(k, lead.size() - 1)]
			var then := lead[mini(k + 1, lead.size() - 1)]
			var gap := now - lead_h - x - hl - CLEAR
			var vb := then - now
			if gap + vb < 1.0:
				w = minf(w, maxf(0.0, gap + vb))
			else:
				w = minf(w, minf(gap + vb, sqrt(BRAKE * BRAKE + 2.0 * BRAKE * maxf(gap, 0.0) + vb * vb) - BRAKE + vb * 0.35))
			w = maxf(w, 0.0)
		if log != null:
			if w < 0.05 and hold and stop_t < 0.0:
				stop_t = t
			elif w >= 0.05 and stop_t >= 0.0:
				if d < 0.3:
					log.append([g, t, t - stop_t])
				stop_t = -1.0
		v = w
		x += v
		t += 1.0
		k += 1
		xs.append(x)
		if x + hl > off + line[g] + 0.01:
			first = false
			g += 1
			if g == ng:
				g = 0
				off += L
			if log != null and g == h:
				laps_left -= 1
				if laps_left == 0:
					break
		if log == null and goal - x < 0.02:
			break
	return [xs, t - t_h if goal - x < 0.02 else INF]


# Where a car on this path would have a corner over a plaza or a median, the path gives way, a hand's breadth at a time and evenly over
# 8 m each way: a turn that cuts a corner, a lane that shifts over beside a median's end.
func _keep_off(path: PackedFloat32Array, nt: int) -> void:
	for round4 in 6:
		var push := {}
		for t in nt:
			var a := posmod(t - 1, nt) * 2; var b := (t + 1) % nt * 2
			var from := Vector2(path[a], path[a + 1]); var to := Vector2(path[b], path[b + 1])
			var d := (to - from).normalized()
			var c := (from + to) * 0.5
			var r := Vector2(d.y, -d.x)
			var hit := [false, false]
			for s in 2:
				for along: float in [-2.5, -1.25, 0.0, 1.25, 2.5]:
					if _plan.island(c + d * along + r * (0.98 if s == 1 else -0.98)):
						hit[s] = true
						break
			if hit[0] != hit[1]: push[t] = r * (0.2 if hit[0] else -0.2)
		if push.is_empty(): return
		var move := {}
		for t: int in push:
			for k in range(-4, 5):
				var m: Vector2 = push[t] * (0.5 + 0.5 * cos(k * PI / 5.0))
				var i := posmod(t + k, nt)
				if not move.has(i) or move[i].length_squared() < m.length_squared(): move[i] = m
		for i: int in move:
			path[i * 2] += move[i].x; path[i * 2 + 1] += move[i].y


# a lap as the car a cycle behind sees it
func _cycle_on(a: PackedFloat32Array, L: float) -> PackedFloat32Array:
	var n := a.size() - 1
	var o := a.slice(mini(int(CYCLE), n))
	for k in range(1, mini(int(CYCLE), n) + 1):
		o.append(a[k] + L)
	return o


# does the car whose lap is a, a cycle ahead, keep clear of b all the way round?
func _apart(a: PackedFloat32Array, ha: float, b: PackedFloat32Array, hb: float, L: float) -> bool:
	var n := a.size() - 1
	for k in n:
		var q := k + int(CYCLE)
		var xa := a[q] if q <= n else a[q - n] + L
		if xa - ha - b[k] - hb < CLEAR * 0.6:
			return false
	return true


# the lap as the shader reads it: metres and speed each second (the speed smoothed so that the
# car's way between two seconds never runs back or past), and two seconds more past the end
func _lap(x: PackedFloat32Array, n: int, L: float) -> PackedFloat32Array:
	var o := PackedFloat32Array()
	o.resize((n + 2) * 2)
	var d0 := x[n] - x[n - 1]
	for k in n:
		var d1 := x[k + 1] - x[k]
		o[k * 2] = x[k]
		o[k * 2 + 1] = 2.0 * d0 * d1 / (d0 + d1) if d0 > 0.0 and d1 > 0.0 else 0.0
		d0 = d1
	for k in 2:
		o[(n + k) * 2] = o[k * 2] + L; o[(n + k) * 2 + 1] = o[k * 2 + 1]
	return o
