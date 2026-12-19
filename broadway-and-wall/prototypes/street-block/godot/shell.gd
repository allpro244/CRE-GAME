# The game's own panels (the React interface) over the Godot city.
#
# A WebView (godot_wry: WebView2 on Windows, transparent) covers the window and
# loads the game's one-file build (res://ui/index.html). The page skips its own
# map and starts the run this city was built from. Both sides talk in small
# JSON messages:
#   page → here   ipc_message      {t:"ui",over} {t:"typing",on} {t:"sel",bbl} {t:"fly",bbl}
#                                   {t:"lens",lens} {t:"owned",bbls} {t:"ready"} {t:"walk",on}
#                                   {t:"lensdata",lens,ramp,step,vals,rest,alpha} (city.gd set_lens_data)
#   here → page   post_message     {t:"click"|"dbl"|"hover", bbl}
#   both ways     the native engine's calls ({t:"eng"}, {t:"eng-r"}, {t:"eng-ready"}): engine_link.gd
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
var fly_dur := 0.9
var status: Label
var desk_view: SubViewport

func _close_desk() -> void:
	if desk_view:
		desk_view.queue_free()
		desk_view = null

var world: Node3D
var dyn_items: Array = []
var life: Node3D                 # traffic, people, signs (life.gd), under the world
var finish_items: Array = []
var vacancy_items: Array = []
var sign_items: Array = []
var market: Dictionary = {}      # lifeItems.ts marketItem: how busy the streets are
var owned_list: Array = []
var owned_status: Dictionary = {}   # --- buildings: bbl -> {listed, distress} (the parapet's state)
var placed := false
var placed_key := ""           # the town the camera was placed for (name|seed)
var eng                          # the native engine for the page (engine_link.gd; on by default, off with --ts-engine)
var marks: Node3D                # --- buildings: lot outlines (lot_marks.gd): the site gold, neighbours teal, hover white
var pcb = null                   # the PC benchmark (bench.gd), with --pcbench
# The web view forwards clicks but its mouse-move events carry no movement, so a
# drag is read from the OS cursor while a button is held.
var last_os := Vector2i.ZERO
var drag_acc := 0.0


func _ready() -> void:
	game_names = true   # the old map's label rules (city.gd _place_names), not the prototype's
	super._ready()
	hud.visible = false
	card.visible = false
	owned_mi = MeshInstance3D.new()
	add_child(owned_mi)
	# the month runs in Rust natively by default (RUST_PORT_PLAN.md phase 5: conservation, identical months, browser math
	# and speed passed; the owner saw it on Windows 2026-12-16); --ts-engine plays it in the page's TypeScript as before
	eng = preload("res://engine_link.gd").new(_send, not _flag("--ts-engine"), _send_raw)
	if _flag("--pcbench"):
		pcb = preload("res://bench.gd").new(self)
		add_child(pcb)
	# --- buildings: lot outlines
	marks = preload("res://lot_marks.gd").new()
	add_child(marks)
	# --- end buildings
	if not OS.get_cmdline_user_args().has("--no-fit"):   # (dev: --no-fit leaves the old behaviour, to compare)
		get_window().size_changed.connect(_fit_window)   # a resized or maximised window too (FULLSCREEN, below)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--fullscreen-after="):   # (dev: F11 pressed by itself after this many seconds)
			get_tree().create_timer(float(a.split("=")[1])).timeout.connect(toggle_fullscreen)
		if a.begins_with("--grow-after="):   # (dev: the window grown to the whole screen, as a window manager would)
			get_tree().create_timer(float(a.split("=")[1])).timeout.connect(func(): get_window().size = DisplayServer.screen_get_size())
		if a.begins_with("--payload-file="):
			_apply_city(JSON.parse_string(FileAccess.get_file_as_string(a.split("=")[1])))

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
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot="):
			_one_shot(a.split("=")[1])
			return
	# DEV BRIDGE (tools/godot-web.mjs): the same messages over a local WebSocket, for working
	# where the web view cannot run (godot_wry on Linux): the page opens with ?godot=ws://127.0.0.1:PORT
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--ws-bridge="):
			ws_server = TCPServer.new()
			ws_server.listen(int(a.split("=")[1]), "127.0.0.1")
			status.text = "Waiting for the game's page (dev bridge on port %s)…" % a.split("=")[1]
			return
	# END DEV BRIDGE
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
	# the page answers its reads and actions in its own Rust (the interface switch; the typed WebAssembly beside the
	# page) by default, as the browser game does (src/engine/rustSetting.ts RUST_DEFAULT); --ts-page plays the panels
	# in TypeScript (?rust=off). The month itself runs natively here unless --ts-engine (engine_link.gd).
	var query: Array = []
	if _flag("--ts-page"): query.append("rust=off")
	if pcb: query.append(pcb.page_query())
	web.set("url", "res://ui/index.html" + ("?" + "&".join(query) if not query.is_empty() else ""))
	web.set_anchors_preset(Control.PRESET_FULL_RECT)
	web.connect("ipc_message", _on_ipc)
	layer.add_child(web)


# A player-facing switch, given after `--` (Godot's user arguments) or before it: `GodotPanelsTest.exe --ts-engine`
# and `GodotPanelsTest.exe -- --ts-engine` both work (the owner's first Windows run passed it without `--`, and it
# was ignored). Godot keeps an argument it does not know among its own (OS.get_cmdline_args), so both lists are read.
func _flag(name: String) -> bool:
	return OS.get_cmdline_user_args().has(name) or OS.get_cmdline_args().has(name)


# A message already written as JSON (the engine thread's {t:"eng-r"} answers): posted as it is.
func _send_raw(s: String) -> void:
	if pcb:
		pcb.note_out("eng-r", s.length())
	if web:
		web.call("post_message", s)
		if _flag("--ipc-log"):
			print("GODOT> ", s.left(160))
	# DEV BRIDGE
	elif ws_peer and ws_peer.get_ready_state() == WebSocketPeer.STATE_OPEN:
		ws_peer.send_text(s)
	# END DEV BRIDGE


func _send(m: Dictionary) -> void:
	var s := JSON.stringify(m)
	if pcb:
		pcb.note_out(str(m.get("t", "")), s.length())
	if web:
		web.call("post_message", s)
		if _flag("--ipc-log"):
			print("GODOT> ", s)
	# DEV BRIDGE
	elif ws_peer and ws_peer.get_ready_state() == WebSocketPeer.STATE_OPEN:
		ws_peer.send_text(JSON.stringify(m))
		if _flag("--ipc-log"):
			print("GODOT> ", JSON.stringify(m).left(160))
	# END DEV BRIDGE


