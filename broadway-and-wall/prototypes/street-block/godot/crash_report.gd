# ONE FILE WHEN THE GAME ENDS BADLY. The player finds "Broadway & Wall crash <date time>.zip" on the Desktop and sends
# it by hand; the game sends nothing. It is made
#   - at the next start, when the game before this one ended without closing (its session file is still there);
#   - at once, when the panels' page dies (`page_died`) or the engine panics (BwEngine take_panic).
# While the game runs, user://crash/<start>-<process id>.txt holds what the log does not: the town, the settings, a line
# a minute of memory, what the player did, when the picture stood still. Beside it, .log is the game's log with the clock
# on every line (timed_log.gd). Every clean way out removes both. In the zip: that file made readable, the logs of the
# same session, Windows' records of the screen driver and of this game, and the list of the web view's crash files (never
# the files: a dump is a copy of memory). The player's name, folder and PC's name are cut out.
#
# What it costs: a frame, two clock reads. The session file is written by one thread of its own and the zip by another.
# On Windows an open file cannot be renamed, so a session file that can be is one whose game is gone.
extends Node

const TITLE := "Broadway & Wall crash"
const PLACE := "user://crash"
const WEB := "user://webview/EBWebView/Crashpad/reports"
const PEEK_MS := 100            # the writing thread looks for lines this often
const ALIVE_S := 10             # and writes down that the game lives this often
const STILL_S := 5              # no frame for this long is written down, again at 30 s, then every minute
const SLOW_MS := 200            # a frame longer than this gets a line in the log, one a second at most
const WEEK := 7 * 86400         # how far back Windows is asked about the graphics driver
const MAX_REPORTS := 3          # in one session, each in place of the last

var place := PLACE              # (the check sets these three)
var desktop := ""
var web_dumps := WEB
var shell = null                # shell.gd: its `_send`, `web` and `status`
var on := false
var engine = null               # a BwEngine of our own: vitals, take_panic, another_runs
var id := ""
var file: FileAccess            # this session's; only `_write` touches it once that runs
var writer: Thread
var maker: Thread
var stop := false               # the session is over: both threads end
var gate := Mutex.new()
var lines := PackedStringArray()   # for `writer`, under `gate`
var timed = null                # timed_log.gd
var beat := 0                   # when the last frame began, ms
var slow := 0                   # the longest wait between two frames since the last minute's line
var slow_due := 0
var slow_more := 0              # slow frames since the last line about one
var doing := "starting"         # what the page last asked of the shell, and when; `acted`, what the player last did:
var doing_at := 0               # both under `gate`, for `writer` to say when the picture stands still
var acted := ""
var due := 0
var minute_due := 0
var vitals := ""
var month := ""
var window := ""
var town := {}
var told := {"walk": "walk off", "photo": "photo off"}   # the last of each setting the page told
var notice := {}                # what the page is told, until the player has seen it
var made := ""                  # the zip, where it is
var making := false             # a report of this session is being made
var rounds := 0                 # how often the writing thread has written what there was
var why_next := ""              # a report asked for while one is being made
var count := 0


# First of all in the shell's _ready. `force`: the check, which runs headless.
func begin(for_shell, force := false) -> void:
	shell = for_shell
	on = force or _wanted()
	process_mode = Node.PROCESS_MODE_ALWAYS
	set_process(on)
	if not on:
		return
	if ClassDB.class_exists("BwEngine"):
		engine = ClassDB.instantiate("BwEngine")
	if _engine_can("vitals_start"):
		engine.vitals_start()
	id = "%d-%d" % [int(Time.get_unix_time_from_system()), OS.get_process_id()]
	DirAccess.make_dir_recursive_absolute(place)
	var dead := _dead_sessions()
	file = FileAccess.open(_path(id), FileAccess.WRITE)
	if file == null:
		push_warning("CRASH no session file: %s" % error_string(FileAccess.get_open_error()))
		on = false
		set_process(false)
		return
	file.store_line(_alive())
	file.flush()
	timed = preload("res://timed_log.gd").new()
	timed.open(_path(id, ".log"))
	OS.add_logger(timed)
	print("SESSION ", id)       # (how this session's log is told from the others)
	beat = Time.get_ticks_msec()
	doing_at = beat
	var build := OS.get_executable_path().get_base_dir().path_join("support/build.txt")
	for fact in [["Build", FileAccess.get_file_as_string(build).strip_edges() if FileAccess.file_exists(build) else "not known"],
			["Engine", "Godot %s, %s" % [Engine.get_version_info().string, "release" if not OS.is_debug_build() else "debug"]],
			["System", "%s %s" % [OS.get_name(), OS.get_version_alias()]],
			["Processor", "%s, %d threads" % [OS.get_processor_name(), OS.get_processor_count()]],
			["Graphics card", RenderingServer.get_video_adapter_name()]]:
		_line("H", "%s: %s" % fact)
	writer = Thread.new()
	writer.start(_write)
	if not dead.is_empty():
		_make("closed", dead)


# A machine at work (a picture, a test, the benchmark, which keeps its own logs) makes no report and leaves the ones due.
func _wanted() -> bool:
	var args := OS.get_cmdline_args() + OS.get_cmdline_user_args()
	if args.has("--crash-report"):      # (developers: with the dev bridge)
		return true
	for a in args:
		if a == "--headless" or a == "--fake-page" or a.begins_with("--pcbench") or a.begins_with("--shot=") or a.begins_with("--ws-bridge="):
			return false
	return DisplayServer.get_name() != "headless"


