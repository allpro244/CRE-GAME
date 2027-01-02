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

var transit := preload("res://transit.gd").new()
var web: Control
var ui_over := false
var typing := false
var owned_mi: MeshInstance3D
var last_hover := ""
var fly_from := {}
var fly_to := {}
var fly_t := 1.0
var fly_dur := 0.9
var status: Label
var desk_view: SubViewport
var desk_cards: SubViewport     # the pictures on its cards

func _close_desk() -> void:
	if desk_view: desk_view.queue_free()
	desk_view = null
	_close_cards()

# (on their own: the large view comes and goes while the cards are still being drawn)
func _close_cards() -> void:
	if desk_cards: desk_cards.queue_free()
	desk_cards = null

var world: Node3D
var dyn_items: Array = []
var dyn_book := ""            # the campaign they are of
var life: Node3D                 # traffic, people, signs (life.gd), under the world
var finish_items: Array = []
var vacancy_items: Array = []
var sign_by: Dictionary = {}   # bbl -> its signs item, as the page last sent it
var market: Dictionary = {}      # lifeItems.ts marketItem: how busy the streets are
var owned_list: Array = []
var owned_status: Dictionary = {}   # --- buildings: bbl -> {listed, distress} (the parapet's state)
var placed := false
var placed_key := ""           # the town the camera was placed for (name|seed)
var eng                          # the native engine for the page (engine_link.gd; on by default, off with --ts-engine)
var crash = null                 # the report when the game ends badly (crash_report.gd)
var marks: Node3D                # --- buildings: lot outlines (lot_marks.gd): the chosen site, white, and the lot under the pointer
var sound: Node                  # the town's sound, the music and the short ones (sound.gd)
var pcb = null                   # the PC benchmark (bench.gd), with --pcbench
var page_watch = null            # whether the page is alive (page_watch.gd)
var game_mark := ""              # the page's last word on its game
var game_back := ""              # the same, of a page that died, for the one opened after it
var same_city := false           # the page was opened again under a standing city: it is not built twice
# The web view forwards clicks but its mouse-move events carry no movement, so a
# drag is read from the OS cursor while a button is held.
var last_os := Vector2i.ZERO
var drag_acc := 0.0


func _ready() -> void:
	crash = preload("res://crash_report.gd").new()     # (first: a game that dies while it opens is reported too)
	add_child(crash)
	crash.begin(self)
	game_names = true   # the old map's label rules (city.gd _place_names), not the prototype's
	super._ready()
	# Until the start screen covers it the window is bare sky, and these cannot change a pixel of that: they wait for
	# a town. Made here, their ~600 MB of buffers came back off the card but not out of the blocks Godot keeps.
	resting = true
	atmo.set_tier(tier, ["ao", "gi", "ssr", "fog"])
	RenderingServer.directional_shadow_atlas_set_size(256, true)
	transit.camera = cam
	get_tree().process_frame.connect(LongFrames.close)
	add_child(transit)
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
	else:     # (the benchmark times the town, and in silence)
		sound = preload("res://sound.gd").new()
		sound.host = self
		add_child(sound)
	# --- buildings: lot outlines
	marks = preload("res://lot_marks.gd").new()
	add_child(marks)
	# --- end buildings
	if not OS.get_cmdline_user_args().has("--no-fit"):   # (dev: --no-fit leaves the old behaviour, to compare)
		get_window().size_changed.connect(_queue_fit)
		get_window().dpi_changed.connect(_queue_fit)
		# The export starts maximised. Its first resize can precede _ready.
		_queue_fit()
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
	status = Label.new()   # a line in a white box in the middle, as the panels' own boxes look (gone while it is empty)
	status.add_theme_font_override("font", name_face())
	status.add_theme_font_size_override("font_size", 16)
	status.add_theme_constant_override("line_spacing", 6)
	status.add_theme_color_override("font_color", Color("1b2129"))
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var box := StyleBoxFlat.new()
	box.bg_color = Color.WHITE
	box.border_color = Color("d9d9d4")
	box.set_border_width_all(1)
	box.set_corner_radius_all(2)
	box.content_margin_left = 24.0; box.content_margin_right = 24.0
	box.content_margin_top = 16.0; box.content_margin_bottom = 16.0
	status.add_theme_stylebox_override("normal", box)
	status.set_anchors_preset(Control.PRESET_CENTER)
	status.grow_horizontal = Control.GROW_DIRECTION_BOTH
	status.grow_vertical = Control.GROW_DIRECTION_BOTH
	status.text = "Loading"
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
		push_error("the web view add-on did not load (godot_wry)")
		status.text = "The game's panels cannot open: a file is missing.\nExtract the whole zip into one folder, then start the game from there."
		return
	# Each part of a long answer reaches the page as a script (_send_raw), and Chrome keeps the scripts it compiled,
	# text and all, through several collections: the page grew to 4 GB of old states and died. Its cache is off
	# (test/page-parts.mjs). WebView2 adds these to the add-on's own arguments.
	OS.set_environment("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", (OS.get_environment("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") + " --js-flags=--no-compilation-cache").strip_edges())
	if pcb == null:                  # (the benchmark must see a dead page as a failure)
		page_watch = preload("res://page_watch.gd").new(_page_died)
	_open_page(layer)
	if OS.get_name() == "Windows":
		get_window().focus_entered.connect(_queue_fit)


# The panels' page. `back`: the one before it died, and this one is to put its game back (src/state/pageBack.ts).
func _open_page(layer: Node, back := false) -> void:
	web = ClassDB.instantiate("WebView")
	web.set("full_window_size", true)
	web.set("transparent", true)
	web.set("forward_input_events", true)
	web.set("devtools", OS.is_debug_build() or _flag("--dev"))
	web.set("autoplay", true)
	web.set("data_directory", ProjectSettings.globalize_path("user://webview"))
	# the page answers its reads and actions in its own Rust (the interface switch; the typed WebAssembly beside the
	# page) by default, as the browser game does (src/engine/rustSetting.ts RUST_DEFAULT); --ts-page plays the panels
	# in TypeScript (?rust=off). The month itself runs natively here unless --ts-engine (engine_link.gd).
	var query: Array = []
	if _flag("--ts-page"): query.append("rust=off")
	if pcb: query.append(pcb.page_query())
	if back: query.append("back=1")
	if _flag("--dev"): query.append("dev=1")
	web.set("url", "res://ui/index.html" + ("?" + "&".join(query) if not query.is_empty() else ""))
	web.connect("ipc_message", _on_ipc)
	layer.add_child(web)
	web.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	if page_watch:
		page_watch.watch(web, web.get("data_directory"))


# The page died (page_watch.gd): the city stands, the engine holds the game, and a new page goes on with it. What the
# dead one had asked the engine is still done, and its answers go nowhere (the new page counts its calls from 1 again).
func _page_died(keep: bool) -> void:
	if crash: crash.page_died("it is opened again" if keep else "it dies every time, so it stays closed")
	var layer := web.get_parent()
	web.queue_free()
	web = null
	eng.pending.clear()
	ui_over = false; typing = false; drag_l = false; drag_r = false; page_ptr = false
	walk_keys = []; watch = []
	set_walking(false)
	_close_desk()
	# what the new page starts without, and so never says: a map lens, a lot picked
	lens_mode = "none"; transit.enabled = false
	sel_i = -1
	sel_site = []
	if marks: marks.set_selection([])
	_say("The panels stopped. Opening them again" if keep else "The panels stopped again and again, so they stay closed.\nClose the game and start it again: Continue opens your last save.")
	if not keep:
		return
	game_back = game_mark
	held = []
	same_city = world != null or raising
	await get_tree().process_frame
	await get_tree().process_frame
	_open_page(layer, true)
	_queue_fit()


# What the player is told where there are no panels to tell it.
func _say(text: String) -> void:
	status.text = text
	status.visible = text != "" and not photo


# A player-facing switch, given after `--` (Godot's user arguments) or before it: `"Broadway and Wall.exe" --ts-engine`
# and `"Broadway and Wall.exe" -- --ts-engine` both work (the owner's first Windows run passed it without `--`, and it
# was ignored). Godot keeps an argument it does not know among its own (OS.get_cmdline_args), so both lists are read.
func _flag(name: String) -> bool:
	return OS.get_cmdline_user_args().has(name) or OS.get_cmdline_args().has(name)


# A message already written as JSON (the engine thread's {t:"eng-r"} answers): posted as it is. A part of a long
# answer (engine-gd answer.rs, ASCII alone) goes in the page's own script as the object it is: `post_message` would
# write the whole text again as a string inside a string here, and the page would parse it twice.
func _send_raw(s: String) -> void:
	if pcb:
		pcb.note_out("eng-r", s.length())
	if web:
		if s.begins_with('{"t":"eng-part"') and web.has_method("eval"):
			web.call("eval", "document.dispatchEvent(new CustomEvent('message',{detail:" + s + "}))")
		else:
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
		ws_peer.outbound_buffer_size = 256 * 1024 * 1024    # (two months of a large town at once are 73 MB; what does not fit is lost without a word)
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
	if page_watch and page_watch.hear(msg):
		return
	var t0 := Time.get_ticks_usec()
	if crash: crash.heard(msg)
	# the native engine's calls go to its thread unparsed (engine_link.gd handle_raw; the page writes them starting so)
	if msg.begins_with('{"t":"eng","id":') and eng.handle_raw(msg):
		LongFrames.add("page eng", t0)
		if pcb:
			pcb.note_in("eng", msg.length(), (Time.get_ticks_usec() - t0) / 1000.0)
		return
	var m = JSON.parse_string(msg)
	if typeof(m) != TYPE_DICTIONARY:
		return
	_on_ipc_msg(msg, m)
	if m.get("t") != "city":   # (a town being built is behind the start screen)
		LongFrames.add("page " + str(m.get("t", "")), t0)
	# the benchmark: every page message's size and the time it took here (parse and handling)
	if pcb:
		pcb.note_in(str(m.get("t", "")), msg.length(), (Time.get_ticks_usec() - t0) / 1000.0)


