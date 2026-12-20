# From godot/: godot --headless --script ../tools/check-fullscreen.gd
extends SceneTree

class ShellProbe extends "res://shell.gd":
	var messages := []
	func _ready() -> void:
		set_process(false)
		var layer := CanvasLayer.new()
		add_child(layer)
		web = Control.new()
		layer.add_child(web)

	func _send(message: Dictionary) -> void:
		messages.append(message)


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var shell := ShellProbe.new()
	root.add_child(shell)
	for scale in [0.75, 1.0]:
		root.scaling_3d_scale = scale
		for size in [Vector2i(1280, 720), Vector2i(2560, 1417), Vector2i(2560, 1440),
				Vector2i(2560, 1441), Vector2i(3440, 1440), Vector2i(3840, 2160), Vector2i(1280, 720)]:
			shell._bind_surface(root, size)
			await process_frame
			if root.get_texture().get_size() != Vector2(size) or root.get_visible_rect().size != Vector2(size) \
					or shell.web.get_rect() != Rect2(Vector2.ZERO, Vector2(size)) or root.scaling_3d_scale != scale:
				push_error("Wrong surface, panel bounds or quality at %s" % size)
				quit(1)
				return
	var key := InputEventKey.new()
	key.keycode = KEY_F11
	key.pressed = true
	shell._input(key)
	shell._on_ipc('{"t":"toggleFullscreen"}') # Duplicate from WebView.
	if shell.display != "fullscreen" or shell.messages.size() != 1:
		quit(1)
		return
	shell.last_f11 -= 500
	key.echo = true
	shell._input(key)
	key.echo = false
	shell._input(key)
	if shell.display != "windowed" or shell.messages.size() != 2 or shell.messages.back().mode != "windowed":
		quit(1)
		return
	shell.last_f11 -= 500
	shell._on_ipc('{"t":"toggleFullscreen"}')
	if shell.display != "fullscreen" or shell.messages.size() != 3:
		quit(1)
		return
	shell._on_ipc('{"t":"display","mode":"windowed"}')
	if shell.display != "windowed":
		quit(1)
		return
	print("PASS fullscreen sizing and F11")
	quit()