# DEV BRIDGE: one page at a time; its text frames are ipc messages
var ws_server: TCPServer
var ws_peer: WebSocketPeer
func _ws_poll() -> void:
	if ws_server.is_connection_available():
		ws_peer = WebSocketPeer.new()
		ws_peer.inbound_buffer_size = 64 * 1024 * 1024      # (the city arrives as one message)
		ws_peer.outbound_buffer_size = ws_peer.inbound_buffer_size  # native new games and months return the entire state
		ws_peer.max_queued_packets = 4096
		ws_peer.accept_stream(ws_server.take_connection())
	if ws_peer == null:
		return
	ws_peer.poll()
	while ws_peer.get_available_packet_count() > 0:
		var txt := ws_peer.get_packet().get_string_from_utf8()
		if txt.begins_with("{\"t\":\"_shot\""):
			_ws_shot(JSON.parse_string(txt))     # the harness's own picture of the frame
		else:
			_on_ipc(txt)


func _ws_shot(m: Dictionary) -> void:
	await RenderingServer.frame_post_draw
	get_viewport().get_texture().get_image().save_png(str(m.get("path", "user://shot.png")))
	_send({"t": "_shot_done", "path": m.get("path", "")})
# END DEV BRIDGE


func _on_ipc(msg: String) -> void:
	var t0 := Time.get_ticks_usec()
	# the native engine's calls go to its thread unparsed (engine_link.gd handle_raw; the page writes them starting so)
	if msg.begins_with('{"t":"eng","id":') and eng.handle_raw(msg):
		if pcb:
			pcb.note_in("eng", msg.length(), (Time.get_ticks_usec() - t0) / 1000.0)
		return
	var m = JSON.parse_string(msg)
	if typeof(m) != TYPE_DICTIONARY:
		return
	_on_ipc_msg(msg, m)
	# the benchmark: every page message's size and the time it took here (parse and handling)
	if pcb:
		pcb.note_in(str(m.get("t", "")), msg.length(), (Time.get_ticks_usec() - t0) / 1000.0)


func _on_ipc_msg(msg: String, m: Dictionary) -> void:
	if OS.is_stdout_verbose() or _flag("--ipc-log"):
		print("PAGE> ", msg.left(160))
	match str(m.get("t", "")):
		"deskClose":
			_close_desk()
		"deskPreview":
			if not world:
				_send({"t":"deskFrame","id":m.id})
				return
			if not desk_view:
				desk_view = preload("res://desk_preview.gd").new()
				add_child(desk_view)
				desk_view.setup(world,env)
			desk_view.capture(m,world,sun,_send)
		"ui":
			ui_over = bool(m["over"])
		"ptr":
			_page_ptr(m)
		"typing":
			typing = bool(m["on"])
		"phase":
			# the game's own start flow: the status text goes once play starts
			if str(m.get("phase", "")) == "playing":
				status.text = ""
		"clear":
			_clear_city()
		"pause":
			# a page over the city, or the clock running: the streets' life stops and the frames
			# slow to what changes need (the old map's rule); off again when the city is back
			paused = bool(m.get("on", false))
			_apply_pause()
		"photo":
			# photo frame: Godot's own captions go with the game's chrome
			photo = bool(m.get("on", false))
			captions_off = photo
			status.visible = not photo
			if not photo:
				_photo_lens(false)
		"photoLens":
			_photo_lens(bool(m.get("tele", false)))
		"watch":
			# the lots the page pins chips to (Badges, the callout, EventPops): their places on
			# screen come back as {t:"proj"} whenever the camera moves
			watch = m.get("bbls", [])
			proj_key = ""
		"ready":
			status.text = ""
			_send(eng.ready_message())
			if OS.get_cmdline_user_args().has("--ipc-test"):
				_self_test()
		"eng-hello":
			# the page's engine client asks once it listens, so a missed "eng-ready" is sent again
			_send(eng.ready_message())
		"eng":
			eng.handle(m)
		"eng-month", "eng-log":
			# where the page's month ran (native, or why not) and its own Rust's state: printed always, one line each
			print("PAGE> ", JSON.stringify(m).left(240))
		"sel":
			var b = m.get("bbl")
			var parts: Array = by_bbl.get(str(b), []) if b != null else []
			_select(parts[0] if parts.size() > 0 else -1)
			# --- buildings: the whole assembled site (site: its deeds) gold, the lots touching it teal
			var site: Array = m.get("site", [b] if b != null else [])
			if b == null:
				site = []
			marks.set_selection(site, m.get("nbrs", []))
			if site.size() > 1:
				_select_site(site)
			# --- end buildings
		"fly":
			set_walking(false)
			_fly(str(m.get("bbl", "")), float(m.get("off", 0.0)))
		"fit":
			set_walking(false)
			_fit(m.get("bbls", []), float(m.get("off", 0.0)))
		"walk":
			set_walking(bool(m.get("on", not walking)))
		"lens":
			lens_mode = str(m.get("lens", "none"))   # its colours follow in "lensdata"; names and seams read the mode
		"names":
			names_on = bool(m.get("on", true))
			set_civic_names(m.get("civic", []))
		"marks":
			marks_msg = m
			_build_marks()
		"lensdata":
			set_lens_data(m)
		"owned":
			owned_list = m.get("bbls", [])
			owned_status = m.get("status", {})   # --- buildings: {bbl: {listed, distress}}
			_build_owned(owned_list)
		"city":
			var tc := Time.get_ticks_usec()
			_apply_city(m["city"])
			if pcb: pcb.city_built((Time.get_ticks_usec() - tc) / 1000.0)
		"bench-seg", "bench-cam", "bench-save":
			if pcb: pcb.handle(m)
		"sky":
			# the game's month and weather (step 4, light): atmosphere.gd
			if atmo:
				atmo.set_sky(m)
		"graphics":
			# the game's Graphics setting (step 4, light): city.gd apply_graphics
			apply_graphics(str(m.get("q", "")), m.get("overrides", {}))
		"display":
			# the game's Display setting: windowed or fullscreen (DISPLAY, below)
			set_display(str(m.get("mode", "")))
		"finishes":
			finish_items = m.get("items", [])
			if world: world.set_finishes(finish_items)
		"vacancy":
			# the game's empty shop units, building by building (step 2: world.set_shop_vacancy)
			vacancy_items = m.get("items", [])
			if world: world.set_shop_vacancy(vacancy_items)
		"signs":
			sign_items = m.get("items", [])
			if life: life.set_signs(sign_items)
		"signs-d":
			# only the buildings whose signs changed (lifeItems.ts signMessage): the rest are kept as they were
			_signs_delta(m)
		"market":
			market = m
			if life: life.set_market(market)
		"dyn":
			dyn_items = m.get("items", [])
			if world:
				world.set_dyn(dyn_items)
				_rebuild_pick()
				_build_owned(owned_list)   # --- buildings: the gold follows a delivered or cleared building
				_build_marks()
			if life: life.set_dyn(dyn_items)


func _select(i: int) -> void:
	super._select(i)
	card.text = ""


# A click on the city goes to the game, which decides what is selected and sends it back.
func _clicked(i: int) -> void:
	var bbl := str(B[i]["b"]["bbl"]) if i >= 0 else _lot_under(_mouse_pos())
	_send({"t": "click", "bbl": bbl if bbl != "" else null})