# "eng-ready", with the dead page's last mark until the new page has one of its own
func _engine_ready() -> Dictionary:
	var m: Dictionary = eng.ready_message()
	if game_back != "": m["back"] = game_back
	return m


func _on_ipc_msg(msg: String, m: Dictionary) -> void:
	if OS.is_stdout_verbose() or _flag("--ipc-log"):
		print("PAGE> ", msg.left(160))
	if raising and str(m.get("t", "")) not in NOT_OF_THE_TOWN:
		_hold(msg, m)
		return
	match str(m.get("t", "")):
		"deskClose":
			if desk_view: desk_view.queue_free()
			desk_view = null
		"deskCardsClose":
			_close_cards()
		"deskPreview":
			if not world:
				_send({"t":"deskFrame","id":m.id})
				return
			if not desk_view:
				desk_view = preload("res://desk_preview.gd").new()
				add_child(desk_view)
				desk_view.setup(world,env)
			desk_view.capture(m,world,sun,_send)
		"deskCards":
			if not world: return
			if not desk_cards:
				desk_cards = preload("res://desk_preview.gd").new()
				add_child(desk_cards)
				desk_cards.setup(world,env)
			desk_cards.deal(m.cards,world,sun,_send)
		"ui":
			ui_over = bool(m["over"])
		"ptr":
			if walk_flying and str(m.get("k", "")) in ["down", "wheel"]: walk_skip()
			_page_ptr(m)
		"walkKeys":
			walk_paged = true
			if walking:
				walk_keys = [] if typing else m.get("keys", [])
				walk_page = bool(m.get("here", true))
				walk_away = not walk_page
				walk_desk = bool(m.get("desk", false))
		"look":
			if walking: walk_look(float(m.get("x", 0.0)), float(m.get("y", 0.0)))
		"walkHold":
			walk_paged = true
			walk_hold = walking and bool(m.get("on", false))
			if walk_hold: hover_i = -1
		"walkUse":
			if walking: _walk_use()
		"walkView":
			if walking: walk_view()
		"walkRide":
			if walking: walk_ride()
		"walkReset":
			if walking: walk_reset()
		"typing":
			typing = bool(m["on"])
			if typing:
				walk_keys.clear()
		"phase":
			# the game's own start flow: the status text goes once play starts
			if page_phase == "" and world == null: _load_ahead()
			page_phase = str(m.get("phase", ""))
			if page_phase == "playing":
				_say("")
				if raising: _let_go()   # (the page waited a minute on a town that had stopped)
				settle_of = 0
				get_viewport().disable_3d = false
				_open_on_town()
			if not raising: _rest_view(page_phase != "playing" and world == null)
		"clear":
			_watch_end()
			_clear_city()
			_rest_view(true)
		"pause":
			paused = bool(m.get("on", false))
			_apply_pause()
		"sound":
			if sound: sound.tell(m)
		"cue":
			if sound: sound.cue(str(m.get("id", "")))
		"photo":
			# photo frame: Godot's own captions go with the game's chrome
			photo = bool(m.get("on", false))
			captions_off = photo
			_say(status.text)
			marks.visible = not photo   # and the lines round lots and the gold on roofs: a picture is of the town
			if not photo:
				_photo_lens(false)
		"orbitLens":
			var degrees := float(m.get("degrees", 72))
			if degrees in [72.0, 38.0, 20.0]:
				orbit_lens = degrees
				proj_key = ""
		"photoLens":
			_photo_lens(bool(m.get("tele", false)))
		"watch":
			# the lots the page pins chips to (Badges, the callout, EventPops): their places on
			# screen come back as {t:"proj"} whenever the camera moves
			watch = m.get("bbls", [])
			proj_key = ""
		"ready":
			_say("")
			_send(_engine_ready())
			if OS.get_cmdline_user_args().has("--ipc-test"):
				_self_test()
		"eng-hello":
			# the page's engine client asks once it listens, so a missed "eng-ready" is sent again
			_send(_engine_ready())
		"game":
			# what the engine's state is worth, for the page after this one (src/state/pageBack.ts)
			game_mark = msg
			game_back = ""
		"eng-reads":
			eng.handle_reads(m.calls)
		"eng":
			eng.handle(m)
		"eng-month", "eng-log":
			# where the page's month ran (native, or why not) and its own Rust's state: printed always, one line each
			print("PAGE> ", JSON.stringify(m).left(240))
		"sel":
			var b = m.get("bbl")
			var parts: Array = by_bbl.get(str(b), []) if b != null else []
			sel_i = parts[0] if not parts.is_empty() else -1
			# Vacant lots have no building index. Use the deeds for the ground rim.
			var site: Array = m.get("site", [b]) if b != null else []
			_mark_site(site)
		"siteWatch":
			var bbl := str(m.get("bbl", ""))
			_watch_end()
			if bbl != "" and world and marks: _watch_site(bbl, bool(m.get("lapse", false)), float(m.get("off", 0.0)))
			_say_watch()
		"stand":
			if walking or world == null or marks == null:
				if float(m.get("band", 0.0)) > 0.0: _no_outline(m.get("bbl"))
				return
			_stand(str(m["bbl"]) if m.get("bbl") != null else "", float(m.get("left", 0.0)), float(m.get("top", 0.0)), bool(m.get("cut", false)), float(m.get("band", 0.0)))
		"fly":
			if walking: return     # (a panel opened on the street: the person stays where they are)
			if not watched.has("still"): _watch_end()     # (beside a page the map's camera goes there underneath)
			_fly(str(m.get("bbl", "")), float(m.get("off", 0.0)))
		"fit":
			set_walking(false)
			_watch_end()
			_fit(m.get("bbls", []), float(m.get("off", 0.0)))
		"walk":
			set_walking(bool(m.get("on", not walking)))
		"walkTo":      # "Street view" on a building or a lot, or a place on the corner map (metres east, north)
			_walk_there(str(m.get("bbl", "")), Vector2(m["x"], -m["y"]) if m.has("x") else Vector2.INF)
		"walkSkip":
			walk_skip()
		"drop":
			_drop_msg(m)
		"lens":
			transit.enabled = m.get("lens") == "demand" and m.get("transit", true)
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
			_raise_city(m["city"])
		"city-up?":
			_say_when_up()
		"bench-seg", "bench-cam", "bench-save", "bench-click", "bench-spots", "bench-view", "bench-part":
			if pcb: pcb.handle(m)
		"sky":
			# the game's month and weather (step 4, light): atmosphere.gd
			if atmo:
				atmo.set_sky(m)
		"graphics":
			# the game's Graphics setting (step 4, light): city.gd apply_graphics
			if resting and world == null and GRAPHICS.has(str(m.get("q", ""))):   # no town: only noted, _apply_city puts it on
				graphics = str(m["q"])
				graphics_overrides = m.get("overrides", {})
				tier = int(GRAPHICS[graphics][0])
				# (but the look at once: the first town is built for the one the player has)
				if not atmo.PhotoLook.told: atmo.set_photo("photo" not in graphics_overrides.get("disabled", []))
			else:
				apply_graphics(str(m.get("q", "")), m.get("overrides", {}))
		"toggleFullscreen":
			toggle_fullscreen()
		"quit":
			# Quit on the title page and in the menu (Escape). The page has saved by now; the same goodbye as the window's own X
			get_tree().root.propagate_notification(NOTIFICATION_WM_CLOSE_REQUEST)
			get_tree().quit()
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
			sign_by = {}
			for it in m.get("items", []): sign_by[str(it.get("bbl", ""))] = it
			if life: life.set_signs(sign_by.values())
		"signs-d":
			# only the buildings whose signs changed (lifeItems.ts signMessage): the rest are kept as they were
			_signs_delta(m)
		"market":
			market = m
			if life: life.set_market(market)
		"dyn":
			dyn_items = m.get("items", [])
			dyn_book = str(m.get("of", ""))
			if world:
				world.set_dyn(dyn_items, dyn_book)
				_rebuild_pick()
				if lens_data.get("lens") in ["sites", "demandSites"]:
					_build_lens()
				_build_owned(owned_list)   # --- buildings: the gold follows a delivered or cleared building
				_build_marks()
				_stand_again()
			if life: life.set_dyn(dyn_items)


func _select(i: int) -> void:
	# The desktop page owns the card. Never draw the prototype's building prism.
	sel_i = i
	_mark_site([B[i]["b"]["bbl"]] if i >= 0 else [])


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
	var bbl: String = marks.lot_at(Vector2(p.x, p.z))
	return marks.roots.get(bbl, bbl)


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


func _input(e: InputEvent) -> void:
	if e is InputEventKey and e.keycode == KEY_F11:
		get_viewport().set_input_as_handled()
		if e.pressed and not e.echo:
			toggle_fullscreen()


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
		if e.pressed and not e.echo and e.keycode == KEY_F2 and not typing:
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
	if tele and photo and not walking and orbit_lens == 72.0 and orbit_mix == 0.0:
		if _pre_photo_fov == 0.0:
			_pre_photo_fov = cam.fov
		cam.fov = 38.0
	elif _pre_photo_fov > 0.0:
		cam.fov = _pre_photo_fov
		_pre_photo_fov = 0.0

var fps_t := 0.0

# WebView2 input and eng.poll() share the main loop. Throttling that loop to
# 12 Hz adds up to 83 ms per round trip, sometimes several times per click.
# Only throttle the city viewport. The Build desk has its own SubViewport.
const UI_MAX_FPS := 240
const PAUSED_CITY_HZ := 12
const WATCHED_CITY_HZ := 30      # (while the player follows a building site, whatever the clock does)
const FLYING_CITY_HZ := 60       # (on its way to a building beside a page, and back)
var city_draw_due_us := 0

func _apply_pause() -> void:
	if life:
		life.process_mode = Node.PROCESS_MODE_DISABLED if paused else Node.PROCESS_MODE_INHERIT
	var hz := int(round(DisplayServer.screen_get_refresh_rate()))
	if paused:
		Engine.max_fps = mini(hz, UI_MAX_FPS) if hz > 0 else UI_MAX_FPS
		city_draw_due_us = 0
	else:
		Engine.max_fps = 0 if (pcb and pcb.uncapped()) or hz <= 0 else hz
		RenderingServer.viewport_set_update_mode(get_viewport().get_viewport_rid(), RenderingServer.VIEWPORT_UPDATE_ALWAYS)


