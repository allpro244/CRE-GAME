# A single garden in payload metres. Plan once, then use the same geometry for
# ground and furniture. Never consume citygen's random stream or change its lots.
extends RefCounted

var ring: PackedVector2Array
var bounds: Rect2
var centre: Vector2
var axis: Vector2
var loop: PackedVector2Array
var pond := PackedVector2Array()
var shore := PackedVector2Array()
var walks: Array[PackedVector2Array] = []
var buildings: Array[PackedVector2Array] = []
var terraces := []
var props := []
var beds := []
var court: float
var flavour: String
var fountain: Vector2 = Vector2.INF
var play := []                   # [middle, along]: the playground, PLAY_HALF to each side
const PLAY_HALF := Vector2(8.7, 2.9)
var rng := RandomNumberGenerator.new()

func contains(q: Vector2) -> bool:
	return bounds.has_point(q) and Geometry2D.is_point_in_polygon(q, ring)

static func distance(q: Vector2, line: PackedVector2Array, closed := true) -> float:
	var d := INF
	for i in range(0 if closed else 1, line.size()):
		d = minf(d, q.distance_squared_to(Geometry2D.get_closest_point_to_segment(q, line[i-1], line[i])))
	return sqrt(d)

func clear(q: Vector2, margin: float) -> bool:
	if not contains(q) or distance(q, ring) < margin:
		return false
	if not pond.is_empty() and (Geometry2D.is_point_in_polygon(q,pond) or distance(q,pond) < margin):
		return false
	for wall in buildings:
		if Geometry2D.is_point_in_polygon(q, wall) or distance(q, wall) < margin:
			return false
	return true

func _edge(dir: Vector2) -> Vector2:
	var hit := Vector2.INF
	for i in ring.size():
		var q = Geometry2D.segment_intersects_segment(centre, centre + dir * bounds.size.length(), ring[i-1], ring[i])
		if q != null and centre.distance_squared_to(q) < centre.distance_squared_to(hit):
			hit = q
	return hit

# Soften corners without moving the circuit outside its inset.
static func rounded(poly: PackedVector2Array) -> PackedVector2Array:
	var out := PackedVector2Array()
	for i in poly.size():
		var a := poly[i-1]
		var b := poly[i]
		var c := poly[(i+1) % poly.size()]
		var cut := minf(10.0, minf(a.distance_to(b), b.distance_to(c)) * 0.38)
		var start := b.move_toward(a, cut)
		var end := b.move_toward(c, cut)
		for j in (7 if cut > 3.0 else 3):
			var t := j / (6.0 if cut > 3.0 else 2.0)
			out.append(start.lerp(b,t).lerp(b.lerp(end,t),t))
	return out