# The lot under the pointer where no building is: an empty lot, a car park, a site cleared or being built on (the
# picking above finds buildings only, so bare land could not be hovered or clicked). The camera's ray meets the
# ground (y = 0) and the lot whose ring holds that point is the one (lot_marks.gd's rings, in x and z).
func _lot_under(at: Vector2) -> String:
	if marks == null or cam == null:
		return ""
	var o := cam.project_ray_origin(at)
	var d := cam.project_ray_normal(at)
	if d.y > -1e-4:
		return ""
	var p := o + d * (-o.y / d.y)
	var q := Vector2(p.x, p.z)
	var rings: Dictionary = marks.get("rings")
	for bbl in rings:
		if Geometry2D.is_point_in_polygon(q, rings[bbl]):
			return str(bbl)
	return ""


func _keys_blocked() -> bool:
	return typing


# THE MOUSE FROM THE PAGE: the page sends every press, move, wheel step and double click over the
# city ({t:"ptr",k,x,y,b,dy}, x and y fractions of the window; bridge.ts). Once one has come, the
# web view's own forwarded mouse events are ignored: on Windows they never drove a drag.
var page_ptr := false
var ptr_pos := Vector2(-1, -1)
func _page_ptr(m: Dictionary) -> void:
	page_ptr = true
	var k := str(m.get("k", ""))
	if k == "cancel":
		drag_l = false; drag_r = false
		return
	var pos := Vector2(float(m.get("x", 0.0)), float(m.get("y", 0.0))) * get_viewport().get_visible_rect().size
	if ptr_pos.x < 0.0:
		ptr_pos = pos
	match k:
		"move":
			if pos != ptr_pos:
				var mm := InputEventMouseMotion.new()
				mm.position = pos
				mm.relative = pos - ptr_pos
				super._unhandled_input(mm)
		"down", "up":
			var mb := InputEventMouseButton.new()
			mb.position = pos
			mb.pressed = k == "down"
			mb.button_index = MOUSE_BUTTON_LEFT if int(m.get("b", 1)) == 1 else MOUSE_BUTTON_RIGHT
			super._unhandled_input(mb)
		"wheel":
			var w := InputEventMouseButton.new()
			w.position = pos
			w.pressed = true
			w.button_index = MOUSE_BUTTON_WHEEL_UP if float(m.get("dy", 1.0)) < 0.0 else MOUSE_BUTTON_WHEEL_DOWN
			super._unhandled_input(w)
		"dbl":
			var i := _pick(pos)
			var db := str(B[i]["b"]["bbl"]) if i >= 0 else _lot_under(pos)
			if db != "":
				_send({"t": "dbl", "bbl": db})
	ptr_pos = pos


func _mouse_pos() -> Vector2:
	return ptr_pos if page_ptr else super._mouse_pos()


func _unhandled_input(e: InputEvent) -> void:
	if page_ptr and (e is InputEventMouseButton or e is InputEventMouseMotion):
		return   # the page drives the mouse (above)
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
			var db := str(B[i]["b"]["bbl"]) if i >= 0 else _lot_under(mb.position)
			if db != "":
				_send({"t": "dbl", "bbl": db})
			return
	elif e is InputEventMouseMotion:
		return   # drags are driven from _process
	elif e is InputEventKey:
		# the game owns the keyboard (Space, Esc, letters); the camera only reads WASD/QE while held
		if e.pressed and not e.echo and e.keycode == KEY_F11:
			toggle_fullscreen()
		elif e.pressed and e.keycode == KEY_F2 and not typing:
			set_walking(not walking)
		elif e.pressed and e.keycode == KEY_F3:
			hud.visible = not hud.visible
		return
	super._unhandled_input(e)


# SCREEN PROJECTION (the page's overlays): where each watched lot stands on screen. Its anchor
# is the top of its tallest volume (an empty lot: its middle, at the kerb); x and y are
# fractions of the window, on is 0 behind the camera or off the edges. Sent when the camera,
# the window or the list changes, at most 20 times a second; d is the camera's distance (the
# page fades its chips with it, as the old map did with its zoom).
var watch: Array = []
var proj_key := ""
var proj_t := 0.0
var parcel_mid: Dictionary = {}
func _anchor(bbl: String) -> Vector3:
	var parts: Array = by_bbl.get(bbl, [])
	if not parts.is_empty():
		var c := Vector2.ZERO; var n := 0; var top := 0.0
		for i in parts:
			for v in B[i]["ring"]:
				c += v; n += 1
			top = maxf(top, float(B[i]["y1"]))
		c /= maxf(1.0, n)
		return Vector3(c.x, top, c.y)
	if parcel_mid.is_empty() and not C.is_empty():
		for p in C.get("parcels", []):
			var c2 := Vector2.ZERO
			for q in p["ring"]: c2 += Vector2(q[0], q[1])
			parcel_mid[str(p["bbl"])] = c2 / maxf(1.0, p["ring"].size())
	var m2: Vector2 = parcel_mid.get(bbl, Vector2.INF)
	return Vector3(m2.x, 1.0, -m2.y) if m2 != Vector2.INF else Vector3.INF


func _project(delta: float) -> void:
	proj_t += delta
	if watch.is_empty() or proj_t < 0.05 or world == null:
		return
	var vs := get_viewport().get_visible_rect().size
	var key := "%s|%s|%s" % [cam.global_transform, vs, watch.size()]
	if key == proj_key:
		return
	proj_key = key
	proj_t = 0.0
	var pts := {}
	for b in watch:
		var a := _anchor(str(b))
		if a == Vector3.INF:
			continue
		var on := 0
		var sp := Vector2(-1, -1)
		if not cam.is_position_behind(a):
			sp = cam.unproject_position(a)
			on = 1 if sp.x > -40 and sp.y > -40 and sp.x < vs.x + 40 and sp.y < vs.y + 40 else 0
		pts[str(b)] = [snappedf(sp.x / vs.x, 0.0001), snappedf(sp.y / vs.y, 0.0001), on]
	_send({"t": "proj", "pts": pts, "d": snappedf(cam.global_position.distance_to(focus), 0.1), "walk": walking})


var paused := false
var photo := false
var _pre_photo_fov := 0.0

func _photo_lens(tele: bool) -> void:
	proj_key = ""  # The projection changes even when the camera stays still.
	if tele and photo and not walking:
		if _pre_photo_fov == 0.0:
			_pre_photo_fov = cam.fov
		cam.fov = 38.0
	elif _pre_photo_fov > 0.0:
		cam.fov = _pre_photo_fov
		_pre_photo_fov = 0.0