var city_drawn := true      # is the city drawn in this frame? (paused it is not in most)
func _update_paused_city(now_us: int) -> void:
	city_drawn = true
	# (the clock stands still, but the car the player is at does not, nor the traffic that has him or a car he left in its way)
	var at_a_car: bool = walking and ride and ride.moving()
	if life: life.process_mode = Node.PROCESS_MODE_INHERIT if at_a_car or (life.flow and life.flow.live.flow and life.flow.live.wanted()) else Node.PROCESS_MODE_DISABLED
	if at_a_car:
		RenderingServer.viewport_set_update_mode(get_viewport().get_viewport_rid(), RenderingServer.VIEWPORT_UPDATE_ALWAYS)
		city_draw_due_us = 0
		return
	if now_us < city_draw_due_us:
		city_drawn = false
		return
	RenderingServer.viewport_set_update_mode(get_viewport().get_viewport_rid(), RenderingServer.VIEWPORT_UPDATE_ONCE)
	city_draw_due_us = now_us + int(1000000.0 / (FLYING_CITY_HZ if watch_left > 0.0 or watched.get("still", 1.0) < 1.0 or watched.has("leave") else WATCHED_CITY_HZ if _touring() else PAUSED_CITY_HZ))


const LongFrames := preload("res://long_frames.gd")

func _process(delta: float) -> void:
	var t := Time.get_ticks_usec()
	_frame_work(delta)
	LongFrames.add("camera and labels", t)


func _frame_work(delta: float) -> void:
	city_drawn = true
	if paused:
		_update_paused_city(Time.get_ticks_usec())
	if ws_server: _ws_poll()     # DEV BRIDGE
	eng.poll()
	if page_watch: page_watch.poll(delta)
	if raising or page_phase == "generating": _say_how_far()
	if not ahead_next.is_empty(): _ask_ahead()
	_project(delta)
	transit.visible = not walking and not captions_off
	beside_page = watched.has("still") and not watched.has("leave")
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
	if world: world.sites.resting = paused and not _touring()
	if walking and watched.has("still"):     # (the walk sets off from here, and has its own lens)
		if watched.band > 0.0: _no_outline(watched.asked)
		watched = {}
	# (under the front page the camera stays: the page has the tower's outline cut out of it)
	if not watched.is_empty() and watched.get("band", 0.0) <= 0.0 and (walking or drag_l and dragged or drag_r or _camera_keys()): _watch_end()
	super._process(delta)
	if not watched.is_empty() or watch_left > 0.0:
		_watch_step(delta)
		# (city.gd looked under the pointer from the map's own camera)
		if watched.has("still") and hover_t == 0.0 and not ui_over: hover_i = _pick(_mouse_pos())
		camera_by = "the tour of a building site"
		_hold_camera()
		camera_by = CAMERA_ELSEWHERE
	_size_pins()
	marks.point_to_site(cam, not walking and not captions_off and watched.is_empty())
	_drop_step(delta)
	_walk_say(delta)
	var h := ""
	var on_station := transit.hover_at(_mouse_pos() if not ui_over else Vector2(-1000, -1000))
	if drop_at != Vector2.INF: h = last_hover       # (the person being held has the outline)
	elif not ui_over and not on_station and not walk_hold:
		# no building under the pointer: the lot under it, looked up as often as city.gd picks (every 0.1 s)
		h = "" if _touring() else str(B[hover_i]["b"]["bbl"]) if hover_i >= 0 else (_lot_under(_mouse_pos()) if hover_t == 0.0 else last_hover)
	if h != last_hover:
		last_hover = h
		_send({"t": "hover", "bbl": h if h != "" else null})
		marks.set_hover(h)   # --- buildings: the lot under the pointer, outlined white


# WATCHING A BUILDING SITE ({t:"siteWatch",bbl,lapse}): the camera goes slowly round it, over whatever stands between, until the
# player takes it back. With `lapse` a finished building is put up again before them (sites.gd play).
var watched := {}                # {bbl, middle, wide, az, lift, bins, u, from, off}
var watch_left := 0.0            # seconds of the way back to the map camera, from
var watch_last := Transform3D.IDENTITY

func _camera_keys() -> bool:
	if _keys_blocked(): return false
	for k in [KEY_W, KEY_A, KEY_S, KEY_D, KEY_Q, KEY_E]:
		if Input.is_key_pressed(k): return true
	return false


func _camera_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.pressed and e.button_index in [MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]: _watch_end()
	super._camera_input(e)
	# (a quick drag is over before the next frame)
	if e is InputEventMouseMotion and (drag_l and dragged or drag_r): _watch_end()


# (going round a site, and not resting beside a page)
func _touring() -> bool:
	return not watched.is_empty() and not watched.has("still")


func _watch_site(bbl: String, again: bool, off: float) -> void:
	bbl = marks.roots.get(bbl, bbl)
	var lot: PackedVector2Array = world.lot_ring.get(bbl, PackedVector2Array())
	var it: Dictionary = world.dyn.get(bbl, {})
	if it.has("site"): lot = world._ring2(it.site)
	if lot.size() < 3: return
	set_walking(false)
	fly_t = 1.0
	var c: Vector2 = world._centroid(lot)
	var wide := 0.0
	for v in lot: wide = maxf(wide, v.distance_to(c))
	watched = {"bbl": bbl, "middle": c, "wide": wide, "tall": float(it.get("h", 20.0)), "az": yaw, "lift": 0.5, "u": 0.0, "first": true, "way": 1.0, "pace": 0.0,
		"from": cam.global_transform, "lens": cam.fov, "off": off, "bins": world.sites.skyline(bbl, c, 260.0)}
	if again and not world.sites.play(bbl): _send({"t": "lapse-over"})
	elif again:
		if not world.sites.lapsed.is_connected(_lapse_over): world.sites.lapsed.connect(_lapse_over)
		# (what the building wears waits until it stands)
		_build_owned(owned_list.filter(func(b): return str(b) != bbl))
		if life and sign_by.has(bbl): life.change_signs([], [bbl])


func _lapse_over(bbl: String) -> void:
	_send({"t": "lapse-over"})
	_build_owned(owned_list)
	if life and sign_by.has(bbl): life.change_signs([sign_by[bbl]], [])


func _watch_end() -> void:
	if watched.is_empty() or watched.has("leave"): return
	# the map camera takes over where this one looks from
	focus = Vector3(watched.middle.x, 0, -watched.middle.y)
	dist = clampf(cam.global_position.distance_to(focus), 60.0, 900.0)
	yaw = watched.az
	if watched.has("still"):
		dist = clampf(watched.wide * 0.5 / tan(deg_to_rad(36.0)), 60.0, 900.0)
		focus -= Vector3(cos(yaw), 0, -sin(yaw)) * watched.off * watched.wide
		fly_t = 1.0
		_stand_leave()
		return
	watched = {}
	if orbit_mix <= 0.0: cam.fov = 72.0
	watch_last = cam.global_transform
	watch_left = 0.7
	if world: world.sites.play_end()
	_say_watch()


func _say_watch() -> void:
	_send({"t": "siteWatch", "bbl": watched.get("bbl")})


# A BUILDING BESIDE ITS PAGE ({t:"stand",bbl,left,top,cut}): while its page is open it stands in the town left free, right of `left`
# and under `top` (fractions of the window), seen from the side that shows most of it, and the camera rests there. The map's own
# camera waits underneath as the player left it and comes back with the page (no bbl); a drag or the wheel takes over from here.
const STAND_SECS := 0.9
const STAND_LENS := 34.0         # degrees across the window: so far off its middle a wide lens leans the walls
var standing := false            # (the range of its light is being set, not the map camera's)

func _stand_leave() -> void:
	watched.merge(_pose(), true)
	watched.still = 1.0
	watched.leave = true


# Where the camera looks from, as a turn round a point in front of it: what it looks at, from which side and how high, and how
# many metres of it the window takes in.
func _pose() -> Dictionary:
	var ahead := -cam.global_basis.z
	var reach := clampf(-cam.global_position.y / minf(-0.05, ahead.y), 60.0, 3000.0)
	return {"at": cam.global_position + ahead * reach, "az": atan2(-ahead.x, -ahead.z), "lift": asin(clampf(-ahead.y, -1.0, 1.0)),
		"wide": 2.0 * reach * tan(deg_to_rad(cam.fov * 0.5)), "fov": cam.fov, "off": 0.0, "down": 0.0}


# What stands there: the building, or its site as far as it is up, or the lot with nothing on it. {} without a lot.
func _stand_of(bbl: String) -> Dictionary:
	var lot: PackedVector2Array = world.lot_ring.get(bbl, PackedVector2Array())
	var it: Dictionary = world.dyn.get(bbl, {})
	if it.has("site"): lot = world._ring2(it.site)
	if lot.size() < 3: return {}
	var c: Vector2 = world._centroid(lot)
	var round := 0.0
	for v in lot: round = maxf(round, v.distance_to(c))
	var tall := 4.0
	var parts: Array = by_bbl.get(bbl, [])
	if not parts.is_empty():
		var box: AABB = B[parts[0]]["aabb"]
		for j in parts: box = box.merge(B[j]["aabb"])
		c = Vector2(box.get_center().x, -box.get_center().z)
		round = Vector2(box.size.x, box.size.z).length() * 0.5
		tall = box.end.y
	var job: Dictionary = world.sites.jobs.get(bbl, {})
	if not job.is_empty() and it.get("cons", false): tall = clampf(job.top + 14.0, 16.0, maxf(16.0, float(it.get("h", 20.0)) + 10.0))
	return {"lot": lot, "c": c, "round": round, "tall": tall}


# (the months go on beside an open page: what goes up, comes down or opens there is taken in again)
func _stand_again() -> void:
	if not watched.has("still") or watched.has("leave") or watched.band > 0.0: return
	var now := _stand_of(watched.bbl)
	if now.is_empty() or absf(now.tall - watched.tall) < maxf(4.0, watched.tall * 0.08): return
	_stand(watched.bbl, watched.off * 2.0, watched.down * 2.0, watched.cut)