func plan(world, poly: Dictionary, water: Array) -> bool:
	flavour = poly.get("flavour", "park")
	if poly.r.size() != 1 or flavour == "circus":
		return false
	ring = world._ring2(poly.r[0])
	var area: float = world._area(ring)
	if area < 1100 or area > 90000 or ring.size() > 128:
		return false
	bounds = Rect2(ring[0], Vector2.ZERO)
	var longest := 0.0
	for a in ring:
		bounds = bounds.expand(a)
		for b in ring:
			if a.distance_squared_to(b) > longest:
				longest = a.distance_squared_to(b)
				axis = (a-b).normalized()
	# Opposite corners pick the diagonal of a rectangle. Follow its avenue instead.
	if ring.size() == 4:
		axis = (ring[1]-ring[0] if ring[1].distance_to(ring[0]) > ring[2].distance_to(ring[1]) else ring[2]-ring[1]).normalized()
	centre = bounds.get_center()
	var radius := distance(centre, ring)
	if radius < 15 or not contains(centre):
		return false
	# The straight entrances require a convex site. Allow survey rounding.
	if world._area(Geometry2D.convex_hull(ring)) > area * 1.005:
		return false
	for wet in water:
		if bounds.intersects(wet[0]) and not Geometry2D.intersect_polygons(ring, wet[1]).is_empty():
			if wet[2] != "pond" or not pond.is_empty() or flavour != "park":
				return false
			pond = wet[1]
	var reach := 0.0
	for x in range(floori(bounds.position.x/30), floori(bounds.end.x/30)+1):
		for y in range(floori(bounds.position.y/30), floori(bounds.end.y/30)+1):
			for entry in world.bidx.get(Vector2i(x,y), []):
				if entry[1] >= 1 or not bounds.intersects(entry[4]) or buildings.has(entry[0]):
					continue
				var wall: PackedVector2Array = entry[0]
				if Geometry2D.intersect_polygons(ring,wall).is_empty():
					continue
				buildings.append(wall)
				for p in wall:
					reach = maxf(reach, p.distance_to(centre))
	# Step the forecourt around projecting wings, stopping short of the street.
	for wall in buildings:
		for apron in Geometry2D.offset_polygon(wall, 3.4, Geometry2D.JOIN_ROUND):
			terraces.append_array(Geometry2D.intersect_polygons(apron, ring))
	rng.seed = hash(centre)
	# On elongated greens without landmarks, leave a long uninterrupted lawn.
	if buildings.is_empty() and flavour == "park" and pond.is_empty():
		var shift := (_edge(axis)-centre).length() - radius
		if shift > 6.0:
			centre += axis * minf(shift * .45, radius * .55)
			radius = distance(centre,ring)
	var inset := clampf(radius * 0.32, 5.8, 10.0)
	if not pond.is_empty(): inset = 7.0
	var circuits := Geometry2D.offset_polygon(ring, -inset)
	if circuits.size() != 1:
		return false
	loop = rounded(circuits[0])
	if not pond.is_empty():
		return _lakeside()
	court = minf(radius - inset - 1.8, maxf(9.8, reach + 3.8))
	if flavour == "market":
		court = minf(radius - 2.0, maxf(11, reach + 2))
	for i in 4:
		var dir := axis.rotated(i * PI/2)
		var gate := _edge(dir)
		if not gate.is_finite():
			return false
		var start := centre + dir * (court - 0.2)
		var line := PackedVector2Array()
		var bow := minf(7.0, start.distance_to(gate) * .18) if i % 2 and flavour == "park" else 0.0
		for j in 13:
			var t := j/12.0
			line.append(start.lerp(gate, t) + dir.orthogonal() * bow * sin(t*PI))
		walks.append(line)
	if flavour == "park":
		if buildings.is_empty():
			if ring.size() > 8 or area > 3000:
				fountain = centre
			else:
				props.append(["sculpt_arc",centre,axis.angle(),1.4])
		else:
			for side in [1,-1]:
				var site: Vector2 = centre + axis * side * (court + 13.0)
				if clear(site, 9.0) and Geometry2D.is_point_in_polygon(site,loop) and distance(site,loop) > 7.0:
					fountain = site
					break
	if flavour in ["park", "battery"]: _playground()
	_borders()
	_groves()
	if fountain.is_finite() and fountain != centre:
		_fountain_beds()
	if flavour == "cemetery": _graves()
	return true


# A PLAYGROUND, in a green with a lawn long enough for one between its walks: as far from every walk, wall and tree court as it
# can stand. A climbing tower, swings and two rocking horses in line, on a soft surface with a kerb round it.
func _playground() -> void:
	var best := 0.35
	for along: Vector2 in [axis, axis.orthogonal()]:
		var out := along.orthogonal()
		for i in range(-30, 31):
			for j in range(-7, 8):
				var c := centre + along * i * 4.0 + out * j * 2.0
				if not contains(c) or not Geometry2D.is_point_in_polygon(c, loop): continue
				var room := INF
				for k in 14:
					var t := k * TAU / 14.0
					var q := c + along * clampf(cos(t) * 1.6, -1, 1) * PLAY_HALF.x + out * clampf(sin(t) * 1.6, -1, 1) * PLAY_HALF.y
					if not Geometry2D.is_point_in_polygon(q, loop) or not clear(q, 2.0):
						room = -1.0
						break
					room = minf(room, minf(distance(q, loop) - 2.0, q.distance_to(centre) - court - 0.6))
					if fountain.is_finite(): room = minf(room, q.distance_to(fountain) - 9.6)
					for line in walks: room = minf(room, distance(q, line, false) - 2.6)
					if room <= best: break
				if room > best:
					best = room
					play = [c, along]
	if play.is_empty(): return
	var c: Vector2 = play[0]
	var t: Vector2 = play[1]
	var out := t.orthogonal()
	props.append(["climber", c - t * 3.6, t.angle(), 1.0])
	props.append(["swings", c + t * 5.0, t.angle(), 1.0])
	props.append(["springer", c - t * 7.2 + out * 1.9, t.angle() + 0.6, 1.0])
	props.append(["springer", c + t * 1.5 + out * 1.9, t.angle() - 0.5, 1.0])
	for side in [-1, 1]: props.append(["bench", c + t * side * 2.6 - out * 2.35, t.angle() + PI, 1.0])


