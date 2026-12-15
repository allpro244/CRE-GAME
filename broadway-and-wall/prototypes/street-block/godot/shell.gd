# The game's own panels (the React interface) over the Godot city.
#
# A WebView (godot_wry: WebView2 on Windows, transparent) covers the window and
# loads the game's one-file build (res://ui/index.html). The page skips its own
# map and starts the run this city was built from. Both sides talk in small
# JSON messages:
#   page → here   ipc_message      {t:"ui",over} {t:"typing",on} {t:"sel",bbl} {t:"fly",bbl}
#                                   {t:"lens",lens} {t:"owned",bbls} {t:"ready"}
#   here → page   post_message     {t:"click"|"dbl"|"hover", bbl}
# Every mouse and key event reaches both; the page says when the pointer is over
# a panel, and the camera ignores the mouse there.
extends "res://city.gd"

var web: Control
var ui_over := false
var typing := false
var by_bbl: Dictionary = {}      # bbl -> [indices into B]
var owned_mi: MeshInstance3D
var last_hover := ""
var fly_from := {}
var fly_to := {}
var fly_t := 1.0
var status: Label
# The web view forwards clicks but its mouse-move events carry no movement, so a
# drag is read from the OS cursor while a button is held.
var last_os := Vector2i.ZERO
var drag_acc := 0.0


func _ready() -> void:
	super._ready()
	hud.visible = false
	card.visible = false
	for i in B.size():
		var bbl := str(B[i]["b"]["bbl"])
		if bbl != "":
			if not by_bbl.has(bbl):
				by_bbl[bbl] = []
			by_bbl[bbl].append(i)
	owned_mi = MeshInstance3D.new()
	add_child(owned_mi)

	var layer := CanvasLayer.new()
	layer.layer = 10
	add_child(layer)
	status = Label.new()
	status.position = Vector2(240, 70)
	status.add_theme_font_size_override("font_size", 20)
	status.add_theme_color_override("font_outline_color", Color.BLACK)
	status.add_theme_constant_override("outline_size", 6)
	status.text = "Loading the game's panels…"
	layer.add_child(status)

	if OS.get_cmdline_user_args().has("--fake-page"):
		_fake_page()
		return
	if not ClassDB.class_exists("WebView"):
		status.text = "The web view add-on did not load (godot_wry). The city still works on its own."
		return
	web = ClassDB.instantiate("WebView")
	web.set("full_window_size", true)
	web.set("transparent", true)
	web.set("forward_input_events", true)
	web.set("devtools", true)
	web.set("autoplay", true)
	web.set("data_directory", ProjectSettings.globalize_path("user://webview"))
	web.set("url", "res://ui/index.html")
	web.set_anchors_preset(Control.PRESET_FULL_RECT)
	web.connect("ipc_message", _on_ipc)
	layer.add_child(web)


func _send(m: Dictionary) -> void:
	if web:
		web.call("post_message", JSON.stringify(m))
		if OS.get_cmdline_user_args().has("--ipc-log"):
			print("GODOT> ", JSON.stringify(m))


func _on_ipc(msg: String) -> void:
	var m = JSON.parse_string(msg)
	if typeof(m) != TYPE_DICTIONARY:
		return
	if OS.is_stdout_verbose() or OS.get_cmdline_user_args().has("--ipc-log"):
		print("PAGE> ", msg.left(160))
	match str(m.get("t", "")):
		"ui":
			ui_over = bool(m["over"])
		"typing":
			typing = bool(m["on"])
		"ready":
			status.text = ""
			if OS.get_cmdline_user_args().has("--ipc-test"):
				_self_test()
		"sel":
			var b = m.get("bbl")
			var parts: Array = by_bbl.get(str(b), []) if b != null else []
			_select(parts[0] if parts.size() > 0 else -1)
		"fly":
			_fly(str(m.get("bbl", "")))
		"lens":
			var l := str(m.get("lens", "none"))
			var mode := 1 if l == "land" else (2 if l == "demand" else 0)
			if mode != overlay_mode:
				overlay_mode = mode
				_build_overlay()
		"owned":
			_build_owned(m.get("bbls", []))


func _select(i: int) -> void:
	super._select(i)
	card.text = ""


# A click on the city goes to the game, which decides what is selected and sends it back.
func _clicked(i: int) -> void:
	var bbl := str(B[i]["b"]["bbl"]) if i >= 0 else ""
	_send({"t": "click", "bbl": bbl if bbl != "" else null})


func _keys_blocked() -> bool:
	return typing