var fps_t := 0.0
func _apply_pause() -> void:
	if life:
		life.process_mode = Node.PROCESS_MODE_DISABLED if paused else Node.PROCESS_MODE_INHERIT
	# live city: no faster than the screen (CPU_USE_REPORT.md: v-sync is off, so an idle city drew 200-1,000 frames a
	# second and kept Godot's thread busy beside the engine thread and the web view); the PC benchmark stays uncapped
	var hz := int(round(DisplayServer.screen_get_refresh_rate()))
	Engine.max_fps = 12 if paused else (0 if pcb or hz <= 0 else hz)


var fit_watch := 0
func _process(delta: float) -> void:
	# WATCHDOG for the city drawn in a corner (owner's PC, maximised and fullscreen, three times): twice
	# a second the window's size as the OS has it, the root Window's and the 3D viewport's are compared,
	# and a fullscreen window smaller than its screen is put over the screen again; any mismatch refits
	fit_watch += 1
	if fit_watch % 30 == 0 and not fitting:
		var osz := DisplayServer.window_get_size()
		var scr := DisplayServer.window_get_current_screen()
		if DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN and (osz.x < DisplayServer.screen_get_size(scr).x or osz.y < DisplayServer.screen_get_size(scr).y):
			print("WINDOW watchdog: fullscreen but %s on a %s screen" % [osz, DisplayServer.screen_get_size(scr)])
			DisplayServer.window_set_position(DisplayServer.screen_get_position(scr))
			DisplayServer.window_set_size(DisplayServer.screen_get_size(scr))
			_fit_window()
		elif get_window().size != osz or Vector2i(get_viewport().get_visible_rect().size) != osz:
			print("WINDOW watchdog: os %s, Window %s, viewport %s" % [osz, get_window().size, get_viewport().get_visible_rect().size])
			fit_tries = 0
			_fit_window()
	if ws_server: _ws_poll()     # DEV BRIDGE
	eng.poll()
	_project(delta)
	# the frame rate for the game's FPS readout, once a second
	var now := Time.get_ticks_msec() / 1000.0      # (wall time: a slow frame's delta is capped)
	if now - fps_t >= 1.0:
		fps_t = now
		_send({"t": "fps", "v": Engine.get_frames_per_second()})
	var p := DisplayServer.mouse_get_position()
	if (drag_l or drag_r) and not page_ptr:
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
	_size_pins()
	var h := ""
	if not ui_over:
		# no building under the pointer: the lot under it, looked up as often as city.gd picks (every 0.1 s)
		h = str(B[hover_i]["b"]["bbl"]) if hover_i >= 0 else (_lot_under(_mouse_pos()) if hover_t == 0.0 else last_hover)
	if h != last_hover:
		last_hover = h
		_send({"t": "hover", "bbl": h if h != "" else null})
		marks.set_hover(h)   # --- buildings: the lot under the pointer, outlined white


func _walk_changed(on: bool) -> void:
	if on: _photo_lens(false)
	_send({"t": "walk", "on": on})


func _fly(bbl: String, off := 0.0) -> void:
	var parts: Array = by_bbl.get(bbl, [])
	if parts.is_empty():
		var a := _anchor(bbl)       # an empty lot: its middle
		if a != Vector3.INF:
			_fly_to(Vector3(a.x, 0, a.z), 140.0, off, 0.9)
		return
	var box: AABB = B[parts[0]]["aabb"]
	for j in parts:
		box = box.merge(B[j]["aabb"])
	var c := box.get_center()
	_fly_to(Vector3(c.x, 0, c.z), clamp(max(box.size.y, box.size.x) * 3.0, 90.0, 600.0), off, 0.9)


# the whole book in frame ("show book on map"): every lot's anchor inside, the panel's room kept
func _fit(bbls: Array, off := 0.0) -> void:
	var lo := Vector3.INF; var hi := -Vector3.INF
	for b in bbls:
		var a := _anchor(str(b))
		if a == Vector3.INF:
			continue
		lo = Vector3(minf(lo.x, a.x), 0, minf(lo.z, a.z)); hi = Vector3(maxf(hi.x, a.x), 0, maxf(hi.z, a.z))
	if lo == Vector3.INF:
		return
	var c := (lo + hi) * 0.5
	var span := maxf(hi.x - lo.x, hi.z - lo.z) + 120.0
	var vfov := deg_to_rad(cam.fov)
	_fly_to(c, clampf(span * 0.75 / tan(vfov * 0.5), 250.0, 4500.0), off, 1.4)


# a flight to focus c at distance d; off (a fraction of the window's width) moves where c lands
# on screen to the right, leaving the panels' side of the window to them
func _fly_to(c: Vector3, d: float, off: float, secs: float) -> void:
	if off != 0.0:
		var vs := get_viewport().get_visible_rect().size
		var hfov := deg_to_rad(cam.fov)   # the camera keeps its width: fov is already horizontal
		if cam.keep_aspect != Camera3D.KEEP_WIDTH:
			hfov = 2.0 * atan(tan(hfov * 0.5) * vs.x / maxf(1.0, vs.y))
		var w := 2.0 * d * tan(hfov * 0.5)            # the view's width at the focus
		var right := Vector3(cos(yaw), 0, -sin(yaw))
		c -= right * off * w
	fly_from = {"focus": focus, "dist": dist}
	fly_to = {"focus": c, "dist": d}
	fly_dur = secs
	fly_t = 0.0


func _fly_step(delta: float) -> void:
	if fly_t >= 1.0:
		return
	fly_t = min(1.0, fly_t + delta / fly_dur)
	var u := smoothstep(0.0, 1.0, fly_t)
	focus = fly_from["focus"].lerp(fly_to["focus"], u)
	dist = exp(lerp(log(float(fly_from["dist"])), log(float(fly_to["dist"])), u))


# --- buildings: the selection's gold volume over every deed of an assembled site
func _select_site(site: Array) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var any := false
	for d in site:
		for j in by_bbl.get(str(d), []):
			_prism_arrays(st, j, 0.6, Color(1.0, 0.85, 0.2))
			any = true
	if any:
		sel_mi.mesh = st.commit()
		sel_mi.material_override = _flat_material(0.35)
# --- end buildings


# --- buildings: your buildings gilded (lot_marks.gd set_owned), each deed's state on its parapet.
# owned_list: the gilt deeds (folded children with their parent); owned_status: bbl -> {listed, distress}
func _build_owned(bbls: Array) -> void:
	owned_mi.mesh = null   # the old cyan volume: the gold mark replaces it
	var building := {}
	for it in dyn_items:
		building[str(it["bbl"])] = not bool(it.get("cons", false)) and float(it.get("h", 0.0)) > 0.0
	var entries := []
	for b in bbls:
		var vols := []
		if building.get(str(b), true):
			for j in by_bbl.get(str(b), []):
				vols.append([B[j]["ring"], float(B[j]["b"]["height"])])
		var st: Dictionary = owned_status.get(str(b), {})
		entries.append({"bbl": str(b), "vols": vols, "listed": bool(st.get("listed", false)), "distress": int(st.get("distress", 0))})
	marks.set_owned(entries)
