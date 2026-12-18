extends SceneTree

# Exercise the actual bridge without booting a city or Windows WebView.
func _initialize() -> void:
	var shell = preload("res://shell.gd").new()
	shell.cam = Camera3D.new()
	shell.status = Label.new()
	shell.add_child(shell.cam)
	shell.add_child(shell.status)
	shell.cam.fov = 68.0
	var tele := {"t":"photoLens","tele":true}
	shell._on_ipc_msg("",tele)
	assert(shell.cam.fov == 68.0)
	shell._on_ipc_msg("",{"t":"photo","on":true})
	shell._on_ipc_msg("",tele)
	shell._on_ipc_msg("",tele)
	assert(shell.cam.fov == 38.0)
	shell._on_ipc_msg("",{"t":"photoLens","tele":false})
	assert(shell.cam.fov == 68.0)
	shell._on_ipc_msg("",tele)
	shell._on_ipc_msg("",{"t":"photo","on":false})
	assert(shell.cam.fov == 68.0 and not shell.captions_off)
	shell.walking = true
	shell._on_ipc_msg("",{"t":"photo","on":true})
	shell._on_ipc_msg("",tele)
	assert(shell.cam.fov == 68.0)
	shell.free()
	print("PASS skyline lens, restore, duplicate commands and walk guard")
	quit()