func in_play(p: Vector2, margin: float) -> bool:
	if play.is_empty(): return false
	var d: Vector2 = p - play[0]
	return absf(d.dot(play[1])) < PLAY_HALF.x + margin and absf(d.dot(play[1].orthogonal())) < PLAY_HALF.y + margin


# rows of stones between the walks, their faces to the sunrise, with gaps where none is left standing
func _graves() -> void:
	var trees := []
	for item in props:
		if item[0] in ["tree_plane", "tree_locust", "park_fir", "bench", "park_border", "park_lantern"]: trees.append(item[1])
	var out := axis.orthogonal()
	var reach := bounds.size.length() * 0.5
	for i in range(-int(reach / 2.9), int(reach / 2.9) + 1):
		for j in range(-int(reach / 1.75), int(reach / 1.75) + 1):
			var h := _chance(i, j, 1)
			if h < 0.2: continue
			var q := centre + axis * (i * 2.9 + (_chance(i, j, 2) - 0.5) * 0.3) + out * (j * 1.75 + (_chance(i, j, 3) - 0.5) * 0.25)
			if not clear(q, 1.7) or distance(q, loop) < 2.7 or not _off_walks(q, 3.3) or q.distance_to(centre) < court + 1.2: continue
			if trees.any(func(p): return q.distance_to(p) < 1.7): continue
			var kind := "headstone_d" if h > 0.96 else ("headstone_c" if h > 0.86 else ("headstone_a" if h > 0.53 else "headstone_b"))
			props.append([kind, q, axis.angle() + (PI * 0.5 if kind == "headstone_d" else 0.0) + (_chance(i, j, 4) - 0.5) * 0.12, 0.82 + 0.3 * _chance(i, j, 5)])


func _chance(i: int, j: int, k: int) -> float:       # (never rng's own numbers: the trees would all move)
	return fposmod(sin(i * 127.1 + j * 311.7 + k * 74.7 + centre.x) * 43758.5453, 1.0)