# With a `band` (the share of the window's height a page takes at the top, FrontPage.tsx) the building stands a little right of the
# middle and its head reaches up into the page, as near to `top` as its height lets it; the page gets its outline (_cut_out).
func _stand(bbl: String, left: float, top: float, cut: bool, band := 0.0) -> void:
	if bbl == "":
		if not watched.has("still"): return
		if cut:
			watched = {}
			if orbit_mix <= 0.0: cam.fov = 72.0
		elif not watched.has("leave"): _stand_leave()
		return
	if _touring(): _watch_end()
	var asked := bbl
	bbl = marks.roots.get(bbl, bbl)
	var of := _stand_of(bbl)
	if of.is_empty():
		if band > 0.0: _no_outline(asked)
		return
	var lot: PackedVector2Array = of.lot
	var c: Vector2 = of.c
	var round: float = of.round
	var tall: float = of.tall
	var same: bool = watched.has("still") and watched.bbl == bbl
	# the metres across the window at which it fits in the free part of it
	var size := get_viewport().get_visible_rect().size
	var room := Vector2(maxf(0.1, 1.0 - left), maxf(0.1, 1.0 - top) * size.y / maxf(1.0, size.x))
	if band > 0.0: room = Vector2(0.4, (1.06 - top) * size.y / maxf(1.0, size.x))
	var wide_at := func(lift: float) -> float:
		return clampf(maxf(round * 2.2 / (0.62 * room.x), (tall * cos(lift) + round * 2.0 * sin(lift)) / (0.68 * room.y)), 130.0, 1300.0)
	var lens := 0.5 / tan(deg_to_rad(STAND_LENS * 0.5))
	# THE SIDE: where the town in front is lowest, two faces in sight and the sun on them, and not far round from here
	var w := {"bins": world.sites.skyline(bbl, c, 320.0)}
	var n: int = w.bins.size()
	var far: float = wide_at.call(deg_to_rad(36.0)) * lens
	_watch_ways(w, tall * 0.4, far)
	var low: PackedFloat32Array = w.needs
	_watch_ways(w, maxf(tall * 0.6, tall - 12.0), far)
	var high: PackedFloat32Array = w.needs
	var to_sun := atan2(sun.global_basis.z.x, sun.global_basis.z.z)
	var edge := Vector2.ZERO
	for k in lot.size():
		var e: Vector2 = lot[(k + 1) % lot.size()] - lot[k]
		if e.length() > edge.length(): edge = e
	var square := atan2(edge.x, -edge.y)
	var near: float = watched.az if same else yaw
	var az := near
	var lift := 0.6
	var best := INF
	for k in n:
		var side := PI * 0.5 + TAU * k / n
		var up := clampf(low[k], deg_to_rad(26.0), deg_to_rad(50.0))
		var cost := up
		if low[k] > deg_to_rad(50.0):
			up = clampf(high[k], deg_to_rad(40.0), deg_to_rad(68.0))
			cost = 0.6 + up
		cost += 0.16 * (1.0 - cos(side - to_sun)) + (0.8 if same else 0.2) * absf(wrapf(side - near, -PI, PI)) / PI
		cost += 0.3 * maxf(0.0, 1.0 - absf(wrapf(side - square, -PI * 0.25, PI * 0.25)) / deg_to_rad(28.0))
		# (a roof close under the camera fills the picture: so many times larger than what it stands before)
		var back: float = wide_at.call(up) * lens
		var eye := Vector2(back * cos(up), tall * 0.5 + back * sin(up))
		var close := 1.5
		for d in range(-2, 3):
			for o in w.bins[posmod(k + d, n)]:
				if o.x < eye.x: close = maxf(close, back / maxf(1.0, eye.distance_to(o)))
		cost += 0.5 * minf(close - 1.5, 2.0)
		if cost < best:
			best = cost; az = side; lift = up
	# from the building before it, or from the map's own camera (which may be on its way somewhere itself)
	var from := {}
	if watched.has("still") or watch_left > 0.0: from = _pose()
	watch_left = 0.0
	var off := left * 0.5
	var down := top * 0.5
	if band > 0.0:
		var share: float = (tall * cos(lift) + round * 2.0 * sin(lift)) / wide_at.call(lift) * size.x / maxf(1.0, size.y)
		off = 0.05
		var head := maxf(top, band - 0.55 * share)
		if head > 0.19: head = maxf(head, 0.27)     # (too low to part the headline: clear of it)
		down = head + share * 0.5 - 0.5
	watched = {"bbl": bbl, "still": 1.0 if cut else 0.0, "middle": c, "at": Vector3(c.x, tall * 0.5, -c.y), "az": az, "lift": lift,
		"wide": wide_at.call(lift), "fov": STAND_LENS, "off": off, "down": down, "from": from, "tall": tall, "cut": cut, "band": band, "asked": asked, "top": top, "size": size}


# after the map camera has its place for this frame: between there and here
func _stand_step(delta: float) -> void:
	var w := watched
	if orbit_mix <= 0.0: cam.fov = 72.0
	w.still = clampf(w.still + delta / STAND_SECS * (-1.0 if w.has("leave") else 1.0), 0.0, 1.0)
	if w.still <= 0.0 and w.has("leave"):
		watched = {}
		return
	var a: Dictionary = w.get("from", {})
	if a.is_empty() or w.has("leave"): a = _pose()
	var u := smoothstep(0.0, 1.0, w.still)
	cam.fov = lerpf(a.fov, w.fov, u)
	var wide := exp(lerpf(log(a.wide), log(w.wide), u))
	var far := wide * 0.5 / tan(deg_to_rad(cam.fov * 0.5))
	var lift := lerpf(a.lift, w.lift, u)
	var az := lerp_angle(a.az, w.az, u)
	var at: Vector3 = (a.at as Vector3).lerp(w.at, u)
	var x := Transform3D(Basis(), at + Vector3(sin(az) * cos(lift), sin(lift), cos(az) * cos(lift)) * far).looking_at(at, Vector3.UP)
	var size := get_viewport().get_visible_rect().size
	if w.band > 0.0 and w.size != size:     # (a window of another shape: framed and cut out again)
		_stand(w.asked, 0.0, w.top, true, w.band)
		return
	x.origin += x.basis.y * lerpf(a.down, w.down, u) * wide * size.y / maxf(1.0, size.x) - x.basis.x * lerpf(a.off, w.off, u) * wide
	cam.global_transform = x
	standing = true
	_set_map_lighting_range(far)
	standing = false
	if w.band > 0.0 and w.still >= 1.0 and not w.has("told") and not world.sites.jobs.has(w.bbl):     # (the building is drawn, not its site)
		w.told = true
		_cut_out(w)


func _no_outline(bbl: Variant) -> void:
	_send({"t": "outline", "bbl": bbl, "mask": "", "l": 0.5, "r": 0.5, "top": 1.0})


# The outline of the building in front of a page: what it covers of the window, drawn by itself from this very place.
func _cut_out(w: Dictionary) -> void:
	var desk := preload("res://desk_preview.gd").new()
	add_child(desk)
	desk.setup(world, env)
	var seen: Image = await desk.outline(w.bbl, world, cam, w.size)
	desk.queue_free()
	if not is_same(w, watched): return     # (it went, or another stands there by now)
	var size := Vector2(seen.get_size()) if seen else Vector2.ONE
	var head := seen.get_region(Rect2i(0, 0, int(size.x), ceili(size.y * w.band))).get_used_rect() if seen else Rect2i()
	if head.size.x <= 0:
		_no_outline(w.asked)
		return
	_send({"t": "outline", "bbl": w.asked, "mask": Marshalls.raw_to_base64(seen.save_png_to_buffer()),
		"l": head.position.x / size.x, "r": head.end.x / size.x, "top": head.position.y / size.y})


const WATCH_LIFT := 0.96         # ~55 degrees: from any steeper the tour looks down on a roof, and it turns back instead

# How high (radians) the camera has to be on each side to look over what stands there at `aim` metres up the site.
func _watch_ways(w: Dictionary, aim: float, far: float) -> void:
	var n: int = w.bins.size()
	var own := PackedFloat32Array()
	for k in n:
		var need := deg_to_rad(24.0)
		for o in w.bins[k]:
			if o.x < far: need = maxf(need, atan2(o.y + 9.0 - aim, maxf(o.x, 1.0)))
		own.append(need)
	w.needs = PackedFloat32Array()
	w.open = false
	for k in n:
		var need := 0.0
		for d in range(-2, 3): need = maxf(need, own[posmod(k + d, n)])
		w.needs.append(need)
		if need <= WATCH_LIFT: w.open = true