# --- end buildings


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
	var a := str(owned[0])
	var b2 := str(owned[min(1, owned.size() - 1)])
	var steps := [
		{"t": "ready"}, {"t": "sel", "bbl": bbl}, {"t": "fly", "bbl": bbl}, {"t": "owned", "bbls": owned}, "shot_a",
		{"t": "dyn", "items": [
			{"bbl": a, "cls": "office", "h": 140.0, "floors": 39, "year": 2003, "cov": 0.55},
			{"bbl": b2, "cls": "residential", "h": 70.0, "floors": 20, "year": 2004, "cons": true, "prog": 0.55, "cov": 0.7}]},
		{"t": "fly", "bbl": a}, "shot_d",
		{"t": "lens", "lens": "listings"}, {"t": "lensdata", "lens": "listings", "ramp": ["#d8d4cb", "#c8452f"], "step": true, "vals": {a: 1, b2: 0}, "rest": null, "alpha": 0.52}, "shot_b",
		{"t": "lens", "lens": "none"}, {"t": "lensdata", "lens": "none", "ramp": [], "step": true, "vals": {}, "rest": null, "alpha": 0},  {"t": "sel", "bbl": null}, "shot_c"]
	for s in steps:
		await get_tree().create_timer(4.0).timeout
		if s is String:
			var img := get_viewport().get_texture().get_image()
			var dir := OS.get_executable_path().get_base_dir()
			for arg in OS.get_cmdline_user_args():
				if arg.begins_with("--shot-dir="): dir = arg.split("=")[1]
			img.save_png(dir + "/" + s + ".png")
			print("FAKE saved ", s, " sel=", sel_i, " overlay=", overlay_mode, " owned=", owned_mi.mesh != null)
		else:
			_on_ipc(JSON.stringify(s))
	get_tree().quit()


# ------------------------------------------------------------------ the city, built from the game's data

# No baked city: wait for the game to send its own.
func _load_world() -> void:
	C = {"parcels": [], "buildings": [], "labels": []}


func _apply_city(payload: Dictionary) -> void:
	_close_desk()
	if world:
		world.queue_free()
	for l in district_labels + near_labels + badges + place_labels + civic_labels:
		l.queue_free()
	district_labels = []; near_labels = []; badges = []; place_labels = []; civic_labels = []
	C = payload
	parcel_mid = {}
	proj_key = ""
	world = preload("res://world.gd").new()
	add_child(world)
	world.build(payload)
	prop_mm = world.props
	if not dyn_items.is_empty():
		world.set_dyn(dyn_items)
	if not finish_items.is_empty():
		world.set_finishes(finish_items)
	if not vacancy_items.is_empty():
		world.set_shop_vacancy(vacancy_items)
	_attach_life(payload)
	_rebuild_pick()
	_make_labels()
	apply_tier(tier)
	# a new town (not the same one grown): the camera starts over its most valuable building
	var key := "%s|%s" % [payload.get("source", {}).get("name", ""), payload.get("source", {}).get("seed", "")]
	if key != placed_key:
		placed_key = key
		placed = true
		# start over the most valuable building in town
		var best := {}
		for p in C["parcels"]:
			if best.is_empty() or float(p["assessed"]) > float(best["assessed"]):
				best = p
		if not best.is_empty():
			var c := Vector2.ZERO
			for q in best["ring"]: c += Vector2(q[0], q[1])
			c /= best["ring"].size()
			# the opening shot (the old map's 5.5 s fly-in): the whole town from high, then down
			# over its most valuable building
			var ext: Array = C.get("source", {}).get("extent", [-800, -800, 800, 800])
			focus = Vector3((float(ext[0]) + float(ext[2])) * 0.5, 0, -(float(ext[1]) + float(ext[3])) * 0.5)
			dist = clampf(maxf(float(ext[2]) - float(ext[0]), float(ext[3]) - float(ext[1])) * 1.4, 1200.0, 6000.0)
			_fly_to(Vector3(c.x, 0, -c.y), 700.0, 0.0, 5.5)
	_select(-1)
	marks.set_parcels(C["parcels"])   # --- buildings: lot outlines
	_lot_cache = {}
	if overlay_mode > 0 or not lens_data.is_empty():
		_build_overlay()
	_build_owned(owned_list)
	_build_marks()
	print("NAMES %d place, %d seams" % [place_labels.size(), C.get("seams", []).size()])


# {t:"signs-d"}: set the changed buildings' items, drop the gone ones, take the page's order when it moved
func _signs_delta(m: Dictionary) -> void:
	var by := {}
	for it in sign_items:
		by[str(it.get("bbl", ""))] = it
	var changed := {}
	for it in m.get("set", []):
		var b := str(it.get("bbl", ""))
		changed[b] = true
		if not by.has(b):
			sign_items.append(it)
		by[b] = it
	for b in m.get("drop", []):
		by.erase(str(b))
	if m.has("order"):
		sign_items = []
		for b in m["order"]:
			if by.has(str(b)): sign_items.append(by[str(b)])
	else:
		var kept := []
		for it in sign_items:
			var b := str(it.get("bbl", ""))
			if by.has(b): kept.append(by[b])
		sign_items = kept
	if life: life.set_signs(sign_items, changed)


# back to the game's menu: the town goes (the next run sends its own, even the same one)
func _clear_city() -> void:
	_close_desk()
	if world:
		world.queue_free()
		world = null
	life = null
	for l in district_labels + near_labels + badges + place_labels + civic_labels:
		l.queue_free()
	district_labels = []; near_labels = []; badges = []; place_labels = []; civic_labels = []
	if seams_mi: seams_mi.mesh = null
	marks_msg = {}
	_build_marks()
	B = []
	by_bbl = {}
	dyn_items = []; finish_items = []; vacancy_items = []; sign_items = []; owned_list = []
	market = {}
	placed_key = ""
	parcel_mid = {}
	proj_key = ""
	hover_i = -1
	if walking: set_walking(false)
	overlay_mi.mesh = null
	if marks:
		marks.set_parcels([]); marks.set_selection([], []); marks.set_hover("")
	_select(-1)
	_build_owned([])
	status.text = ""


func _attach_life(payload: Dictionary) -> void:
	life = preload("res://life.gd").new()
	world.add_child(life)
	_apply_pause.call_deferred()
	life.build(payload)
	life.set_signs(sign_items)
	if not market.is_empty(): life.set_market(market)
	life.set_dyn(dyn_items)