# A lake takes the place of a civic court. Join the four gates to an independent
# shore walk. Retain the original paths if either circuit would pinch the bank.
func _lakeside() -> bool:
	if not buildings.is_empty() or pond.size() < 3 or pond.size() > 128:
		return false
	var banks := Geometry2D.offset_polygon(pond, 5.8, Geometry2D.JOIN_ROUND)
	if banks.size() != 1:
		return false
	shore = banks[0]
	for p in shore:
		if not Geometry2D.is_point_in_polygon(p,loop) or distance(p,loop) < 5.5:
			return false
	var lake := Vector2.ZERO
	for p in pond: lake += p
	lake /= pond.size()
	if not Geometry2D.is_point_in_polygon(lake,pond):
		return false
	var longest := 0.0
	var overlook := Vector2.ZERO
	for i in 4:
		var dir := axis.rotated(i*PI/2)
		var gate := _edge(dir)
		if not gate.is_finite(): return false
		var start := Vector2.INF
		for k in shore.size():
			var hit = Geometry2D.segment_intersects_segment(lake,gate,shore[k-1],shore[k])
			if hit != null and gate.distance_squared_to(hit) < gate.distance_squared_to(start):
				start = hit
		if not start.is_finite(): return false
		var length := start.distance_to(gate)
		var bend := start.direction_to(gate).orthogonal() * minf(12.0,length*.19)
		var path := PackedVector2Array()
		var steps := ceili(length/2.0)
		for j in steps+1:
			var t := float(j)/steps
			var p := start.lerp(gate,t) + bend * sin(PI*t)
			if (j < steps and not contains(p)) or distance(p,pond)<4.0:
				return false
			path.append(p)
		walks.append(path)
		if length > longest:
			longest = length
			overlook = path[steps/2]
	# A shaded resting place on the longest approach.
	if longest > 40 and clear(overlook,10) and distance(overlook,loop)>10:
		centre = overlook
		court = 7.5
		_borders()
	_groves()
	# Small stands on the approach to the pond. Keep the middle of each lawn
	# open and leave the shore clear for the benches below.
	for path in walks:
		if path.size() < 32: continue
		for fraction in [.28,.72]:
			var j := int(path.size()*fraction)
			var tangent := path[j].direction_to(path[j+1])
			var side := tangent.orthogonal() * (1.0 if fraction < .5 else -1.0)
			for offset in [Vector2(-6,11),Vector2(1,9),Vector2(6,14),Vector2(-2,17)]:
				var p: Vector2 = path[j] + tangent*offset.x + side*offset.y
				if not clear(p,5) or not _off_walks(p,6) or distance(p,loop)<9 or distance(p,shore)<11:
					continue
				if not Geometry2D.is_point_in_polygon(p,loop) or p.distance_to(centre)<court+4:
					continue
				var tree := "tree_plane" if offset.x < 0 else "park_fir"
				props.append([tree,p,rng.randf()*TAU,rng.randf_range(1.12,1.65)])
	# Stagger seating and trees on the landward side. Keep sight lines from the
	# benches to the pond open and leave the short banks free of furniture.
	var run := 0.0
	var next := 3.0
	for i in shore.size():
		var a := shore[i-1]
		var b := shore[i]
		var length := a.distance_to(b)
		var n := a.direction_to(b).orthogonal()
		if n.dot(a-lake)<0: n = -n
		while next < run+length:
			var q := a.move_toward(b,next-run) + n*2.6
			next += rng.randf_range(6,9)
			if not clear(q,3) or not _off_walks(q,4) or distance(q,loop)<6 or distance(q,shore)<2.2:
				continue
			if rng.randf() < .4:
				props.append(["bench",q,n.angle()+PI/2,1.0])
				props.append(["park_lantern",q+n*1.6,0.0,1.0])
			else:
				var tree := "park_fir" if rng.randf()<.4 else "tree_plane"
				props.append([tree,q,rng.randf()*TAU,rng.randf_range(1.05,1.5)])
		run += length
	return true

func _borders() -> void:
	# Leave breaks on both sides of every entrance, including the bowed paths.
	for i in 4:
		var arc := PackedVector2Array()
		var count := ceili(court * PI/2)
		for j in range(3, count-2):
			var dir := axis.rotated((i + float(j)/count)*PI/2)
			var p := centre + dir * (court - 1)
			if not clear(p,3.0) or not _off_walks(p, 2.9):
				if arc.size() > 1: beds.append(arc)
				arc = PackedVector2Array()
				continue
			arc.append(p)
			props.append(["park_border", p, dir.angle()-PI/2, 1.0])
		if arc.size() > 1: beds.append(arc)
		for side in [-1,1]:
			var angle: float = axis.angle() + i*PI/2 + side*3.0/court
			var q := centre + Vector2.from_angle(angle)*(court-2.6)
			if clear(q,1.7) and _off_walks(q,1.8) and q.distance_to(fountain)>5.0:
				props.append(["park_lantern",q,angle,1.0])

func _off_walks(p: Vector2, margin: float) -> bool:
	for line in walks:
		if distance(p,line,false) < margin:
			return false
	return true