func _watch_step(delta: float) -> void:
	if watched.is_empty():
		watch_left = maxf(0.0, watch_left - delta)
		cam.global_transform = watch_last.interpolate_with(cam.global_transform, 1.0 - smoothstep(0.0, 0.7, watch_left))
		return
	if watched.has("still"):
		_stand_step(delta)
		return
	var w := watched
	# what there is of it now, and its crane over it
	var now: float = w.tall
	var j: Dictionary = world.sites.jobs.get(w.bbl, {})
	if not j.is_empty(): now = clampf(j.top + 14.0, 16.0, w.tall + 10.0)
	w.now = lerpf(w.get("now", now), now, 1.0 - exp(-1.2 * delta))
	var at := Vector3(w.middle.x, w.now * 0.5, -w.middle.y)
	var aim := maxf(at.y, w.now - 12.0)
	var far: float = maxf(w.now * 1.15, w.wide * 1.7) + 34.0
	var n: int = w.bins.size()
	var here := func(az: float) -> int: return posmod(roundi((az - PI * 0.5) / TAU * n), n)
	if absf(w.get("seen_at", -99.0) - w.now) > 2.0:
		w.seen_at = w.now
		_watch_ways(w, aim, far)
		if w.first:
			# from the nearest side that sees it
			w.first = false
			for k in n:
				var side: float = w.az + (k + 1) / 2 * TAU / n * (1.0 if k % 2 == 0 else -1.0)
				if w.needs[here.call(side)] <= WATCH_LIFT:
					w.az = fposmod(side, TAU)
					break
			w.lift = clampf(w.needs[here.call(w.az)], deg_to_rad(24.0), deg_to_rad(72.0))
	# round it, or to and fro where a building beside it shuts off a side
	if w.open and w.needs[here.call(w.az + w.way * 0.2)] > WATCH_LIFT and w.needs[here.call(w.az - w.way * 0.2)] <= WATCH_LIFT: w.way = -w.way
	w.pace = lerpf(w.pace, w.way * 0.1, 1.0 - exp(-1.5 * delta))
	w.az = fposmod(w.az + delta * w.pace, TAU)
	yaw = w.az
	w.lift = lerpf(w.lift, clampf(w.needs[here.call(w.az)], deg_to_rad(24.0), deg_to_rad(72.0)), 1.0 - exp(-1.5 * delta))
	w.u = minf(1.0, w.u + delta / 1.6)
	if orbit_mix <= 0.0: cam.fov = lerpf(w.lens, 72.0, smoothstep(0.0, 1.0, w.u))     # (from beside a page it sets off with that lens)
	# (from round its top deck, looking at the middle of it)
	var eye := Vector3(at.x, aim, at.z) + Vector3(sin(w.az) * cos(w.lift), sin(w.lift), cos(w.az) * cos(w.lift)) * far
	var x := Transform3D(Basis(), eye).looking_at(at, Vector3.UP)
	if w.off != 0.0:   # (beside the panels, as a flight lands)
		x.origin -= x.basis.x * w.off * 2.0 * far * tan(deg_to_rad(cam.fov * 0.5))
	cam.global_transform = w.from.interpolate_with(x, smoothstep(0.0, 1.0, w.u))
	_set_map_lighting_range(far)


func _walk_changed(on: bool) -> void:
	if on:
		if web and web.has_method("focus"): web.call("focus")     # (it hears the keys and takes the cursor)
		hover_i = -1
		_photo_lens(false)
		if orbit_mix > 0.0:
			orbit_mix = 0.0
			cam.fov = 72.0
	_send({"t": "walk", "on": on})


# THE PERSON ON THE POINTER (src/godot/walkDrop.ts): the page draws them and says where they are held; here is what is
# under them, looked at again as the map moves. {t:"drop",k:"at"|"off"|"pan"|"down"|"end",x,y} -> {t:"drop",ok,label}
var dropper: Node3D = null
var drop_at := Vector2.INF         # where on the window, while they are held over the city
var drop_pan := Vector2.ZERO       # the map moves under them: right and up, -1 to 1
var drop_spot := {}
var drop_said := ""
var drop_t := 0.0

func _drop_ready() -> bool:
	return dropper != null and world != null and not B.is_empty() and not raising


# (while the town's ground is still to be had: it is let go of once the town stands)
func _drop_ground() -> void:
	if not dropper:
		dropper = preload("res://walk_drop.gd").new()
		add_child(dropper)
	dropper.setup(self)


func _drop_msg(m: Dictionary) -> void:
	if not _drop_ready(): return
	match str(m.get("k", "")):
		"at", "down":
			drop_at = Vector2(float(m.get("x", 0.0)), float(m.get("y", 0.0))) * get_viewport().get_visible_rect().size
			_drop_look()
			if m["k"] == "down":
				var s := drop_spot
				_drop_end()
				if s.get("ok", false): set_walking(true, s)
		"pan":
			drop_pan = Vector2(float(m.get("x", 0.0)), float(m.get("y", 0.0))).limit_length(1.0)
		"off":
			_drop_over(m)
		"end":
			_drop_end()


func _drop_over(_m: Dictionary) -> void:
	drop_at = Vector2.INF
	drop_spot = {}
	drop_said = ""
	dropper.hide_mark()
	marks.set_hover("")


func _drop_end() -> void:
	drop_pan = Vector2.ZERO
	if dropper: _drop_over({})


func _drop_look() -> void:
	var o := cam.project_ray_origin(drop_at)
	var d := cam.project_ray_normal(drop_at)
	var i := _pick(drop_at)
	var bbl := str(B[i]["b"]["bbl"]) if i >= 0 else _lot_under(drop_at)
	if bbl != "": bbl = marks.roots.get(bbl, bbl)
	if d.y > -0.01 and i < 0:
		drop_spot = {"ok": false, "at": Vector2.ZERO, "label": ""}      # (the sky)
	else:
		var p := o + d * (-o.y / d.y) if d.y < -0.01 else o
		if i >= 0:                       # the side of the building the pointer is on, not the street behind it
			var top := o + d * ((float(B[i]["y1"]) - o.y) / d.y) if d.y < -0.01 else o
			p = p.lerp(top, 0.5)
		drop_spot = dropper.spot(Vector2(p.x, p.z), bbl)
	dropper.show_mark(drop_spot, cam.global_position.distance_to(Vector3(drop_spot["at"].x, 0, drop_spot["at"].y)))
	marks.set_hover(str(drop_spot.get("bbl", "")))
	var said := JSON.stringify([drop_spot["ok"], drop_spot["label"]])
	if said != drop_said:
		drop_said = said
		_send({"t": "drop", "ok": drop_spot["ok"], "label": drop_spot["label"]})


func _drop_step(delta: float) -> void:
	if drop_pan != Vector2.ZERO and not walking:
		focus += (Vector3(cos(yaw), 0, -sin(yaw)) * drop_pan.x + Vector3(-sin(yaw), 0, -cos(yaw)) * drop_pan.y) * delta * maxf(6.0, dist * 0.7)
	drop_t += delta
	if drop_at != Vector2.INF and drop_t > 0.05:
		drop_t = 0.0
		_drop_look()


func _walk_there(bbl: String, q: Vector2) -> void:
	if not _drop_ready(): return
	if bbl != "": bbl = marks.roots.get(bbl, bbl)
	var s: Dictionary = dropper.spot(q, bbl) if q != Vector2.INF else (dropper.front(bbl) if marks.rings.has(bbl) else {})
	if s.get("ok", false):
		set_walking(true, s)
		_send({"t": "went"})


# where the person is, for the page's corner map: {t:"walkAt",x,y (metres east, north),yaw,label}, only as it changes
var _at_said := []
var _at_t := 0.0
var _at_name := ""
var _at_named := Vector2.INF

func _walk_say(delta: float) -> void:
	if not walking:
		_at_said = []
		return
	_at_t += delta
	if _at_t < 0.05: return
	_at_t = 0.0
	var on: Vector3 = hero.at if hero and hero.active else walk_pos
	var q := Vector2(on.x, on.z)
	var in_car: bool = ride != null and ride.driving()
	if _drop_ready() and (_at_named == Vector2.INF or q.distance_to(_at_named) > (15.0 if in_car else 3.0) or _at_said.is_empty()):
		_at_named = q
		var near: String = dropper.name_at(q)
		if near != "": _at_name = near          # (out in the open: the last address still says where)
	var now := [snappedf(q.x, 0.1), snappedf(-q.y, 0.1), snappedf(wrapf(ride.car.body.yaw if in_car else yaw, -PI, PI), 0.01), _at_name]
	if now == _at_said: return
	_at_said = now
	_send({"t": "walkAt", "x": now[0], "y": now[1], "yaw": now[2], "label": now[3]})


# drive.gd: the line to press a key for, or how fast the car goes
func _ride_say(what: Dictionary) -> void:
	_send(what.merged({"t": "ride"}))


func _walk_use() -> void:
	if ride and ride.driving(): return
	# the building in the middle of the picture, or one just beside it
	var size := get_viewport().get_visible_rect().size
	for off in [Vector2.ZERO, Vector2(0, 0.06), Vector2(-0.06, 0), Vector2(0.06, 0), Vector2(0, 0.14), Vector2(-0.12, 0.06), Vector2(0.12, 0.06)]:
		var at: Vector2 = size * 0.5 + off * size.y
		var i := _pick(at)
		var bbl := str(B[i]["b"]["bbl"]) if i >= 0 else _lot_under(at)
		if bbl != "":
			_send({"t": "open", "bbl": marks.roots.get(bbl, bbl)})
			return


func _fly(bbl: String, off := 0.0) -> void:
	var parts: Array = by_bbl.get(bbl, [])
	var box: AABB
	if parts.is_empty():
		# Vacant sites can span a whole block or several joined parcels.
		var lot: PackedVector2Array = marks.outlines.get(bbl, marks.rings.get(bbl, PackedVector2Array()))
		if lot.is_empty(): return
		box = AABB(Vector3(lot[0].x, 0, lot[0].y), Vector3.ZERO)
		for p in lot: box = box.expand(Vector3(p.x, 0, p.y))
	else:
		box = B[parts[0]]["aabb"]
		for j in parts: box = box.merge(B[j]["aabb"])
	# Fit the whole building, including wings running away from the camera.
	var size := get_viewport().get_visible_rect().size
	# Reserve 30% of the narrower available dimension for context.
	var aspect := maxf(1.0, size.x) / maxf(size.y, 1.0)
	var span := box.size.length()
	var room := minf(1.0 / aspect, maxf(0.2, 1.0 - 2.0 * absf(off)))
	var distance := (0.5 * span) / (0.7 * room * tan(deg_to_rad(_flight_fov() * 0.5)))
	_fly_to(box.get_center(), clampf(distance, 90.0, float(V.camera.max_dist)), off, 0.9)


# Aim halfway up the property. Ease back to the map's usual height when
# the player pans or zooms away, including when using the orbit lens.
func _map_height(normal: float) -> float:
	if fly_to.is_empty(): return normal
	var target: Vector3 = fly_to.focus
	if fly_t < 1.0:
		return lerpf(fly_from.focus.y, target.y if target.y > 0.0 else normal, smoothstep(0.0, 1.0, fly_t))
	if target.y <= 0.0: return normal
	var away: float = Vector2(focus.x - target.x, focus.z - target.z).length() / fly_to.dist
	var change := maxf(away, absf(log(dist / fly_to.dist)))
	if change >= 0.6:
		fly_to = {}
		return normal
	return lerpf(target.y, normal, smoothstep(0.0, 0.6, change))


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
	var vfov := deg_to_rad(_flight_fov())
	_fly_to(c, clampf(span * 0.75 / tan(vfov * 0.5), 250.0, 4500.0), off, 1.4)


