# Demand's schematic linework. Project ground coordinates into the current
# camera so the strokes stay thin and lots remain pickable at every zoom.
extends Node2D

var camera: Camera3D
var enabled := false:
	set(value):
		enabled = value
		set_process(enabled)
		queue_redraw()
var stops := PackedVector3Array()
var edges: Array = []
var previous := Transform3D()
var projection := Projection()

func _ready() -> void:
	set_process(enabled)

func set_network(network: Dictionary) -> void:
	stops.clear()
	for p in network.get("stops", []):
		stops.append(Vector3(p[0], 1.0, -p[1]))
	edges = network.get("edges", [])
	queue_redraw()

func _process(_delta: float) -> void:
	if previous != camera.global_transform or projection != camera.get_camera_projection():
		previous = camera.global_transform
		projection = camera.get_camera_projection()
		queue_redraw()

func _draw() -> void:
	if not enabled or stops.is_empty(): return
	var ink := Color("192e3b")
	var near_plane := camera.get_frustum()[0]
	for edge in edges:
		var a := stops[int(edge[0])]
		var b := stops[int(edge[1])]
		# Clip at the camera before projecting, including when zoomed between stops.
		if near_plane.is_point_over(a) and near_plane.is_point_over(b): continue
		if near_plane.is_point_over(a): a = near_plane.intersects_segment(a, b)
		elif near_plane.is_point_over(b): b = near_plane.intersects_segment(a, b)
		var start := camera.unproject_position(a)
		var end := camera.unproject_position(b)
		draw_line(start, end, Color(1, 1, 1, 0.88), 5.0, true)
		draw_line(start, end, ink, 2.5, true)
	for stop in stops:
		if near_plane.is_point_over(stop): continue
		var at := camera.unproject_position(stop)
		draw_circle(at, 6.5, ink, true, -1, true)
		draw_circle(at, 4.0, Color.WHITE, true, -1, true)