# Picking reads the payload's volumes, with every lot the game changed replaced by what stands there now.
func _rebuild_pick() -> void:
	B = []
	parcel_of = {}
	_build_pick_data()
	var changed := {}
	for it in dyn_items:
		changed[str(it["bbl"])] = it
	B = B.filter(func(x): return not changed.has(str(x["b"]["bbl"])))
	for bbl in changed:
		var p: Dictionary = parcel_of.get(bbl, {})
		if p.is_empty():
			continue
		var it: Dictionary = changed[bbl]
		var r := PackedVector2Array()
		var lo := Vector3(INF, 0, INF)
		var hi := Vector3(-INF, float(it["h"]), -INF)
		for q in p["ring"]:
			var v := Vector2(q[0], -q[1])
			r.append(v)
			lo.x = min(lo.x, v.x); lo.z = min(lo.z, v.y)
			hi.x = max(hi.x, v.x); hi.z = max(hi.z, v.y)
		B.append({"ring": r, "y0": 0.0, "y1": float(it["h"]), "aabb": AABB(lo, hi - lo), "p": p,
			"b": {"bbl": bbl, "cls": it["cls"], "floors": it.get("floors", 1), "year": it.get("year", 2000), "height": it["h"]}})
	by_bbl = {}
	for i in B.size():
		var bbl := str(B[i]["b"]["bbl"])
		if bbl != "":
			if not by_bbl.has(bbl):
				by_bbl[bbl] = []
			by_bbl[bbl].append(i)


# --shot=out.png [--msgs=page_messages.jsonl] [--hover=bbl] [--view=x,y,dist,yaw_deg,tilt] [--time=H] [--month=1..12] [--weather=K] [--tier=0|1|2] [--frames=N]
# Build the city from --payload-file, put the camera there (payload metres: x east, y north),
# save one picture and quit. For checking the look without the game.
func _one_shot(out: String) -> void:
	status.text = ""
	var frames := 12
	var motion := ""
	var eye_range := -1.0
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=")
		if kv.size() < 2:
			continue
		match kv[0]:
			"--view":
				var v := kv[1].split(",")
				focus = Vector3(float(v[0]), 0, -float(v[1]))
				dist = float(v[2])
				if v.size() > 3: yaw = deg_to_rad(float(v[3]))
				if v.size() > 4: pitch_off = float(v[4])
			"--tier":
				apply_tier(int(kv[1]))
			"--graphics":
				apply_graphics(kv[1])   # step 4: low|medium|high|max|extreme|ultra, as the game's setting
			"--frames":
				frames = int(kv[1])
			"--motion":
				motion=kv[1]
			"--eye":
				# --eye=x,y,h,look_x,look_y,look_h (payload metres): an exact camera, no labels
				var v := kv[1].split(",")
				set_process(false)
				for l in district_labels + near_labels + badges + place_labels + civic_labels:
					l.visible = false
				cam.look_at_from_position(Vector3(float(v[0]), float(v[2]), -float(v[1])), Vector3(float(v[3]), float(v[5]), -float(v[4])), Vector3.UP)
				eye_range = cam.global_position.distance_to(Vector3(float(v[3]), float(v[5]), -float(v[4])))
			"--walk":   # --walk=x,y,yaw_deg[,pitch_deg]: stand on the street there
				var w := kv[1].split(",")
				focus = Vector3(float(w[0]), 0, -float(w[1]))
				yaw = deg_to_rad(float(w[2]))
				set_walking(true)
				if w.size() > 3: walk_pitch = deg_to_rad(float(w[3]))
			"--msgs", "--ipc-file":
				# --- buildings: --msgs=<file>: page→Godot messages (a JSON array, or JSONL: one message a line),
				# fed in order through the IPC handler after the world is built ({t:"sel",...}, {t:"owned",...}...)
				var txt := FileAccess.get_file_as_string(kv[1])
				var arr = JSON.parse_string(txt)
				if not (arr is Array):
					arr = []
					for line in txt.split("\n"):
						if line.strip_edges() != "":
							arr.append(JSON.parse_string(line))
				for msg in arr:
					if msg is Dictionary and str(msg.get("t", "")) != "city":
						_on_ipc(JSON.stringify(msg))
			"--hover":
				marks.set_hover(kv[1])   # --- buildings: outline this lot as the one under the pointer
			"--dyn-file":
				# a JSON array of dyn items (dynItems.ts), or {dyn, signs} from tools/life.sh
				var j = JSON.parse_string(FileAccess.get_file_as_string(kv[1]))
				if j is Dictionary:
					_on_ipc(JSON.stringify({"t": "dyn", "items": j.get("dyn", [])}))
					_on_ipc(JSON.stringify({"t": "signs", "items": j.get("signs", [])}))
					if j.has("vacancy"):
						_on_ipc(JSON.stringify({"t": "vacancy", "items": j["vacancy"]}))
					if j.has("market"):
						var mk: Dictionary = j["market"]
						mk["t"] = "market"
						_on_ipc(JSON.stringify(mk))
				elif j is Array:
					_on_ipc(JSON.stringify({"t": "dyn", "items": j}))
			"--pose", "--sim", "--cam":   # the hero (hero.gd): see _hero_shot
				pass
	print("SHOT resolve mode=",get_viewport().scaling_3d_mode," taa=",get_viewport().use_taa," scale=",get_viewport().scaling_3d_scale)
	if eye_range > 0.0:
		_set_map_lighting_range(eye_range)
	_hero_shot()
	# A staged district can span more dirty cells than --frames. Finish
	# those meshes before the shot without changing the live frame budget.
	if world:
		world.rebuild_due_cells(false)
	for i in frames:
		await get_tree().process_frame
	# --- buildings step: never shoot from inside a building (world.eye_outside warns and nudges)
	if world and world.has_method("eye_outside"):
		var at := cam.global_position
		var fix: Vector3 = world.eye_outside(at, -cam.global_transform.basis.z)
		if fix != at:
			set_process(false)
			cam.look_at_from_position(fix, fix - cam.global_transform.basis.z, Vector3.UP)
			for i in 2:
				await get_tree().process_frame
	# --- end buildings step
	var img := get_viewport().get_texture().get_image()
	if img:   # headless runs (--trace) have no picture
		img.save_png(out)
		print("SHOT saved ", out)
	if OS.get_cmdline_user_args().has("--shot-tris"):
		_tri_report()
	# what the frame cost to draw, counted (not timed): the same on any machine
	print("SHOT draw calls %d, objects %d, primitives %d, static memory %d MB, video memory %d MB" % [
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME),
		int(Performance.get_monitor(Performance.MEMORY_STATIC) / 1048576.0),
		int(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) / 1048576.0)])
	if motion in ["pan","push"]:
		# Move before the next render, then wait for that exact frame.
		# Keep TAA history alive across samples. No simulated traffic.
		var origin := cam.global_transform
		var step := origin.basis.x*0.23 if motion=="pan" else -origin.basis.z*1.35
		for i in 13:
			cam.global_position=origin.origin+step*i
			await RenderingServer.frame_post_draw
			var path := out.get_basename()+"-%02d.png"%i
			if get_viewport().get_texture().get_image().save_png(path)!=OK:
				push_error("Motion capture failed "+path)
			print("MOTION ",motion," ",i," ",cam.global_position," fov=",cam.fov)
	get_tree().quit()