func _engine_can(call_name: String) -> bool:
	return engine != null and engine.has_method(call_name)


# Every clean way out: the window's close button, Alt+F4 and Windows asking (the first), a quit from the game (the second).
func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST or what == NOTIFICATION_EXIT_TREE:
		_end()
	if what == NOTIFICATION_EXIT_TREE and maker:
		maker.wait_to_finish()   # (it looks at `stop`: what it had not made is made at the next start)
		maker = null


func _end() -> void:
	if not on:
		return
	on = false
	stop = true
	set_process(false)
	writer.wait_to_finish()
	if making or why_next != "":
		file.store_line("C")     # (a report was on its way: it is made at the next start)
	file.close()
	timed.close()
	if not (making or why_next != ""):
		_remove(id)


# ------------------------------------------------------------------ while the game runs

func _process(_delta: float) -> void:
	var now := Time.get_ticks_msec()
	var took := now - beat
	if took > slow:
		slow = took
	if took > SLOW_MS:
		_slow_frame(now, took)
	beat = now
	if now >= due:
		due = now + 1000
		_second(now)


func _slow_frame(now: int, took: int) -> void:
	if now < slow_due:
		slow_more += 1
		return
	slow_due = now + 1000
	print("SLOW FRAME %d ms%s%s" % [took, " (page: %s)" % doing if doing_at >= beat else "", ", %d more since the last such line" % slow_more if slow_more > 0 else ""])
	slow_more = 0


func _second(now: int) -> void:
	if _engine_can("take_panic"):
		var p := str(engine.take_panic())
		if p != "":                 # (its hook has printed it: engine-gd panics.rs)
			_line("F", p)
			_make("engine")
	var v := str(engine.vitals()) if _engine_can("vitals") else ""
	if now < minute_due and (v == "" or v == vitals):
		return
	if v != "" and v == vitals and now < minute_due + 5000:
		return       # (the engine takes its sample about once a minute: the line waits a moment for the new one)
	vitals = v
	minute_due = now + 60000
	_window()
	_line("M", "%s|%d|%d|%d|%s" % [month, int(Engine.get_frames_per_second()), slow,
		int(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) / 1048576.0), v])
	print("CLOCK %s %s" % [Time.get_time_string_from_system(), month])    # (the log has no times of its own)
	slow = 0


func _window() -> void:
	var w := get_window()
	var now := "%d x %d, %s" % [w.size.x, w.size.y, {Window.MODE_FULLSCREEN: "fullscreen", Window.MODE_MAXIMIZED: "maximised", Window.MODE_MINIMIZED: "minimised"}.get(w.mode, "windowed")]
	if now != window:
		window = now
		_line("H", "Window: " + now)


func _line(kind: String, text: String) -> void:
	var s := "%s %s %s" % [kind, Time.get_time_string_from_system(), text.replace("\n", " ")]
	gate.lock()
	lines.append(s)
	if kind == "A": acted = s.substr(2)
	gate.unlock()


static func _alive() -> String:
	return "T %010d" % int(Time.get_unix_time_from_system())


# The writing thread: the lines as they come, a sign of life in the file's first line, and how long the window stood
# still, which is written while it does (a game that hangs and dies tells nobody). It needs nothing from Godot's own
# thread but `beat`, one number.
func _write() -> void:
	var alive_at := Time.get_ticks_msec() + ALIVE_S * 1000
	var before := Time.get_ticks_msec()
	var awake := 0          # when this thread itself came back from standing still
	var froze := 0          # the last frame before the picture stood still; `said`: how long, by its last line
	var said := 0
	while not stop:
		OS.delay_msec(PEEK_MS)
		var now := Time.get_ticks_msec()
		if now - before >= STILL_S * 1000:
			_still("everything stood still for %d s until now: the PC slept, or something held the whole game" % ((now - before) / 1000))
			awake = now
		before = now
		var last := maxi(beat, awake)
		var quiet := (now - last) / 1000
		if said > 0 and last != froze:
			_still("the picture moves again after %d s" % ((last - froze) / 1000))
			said = 0
		if quiet >= (STILL_S if said == 0 else 30 if said < 30 else (said / 60 + 1) * 60):
			froze = last
			said = quiet
			_still(_frozen(last, quiet))
		gate.lock()
		var out := lines.duplicate()
		lines.clear()
		gate.unlock()
		if now >= alive_at:
			alive_at = now + ALIVE_S * 1000
			file.seek(0)
			file.store_string(_alive())
			file.seek_end()
		elif out.is_empty():
			rounds += 1
			continue
		for s in out:
			file.store_line(s)
		file.flush()
		rounds += 1


func _still(text: String) -> void:
	_line("S", text)
	timed.put("FREEZE " + text)


const FROZE := "no new picture since "
# What a message of the page has the shell do, where that can take long by itself.
const WORK := {"starting": "it was starting", "city": "it was building the town", "graphics": "it was changing the graphics setting", "display": "it was changing the window", "toggleFullscreen": "it was changing the window"}