func _groves() -> void:
	var occupied: Array[Vector2] = []
	var seats: Array[Vector2] = []
	var run := 0.0
	var next := 2.0
	for i in loop.size():
		var a := loop[i-1]
		var b := loop[i]
		var length := a.distance_to(b)
		var tangent := a.direction_to(b)
		var n := tangent.orthogonal()
		if n.dot(a-centre) < 0: n = -n
		while next < run + length:
			var p := a + tangent*(next-run)
			var group := sin(next*.15 + axis.angle()) + .32*cos(next*.41)
			next += rng.randf_range(5.8,10.3)
			# Narrow parks have only a few metres of planting strip.
			var span := clampf(distance(p,ring)-2.15,3.2,5.4)
			var tree := p + n * rng.randf_range(3.2,span)
			if not clear(tree,2.1) or distance(tree,loop)<3.0 or not _off_walks(tree,3.7) or tree.distance_to(centre)<court+1:
				continue
			var busy := false
			for q in occupied:
				if tree.distance_to(q) < 5.0:
					busy = true
					break
			if busy: continue
			occupied.append(tree)
			# Keep the broad, spreading crowns dominant. Concentrate evergreens
			# in short stands, breaking up long runs with lighter locusts.
			var kind := "tree_plane"
			if group > .74: kind = "park_fir"
			elif group > .12: kind = "tree_locust"
			var scale := rng.randf_range(.83,1.34) if kind == "park_fir" else rng.randf_range(1.26,1.92)
			props.append([kind,tree,rng.randf()*TAU,scale])
			# Underplant groups on the street side, leaving gates and the lawn open.
			if group > -.12:
				var bank := PackedVector2Array()
				for k in range(-3,4):
					var bush := p + tangent*k + n*(2.46 + .06*k*k)
					if not clear(bush,1.2) or distance(bush,loop)<2.3 or not _off_walks(bush,3.5) or bush.distance_to(tree)<.85:
						if bank.size() > 1: beds.append(bank)
						bank = PackedVector2Array()
						continue
					bank.append(bush)
					props.append(["park_border",bush,n.angle()-PI/2,1.0])
				if bank.size() > 1: beds.append(bank)
			var seat := p - n * 2.4
			if clear(seat,1.7) and _off_walks(seat,3.4) and seat.distance_to(centre)>court+2 and seat.distance_to(fountain)>7:
				if group < -.4:
					props.append(["bench",seat,n.angle()-PI/2,1.0])
					seats.append(seat)
		run += length

	# The curved circuit leaves room in square corners for a second, lower canopy.
	if ring.size() == 4:
		for vertex in ring:
			var inward := vertex.direction_to(centre)
			var p := vertex.move_toward(centre, 8.0)
			for j in range(-1,2):
				var q := p + inward.orthogonal() * j * 4.5 + inward * absf(j) * 2.5
				if not clear(q,2.7) or distance(q,loop)<4 or not _off_walks(q,4) or q.distance_to(centre)<court+3:
					continue
				var free := true
				for other in occupied:
					if q.distance_to(other)<4.3: free = false
				for seat in seats:
					if q.distance_to(seat)<2.5: free = false
				if free:
					var kind := "park_fir" if rng.randf()<.35 else "tree_locust"
					props.append([kind,q,rng.randf()*TAU,rng.randf_range(.78,1.23)])
					occupied.append(q)

	# On a public green, frame the longer vistas with small, asymmetric
	# shade groves. Keep the main lawn, courts and both sides of gates open.
	# Pond banks and forecourts have their own planting plans.
	if flavour=="park" and buildings.is_empty() and pond.is_empty():
		_shade_groves(occupied,seats)