func _flight_fov() -> float:
	# Orbit distances already compensate for the narrower field of view.
	return 72.0 if orbit_mix > 0.0 or orbit_lens != 72.0 else cam.fov


# a flight to focus c at distance d; off (a fraction of the window's width) moves where c lands
# on screen to the right, leaving the panels' side of the window to them
func _fly_to(c: Vector3, d: float, off: float, secs: float) -> void:
	if off != 0.0:
		var vs := get_viewport().get_visible_rect().size
		var hfov := deg_to_rad(_flight_fov())   # the camera keeps its width: fov is already horizontal
		if cam.keep_aspect != Camera3D.KEEP_WIDTH:
			hfov = 2.0 * atan(tan(hfov * 0.5) * vs.x / maxf(1.0, vs.y))
		var w := 2.0 * d * tan(hfov * 0.5)            # the view's width at the focus
		var right := Vector3(cos(yaw), 0, -sin(yaw))
		c -= right * off * w
	fly_from = {"focus": focus, "dist": dist, "tilt": tilt}
	fly_to = {"focus": c, "dist": d, "tilt": 0.0}
	fly_dur = secs
	fly_t = 0.0


func _fly_step(delta: float) -> void:
	if fly_t >= 1.0:
		return
	fly_t = min(1.0, fly_t + delta / fly_dur)
	var u := smoothstep(0.0, 1.0, fly_t)
	focus = fly_from["focus"].lerp(fly_to["focus"], u)
	dist = exp(lerp(log(float(fly_from["dist"])), log(float(fly_to["dist"])), u))
	tilt = lerpf(fly_from.get("tilt", 0.0), fly_to.get("tilt", 0.0), u)


# --- buildings: your buildings gilded (lot_marks.gd set_owned), each deed's state on its parapet.
# owned_list: the gilt deeds (folded children with their parent); owned_status: bbl -> {listed, distress, fund}
func _build_owned(bbls: Array) -> void:
	owned_mi.mesh = null   # the old cyan volume: the gold mark replaces it
	var building := {}
	for it in dyn_items:
		building[str(it["bbl"])] = not bool(it.get("cons", false)) and float(it.get("h", 0.0)) > 0.0
	var entries := []
	for b in bbls:
		var vols := []
		var edges := []
		if building.get(str(b), true):
			var m: Dictionary = world.mason.stands(str(b)) if world else {}
			for t in m.get("trays", []):
				# a designed building: a rail round each free roof, and no lid over what stands on it
				var r := PackedVector2Array()
				for c in [Vector2(t[0], t[1]), Vector2(t[2], t[1]), Vector2(t[2], t[3]), Vector2(t[0], t[3])]:
					var q: Vector2 = world.mason.spot(m, c)
					r.append(Vector2(q.x, -q.y))
				vols.append([r, float(t[4]) + float(m.z) + _rim(true), false])
			if vols.is_empty() and not m.is_empty(): edges = _raised(world.mason.edge(m, str(b)), _rim(true))     # (it finishes its own roof)
			if m.is_empty():
				for j in by_bbl.get(str(b), []):
					var top := float(B[j]["b"]["height"])
					vols.append([B[j]["ring"], top + _rim(false), not (world and world.mason.has_top(str(b), top))])
		var st: Dictionary = owned_status.get(str(b), {})
		entries.append({"bbl": str(b), "vols": vols, "edges": edges, "listed": bool(st.get("listed", false)), "distress": int(st.get("distress", 0)), "fund": float(st.get("fund", 0.0))})
	marks.set_owned(entries)
	if not sel_site.is_empty(): _mark_site(sel_site)   # what stands on it may have changed


# the chosen site: its lots on the ground and its roof edges
var sel_site: Array = []
func _mark_site(site: Array) -> void:
	sel_site = site
	var runs := []
	for b in site: runs.append_array(_roof_edge(str(b)))
	marks.set_selection(site, runs)


# The edges of the roofs on a lot, just over their parapets, as runs of points; none on a lot being built on.
func _roof_edge(bbl: String) -> Array:
	for it in dyn_items:
		if str(it["bbl"]) == bbl and (bool(it.get("cons", false)) or float(it.get("h", 0.0)) <= 0.0): return []
	var m: Dictionary = world.mason.stands(bbl) if world else {}
	if not m.is_empty():
		return _raised(world.mason.edge(m, bbl), 0.8 + _rim(true))
	var runs := []
	for j in by_bbl.get(bbl, []):
		var top := float(B[j]["b"]["height"]) + 1.25 + _rim(false)
		var run := []
		for p in B[j]["ring"]: run.append(Vector3(p.x, top, p.y))
		if run.size() > 2:
			run.append(run[0])
			runs.append(run)
	return runs


func _raised(runs: Array, by: float) -> Array:
	return runs.map(func(run): return Array(run).map(func(p): return p + Vector3(0.0, by, 0.0)))


# A lens put its lids over the roofs, or took them off (city.gd): the gold, the chosen roof's edge, the pins and the filter.
func _lens_lids() -> void:
	_build_owned(owned_list)
	_build_marks()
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
	_say("")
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


func _set_map_lighting_range(distance_m: float) -> void:
	if watched.has("still") and not standing: return     # (the map's camera, underneath: what is seen is the other one's)
	super._set_map_lighting_range(distance_m)
	if world:
		world.set_detail_lens(cam.fov)


func _nearby_roof(eye: Vector3) -> float:
	if world and world.reflection_field:
		return world.reflection_field.nearby_top(eye)
	return 0.0


# WHAT A TOWN READS FROM DISK, asked for on Godot's own loader threads while the start menu shows, so the town does not
# stop for it. Asked and not collected, each file stays loaded until the town is up. A file
# missing here is only read later, as it was before.
const AHEAD_TEX := [
	"asphalt_02", "bark_brown_02", "bark_platanus", "brick_floor_02", "brown_mud_leaves_01", "coast_sand_01",
	"cobblestone_large_01", "concrete_floor_02", "concrete_pavement", "concrete_wall_008", "granite_tile",
	"grass_ground", "gravel_ground_01", "herringbone_pavement", "painted_metal_shutter", "rectangular_paving",
	"red_brick_03", "seaside_rock", "seaworn_stone_tiles", "square_concrete_pavers", "stone_pavers",
	"weathered_planks"]
const AHEAD_PROPS := ["exterior_aircon_unit", "fire_hydrant", "metal_trash_can", "street_lamp_01", "water_manhole_cover"]
var ahead: Array = []             # asked for, not collected yet
var ahead_next: Array = []        # not asked for yet

func _load_ahead() -> void:
	for dir in ["res://kit", "res://props/street_kit"]:
		for f in DirAccess.get_files_at(dir):
			if f.ends_with(".glb.import"): ahead_next.append(dir.path_join(f.trim_suffix(".import")))
	for f in ["car_mixer", "car_truck"]: ahead_next.append("res://life/%s.glb" % f)
	for f in AHEAD_PROPS: ahead_next.append("res://props/%s/%s.gltf" % [f, f])
	for f in AHEAD_TEX:
		for part in ["diff", "nor", "arm"]: ahead_next.append("res://tex/%s_%s.jpg" % [f, part])
	# and the two big sets an earlier start kept in user://: the walls' texture arrays, the people and their clothes
	for part in ["diff", "nor", "arm"]: ahead_next.append("%s_%s.res" % [preload("res://facades.gd").tex_kept()[0], part])
	ahead_next.append_array(preload("res://people.gd").kept())


# At most half as many at once as Godot's pool has threads (one a processor), the next ones as they come in, every frame.
# On a PC with an empty shader cache (its first start, or the first with a new graphics driver) each scene waits for the
# same shader, and it is compiled on that same pool: with every thread waiting for it the game stopped for good.
# (tools/check-first-start.gd)
func _ask_ahead(most := OS.get_processor_count() / 2) -> void:
	var busy := 0
	for f in ahead:
		if ResourceLoader.load_threaded_get_status(f) == ResourceLoader.THREAD_LOAD_IN_PROGRESS: busy += 1
	while busy < most and not ahead_next.is_empty():
		var f: String = ahead_next.pop_front()
		if ResourceLoader.exists(f) and ResourceLoader.load_threaded_request(f) == OK:
			ahead.append(f)
			busy += 1


func _ahead_done() -> void:
	for f in ahead: ResourceLoader.load_threaded_get(f)
	ahead = []
	ahead_next = []


# A NEW GAME'S TOWN GOES UP BEHIND THE START SCREEN, a slice a frame (world.gd breathe), so the window answers, the
# engine's answers reach the page and the page hears how far it has got. Nothing of it is drawn until it stands. What
# the page says of the town meanwhile is kept, and heard in its order once it does. (A town sent again in play, a lot
# split, is built in one call beside the old one, as it always was: two half-built towns would share the shaders' globals.)
const SLICE_MS := 40.0
const NOT_OF_THE_TOWN := ["eng", "eng-hello", "eng-reads", "eng-month", "eng-log", "game", "ready", "phase", "ui", "typing", "toggleFullscreen", "quit", "display", "ptr", "sound"]
var raising := false
var rising: Node3D = null         # the world going up
var held: Array = []              # [message, parsed]
var page_phase := ""
var told_ms := 0
var settle_of := 0                # the blocks that were due again once the town stood
var opening_shot := Vector3.INF   # where the camera flies once the player sees the town

func _hold(msg: String, m: Dictionary) -> void:
	if m.t == "city": held = held.filter(func(x): return x[1].t != "city")   # (only the last is wanted)
	if m.t == "vacancy":
		# the shopfronts not up yet are built with it (world.before_cells reads it too); the few that are, are due again.
		# (Not the lots the game has changed: what the old building there hangs on the block is dealt as the block goes up.)
		vacancy_items = m.get("items", [])
		if is_instance_valid(rising) and rising.at in ["buildings", "last"]: rising.set_shop_vacancy(vacancy_items)
	held.append([msg, m])