func _frozen(last: int, quiet: int) -> String:
	gate.lock()
	var busy := ". Just before, " + str(WORK.get(doing, "the page had sent \"%s\"" % doing)) if doing_at >= last - 100 else ""
	var did := acted
	gate.unlock()
	var v = JSON.parse_string(engine.vitals()) if _engine_can("vitals") else null
	var n := func(k: String): return "?" if not v is Dictionary or v.get(k) == null else str(int(v[k]))
	return "%s%s (%d s)%s. Last done: %s. MB: %d free on the PC now; at the last minute's look the game had %s, the panels %s, the video card %s of %s in use" % [
		FROZE, _seconds(int(Time.get_unix_time_from_system()) - quiet).right(8), quiet, busy, did if did != "" else "nothing yet",
		int(OS.get_memory_info().get("free", 0) / 1048576), n.call("game_mb"), n.call("web_mb"), n.call("video_card_mb"), n.call("video_total_mb")]


# WHAT THE PLAYER DID, read off the messages the shell gets anyway: names of the engine's calls and lot numbers, nothing
# typed. A call that only reads, the pointer and the engine's own housekeeping are not acts.
const HOUSE := ["state_hold", "state_open", "state_deal", "state_held", "state_release", "state_lend", "state_take", "state_drop", "pc_free_mb", "month_drop", "state_patch", "parcels_load", "adjacency_load", "month_table", "version"]
const TOLD := ["sel", "graphics", "display", "lens", "walk", "photo", "phase"]

const CLOCK := "the clock runs"

func heard(msg: String) -> void:
	if not on or msg.begins_with('{"t":"ptr"'):
		return
	var head := msg.left(600)
	var t := head.get_slice('"', 3)
	gate.lock()
	doing = t
	doing_at = Time.get_ticks_msec()
	gate.unlock()
	if t == "eng":
		if not msg.right(60).contains('"read":true'):
			_call(head)
	elif t in TOLD:
		if msg.length() < 4000: _told(t, JSON.parse_string(msg))
	elif t == "eng-month":
		_line("A", CLOCK)       # (a month played ahead asks for nothing when it is taken)
	elif t == "toggleFullscreen":
		_line("A", "F11")
	elif t == "here":
		_here(JSON.parse_string(msg))
	elif t == "city":           # (the town is built from this message, before the page has the game to tell of)
		var seed := RegEx.create_from_string('"seed":(\\d+)').search(head)
		_line("H", "Town last built: %s, map number %s" % [head.get_slice('"name":"', 1).get_slice('"', 0).left(40), seed.get_string(1) if seed else "?"])
	elif t == "ready" or t == "eng-hello":
		_tell.call_deferred()
	elif t == "report-seen":
		notice = {}
	elif t == "show-report" and made != "":
		OS.shell_show_in_file_manager(ProjectSettings.globalize_path(made))


func _call(head: String) -> void:
	var name := head.get_slice('"call":"', 1).get_slice('"', 0)
	if name in HOUSE or head.left(60).contains('"lane":1,'):
		return
	var a := head.get_slice('"a":"', 1).get_slice('"', 0)
	if name == "iface_call" or name == "iface_act":
		name = a
	elif name == "creation_json":
		if a.get_slice("\\u0001", 0) != "newGame": return     # (the setup page asks for names and towns)
		name = "a new game"
	elif name.begins_with("month_run"):
		name = CLOCK
	var lot := RegEx.create_from_string('\\\\"(\\d{10})\\\\"').search(head.get_slice('"b":"', 1))
	_line("A", name + (" " + lot.get_string(1) if lot else ""))


func _told(t: String, m) -> void:
	if not m is Dictionary:
		return
	var act := ""
	match t:
		"sel": act = "picked lot %s" % str(m.bbl).left(16) if m.get("bbl") != null else ""
		"graphics":
			var q := "%s %s" % [str(m.get("q", "")), JSON.stringify(m.get("overrides", {})) if m.get("overrides") else ""]
			act = "graphics " + q.strip_edges()
			if told.get(t) != act: _line("H", "Graphics: " + q.strip_edges())
		"display": act = "display " + str(m.get("mode", ""))
		"lens": act = "map colours " + str(m.get("lens", ""))
		"phase": act = "game " + str(m.get("phase", ""))
		_: act = "%s %s" % [t, "on" if m.get("on", true) else "off"]
	if act != "" and told.get(t) != act:      # (a page tells its settings again when it opens)
		_line("A", act)
	told[t] = act


# {t:"here"} (src/godot/crashReport.tsx): the month, the desk open, and which town this is
func _here(m) -> void:
	if not m is Dictionary:
		return
	if m.has("month"):
		month = str(m.month)
		_line("H", "Game month: " + (month if month != "" else "no game was open"))
		if month != "": print("MONTH %s at %s" % [month, Time.get_time_string_from_system()])
	if m.has("desk"): _line("A", "opened " + str(m.desk))
	for k in ["Version", "Town", "Map number", "Economy number"]:
		if m.has(k) and town.get(k) != m[k]:
			town[k] = m[k]
			_line("H", "%s: %s" % [k, str(int(m[k]) if m[k] is float else m[k])])


# The panels' page died (shell.gd): `note`, how it was seen.
func page_died(note: String) -> void:
	if on:
		_line("D", note)
		_make("page")


# ------------------------------------------------------------------ the games that ended badly

func _path(of: String, ext := ".txt") -> String:
	return place.path_join(of + ext)


func _remove(of: String) -> void:
	for ext in [".log", ".txt"]:
		if FileAccess.file_exists(_path(of, ext)): DirAccess.remove_absolute(_path(of, ext))