# Pictures of the hero in walk mode (after --walk=x,y,yaw_deg):
#   --pose=<anim>,<seconds>         hold one frame of one animation
#   --sim=<secs>,<key+key>[;<secs>,<keys>...]  run the controller with keys held (W A S D jump swing walk)
#   --cam=<yaw_deg>,<pitch_deg>[,zoom]   where the camera looks from
func _hero_shot() -> void:
	if not hero or not hero.active:
		return
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=")
		if kv.size() < 2:
			continue
		var v := kv[1].split(",")
		match kv[0]:
			"--cam":   # f<deg>: from the hero's back, turned by deg (set after the run, below)
				if v[0].begins_with("f"):
					if v.size() > 2: hero.cam_zoom = float(v[2])
					continue
				yaw = deg_to_rad(float(v[0]))
				walk_pitch = deg_to_rad(float(v[1])) if v.size() > 1 else walk_pitch
				if v.size() > 2: hero.cam_zoom = float(v[2])
			"--sim":   # segments: secs,keys;secs,keys...
				for seg in kv[1].split(";"):
					var sv := seg.split(",")
					var keys: Array = Array(sv[1].split("+")) if sv.size() > 1 and sv[1] != "" else []
					hero.simulate(float(sv[0]), keys, yaw)
			"--pose":
				hero.frozen = true
				hero.pose(v[0], float(v[1]) if v.size() > 1 else 0.0)
	hero.frozen = true
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--cam=f"):   # after a run, look from behind wherever the hero went
			var v := a.split("=")[1].split(",")
			yaw = hero.facing + deg_to_rad(float(v[0].trim_prefix("f")))
			walk_pitch = deg_to_rad(float(v[1])) if v.size() > 1 else walk_pitch


# ------------------------------------------------------------------ pins and the map filter (mapMarks.ts)
# FOR SALE, pinned over the roof as the old map did (src/map/style.ts bw-forsale): red a
# building on the tape, green vacant land, violet a motivated seller; a white ring so it
# reads on stone and glass. ONE FIRM (the map's firm filter): an orange pin on each deed,
# an orange ring on each crane. Pins lie flat and keep the old circles' size in pixels at
# each zoom. THE FILTER (Book / Cranes / one firm) dims everything else, without hiding it.
var marks_msg: Dictionary = {}
var pin_mm: Array = []          # [halo MultiMeshInstance3D, fill MultiMeshInstance3D]
var pin_list: Array = []        # [position, fill colour, kind]
var pin_zoom := -99.0
var filter_mi: MeshInstance3D

const SALE_COL := {"built": Color("#c8452f"), "land": Color("#3f7f4c"), "offmkt": Color("#7d6a9c")}

func _interp(z: float, stops: Array) -> float:   # MapLibre ["interpolate", ["linear"], ["zoom"], z0, v0, ...]
	if z <= stops[0]: return stops[1]
	for i in range(0, stops.size() - 2, 2):
		if z <= stops[i + 2]:
			return lerpf(stops[i + 1], stops[i + 3], (z - stops[i]) / (stops[i + 2] - stops[i]))
	return stops[stops.size() - 1]


# a flat disc (inner 0) or ring (inner > 0) of radius 1, facing up
func _pin_layer(prio: int, inner: float) -> MultiMeshInstance3D:
	var v := PackedVector3Array()
	var N := 24
	for k in N:
		var a0 := TAU * k / N; var a1 := TAU * (k + 1) / N
		var o0 := Vector3(cos(a0), 0, sin(a0)); var o1 := Vector3(cos(a1), 0, sin(a1))
		if inner <= 0.0:
			v.append_array([Vector3.ZERO, o1, o0])
		else:
			v.append_array([o0 * inner, o1, o0, o0 * inner, o1 * inner, o1])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	var disc := ArrayMesh.new()
	disc.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.vertex_color_use_as_albedo = true
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.disable_fog = true
	mat.render_priority = prio
	mat.vertex_color_is_srgb = true
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	disc.surface_set_material(0, mat)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = disc
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)
	return mi


func _build_marks() -> void:
	if pin_mm.is_empty():
		pin_mm = [_pin_layer(3, 0.74), _pin_layer(4, 0.0)]
		filter_mi = MeshInstance3D.new()
		add_child(filter_mi)
	pin_list = []
	if not B.is_empty():
		for e in marks_msg.get("sale", []):
			var at := _anchor(str(e[0]))
			if at != Vector3.INF:
				pin_list.append([at + Vector3(0, 1.5, 0), SALE_COL.get(str(e[1]), SALE_COL["built"]), "sale"])
		for e in marks_msg.get("firm", []):
			var at := _anchor(str(e[0]))
			if at != Vector3.INF:
				pin_list.append([at + Vector3(0, 1.8, 0), Color("#f07a12"), str(e[1])])
	pin_zoom = -99.0
	_size_pins()
	# the filter: kept lots stay, the rest go dim; one firm lit orange, your book gold
	filter_mi.mesh = null
	var keep = marks_msg.get("keep")
	if keep == null or B.is_empty():
		return
	var kept := {}
	for b in keep: kept[str(b)] = true
	var lit: Dictionary = marks_msg.get("lit", {})
	var shade := Color(0.02, 0.02, 0.03, 1.0 - float(marks_msg.get("dim", 0.55)))
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n := 0
	for i in B.size():
		var bbl := str(B[i]["b"]["bbl"])
		if kept.has(bbl):
			if lit.has(bbl):
				_prism_arrays(st, i, 0.3, Color(1.0, 0.5, 0.08, 0.5) if lit[bbl] == "firm" else Color(1.0, 0.8, 0.25, 0.42))
				n += 1
			continue
		_prism_arrays(st, i, 0.3, shade)
		n += 1
	if n == 0:
		return
	filter_mi.mesh = st.commit()
	var mat := _flat_material(1.0)
	mat.disable_fog = true
	mat.vertex_color_is_srgb = true
	filter_mi.material_override = mat


func _size_pins() -> void:
	if pin_mm.is_empty() or cam == null:
		return
	var z := _map_zoom()
	if absf(z - pin_zoom) < 0.02:
		return
	pin_zoom = z
	var mpp := _mpp()
	var show_sale := z >= 11.5
	var halo: MultiMesh = pin_mm[0].multimesh
	var fill: MultiMesh = pin_mm[1].multimesh
	var list := pin_list.filter(func(e): return e[2] != "sale" or show_sale)
	halo.instance_count = list.size()
	fill.instance_count = list.size()
	for k in list.size():
		var e: Array = list[k]
		var r_h: float; var r_f: float; var c_h := Color(1, 1, 1, 0.9); var c_f: Color = e[1]
		if e[2] == "sale":
			r_h = _interp(z, [12, 3.4, 14, 5.6, 17, 11]) + _interp(z, [12, 1.2, 17, 2.6]) * 0.5
			r_f = _interp(z, [12, 2.2, 14, 3.8, 17, 7.5])
		else:
			r_h = _interp(z, [11, 5, 14, 8, 17, 14]) + _interp(z, [11, 1.6, 17, 3]) * 0.5
			r_f = _interp(z, [11, 3.6, 14, 6, 17, 11])
			if e[2] == "crane":   # a crane: the orange ring alone, no dot
				c_h = Color("#f07a12"); c_f = Color(0, 0, 0, 0)
		halo.set_instance_transform(k, Transform3D(Basis.from_scale(Vector3(r_h * mpp, 1, r_h * mpp)), e[0]))
		halo.set_instance_color(k, c_h)
		fill.set_instance_transform(k, Transform3D(Basis.from_scale(Vector3(r_f * mpp, 1, r_f * mpp)), e[0]))
		fill.set_instance_color(k, c_f)