# WHAT THE GAME HAS CHANGED, TOLD BEFORE THE BLOCKS GO UP, where the page has said it by then (a save: it comes with the
# town). Told once the town stood, every block with a new building in it was built a second time: after thirty years
# that is all of them. (Heard again with the rest once it stands, when it changes nothing: tools/city-hash.gd.)
func _tell_early() -> void:
	for x in held:
		var m: Dictionary = x[1]
		if m.t in ["city", "clear"]: break     # (what follows is of the next town)
		match str(m.t):
			"finishes": rising.set_finishes(m.get("items", []))
			"dyn": rising.set_dyn(m.get("items", []), str(m.get("of", "")))
	rising.set_shop_vacancy(vacancy_items)


func _raise_city(payload: Dictionary) -> void:
	var tc := Time.get_ticks_usec()
	raising = page_phase != "playing"
	await _apply_city(payload, SLICE_MS if raising else 0.0)
	_ahead_done()
	if pcb: pcb.city_built((Time.get_ticks_usec() - tc) / 1000.0)
	_let_go()
	if page_phase == "playing" and not raising: _send({"t": "city-up"})


func _let_go() -> void:
	raising = false
	get_viewport().disable_3d = false
	var said := held
	held = []
	for x in said: _on_ipc_msg(x[0], x[1])   # (another town among them holds the rest again)


# The page asks once it has told all it knows of the town: the answer goes when that is built and has been drawn.
func _say_when_up() -> void:
	if world:
		get_viewport().disable_3d = page_phase != "playing"
		settle_of = world.cells_due.size()
		await world.settle(SLICE_MS)
		settle_of = 0
		get_viewport().disable_3d = false
		for i in 2:   # (a run without a window draws nothing)
			if DisplayServer.window_can_draw(): await RenderingServer.frame_post_draw
			else: await get_tree().process_frame
	_send({"t": "city-up"})


func _say_how_far() -> void:
	var now := Time.get_ticks_msec()
	if now - told_ms < 100: return
	told_ms = now
	var m := {"t": "city-rising"}
	if raising and is_instance_valid(rising): m["town"] = [rising.at, rising.raised[0], rising.raised[1]]
	elif world and settle_of > 0: m["town"] = ["changes", settle_of - world.cells_due.size(), settle_of]
	var deal: int = eng.dealt()
	if deal >= 0: m["deal"] = deal
	if m.size() > 1: _send(m)


func _open_on_town() -> void:
	if opening_shot == Vector3.INF: return
	# down to where the town has walls and depth: from 700 m and 62 degrees it was a sheet of roofs (the benchmark keeps
	# that view, so that its runs can be compared with the old ones)
	_fly_to(opening_shot, 700.0 if pcb else 520.0, 0.0, 5.5)
	if pcb == null: fly_to["tilt"] = -0.35
	opening_shot = Vector3.INF


# slice: how many ms of it a frame (0: all in this call, as pictures and tools do)
func _apply_city(payload: Dictionary, slice := 0.0) -> void:
	# The page can restore fullscreen just before sending the first city.
	_restore_webview_background()
	_close_desk()
	var stands: bool = same_city and world and C.get("parcels") == payload.get("parcels") and C.get("buildings") == payload.get("buildings")
	same_city = false
	if stands:
		return
	var same_town: bool = not C.is_empty() and C.get("source", {}).get("name") == payload.get("source", {}).get("name") and C.get("source", {}).get("seed") == payload.get("source", {}).get("seed")
	if ride: ride.town_goes() if same_town else ride.forget()
	if world:
		world.queue_free()
		world = null
		life = null
	for l in district_labels + near_labels + badges + place_labels + civic_labels:
		l.queue_free()
	district_labels = []; near_labels = []; badges = []; place_labels = []; civic_labels = []
	C = payload
	parcel_mid = {}
	proj_key = ""
	resting = false   # (the look put on below gives the view its screen buffers back)
	town_seen = true
	get_viewport().disable_3d = slice > 0.0
	# While TAA or FSR2 is on, Godot keeps every instance buffer it is given twice, for things that move. A town
	# stands still, so its buffers are filled with both off. apply_tier below turns them back on, before any frame.
	get_viewport().use_taa = false
	get_viewport().scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
	# (its ground, its shore and its rows of cars for the setting it will have: apply_tier below says it once more)
	atmo.PhotoLook.lean = tier == 0 or (graphics == "medium" and int(GRAPHICS[graphics][0]) == tier)
	preload("res://mason.gd").stepped = atmo.lights_streets(tier)
	preload("res://mason.gd").windowed = atmo.mirrors_windows(tier)
	rising = preload("res://world.gd").new()
	rising.slice_ms = slice
	if slice > 0.0: rising.process_mode = Node.PROCESS_MODE_DISABLED   # nothing of the town runs before it stands
	add_child(rising)
	rising.before_cells = _tell_early
	await rising.build(payload)
	world = rising
	world.cells_stand.connect(_blocks_stand)
	prop_mm = world.props
	if not dyn_items.is_empty():
		world.set_dyn(dyn_items, dyn_book)
	if not finish_items.is_empty():
		world.set_finishes(finish_items)
	if not vacancy_items.is_empty():
		world.set_shop_vacancy(vacancy_items)
	await _attach_life(payload)
	transit.set_network(C.get("transit", {}), life.traffic)
	marks.set_parcels(C["parcels"])   # --- buildings: lot outlines
	_rebuild_pick()
	await world.breathe("picking")
	_make_labels()
	await world.breathe("labels")
	# Match the station names to the street markers without moving the economic locations.
	for label in place_labels:
		if label.get_meta("kind") == "station":
			label.position = transit.label_position(label.position)
	if ride: ride.town_stands()
	world.slice_ms = 0.0
	world.process_mode = Node.PROCESS_MODE_INHERIT
	rising = null
	get_viewport().disable_3d = false
	if GRAPHICS.has(graphics) and int(GRAPHICS[graphics][0]) == tier: apply_graphics(graphics, graphics_overrides)
	else: apply_tier(tier)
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
			tilt = 0.0
			opening_shot = Vector3(c.x, 0, -c.y)
			if slice <= 0.0 or page_phase == "playing": _open_on_town()
	_select(-1)
	_lot_cache = {}
	_demand_insets.clear()
	if overlay_mode > 0 or not lens_data.is_empty():
		_build_overlay()
	_build_owned(owned_list)
	_build_marks()
	print("NAMES %d place, %d seams" % [place_labels.size(), C.get("seams", []).size()])
	_drop_ground()
	# The town stands: the ground's outlines and lines were read to build it and nothing reads them again, but for
	# the kerbs (sites.gd kerb). streets.gd keeps a copy of its own with the same lists in it.
	if sound: sound.lay(world)
	for plan in [C, world.streets.P if world.streets else {}]:
		for k in ["ground", "linew", "points", "faces"]: plan.erase(k)
	C["lines"] = {"curb": C.get("lines", {}).get("curb", [])}
	if world.streets: world.streets.P.erase("lines")
	if _flag("--mem"):   # where the memory is, once the city has been drawn
		get_tree().create_timer(3.0).timeout.connect(func(): preload("res://mem.gd").report(self, "city"))


# {t:"signs-d"}: set the changed buildings' items and drop the gone ones. (Its "order" is the page's own: nothing
# here depends on which building comes first.)
func _signs_delta(m: Dictionary) -> void:
	var items: Array = m.get("set", [])
	var drop: Array = m.get("drop", [])
	for b in drop: sign_by.erase(str(b))
	for it in items: sign_by[str(it.get("bbl", ""))] = it
	if life: life.change_signs(items, drop)


# The page's start screen covers the whole window until a town stands. The 3D view behind it draws nothing then and
# keeps none of a city's screen buffers, light volumes and shadow map (~900 MB at 2560x1440 with the highest look);
# the chosen look takes them back before the town's first frame.
var resting := false
var town_seen := false
func _rest_view(on: bool) -> void:
	var was := resting
	resting = on
	var vp := get_viewport()
	if not on:
		if was:
			vp.disable_3d = false
			apply_tier(tier)
		return
	vp.disable_3d = false
	if town_seen:
		var chosen := tier
		apply_tier(0)
		tier = chosen
	else:   # only the launch's sky was drawn: nothing to take off but its size, and that first
		vp.scaling_3d_scale = 0.25
		vp.use_taa = false
		atmo.set_tier(0)
	vp.msaa_3d = Viewport.MSAA_DISABLED
	vp.scaling_3d_scale = 0.25
	RenderingServer.directional_shadow_atlas_set_size(256, true)
	# (an effect's buffers go with the next frame drawn without it)
	await RenderingServer.frame_post_draw
	if resting: vp.disable_3d = true


# back to the game's menu: the town goes (the next run sends its own, even the same one)
func _clear_city() -> void:
	if ride: ride.forget()
	transit.set_network({})
	_close_desk()
	atmo._take_coast(null)
	if world:
		world.queue_free()
		world = null
		prop_mm = []   # (its props: apply_tier stopped at the first one freed, with the city's look half off)
	life = null
	for l in district_labels + near_labels + badges + place_labels + civic_labels:
		l.queue_free()
	district_labels = []; near_labels = []; badges = []; place_labels = []; civic_labels = []
	if seams_mi: seams_mi.mesh = null
	marks_msg = {}
	_build_marks()
	B = []
	by_bbl = {}
	dyn_items = []; finish_items = []; vacancy_items = []; sign_by = {}; owned_list = []
	market = {}
	placed_key = ""
	parcel_mid = {}
	proj_key = ""
	hover_i = -1
	if walking: set_walking(false)
	walk_flying = false
	walk_grid.clear()
	if dropper: _drop_end()
	overlay_mi.mesh = null
	if marks:
		marks.set_parcels([])
	_select(-1)
	_build_owned([])
	_say("")