# The session files whose game is gone, each taken over under this process' number (two games started together do not
# both report it), the newest last.
func _dead_sessions() -> Array:
	var dead := []
	for f in DirAccess.get_files_at(place):
		var who := f.get_basename().split("-")
		if f.get_extension() != "txt" or who.size() < 2 or not who[1].is_valid_int() or _runs(int(who[1])):
			continue
		var mine := "%s-%d-%s" % [who[0], OS.get_process_id(), who[-1]]     # (start, whose it is now, whose it was)
		if f.get_basename() == mine or DirAccess.rename_absolute(place.path_join(f), _path(mine)) == OK:
			dead.append(mine)
			if FileAccess.file_exists(_path(f.get_basename(), ".log")) and f.get_basename() != mine:
				DirAccess.rename_absolute(_path(f.get_basename(), ".log"), _path(mine, ".log"))
	dead.sort()
	return dead


func _runs(pid: int) -> bool:
	if pid == OS.get_process_id():
		return false        # (Windows gives numbers out again)
	if _engine_can("another_runs"):
		return engine.another_runs(pid)
	if OS.get_name() == "Windows":
		return false        # (an open session file cannot be renamed)
	var other := FileAccess.open("/proc/%d/comm" % pid, FileAccess.READ)
	return other != null and other.get_line() == FileAccess.open("/proc/self/comm", FileAccess.READ).get_line()


# ------------------------------------------------------------------ the zip

func _make(why: String, dead := []) -> void:
	if maker:
		why_next = why
		return
	if dead.is_empty():
		if count >= MAX_REPORTS:
			return
		count += 1
		making = true
	maker = Thread.new()
	maker.start(_make_all.bind(why, dead))


# On the zip's own thread. `dead`: the sessions that ended (none: this one goes on).
func _make_all(why: String, dead: Array) -> void:
	var live := dead.is_empty()
	var names: Array = [id] if live else dead
	if live:
		_nap(4000 if OS.get_name() == "Windows" else 400)     # (the last lines; the web view and Windows write theirs)
	var games: Array = names.slice(-4).map(func(n): return _read_session(_path(n)))
	var newest: Dictionary = games[-1]
	var until: int = int(Time.get_unix_time_from_system()) if live else newest.end + 600
	var windows := _ask_windows(games[0].start - 60, until)
	if stop:
		return
	if windows.has("power"):
		windows.power = _until_restart(windows.power, newest.end)
	if not live:
		for g in games.duplicate():
			if not g.closed and _windows_shut_down(windows, g):
				games.erase(g)
		if games.is_empty():
			_forget(dead)
			return
		newest = games[-1]
		if newest.closed:
			why = "page" if not newest.deaths.is_empty() else "engine"
	var cut := cleaner()
	var texts := {"report.txt": _report(why, newest), "game.log": _timed_log_of(newest), "windows.txt": _windows_text(windows, newest.start - 60, until), "panels crash files.txt": _dumps(newest.start), "godot.log": _log_of(newest)}
	for k in range(games.size() - 2, -1, -1):
		var folder := "earlier %d/" % (games.size() - 1 - k)
		texts[folder + "report.txt"] = _report("closed", games[k])
		texts[folder + "game.log"] = _timed_log_of(games[k])
	for k in texts:
		texts[k] = clean(texts[k], cut)
	var name := "%s %s.zip" % [TITLE, _when(newest.end if not live else int(Time.get_unix_time_from_system())).replace(":", ".")]
	var there := desktop if desktop != "" else OS.get_system_dir(OS.SYSTEM_DIR_DESKTOP)
	var own := place.path_join("reports")
	if newest.report != "":            # (that session has one already: it is made again with more in it, not a second one)
		name = newest.report
	elif live:                         # (on disk before the zip is: a game that dies in between knows its report)
		_line("R", name)
		var at := rounds
		while rounds < at + 2 and not stop: _nap(PEEK_MS)
		if stop: return
	var out := ""
	if there != "" and there != "." and DirAccess.dir_exists_absolute(there) and _zip(there.path_join(name), texts):
		out = there.path_join(name)
	else:
		DirAccess.make_dir_recursive_absolute(own)
		if _zip(own.path_join(name), texts):
			out = own.path_join(name)
	if out != "":
		if not live: _forget(dead)
	_made.call_deferred(why, out, out.begins_with(own))


func _forget(dead: Array) -> void:
	for n in dead:
		_remove(n)
	_made.call_deferred("", "", false)


func _made(why: String, path: String, in_game_folder: bool) -> void:
	if maker:
		maker.wait_to_finish()
		maker = null
	making = false
	if path != "":
		made = path
		notice = {"t": "report", "why": why, "desktop": not in_game_folder, "name": path.get_file()}
		print("CRASH report made (%s): %s" % [why, path.get_file()])
		_tell()
	elif why != "":
		print("CRASH no report could be written")
	if why_next != "" and on:
		var next := why_next
		why_next = ""
		_make(next)


# The page has the words and the button (src/godot/crashReport.tsx). No page: one line where the city's own text stands.
func _tell() -> void:
	if notice.is_empty() or shell == null:
		return
	shell._send(notice)
	if shell.web == null and shell.status and shell.status.visible and not shell.status.text.contains(notice.name):
		shell.status.text = (shell.status.text + "\nA report is %s: %s" % ["on your Desktop" if notice.desktop else "in the game's folder", notice.name]).strip_edges()


