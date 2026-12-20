# Demand's schematic linework. Reuse the traffic graph (including its T junctions)
# once at city load. Never move a simulation station or change a traffic edge.
extends Node2D

var camera: Camera3D
var enabled := false:
	set(value):
		enabled = value
		set_process(enabled)
		if not enabled: hovered = -1
		queue_redraw()
var stops := PackedVector3Array()
var segments := PackedVector3Array()
var info: Array = []
var label_positions := {}
var hovered := -1
var previous := Transform3D()
var projection := Projection()

func _ready() -> void:
	set_process(enabled)

func _world(p: Vector2) -> Vector3:
	return Vector3(p.x, 1.0, -p.y)

func label_position(at: Vector3) -> Vector3:
	var p: Vector3 = label_positions.get(Vector2(at.x, -at.z), at)
	return Vector3(p.x, at.y, p.z)

# Split the closest street at each platform. Multiple stops may share a
# street, so insert them in order along it before searching for a path.
func set_network(network: Dictionary, traffic = null) -> void:
	stops.clear()
	segments.clear()
	label_positions.clear()
	hovered = -1
	info = network.get("info", [])
	queue_redraw()
	if network.get("stops", []).is_empty(): return
	var nodes: PackedVector2Array = traffic.node_pos
	var starts: PackedInt32Array = traffic.e_a
	var ends: PackedInt32Array = traffic.e_b
	var graph := AStar2D.new()
	for i in nodes.size():
		graph.add_point(i, nodes[i])
	var splits := {}
	var ids := PackedInt32Array()
	for raw in network.stops:
		var origin := Vector2(raw[0], raw[1])
		var at := origin
		var best := INF
		var edge := -1
		for e in starts.size():
			var q := Geometry2D.get_closest_point_to_segment(origin, nodes[starts[e]], nodes[ends[e]])
			var d := q.distance_squared_to(origin)
			if d < best:
				best = d
				edge = e
				at = q
		var id := graph.get_point_count()
		if edge >= 0:
			var a := starts[edge]
			var b := ends[edge]
			if at.distance_to(nodes[a]) < 1.0:
				id = a
			elif at.distance_to(nodes[b]) < 1.0:
				id = b
			else:
				if not splits.has(edge): splits[edge] = []
				splits[edge].append(id)
		if not graph.has_point(id): graph.add_point(id, at)
		ids.append(id)
		var marker := _world(graph.get_point_position(id))
		stops.append(marker)
		label_positions[origin] = marker
	for e in starts.size():
		var prev := starts[e]
		if splits.has(e):
			var start := nodes[prev]
			splits[e].sort_custom(func(a, b):
				return start.distance_squared_to(graph.get_point_position(a)) < start.distance_squared_to(graph.get_point_position(b)))
			for id in splits[e]:
				graph.connect_points(prev, id)
				prev = id
		graph.connect_points(prev, ends[e])

	# Avenue and cross-street centre lines can stop a carriageway apart.
	# Close short gaps in the diagram only, using a local grid for nearby ends.
	const GAP := 15.0
	var cells := {}
	for i in nodes.size():
		var cell := Vector2i((nodes[i] / GAP).floor())
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for j in cells.get(cell + Vector2i(dx, dy), []):
					if nodes[i].distance_to(nodes[j]) <= GAP and not traffic.node_edges[i].any(
						func(e): return starts[e] == j or ends[e] == j):
						graph.connect_points(i, j)
		if not cells.has(cell): cells[cell] = []
		cells[cell].append(i)

	# Keep one stroke on shared streets. If two road networks don't connect,
	# follow the reachable streets from both ends and bridge only the gap.
	var used := {}
	for edge in network.edges:
		var a := ids[int(edge[0])]
		var b := ids[int(edge[1])]
		var path := graph.get_id_path(a, b, true)
		if path[-1] != b:
			var other := graph.get_id_path(b, path[-1], true)
			other.reverse()
			path.append_array(other)
		for i in range(1, path.size()):
			var key := Vector2i(mini(path[i-1], path[i]), maxi(path[i-1], path[i]))
			if used.has(key): continue
			used[key] = true
			segments.append(_world(graph.get_point_position(key.x)))
			segments.append(_world(graph.get_point_position(key.y)))

func _process(_delta: float) -> void:
	if previous != camera.global_transform or projection != camera.get_camera_projection():
		previous = camera.global_transform
		projection = camera.get_camera_projection()
		queue_redraw()

func hover_at(mouse: Vector2) -> bool:
	var hit := -1
	if enabled and visible:
		var closest := 12.0
		for i in mini(stops.size(), info.size()):
			if camera.is_position_behind(stops[i]): continue
			var d := mouse.distance_to(camera.unproject_position(stops[i]))
			if d < closest:
				hit = i
				closest = d
	if hit != hovered:
		hovered = hit
		queue_redraw()
	return hit >= 0

func _draw() -> void:
	if not enabled or stops.is_empty(): return
	var ink := Color("192e3b")
	var near_plane := camera.get_frustum()[0]
	var lines := PackedVector2Array()
	for i in range(0, segments.size(), 2):
		var a := segments[i]
		var b := segments[i+1]
		if near_plane.is_point_over(a) and near_plane.is_point_over(b): continue
		if near_plane.is_point_over(a): a = near_plane.intersects_segment(a, b)
		elif near_plane.is_point_over(b): b = near_plane.intersects_segment(a, b)
		lines.append(camera.unproject_position(a))
		lines.append(camera.unproject_position(b))
	if not lines.is_empty():
		draw_multiline(lines, Color(1, 1, 1, 0.88), 5.0, true)
		draw_multiline(lines, ink, 2.5, true)
	for stop in stops:
		if near_plane.is_point_over(stop): continue
		var at := camera.unproject_position(stop)
		draw_circle(at, 6.5, ink, true, -1, true)
		draw_circle(at, 4.0, Color.WHITE, true, -1, true)
	if hovered >= 0:
		_draw_station(camera.unproject_position(stops[hovered]), info[hovered], ink)

func _draw_station(at: Vector2, station: Dictionary, ink: Color) -> void:
	var font := ThemeDB.fallback_font
	var title := str(station.name)
	var detail := "Lines  " + str(station.lines) if station.lines else "Station"
	if station.get("rank") != null:
		detail += "   ·   Transit weight  #%d of %d" % [station.rank, stops.size()]
	var w := maxf(font.get_string_size(title, 0, -1, 15).x, font.get_string_size(detail, 0, -1, 13).x) + 26
	var origin := at + Vector2(16, -72)
	if origin.x + w > get_viewport_rect().size.x: origin.x = at.x - w - 16
	if origin.y < 8: origin.y = at.y + 16
	var box := StyleBoxFlat.new()
	box.bg_color = ink
	box.set_corner_radius_all(8)
	draw_circle(at, 10.0, Color.WHITE, false, 2.0, true)
	draw_style_box(box, Rect2(origin.round(), Vector2(w, 60)))
	draw_string(font, origin.round()+Vector2(13, 23), title, 0, -1, 15, Color.WHITE)
	draw_string(font, origin.round()+Vector2(13, 44), detail, 0, -1, 13, Color("afddd7"))