func _attach_life(payload: Dictionary) -> void:
	life = null
	var l := preload("res://life.gd").new()
	world.add_child(l)
	await l.build(payload)
	life = l
	_apply_pause.call_deferred()
	life.set_signs(sign_by.values())
	if not market.is_empty(): life.set_market(market)
	life.set_dyn(dyn_items)


# Picking reads the payload's volumes, with every lot the game changed replaced by what stands there now. Only the
# lots that changed since last time are touched: laying out all of a Great City again took 45 to 75 ms a month.
var pick_city = null             # the payload B was laid out from
var pick_dyn: Dictionary = {}    # bbl -> the item B shows for it
var pick_was: Dictionary = {}    # bbl -> the payload's own volumes there, for a lot the game no longer changes

func _rebuild_pick() -> void:
	hover_i = -1  # indices from the previous pick list are no longer valid
	if B.is_empty() or not is_same(pick_city, C):
		pick_city = C
		pick_dyn = {}
		pick_was = {}
		B = []
		parcel_of = {}
		by_bbl = {}
		_build_pick_data()
		for i in B.size():
			var bbl := str(B[i]["b"]["bbl"])
			if bbl != "":
				if not by_bbl.has(bbl):
					by_bbl[bbl] = []
				by_bbl[bbl].append(i)
		if world:
			for bbl in world.mason.of:
				if by_bbl.has(bbl): _put_volumes(bbl, _designed(bbl, world.mason.of[bbl]))
	var parents := {}
	var boundaries := {}
	var changed := {}
	for it in dyn_items:
		changed[str(it["bbl"])] = it
	for bbl in pick_dyn.keys():
		if not changed.has(bbl):
			pick_dyn.erase(bbl)
			_put_volumes(bbl, pick_was[bbl])
	for bbl in changed:
		var it: Dictionary = changed[bbl]
		var p: Dictionary = parcel_of.get(bbl, {})
		var folded: bool = it.has("foldedInto")
		if folded and not p.is_empty():
			parents[bbl] = str(it.foldedInto)
		elif it.has("site") and not p.is_empty():
			var site := PackedVector2Array()
			for q in it["site"]: site.append(Vector2(q[0], -q[1]))
			boundaries[bbl] = site
		if pick_dyn.get(bbl) == it:
			continue
		if not pick_dyn.has(bbl):
			pick_was[bbl] = by_bbl.get(bbl, []).map(func(i): return B[i])
		pick_dyn[bbl] = it.duplicate()
		if folded or p.is_empty():
			_put_volumes(bbl, [])
			continue
		var r := PackedVector2Array()
		var lo := Vector3(INF, 0, INF)
		var hi := Vector3(-INF, float(it["h"]), -INF)
		for q in it.get("site", p["ring"]):
			var v := Vector2(q[0], -q[1])
			r.append(v)
			lo.x = min(lo.x, v.x); lo.z = min(lo.z, v.y)
			hi.x = max(hi.x, v.x); hi.z = max(hi.z, v.y)
		_put_volumes(bbl, [{"ring": r, "y0": 0.0, "y1": float(it["h"]), "aabb": AABB(lo, hi - lo), "p": p,
			"b": {"bbl": bbl, "cls": it["cls"], "floors": it.get("floors", 1), "year": it.get("year", 2000), "height": it["h"]}}])
		var m: Dictionary = world.mason.stands(bbl) if world and not it.get("cons", false) else {}
		if not m.is_empty(): _put_volumes(bbl, _designed(bbl, m))      # (until the blocks stand again it is the one there was)
	marks.set_assemblies(parents, boundaries)


# A designed building (mason.gd) as clicks, marks, the lens and walkers know it: its plan, up to its highest point, and that
# of each leg of an odd lot it stands on.
func _designed(bbl: String, m: Dictionary) -> Array:
	var was: Dictionary = B[by_bbl[bbl][0]]["b"]
	return world.mason.parts(m).map(func(part):
		var r := PackedVector2Array()
		for q in part[0]: r.append(Vector2(q.x, -q.y))
		var h: float = part[1]
		var box := Rect2(r[0], Vector2.ZERO)
		for q in r: box = box.expand(q)
		return {"ring": r, "y0": 0.0, "y1": h, "m": m, "p": parcel_of.get(bbl, {}),
			"aabb": AABB(Vector3(box.position.x, 0.0, box.position.y), Vector3(box.size.x, h, box.size.y)),
			"b": {"bbl": bbl, "cls": was.cls, "floors": was.floors, "year": was.year, "height": h}})


# The rebuilt blocks stand: a changed lot is clicked and marked as the building it now has.
var _tops := 0
var _stood := {}            # a lot that was empty when the town was made -> the design it has now
func _blocks_stand() -> void:
	var tops: int = world.mason.tops_now()
	var fresh: bool = tops != _tops            # (no gold lid over a rooftop that has just come)
	_tops = tops
	for bbl in world.mason.mine:
		var m: Dictionary = world.mason.stands(bbl)
		if m.is_empty() or bool(world.dyn.get(bbl, {}).get("cons", false)): continue
		var bare: bool = by_bbl.get(bbl, []).is_empty()
		if (_stood.get(bbl) if bare else B[by_bbl[bbl][0]].get("m")) == m: continue
		if bare: _stood[bbl] = m
		else: _put_volumes(bbl, _designed(bbl, m))
		if life: life.signs.again(bbl)
		fresh = true
	if fresh:
		_build_owned(owned_list)
		_build_marks()


# --shot=out.png [--msgs=page_messages.jsonl] [--hover=bbl] [--view=x,y,dist,yaw_deg,tilt] [--time=H] [--month=1..12] [--weather=K] [--tier=0|1|2] [--frames=N]
# Build the city from --payload-file, put the camera there (payload metres: x east, y north),
# save one picture and quit. For checking the look without the game.
func _one_shot(out: String) -> void:
	walk_flights = false
	_say("")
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
			"--site-clock":   # the building sites as they are this many seconds into their rounds (sites.gd)
				world.sites.clock = float(kv[1])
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
	if life: life.signs.work(0)
	if world:
		world.rebuild_due_cells(false)
		world.mason.settle(cam)
		if world.streets: world.streets.settle()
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
					if v.size() > 2: hero.eye.zoom = float(v[2])
					continue
				yaw = deg_to_rad(float(v[0]))
				walk_pitch = deg_to_rad(float(v[1])) if v.size() > 1 else walk_pitch
				if v.size() > 2: hero.eye.zoom = float(v[2])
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
				pin_list.append([at + Vector3(0, 4.5 if lens_lids or (world and world.mason.topped(str(e[0]))) else 1.5, 0), SALE_COL.get(str(e[1]), SALE_COL["built"]), "sale"])
		for e in marks_msg.get("firm", []):
			var at := _anchor(str(e[0]))
			if at != Vector3.INF:
				pin_list.append([at + Vector3(0, 4.5 if lens_lids or (world and world.mason.topped(str(e[0]))) else 1.8, 0), Color("#f07a12"), str(e[1])])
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


# Settings and F11 share the root Window so Godot owns the mode and resize events.
var display := "windowed"
var windowed_rect := Rect2i()
var restore_maximized := false
var last_f11 := -1000

func set_display(mode: String) -> void:
	if mode in ["borderless", "exclusive"]:
		mode = "fullscreen"
	if mode not in ["windowed", "fullscreen"] or mode == display:
		return
	var win := get_window()
	if mode == "fullscreen":
		restore_maximized = win.mode == Window.MODE_MAXIMIZED
		if win.mode == Window.MODE_WINDOWED:
			windowed_rect = Rect2i(win.position, win.size)
		win.mode = Window.MODE_FULLSCREEN
	else:
		win.mode = Window.MODE_WINDOWED
		if restore_maximized:
			win.mode = Window.MODE_MAXIMIZED
		elif windowed_rect.has_area():
			win.size = windowed_rect.size
			win.position = windowed_rect.position
	display = mode
	_restore_webview_background()
	_queue_fit()


func toggle_fullscreen() -> void:
	# WebView can forward the same physical key twice. Never debounce Settings.
	var now := Time.get_ticks_msec()
	if now - last_f11 < 300:
		return
	last_f11 = now
	set_display("windowed" if display == "fullscreen" else "fullscreen")
	_send({"t": "display", "mode": display})


# Godot rebuilds the Win32 style when switching modes or restoring a
# minimized fullscreen window. WRY only removes child clipping at creation.
func _restore_webview_background() -> void:
	if not web or OS.get_name() != "Windows" or not ClassDB.class_exists("BwEngine"):
		return
	var result := int(ClassDB.class_call_static("BwEngine", "restore_webview_background"))
	if result < 0:
		push_warning("WINDOW could not restore the transparent WebView background")
	elif result > 0:
		print("WINDOW restored city behind WebView after native style change")


var fit_pending := false

func _queue_fit() -> void:
	if fit_pending:
		return
	fit_pending = true
	_fit_window.call_deferred()


func _fit_window() -> void:
	fit_pending = false
	var win := get_window()
	if win.get_window_id() < 0 or win.mode == Window.MODE_MINIMIZED:
		return
	var client := DisplayServer.window_get_size(win.get_window_id())
	if client.x <= 0 or client.y <= 0:
		return
	_bind_surface(win, client)
	_restore_webview_background()


func _bind_surface(win: Window, client: Vector2i) -> void:
	# A matching logical viewport doesn't prove the final blit fills the window.
	# Bind both ends in client pixels, including Windows' extra fullscreen row.
	# Keep the chosen render scale and the camera/input coordinate system intact.
	if win.size != client:
		win.size = client
	if win.content_scale_size != client:
		win.content_scale_size = client
	var rid := win.get_viewport_rid()
	RenderingServer.viewport_set_size(rid, client.x, client.y)
	if win.get_window_id() >= 0:
		RenderingServer.viewport_attach_to_screen(rid, Rect2i(Vector2i.ZERO, client), win.get_window_id())
	if web:
		web.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	print("WINDOW mode %d client %s viewport %s target %s panels %s" % [
		win.mode, client, win.get_visible_rect().size, win.get_texture().get_size(),
		web.size if web else Vector2.ZERO])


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