static func _zip(path: String, texts: Dictionary) -> bool:
	var z := ZIPPacker.new()
	if z.open(path) != OK:
		return false
	var ok := true
	for k in texts:
		ok = z.start_file(k) == OK and z.write_file(str(texts[k]).to_utf8_buffer()) == OK and z.close_file() == OK and ok
	return z.close() == OK and ok


# ------------------------------------------------------------------ what is in it

# {start, end, facts, minutes, acts, still, faults, deaths, report, closed} of a session file.
func _read_session(path: String) -> Dictionary:
	var g := {"name": path.get_file().get_basename(), "start": 0, "end": 0, "facts": {}, "minutes": [], "acts": [], "still": [], "faults": [], "deaths": [], "report": "", "closed": false}
	g.start = int(g.name.get_slice("-", 0))
	g.end = g.start
	for l in FileAccess.get_file_as_string(path).split("\n", false):
		var text := l.substr(11)
		match l.left(1):
			"T": g.end = maxi(g.start, int(l.substr(2)))
			"H": g.facts[text.get_slice(": ", 0)] = text.substr(text.find(": ") + 2)
			"M": g.minutes.append([l.substr(2, 8), text])
			"A":
				if not g.acts.is_empty() and g.acts[-1][1] == text:
					g.acts[-1][2] = " to " + l.substr(2, 8)
				else:
					g.acts.append([l.substr(2, 8), text, ""])
			"S": g.still.append(l.substr(2))
			"F": g.faults.append(l.substr(2))
			"D": g.deaths.append(l.substr(2))
			"R": g.report = text
			"C": g.closed = true
	return g


# (local time)
static func _when(unix: int) -> String:
	return Time.get_datetime_string_from_unix_time(unix + int(Time.get_time_zone_from_system().bias) * 60, true).left(16)


func _report(why: String, g: Dictionary) -> String:
	var said: Dictionary = {}
	for m in g.minutes:
		var v = JSON.parse_string(m[1].get_slice("|", 4)) if m[1].get_slice("|", 4) != "" else null
		if v is Dictionary:
			said = v
	var f: Dictionary = g.facts
	var out := PackedStringArray(["Broadway & Wall: " + {"closed": "the game closed unexpectedly", "page": "the panels' page stopped", "engine": "the game's engine failed"}[why],
		"The game sends this nowhere: the player does. The player's name and folders and the PC's name were cut out.", ""])
	out.append("Game build: %s" % f.get("Build", "not known"))
	out.append("Graphics card: %s" % (said.gpu if said.get("gpu") else f.get("Graphics card", "not known")))
	out.append("Graphics driver: %s" % (said.driver if said.get("driver") else "not known"))
	if not g.still.is_empty() and g.still[-1].substr(9).begins_with(FROZE):
		out.append("THE PICTURE FROZE at %s and did not move again" % g.still[-1].substr(9 + FROZE.length(), 8))
	out.append("Started: %s" % _when(g.start))
	out.append("Last sign of life: %s (to within %d s)" % [_seconds(g.end), ALIVE_S])
	for k in f:
		if not k in ["Graphics card", "Build"]: out.append("%s: %s" % [k, f[k]])
	out.append("Run as administrator: %s" % {true: "yes", false: "no"}.get(said.get("elevated"), "not known"))
	if not g.deaths.is_empty(): out.append_array(["", "THE PANELS' PAGE STOPPED"] + g.deaths)
	if not g.faults.is_empty(): out.append_array(["", "THE ENGINE FAILED (thread, message, file, line, call)"] + g.faults)
	out.append_array(["", "THE LAST TEN THINGS THE PLAYER DID"])
	for a in g.acts.slice(-10):
		out.append("%s%s  %s" % [a[0], a[2], a[1]])
	if g.acts.is_empty(): out.append("none")
	out.append_array(["", "WHEN THE PICTURE STOOD STILL (%d s or more)" % STILL_S])
	out.append_array(g.still.slice(-60) if not g.still.is_empty() else ["never"])
	out.append_array(["", "ONE LINE A MINUTE (MB; ? = not known; slowest: the longest wait between two frames; video: what the game has on the card, by Godot's count and by Windows', then the whole card)",
		"%-9s %-9s %4s %9s %8s %8s %8s %8s %8s %8s %8s %8s %8s %8s" % ["time", "month", "fps", "slowest", "game", "in RAM", "panels", "largest", "free", "PC has", "Godot's", "video", "card", "card has"]])
	for m in g.minutes:
		var p: PackedStringArray = m[1].split("|", true, 4)
		if p.size() < 5: continue        # (cut short by the end)
		var v = JSON.parse_string(p[4]) if p[4] != "" else null
		var row := ["game_mb", "game_ws_mb", "web_mb", "web_max_mb", "free_mb", "total_mb", "", "video_game_mb", "video_card_mb", "video_total_mb"].map(func(k):
			if k == "": return p[3]
			var n = v.get(k) if v is Dictionary else null
			return "?" if n == null else str(roundi(float(n))))
		out.append("%-9s %-9s %4s %6s ms %8s %8s %8s %8s %8s %8s %8s %8s %8s %8s" % ([m[0], p[0], p[1], p[2]] + row))
	return "\n".join(out) + "\n"