# DISPLAY: windowed or fullscreen (the game's Settings, {t:"display",mode}; F11 toggles them). Rebuilt
# 2026-12-17: the owner found both earlier fullscreens (a hand-placed frameless window, and Godot's exclusive
# fullscreen) broken in different ways, so there is one fullscreen, Godot's own WINDOW_MODE_FULLSCREEN: on
# Windows a borderless window over the whole screen, one pixel taller so Windows does not turn it into an
# exclusive surface. After every change (and any resize) _fit_window gives the root window the size the OS
# reports and rebuilds the 3D buffers (the city once drew in a box of half the screen without it); the
# WINDOW line logs every size involved. Old saved values ("borderless", "exclusive") mean fullscreen.
var display := "windowed"
var windowed_rect := Rect2i()
var display_at := -100000
func set_display(mode: String) -> void:
	if mode == "borderless" or mode == "exclusive":
		mode = "fullscreen"
	if not ["windowed", "fullscreen"].has(mode):
		return
	# a mode already on is not applied again (the page re-sends its setting when it reloads), and a change
	# within half a second of the last is dropped (one F11 can arrive twice: the window's own key and the
	# web view's forwarded copy)
	var now := Time.get_ticks_msec()
	if mode == display or now - display_at < 500:
		print("WINDOW %s ignored (now %s, %d ms after the last change)" % [mode, display, now - display_at])
		return
	display_at = now
	if mode == "fullscreen":
		if DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_WINDOWED:
			windowed_rect = Rect2i(DisplayServer.window_get_position(), DisplayServer.window_get_size())
		DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_BORDERLESS, false)
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN)
	else:
		DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
		DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_BORDERLESS, false)
		if windowed_rect.size.x > 0:
			DisplayServer.window_set_size(windowed_rect.size)
			DisplayServer.window_set_position(windowed_rect.position)
	display = mode
	_fit_window(true)


func toggle_fullscreen() -> void:
	set_display("windowed" if display != "windowed" else "fullscreen")


var fitting := false
var fit_again := false
var fit_tries := 0
func _fit_window(nudge := false) -> void:
	# a resize that lands while one is being fitted is not dropped: it is fitted after (owner's PC,
	# 2026-12-18: maximised or fullscreen, the city stayed drawn at the old 1280x720 in the top-left
	# corner; Windows can finish a mode change several frames late, after the size was read)
	if fitting:
		fit_again = true
		return
	fitting = true
	fit_again = false
	var win := get_window()
	var os_size := DisplayServer.window_get_size()
	# wait until the OS size has held still for 3 frames (up to ~1 s), then fit to it
	var still := 0
	for i in 60:
		await get_tree().process_frame
		var now_size := DisplayServer.window_get_size()
		still = still + 1 if now_size == os_size else 0
		os_size = now_size
		if still >= 3:
			break
	if win.size != os_size:
		win.size = os_size
	var vp := get_viewport()
	var sc := vp.scaling_3d_scale
	vp.scaling_3d_scale = sc + 0.01
	await get_tree().process_frame
	vp.scaling_3d_scale = sc
	fitting = false
	var off := DisplayServer.window_get_size() != os_size or Vector2i(vp.get_visible_rect().size) != os_size
	fit_tries = fit_tries + 1 if off else 0
	if (fit_again or off) and fit_tries < 5:
		print("WINDOW fit again: os %s, viewport %s" % [DisplayServer.window_get_size(), vp.get_visible_rect().size])
		_fit_window.call_deferred()
	var scr := DisplayServer.window_get_current_screen()
	print("WINDOW %s mode %d: os window %s at %s, Window %s, viewport %s, screen %s scale %.2f dpi %d, content scale %s/%s, 3D scale %.2f" % [
		display, DisplayServer.window_get_mode(), os_size, DisplayServer.window_get_position(), win.size,
		vp.get_visible_rect().size, DisplayServer.screen_get_size(scr), DisplayServer.screen_get_scale(scr),
		DisplayServer.screen_get_dpi(scr), win.content_scale_size, win.content_scale_factor, vp.scaling_3d_scale])


# --shot-tris: the triangles the scene holds, by owner (the script of the nearest scripted parent)
# and kind, counting a MultiMesh's instances; a check of what a frame has to draw
func _tri_report() -> void:
	var by := {}
	var stack: Array = [get_tree().root]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		for c in n.get_children():
			stack.append(c)
		var mesh: Mesh = null
		var k := 1
		if n is MeshInstance3D:
			mesh = n.mesh
		elif n is MultiMeshInstance3D and n.multimesh:
			mesh = n.multimesh.mesh
			k = n.multimesh.visible_instance_count if n.multimesh.visible_instance_count >= 0 else n.multimesh.instance_count
		if mesh == null or not (n as Node3D).is_visible_in_tree():
			continue
		# only what this frame draws: inside the view and the node's draw distance
		var gi := n as GeometryInstance3D
		var box: AABB = gi.global_transform * gi.get_aabb()
		var d := cam.global_position.distance_to(box.get_center())
		if (gi.visibility_range_end > 0.0 and d > gi.visibility_range_end) or d < gi.visibility_range_begin:
			continue
		var inside := true
		for pl in cam.get_frustum():
			if pl.distance_to(box.get_support(-pl.normal)) > 0.0:
				inside = false
				break
		if not inside:
			continue
		var t := 0
		for si in mesh.get_surface_count():
			var a := mesh.surface_get_arrays(si)
			t += (a[Mesh.ARRAY_INDEX].size() if a[Mesh.ARRAY_INDEX] != null else a[Mesh.ARRAY_VERTEX].size()) / 3
		var p := n.get_parent()
		while p and p.get_script() == null:
			p = p.get_parent()
		var who: String = (p.get_script().resource_path.get_file() if p else "?") + ":" + n.get_class() + ":" + (mesh.resource_name if mesh.resource_name != "" else "%d tris" % t)
		if not by.has(who):
			by[who] = [0, 0, 0.0]
		by[who][0] += 1
		by[who][1] += t * k
		by[who][2] = maxf(by[who][2], n.visibility_range_end)
	var keys := by.keys()
	keys.sort_custom(func(a, b): return by[a][1] > by[b][1])
	for key in keys:
		print("TRIS %-40s nodes %6d  triangles %10d  range_end %.0f" % [key, by[key][0], by[key][1], by[key][2]])
