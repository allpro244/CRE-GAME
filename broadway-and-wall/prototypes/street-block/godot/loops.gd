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
const LONG := 5000.0                 # metres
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
var stats := {}
var _cross: Array = []
var _right := {}                     # junction -> [its four arriving lanes, the lane on the right of each]
var part := PackedByteArray()        # per lane: the half of the green it has, 1 or 2; 0: all of it
var _out: Array = []                 # one result per loop (filled on a worker thread)
var _seed := 1
var share := 0.36                    # cars, as a share of one every 17 to 42 m of lane by the demand (flow.gd sets it)


func plan(g, dem: PackedFloat32Array, sd: int) -> void:
	G = g
	demand = dem
	_seed = sd
	var t0 := Time.get_ticks_msec()
	_lanes()
	for pass2 in 6:
		_join()
		if _cross.is_empty():
			break
		for l in _cross:
			if alive[l]:
				_kill(l)
		_even()
	_break_up()
	_follow()
	stats["plan_ms"] = Time.get_ticks_msec() - t0
	_out.resize(loops.size())


# (on a worker thread: reads the plan, writes only its own place in _out)
func drive_loop(i: int) -> void:
	_out[i] = _drive_loop(i)


# the loops' paths and laps, one after the other, into route and drive
func gather() -> void:
	for i in _out.size():
		var o: Dictionary = _out[i]
		if o.is_empty():
			continue
		var rb := route.size() / 2
		route.append_array(o["path"])
		for s: Dictionary in o["slots"]:
			s["route"] = rb
			s["len"] = o["len"]
			s["loop"] = i
			s["drive"] = drive.size() / 2
			drive.append_array(s["lap"])
			s.erase("lap")
			slots.append(s)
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


func _lanes() -> void:
	var ne: int = G.e_a.size()
	alive.resize(ne * 4)
	next.resize(ne * 4)
	next.fill(-1)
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
		for f in 2:
			if e < G.e_one.size() and G.e_one[e] >= 0 and G.e_one[e] != f:
				continue
			if G.e_one[e] < 0 and G._lane_off(e, 0, 0, 0.0) + G._lane_off(e, 1, 0, 0.0) < 2.1:
				# (a two-way street with no room for two to pass: one way after all)
				var d: Vector2 = G.node_pos[G.e_b[e]] - G.node_pos[G.e_a[e]]
				if (f == 1) != (d.y > 0.0 or (d.y == 0.0 and d.x > 0.0)):
					continue
			for k in G.e_lanes[e]:
				var l: int = (e * 2 + f) * 2 + k
				if _blocked(l, stood):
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
		pts.append(p0[0]); lim.append(v)
		if e % 2 == 0 and s1 - s0 > 45.0:
			# (every other street, a bus's length past the junction it comes from: further on, the queue
			# at the next light would stand where it has to stop)
			pts.append((p0[0] as Vector2) + (p0[1] as Vector2) * 13.0); lim.append(v)
			h_at.append(pts.size() - 1)
		pts.append(p1[0]); lim.append(v)
		var nd := _head(l)
		if G.node_edges[nd].size() >= 3:
			var half := part[l]
			g_at.append([pts.size() - 1, G._group(nd, e) * 30.0 + (13.0 if half == 2 else 0.0), 0, [GREEN, 11.0, 12.0][half]])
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
		if n > 1 and room > 2.95 and rng.randf() < 0.6:
			kinds[-1] = ["car_bus", "car_bus", 12.0]      # (a bus too: it can wait at its stops, and hold nobody up)
		elif n > 1 and rng.randf() < 0.5:
			kinds[-1] = ["car_bike", "car_bike", 1.9]     # (a cyclist brings up the rear, and holds nobody up)
		var g := _platoon(line, grp, green, past, vl, L, kinds, halts)
		if got.is_empty() or g["xs"].size() * g["n"] > got["xs"].size() * got["n"]:
			got = g
	if got["xs"].is_empty():
		return out
	var xs: Array = got["xs"]; var n_c: int = got["n"]; var h: int = got["home"]; var kinds: Array = got["kinds"]
	out["stats"]["wanted"] = want
	out["stats"]["cars"] = xs.size() * n_c
	for j in xs.size():
		out["slots"].append({"n": n_c, "t0": grp[h], "a": kinds[j][0], "b": kinds[j][1], "hl": kinds[j][2] * 0.5,
			"lap": _lap(xs[j], n_c * int(CYCLE), L), "rank": float(j) / xs.size(), "of": xs.size()})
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
				h_till = k + mini(spare, 20) if spare >= 7 and dh > -0.5 and off + line[g] > h_off + halts[h_i] + 14.0 else 0
			if h_till > k:
				w = minf(w, 0.0 if dh < 0.02 else (dh if dh < 1.0 else sqrt(BRAKE * BRAKE + 2.0 * BRAKE * dh) - BRAKE))
			elif dh < 0.5:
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