# The log Godot wrote in that session: the one with its number in it (Godot keeps the last twenty, renamed by date).
const HEAD_KB := 200
const TAIL_KB := 2500
func _log_of(g: Dictionary) -> String:
	var dir := str(ProjectSettings.get_setting("debug/file_logging/log_path", "user://logs/godot.log")).get_base_dir()
	var mark := "SESSION %s-%s\n" % [g.name.get_slice("-", 0), g.name.get_slice("-", g.name.get_slice_count("-") - 1)]
	var best: FileAccess = null
	for n in DirAccess.get_files_at(dir):
		var f := FileAccess.open(dir.path_join(n), FileAccess.READ)
		if f and _text(f.get_buffer(64 * 1024)).contains(mark) and (best == null or f.get_length() > best.get_length()):
			best = f
	return _whole(best)


# The same log with the clock on every line, from "SESSION" on (timed_log.gd).
func _timed_log_of(g: Dictionary) -> String:
	return _whole(FileAccess.open(_path(g.name, ".log"), FileAccess.READ))


static func _whole(best: FileAccess) -> String:
	if best == null:
		return "The game's log of that session is not there.\n"
	best.seek(0)
	var size := best.get_length()
	if size <= (HEAD_KB + TAIL_KB) * 1024:
		return _text(best.get_buffer(size))
	var head := _text(best.get_buffer(HEAD_KB * 1024))
	best.seek(size - TAIL_KB * 1024)
	return "%s\n\n(%d KB left out here)\n\n%s" % [head, size / 1024 - HEAD_KB - TAIL_KB, _text(best.get_buffer(TAIL_KB * 1024))]


# Bytes as text: from the first whole letter on, and without the holes two running games leave in one log.
static func _text(b: PackedByteArray) -> String:
	var from := 0
	while from < mini(4, b.size()) and (b[from] & 0xC0) == 0x80: from += 1
	var to := b.size()
	while to > from and to > b.size() - 4 and (b[to - 1] & 0x80) != 0: to -= 1
	var out := ""
	while from < to:
		var hole := b.find(0, from)
		if hole < 0 or hole > to: hole = to
		out += b.slice(from, hole).get_string_from_utf8()
		from = hole
		while from < to and b[from] == 0: from += 1
	return out


# The web view's crash files: their names, sizes and times.
func _dumps(since: int) -> String:
	var out := PackedStringArray(["The web view's own crash files since the game started (names, sizes and times; the files are not here):"])
	var older := 0
	for n in DirAccess.get_files_at(web_dumps) if DirAccess.dir_exists_absolute(web_dumps) else PackedStringArray():
		var path := web_dumps.path_join(n)
		var t := FileAccess.get_modified_time(path)
		if t < since: older += 1
		else: out.append("%s  %d KB  %s" % [_when(t), FileAccess.get_size(path) / 1024, n])
	if out.size() == 1: out.append("none")
	out.append("%d older ones" % older)
	return "\n".join(out) + "\n"


# ------------------------------------------------------------------ Windows' records

# One hidden PowerShell, 25 seconds at most: {section: [[unix time, source, number, text]]}, and "!" for what could not
# be read. The sources are named here and nothing else is asked for; an entry of the Application log must name this game
# or its web view, or be a graphics fault ("LiveKernelEvent": 141 and 117 are the card's). The driver and the faults of
# the last seven days: one that came before the game's end is worth knowing too. (No double quotes: the whole script is
# one argument.)
const DRIVERS := ["Display", "nvlddmkm", "amdkmdag", "amdwddmg", "amdkmdap", "igfx", "igfxn", "igfxnd", "dxgkrnl", "Microsoft-Windows-DxgKrnl", "Microsoft-Windows-WHEA-Logger"]
const ASK := """
$ErrorActionPreference = 'Stop';
try { [Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal' } catch { };
$ours = @('<GAME>', 'msedgewebview2.exe', 'LiveKernelEvent');
$out = New-Object Collections.ArrayList;
$zero = New-Object DateTime 1970, 1, 1, 0, 0, 0, ([DateTimeKind]::Utc);
function Secs($t) { [long][math]::Floor(($t.ToUniversalTime() - $zero).TotalSeconds) };
function Look($title, $log, $which, $keep, $named, $from, $to, $old) {
  [void]$out.Add('## ' + $title);
  try {
    foreach ($e in @(Get-WinEvent -LogName $log -MaxEvents 300 -Oldest:$old -FilterXPath ('*[System[(' + $which + ') and TimeCreated[@SystemTime>=''' + $from + ''' and @SystemTime<=''' + $to + ''']]]'))) {
      $first = $keep; if ($keep -is [hashtable]) { $first = $keep[$e.ProviderName] };
      $p = @($e.Properties | Select-Object -First $first | ForEach-Object { if ($_.Value -is [byte[]]) { '(data)' } else { [string]$_.Value } });
      if ($named -and -not @($p | Where-Object { $ours -contains $_ }).Count) { continue };
      $t = @($p | Where-Object { $_ }) -join '; ';
      if ($e.Id -eq 1000 -and $p.Count -ge 8) { $t = '{0} {1}, in module {3} {4}, at offset {7}, code {6}' -f $p };
      [void]$out.Add(('{0}|{1}|{2}|{3}' -f (Secs $e.TimeCreated), $e.ProviderName, $e.Id, ($t -replace '[\\r\\n|]+', ' ')));
    };
  } catch { if ([string]$_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { [void]$out.Add('!' + ($_.Exception.Message -replace '[\\r\\n]+', ' ')) } };
};
Look 'driver' 'System' '<DRIVERS>' 8 $false '<WEEK>' '<TO>' $false;
Look 'power' 'System' '(Provider[@Name=''User32''] and EventID=1074) or (Provider[@Name=''EventLog''] and (EventID=6006 or EventID=6008)) or (Provider[@Name=''Microsoft-Windows-Kernel-Power''] and EventID=41) or (Provider[@Name=''Microsoft-Windows-Winlogon''] and EventID=7002) or (Provider[@Name=''Microsoft-Windows-WER-SystemErrorReporting''] and EventID=1001)' 0 $false '<FROM>' '<NOW>' $true;
Look 'faults' 'Application' 'Provider[@Name=''Application Error'' or @Name=''Application Hang'' or @Name=''Windows Error Reporting'']' @{ 'Application Error' = 10; 'Application Hang' = 5; 'Windows Error Reporting' = 15 } $true '<WEEK>' '<TO>' $false;
[void]$out.Add('## kernel');
try {
  $dir = Join-Path $env:SystemRoot 'LiveKernelReports';
  foreach ($f in @(Get-ChildItem -LiteralPath $dir -Recurse -File -ErrorAction SilentlyContinue -ErrorVariable bad)) { [void]$out.Add(('{0}|{1}|{2}|' -f (Secs $f.LastWriteTime), $f.FullName.Substring($dir.Length + 1), [math]::Ceiling($f.Length / 1024))) };
  foreach ($b in @($bad)) { [void]$out.Add('!' + $b.Exception.Message) };
} catch { [void]$out.Add('!' + $_.Exception.Message) };
[void]$out.Add('## done');
[IO.File]::WriteAllLines('<OUT>', [string[]]$out.ToArray([string]), (New-Object Text.UTF8Encoding $false));
"""