func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseButton:
		var mb := e as InputEventMouseButton
		# a press over a panel belongs to the panel; a release always ends a drag
		if mb.pressed and ui_over:
			return
		if mb.pressed and (mb.button_index == MOUSE_BUTTON_LEFT or mb.button_index == MOUSE_BUTTON_RIGHT):
			last_os = DisplayServer.mouse_get_position()
			drag_acc = 0.0
		if mb.pressed and mb.double_click and mb.button_index == MOUSE_BUTTON_LEFT:
			var i := _pick(mb.position)
			if i >= 0 and str(B[i]["b"]["bbl"]) != "":
				_send({"t": "dbl", "bbl": str(B[i]["b"]["bbl"])})
			return
	elif e is InputEventMouseMotion:
		return   # drags are driven from _process
	elif e is InputEventKey:
		# the game owns the keyboard (Space, Esc, letters); the camera only reads WASD/QE while held
		if e.pressed and e.keycode == KEY_F11:
			var full := DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN
			DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if full else DisplayServer.WINDOW_MODE_FULLSCREEN)
		elif e.pressed and e.keycode == KEY_F3:
			hud.visible = not hud.visible
		return
	super._unhandled_input(e)


func _process(delta: float) -> void:
	var p := DisplayServer.mouse_get_position()
	if drag_l or drag_r:
		var rel := Vector2(p - last_os)
		if rel != Vector2.ZERO:
			drag_acc += rel.length()
			if drag_l and drag_acc > 4.0:
				dragged = true
			var mm := InputEventMouseMotion.new()
			mm.relative = rel
			mm.position = press_at
			super._unhandled_input(mm)
	last_os = p
	super._process(delta)
	var h := ""
	if hover_i >= 0 and not ui_over:
		h = str(B[hover_i]["b"]["bbl"])
	if h != last_hover:
		last_hover = h
		_send({"t": "hover", "bbl": h if h != "" else null})


func _fly(bbl: String) -> void:
	var parts: Array = by_bbl.get(bbl, [])
	if parts.is_empty():
		return
	var box: AABB = B[parts[0]]["aabb"]
	for j in parts:
		box = box.merge(B[j]["aabb"])
	var c := box.get_center()
	fly_from = {"focus": focus, "dist": dist}
	fly_to = {"focus": Vector3(c.x, 0, c.z), "dist": clamp(max(box.size.y, box.size.x) * 3.0, 90.0, 600.0)}
	fly_t = 0.0


func _fly_step(delta: float) -> void:
	if fly_t >= 1.0:
		return
	fly_t = min(1.0, fly_t + delta / 0.9)
	var u := smoothstep(0.0, 1.0, fly_t)
	focus = fly_from["focus"].lerp(fly_to["focus"], u)
	dist = exp(lerp(log(float(fly_from["dist"])), log(float(fly_to["dist"])), u))


func _build_owned(bbls: Array) -> void:
	if bbls.is_empty():
		owned_mi.mesh = null
		return
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for b in bbls:
		for j in by_bbl.get(str(b), []):
			_prism_arrays(st, j, 0.4, Color(0.2, 0.75, 0.95))
	owned_mi.mesh = st.commit()
	owned_mi.material_override = _flat_material(0.3)


# --ipc-test: click and double-click the tallest building, as a player would (for headless checks)
func _self_test() -> void:
	var best := -1
	for i in B.size():
		if str(B[i]["b"]["bbl"]) != "" and (best < 0 or float(B[i]["y1"]) > float(B[best]["y1"])):
			best = i
	await get_tree().create_timer(3.0).timeout
	_clicked(best)
	await get_tree().create_timer(4.0).timeout
	_send({"t": "dbl", "bbl": str(B[best]["b"]["bbl"])})


# --fake-page: play the page's side of the conversation without a web view, and save what Godot draws
func _fake_page() -> void:
	status.text = ""
	var best := -1
	for i in B.size():
		if str(B[i]["b"]["bbl"]) != "" and (best < 0 or float(B[i]["y1"]) > float(B[best]["y1"])):
			best = i
	var bbl := str(B[best]["b"]["bbl"])
	var owned := []
	for k in by_bbl.keys().slice(0, 40):
		owned.append(k)
	var steps := [
		{"t": "ready"}, {"t": "sel", "bbl": bbl}, {"t": "fly", "bbl": bbl}, {"t": "owned", "bbls": owned},
		"shot_a", {"t": "lens", "lens": "land"}, "shot_b", {"t": "lens", "lens": "none"}, {"t": "sel", "bbl": null}, "shot_c"]
	for s in steps:
		await get_tree().create_timer(4.0).timeout
		if s is String:
			var img := get_viewport().get_texture().get_image()
			img.save_png(OS.get_executable_path().get_base_dir() + "/" + s + ".png")
			print("FAKE saved ", s, " sel=", sel_i, " overlay=", overlay_mode, " owned=", owned_mi.mesh != null)
		else:
			_on_ipc(JSON.stringify(s))
	get_tree().quit()
