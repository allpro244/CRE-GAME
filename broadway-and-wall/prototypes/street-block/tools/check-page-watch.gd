# Run with --headless --script against a shell-dev project. The shell's own code when the page dies: a silent page and its
# own reload are left alone, a dead one is made new with its last mark, the city stays, and a page that dies every time
# is left closed. (What a real WebView2 does was measured on Windows: page_watch.gd.)
extends SceneTree
class Page extends Control:
	var sent := []
	func eval(s): sent.append(s)
	func post_message(s): sent.append(s)
	func load_url(u): sent.append(u)
	signal page_load_started(url)
class Shell extends "res://shell.gd":
	var opened := []
	var built := 0
	func _ready() -> void:
		set_process(false)
	func set_walking(on: bool, _at := {}) -> void:
		walking = on
	func _open_page(layer: Node, back := false) -> void:
		opened.append(back)
		web = Page.new()
		layer.add_child(web)
		page_watch.watch(web, "user://none")
	func _restore_webview_background() -> void: pass
	func _queue_fit() -> void: pass
	func _build_owned(_a) -> void: built += 1
class Eng:
	var pending := {}
	func ready_message() -> Dictionary: return {"t": "eng-ready", "on": true}
	func handle_raw(_m) -> bool: return true
func _initialize() -> void: run.call_deferred()
var bad := 0
func ok(name: String, on: bool) -> void:
	print("ok   " if on else "FAIL ", name)
	if not on: bad += 1
func run() -> void:
	var s := Shell.new()
	root.add_child(s)
	s.eng = Eng.new()
	s.status = Label.new(); s.add_child(s.status)
	var layer := CanvasLayer.new(); s.add_child(layer)
	s.page_watch = load("res://page_watch.gd").new(s._page_died)
	s._open_page(layer)
	var w = s.page_watch
	var first = s.web
	s._on_ipc('{"t":"game","month":3,"seed":123456789,"at":1766373000123,"whole":true,"good":true}')
	s._on_ipc('{"t":"alive","at":"http://res.ui/index.html#alive-0"}')
	ok("the page's address without its mark", w.here == "http://res.ui/index.html")
	ok("no death to tell of", not s._engine_ready().has("back"))
	# busy for a minute, then its own reload at an old mark
	for i in 600: w.poll(0.1)
	ok("asked and marked while silent", w.marks > 5 and first.sent.any(func(x): return x.contains("#alive-")))
	ok("a silent page is not dead", s.opened == [false] and not w.closing)
	s._on_ipc('{"t":"ui","over":false}')
	first.page_load_started.emit("http://res.ui/index.html#alive-2")
	ok("its own reload is not a death", not w.closing)
	first.page_load_started.emit("http://res.ui/index.html")
	ok("nor is one without a mark", not w.closing)
	# dead: the mark loads it afresh
	s.lens_mode = "demand"; s.transit.enabled = true; s.sel_i = 3; s.held = [["old", {}]]
	s.eng.pending = {5: 1}; s.typing = true; s.walking = true; s.world = Node3D.new(); s.add_child(s.world)
	s.C = {"parcels": [{"bbl": "1", "ring": [[1.5, 2]]}], "buildings": [{"b": 1}], "lines": {"curb": []}}
	for i in 60: w.poll(0.1)
	first.page_load_started.emit("http://res.ui/index.html#alive-%d" % w.marks)
	ok("a load at the new mark is", w.closing)
	s._on_ipc('{"t":"clear"}')
	ok("the page in its place is not listened to", s.world != null)
	for i in 6: await process_frame
	ok("opened again, with its game asked for", s.opened == [false, true] and s.web != first and not is_instance_valid(first))
	ok("the dead one's calls are forgotten", s.eng.pending.is_empty() and not s.typing and not s.walking)
	ok("so are its map lens and the lot it had picked", s.lens_mode == "none" and not s.transit.enabled and s.sel_i == -1 and s.held.is_empty())
	var r: Dictionary = s._engine_ready()
	ok("its mark comes back as it was", r.back == '{"t":"game","month":3,"seed":123456789,"at":1766373000123,"whole":true,"good":true}')
	var stood = s.world
	s._apply_city({"parcels": [{"bbl": "1", "ring": [[1.5, 2]]}], "buildings": [{"b": 1}], "lines": {}})
	ok("the same town stays standing", s.world == stood and not stood.is_queued_for_deletion() and not s.same_city)
	s._on_ipc('{"t":"game"}')
	ok("told once", not s._engine_ready().has("back"))
	# and again, each time at once
	for k in 3:
		s._on_ipc('{"t":"alive","at":"http://res.ui/index.html?back=1"}')
		for i in 60: w.poll(0.1)
		s.web.page_load_started.emit("http://res.ui/index.html?back=1#alive-%d" % w.marks)
		for i in 6: await process_frame
	ok("the third death within a minute of an opening closes it for good", s.opened.size() == 4 and s.web == null and s.status.text.contains("stay closed"))
	# a page opened again that never comes up at all: tried again, then closed; the first one of a run is waited for
	w = load("res://page_watch.gd").new(func(keep): s.opened.append(keep))
	s.opened = []; s.web = Page.new(); layer.add_child(s.web)
	w.watch(s.web, "user://none")
	for i in 6000: w.poll(0.1)
	await process_frame
	ok("the first page may take its time", s.opened.is_empty())
	w.opened_again = true
	for k in 3:
		w.watch(Page.new(), "user://none")
		for i in 400: w.poll(0.1)
		await process_frame
	ok("one that never comes up is tried again, then left closed", s.opened == [true, true, false])
	quit(1 if bad else 0)