func _script(from: int, to: int, out: String) -> String:
	var utc := func(t: int): return Time.get_datetime_string_from_unix_time(t) + ".000Z"
	return ASK.replace("<GAME>", OS.get_executable_path().get_file().replace("'", "''")).replace("<FROM>", utc.call(from)).replace("<WEEK>", utc.call(mini(from, to - WEEK))).replace("<TO>", utc.call(to)).replace("<NOW>", utc.call(int(Time.get_unix_time_from_system()))) \
		.replace("<DRIVERS>", "Provider[" + " or ".join(DRIVERS.map(func(d): return "@Name=''%s''" % d)) + "]").replace("<OUT>", out.replace("'", "''")).strip_edges().replace("\n", " ")


func _ask_windows(from: int, to: int) -> Dictionary:
	if OS.get_name() != "Windows":
		return {"!": ["This is not Windows: there is nothing to ask."]}
	var answer := place.path_join("windows-%d.txt" % OS.get_process_id())
	DirAccess.remove_absolute(answer)
	var pid := OS.create_process(OS.get_environment("SystemRoot").path_join("System32/WindowsPowerShell/v1.0/powershell.exe"),     # (create_process shows no window)
		["-NoProfile", "-NonInteractive", "-Command", _script(from, to, ProjectSettings.globalize_path(answer))])
	var left := 250
	while pid > 0 and left > 0 and not stop and OS.is_process_running(pid):
		OS.delay_msec(100)
		left -= 1
	if pid > 0 and OS.is_process_running(pid):
		OS.kill(pid)
	var text := FileAccess.get_file_as_string(answer) if FileAccess.file_exists(answer) else ""
	DirAccess.remove_absolute(answer)
	return _parse_windows(text)


static func _parse_windows(text: String) -> Dictionary:
	var by := {}
	var at := ""
	for l in text.replace("\r", "").split("\n", false):
		if l.begins_with("## "):
			at = l.substr(3)
			by[at] = []
		elif l.begins_with("!"):
			by[at + "!"] = by.get(at + "!", []) + [l.substr(1)]
		elif at != "":
			by[at].append(Array(l.split("|", true, 3)))
	if not by.has("done"):
		by["!"] = ["Windows could not be asked: PowerShell did not start or did not finish."]
	return by


# Windows closes a game itself when it shuts down, restarts or signs the player out, and that is no crash: such an entry
# around the last sign of life, and none of a fault.
static func _windows_shut_down(by: Dictionary, g: Dictionary) -> bool:
	for e in by.get("faults", []) + by.get("driver", []):
		if int(e[0]) >= g.end - 120 and int(e[0]) <= g.end + 120:
			return false
	for e in by.get("power", []):
		var after := int(e[0]) - int(g.end)
		if (int(e[2]) == 1074 and after >= -600 and after <= ALIVE_S + 5) or (int(e[2]) in [6006, 7002] and after >= -15 and after <= 60):
			return true
	return false


# When the whole PC went down with the game, Windows writes that at its next start, whenever that is: such an entry is
# kept if it is the first thing after the game's end. The rest of the days since is not this game's. (Oldest first.)
static func _until_restart(power: Array, end: int) -> Array:
	var out := []
	var back := 0
	for e in power:
		var at := int(e[0])
		if at > end + 600:
			if not int(e[2]) in [41, 6008, 1001] or (back > 0 and at > back + 300):
				break
			back = at if back == 0 else back
		out.append(e)
	return out