func _shade_groves(occupied: Array[Vector2], seats: Array[Vector2]) -> void:
	var run := 0.0
	var next := rng.randf_range(4.0,33.0)
	for i in loop.size():
		var a := loop[i-1]
		var b := loop[i]
		var length := a.distance_to(b)
		var tangent := a.direction_to(b)
		var n := tangent.orthogonal()
		if n.dot(a-centre)>0: n = -n
		while next < run+length:
			var anchor := a+tangent*(next-run)+n*rng.randf_range(5.2,8.5)
			next += rng.randf_range(34.0,54.0)
			for offset in [Vector2.ZERO,Vector2(-6.3,2.6),Vector2(4.2,5.6)]:
				var p: Vector2 = anchor+tangent*(offset.x+rng.randf_range(-1.3,1.3))+n*(offset.y+rng.randf_range(-1.5,1.5))
				if not Geometry2D.is_point_in_polygon(p,loop) or distance(p,loop)<4.5: continue
				if not _off_walks(p,5.3) or p.distance_to(centre)<court+5.5 or in_play(p,2.4): continue
				var busy := false
				for q in occupied:
					if q.distance_to(p)<5.7: busy = true
				for q in seats:
					if q.distance_to(p)<3.0: busy = true
				if busy: continue
				var leader: bool = offset==Vector2.ZERO
				var kind := "tree_plane" if leader else "tree_locust"
				var scale := rng.randf_range(1.58,2.03) if leader else rng.randf_range(.94,1.34)
				props.append([kind,p,rng.randf()*TAU,scale])
				occupied.append(p)
		run += length

func _fountain_beds() -> void:
	for side in [-1,1]:
		var arc := PackedVector2Array()
		for i in range(-7,8):
			var dir := axis.rotated(side * PI/2 + i/8.5)
			var p := fountain + dir * 8.4
			if clear(p,1.4) and distance(p,loop)>3.0 and _off_walks(p,3.2) and not in_play(p,0.6):
				arc.append(p)
				props.append(["park_border",p,dir.angle()-PI/2,1.0])
			else:
				if arc.size() > 1: beds.append(arc)
				arc = PackedVector2Array()
		if arc.size() > 1: beds.append(arc)

func _ribbon(s, mb, mat, line: PackedVector2Array, width: float, z: float, closed := false, trim = null) -> void:
	var path := line.duplicate()
	if closed:
		path.insert(0,line[-1])
		path.append(line[0])
		path.append(line[1])
	var left: PackedVector2Array = s._offset_line(path,width*.5)
	var right: PackedVector2Array = s._offset_line(path,-width*.5)
	# Separate the granite edging from the gravel. Stacking wide ribbons a
	# centimetre apart produced stripes at district zoom on Compatibility.
	var outer_left: PackedVector2Array
	var outer_right: PackedVector2Array
	if trim != null:
		outer_left = s._offset_line(path,width*.5+.24)
		outer_right = s._offset_line(path,-width*.5-.24)
	for i in range(2 if closed else 1, path.size() - (1 if closed else 0)):
		if trim != null:
			s._quad_up(mb,trim,outer_left[i-1],left[i-1],left[i],outer_left[i],z)
			s._quad_up(mb,trim,right[i-1],outer_right[i-1],outer_right[i],right[i],z)
		# Signed metres across the walk let the ground material weather the
		# gravel in the existing opaque batch, without a second decal surface.
		var a := left[i-1]
		var b := right[i-1]
		var c := right[i]
		var d := left[i]
		var side := Vector2(width*0.5,0.0)
		mb.quad(mat,s.g3(a.x,a.y,z),s.g3(b.x,b.y,z),s.g3(c.x,c.y,z),s.g3(d.x,d.y,z),
			Vector3.UP,[side,-side,-side,side],Vector2(side.x,0.0))

# grass leaning over a walk's edge: [where, along], every 1.25 m of both sides (streets.gd _parks)
func grass_edges() -> Array:
	var out := []
	var lines := [[loop, 1.88, true]]
	if not shore.is_empty(): lines.append([shore, 1.78, true])
	for i in walks.size(): lines.append([walks[i], 2.28 if i % 2 == 0 else 1.58, false])
	for l in lines:
		var line: PackedVector2Array = l[0]
		var run := 0.0
		for i in range(0 if l[2] else 1, line.size()):
			var a := line[i - 1]
			var b := line[i]
			var length := a.distance_to(b)
			if length < 0.01: continue
			var t := a.direction_to(b)
			while run < length:
				for side: float in [-1.0, 1.0]:
					var q := a + t * run + t.orthogonal() * side * float(l[1])
					# (not on another walk, a court or an apron, nor over the park's kerb)
					if not contains(q) or distance(q, ring) < 0.5 or q.distance_to(centre) < court + 0.3: continue
					if l[2] and not _off_walks(q, 2.4): continue
					if not l[2] and (distance(q, loop) < 1.95 or not shore.is_empty() and distance(q, shore) < 1.85): continue
					if fountain.is_finite() and q.distance_to(fountain) < 7.6: continue
					if terraces.any(func(r): return Geometry2D.is_point_in_polygon(q, r)): continue
					out.append([q, t])
				run += 1.25
			run -= length
	return out


