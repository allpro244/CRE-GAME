# Life (step 5 of GODOT_CITY_PLAN.md): traffic, people, signs and for-sale banners.
# shell.gd adds one of these under the world after it is built, and hands it the
# page's {t:"signs"} and {t:"sale"} messages. Everything here follows the camera:
# the point it looks at on the ground and its height decide what is out.
extends Node3D

var traffic: Node3D
var people: Node3D
var signs: Node3D
var night := -1.0
var t_night := 0.0


func build(P: Dictionary) -> void:
	traffic = preload("res://traffic.gd").new()
	add_child(traffic)
	traffic.build(P)
	people = preload("res://people.gd").new()
	add_child(people)
	people.build(P)
	signs = preload("res://signs.gd").new()
	add_child(signs)
	signs.build(P)


func set_signs(items: Array) -> void:
	signs.set_signs(items)


func set_sale(bbls: Array) -> void:
	signs.set_sale(bbls)


func set_night(v: float) -> void:
	night = v
	people.night = v
	if traffic.mat:
		traffic.mat.set_shader_parameter("night", v)


func _process(delta: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	# the world's night (world.set_night) is read from its walls, twice a second
	t_night += delta
	if t_night > 0.5:
		t_night = 0.0
		var w := get_parent()
		if w and "wall_mats" in w and not w.wall_mats.is_empty():
			var v = w.wall_mats.values()[0].get_shader_parameter("night")
			if v != null and float(v) != night:
				set_night(float(v))
	var o := cam.global_position
	var d := -cam.global_basis.z
	var focus := o
	if d.y < -0.05:
		focus = o + d * minf(o.y / -d.y, 1500.0)
	focus.y = 0.0
	var h := maxf(o.y, 1.0)
	traffic.set_view(focus.lerp(Vector3(o.x, 0, o.z), 0.3), h)
	people.set_view(focus.lerp(Vector3(o.x, 0, o.z), 0.4), h)
	signs.update_view(o, delta)