# `from`, `to`: the session, whose entries get a star.
func _windows_text(by: Dictionary, from: int, to: int) -> String:
	var out := PackedStringArray(["Windows' own records: the graphics driver, this game and its web view in the last 7 days, the PC switching off since the game started.",
		"* = while the game ran, or within ten minutes after"])
	for l in by.get("!", []): out.append(l)
	for part in [["driver", "THE GRAPHICS DRIVER AND FAILING HARDWARE (System log: Display 4101 is a driver that was started again)"], ["power", "THE PC SWITCHED OFF, RESTARTED OR SIGNED OUT (System log: 1074, 6006, 7002 asked for; 41, 6008, 1001 not)"],
			["faults", "THIS GAME, ITS WEB VIEW, AND THE CARD'S FAULTS (Application log: LiveKernelEvent 141 and 117 are the card's)"], ["kernel", "GRAPHICS FAULT FILES (C:\\Windows\\LiveKernelReports: names, sizes in KB and times)"]]:
		if not by.has(part[0]): continue
		out.append_array(["", part[1]])
		for e in by[part[0]]:
			if e.size() > 2: out.append("%s %s  %s %s  %s" % ["*" if int(e[0]) >= from and int(e[0]) <= to else " ", _seconds(int(e[0])), e[1], e[2], _others(e[3]) if e.size() > 3 else ""])
		if by[part[0]].is_empty() and not by.has(part[0] + "!"): out.append("none")
		for l in by.get(part[0] + "!", []): out.append("Could not be read: " + l)
	return "\n".join(out) + "\n"


static func _seconds(unix: int) -> String:
	return Time.get_datetime_string_from_unix_time(unix + int(Time.get_time_zone_from_system().bias) * 60, true)


# No other program is named: folders go from paths, and a program that is neither the game nor its web view.
static func _others(text: String) -> String:
	text = RegEx.create_from_string("(?i)(?:\\\\\\\\\\?\\\\)?[a-z]:\\\\[^;|]*\\\\").sub(text, "", true)
	text = RegEx.create_from_string("(?i)(name\\s*=\\s*)[^;|,)]+").sub(text, "$1(a program)", true)
	# (the game's own name has spaces in it, which end a name below: it is put by and set back)
	var game := OS.get_executable_path().get_file()
	if game != "": text = text.replacen(game, "\u0001")
	var ours := ["msedgewebview2.exe"]
	for m in RegEx.create_from_string("(?i)[\\w.+-]+\\.exe\\b").search_all(text):
		if not m.get_string().to_lower() in ours:
			text = text.replace(m.get_string(), "(a program)")
	return text.replace("\u0001", game)


# ------------------------------------------------------------------ nothing of the player's in it

# What is cut out, in order, as [what to look for, what stands there instead]. Mail addresses go first (a name in one
# would leave the rest of it), then whole folders, then names wherever they stand, in any case and either slash.
static func cleaner() -> Array:
	var cut := [["[\\w.+%'-]+@[\\w-]+(?:\\.[\\w-]+)+", "\u0001"]]
	var names := {}
	var folders := {}
	for v in ["USERPROFILE", "HOME", "OneDrive", "OneDriveConsumer", "OneDriveCommercial"]:
		var folder := OS.get_environment(v).replace("\\", "/").rstrip("/")
		if folder.length() < 4: continue
		folders[folder] = true
		if not v.begins_with("One"): names[folder.get_file()] = "\u0003"
	var longest := func(a, b): return a.length() > b.length()
	var order := folders.keys()
	order.sort_custom(longest)      # (OneDrive's folder stands in the player's and may be named after a firm)
	for folder in order:
		cut.append(["(?i)" + "[\\\\/]+".join(Array(folder.split("/")).map(_plain)) + "(?![\\w-])", "\u0002"])
	cut.append(["(?i)(?:\\b[a-z]:)?[\\\\/]+(?:users|documents and settings|home)[\\\\/]+[^\\\\/:*?\"'<>|\\r\\n\\t;,)]+", "\u0002"])
	cut.append(["S-1-5-21-[\\d-]+", "\u0003"])
	for v in ["USERNAME", "USER", "LOGNAME"]: names[OS.get_environment(v)] = "\u0003"
	for v in ["COMPUTERNAME", "USERDOMAIN", "HOSTNAME", "LOGONSERVER", "USERDNSDOMAIN"]: names[OS.get_environment(v).lstrip("\\")] = "\u0004"
	if FileAccess.file_exists("/etc/hostname"): names[FileAccess.open("/etc/hostname", FileAccess.READ).get_line().strip_edges()] = "\u0004"
	order = names.keys()
	order.sort_custom(longest)
	for n in order:
		if n == "": continue
		for way in [n, n.uri_encode()] if n.uri_encode() != n else [n]:
			# (a short name is cut only where it stands alone: "al" is in half the words there are)
			cut.append(["(?i)" + (_plain(way) if way.length() > 3 else "(?<![^\\W_])%s(?![^\\W_])" % _plain(way)), names[n]])
	return cut.map(func(c): return [RegEx.create_from_string(c[0]), c[1]])


static func _plain(s: String) -> String:
	var out := ""
	for c in s:       # (each letter in both cases: the pattern's own "any case" knows only plain ones)
		out += "[%s%s]" % [c.to_lower(), c.to_upper()] if c.to_lower() != c.to_upper() else "\\" + c if c in "\\^$.|?*+()[]{}#-" else c
	return out


static func clean(text: String, cut: Array) -> String:
	for c in cut:
		text = c[0].sub(text, c[1], true)
	return text.replace("\u0001", "(mail address)").replace("\u0002", "(user's folder)").replace("\u0003", "(user)").replace("\u0004", "(this PC)")


func _nap(ms: int) -> void:
	while ms > 0 and not stop:
		OS.delay_msec(100)
		ms -= 100