func _roundel(s,mb,m,p: Vector2,r: float,z: float) -> void:
	var points := PackedVector2Array()
	for i in 48:
		var a := p + Vector2.from_angle(TAU*i/48)*r
		var b := p + Vector2.from_angle(TAU*(i+1)/48)*r
		mb.tri(m.court,s.g3(p.x,p.y,z),s.g3(a.x,a.y,z),s.g3(b.x,b.y,z),Vector3.UP)
		points.append(a)
	_ribbon(s,mb,m.granite,points,.44,z+.007,true)

func draw(s, mb, m: Dictionary, z: float) -> void:
	_ribbon(s,mb,m.path,loop,3.22,z+.04,true,m.granite)
	for i in walks.size():
		var width := 4.6 if i%2 == 0 else 3.2
		_ribbon(s,mb,m.path,walks[i],width,z+.05)
	for apron in terraces:
		var indices := Geometry2D.triangulate_polygon(apron)
		for k in range(0,indices.size(),3):
			var a: Vector2 = apron[indices[k]]
			var b: Vector2 = apron[indices[k+1]]
			var c: Vector2 = apron[indices[k+2]]
			mb.tri(m.court,s.g3(a.x,a.y,z+.06),s.g3(b.x,b.y,z+.06),s.g3(c.x,c.y,z+.06),Vector3.UP)
	if not shore.is_empty():
		_ribbon(s,mb,m.path,shore,3.0,z+.04,true,m.granite)
	if court > 0:
		_roundel(s,mb,m,centre,court,z+.06)
		# (bands of granite in its paving, a wide court two)
		for r: float in [court - 2.1, court * 0.52]:
			if r < 5.6 and fountain == centre or r < 3.0: continue
			var band := PackedVector2Array()
			for i in 48: band.append(centre + Vector2.from_angle(TAU * i / 48) * r)
			_ribbon(s, mb, m.granite, band, .3, z + .064, true)
	if fountain.is_finite() and fountain != centre:
		_roundel(s,mb,m,fountain,7.2,z+.06)
	if not play.is_empty():
		var t: Vector2 = play[1] * PLAY_HALF.x
		var o: Vector2 = play[1].orthogonal() * PLAY_HALF.y
		var c: Vector2 = play[0]
		s._quad_up(mb, m.playsoft, c - t - o, c + t - o, c + t + o, c - t + o, z + .05)
		_ribbon(s, mb, m.granite, PackedVector2Array([c - t - o, c + t - o, c + t + o, c - t + o]), .24, z + .058, true)
	# bare earth and mulch round every trunk, where no mower goes
	for item in props:
		if not item[0] in ["tree_plane", "tree_locust", "park_fir"]: continue
		var p: Vector2 = item[1]
		var r: float = 0.55 + 0.42 * item[3]
		for i in 9:
			var a := p + Vector2.from_angle(TAU * i / 9.0) * r * (0.9 + 0.16 * sin(i * 2.7 + p.x))
			var b := p + Vector2.from_angle(TAU * (i + 1) / 9.0) * r * (0.9 + 0.16 * sin((i + 1) % 9 * 2.7 + p.x))
			mb.tri(m.soil, s.g3(p.x, p.y, z + .034), s.g3(a.x, a.y, z + .034), s.g3(b.x, b.y, z + .034), Vector3.UP)
	for bed in beds:
		_ribbon(s,mb,m.soil,bed,1.76,z+.075)
