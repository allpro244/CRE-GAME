# The life of a session's mark (godot/crash_report.gd), played with real games started and killed:
#   closed as it should be: nothing left, no report; killed: one zip at the next start, with that session's own log in
#   it; a second copy started meanwhile: no report; the page died: a zip at once, and the same one again if the game
#   dies too; signed out by Windows: none. Then what is in the zip, that a made-up player is nowhere in it, and what a
#   frame pays (a rough guide only: this machine, a debug build).
#   godot --headless --path <project> --script tools/check-crash-report.gd
extends SceneTree

const Crash := preload("res://crash_report.gd")
const NAME := "Jürgen Testmann"
const PC := "TESTPC-4711"
const MAIL := "j.testmann+game@example-firm.co.uk"

class Shell extends RefCounted:
	var web = null
	var status: Label = null
	var sent := []
	func _send(m: Dictionary) -> void:
		sent.append(m)

var bad := 0
var at := ProjectSettings.globalize_path("user://crash-check")
var desk := at.path_join("Desktop")
var mark := at.path_join("mark")


func _initialize() -> void:
	run.call_deferred()


func arg(name: String) -> String:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--%s=" % name): return a.get_slice("=", 1)
	return ""


func run() -> void:
	if arg("play") != "":
		await play(arg("play"))
		quit()
		return
	OS.set_environment("USERNAME", NAME)
	OS.set_environment("USERPROFILE", "C:\\Users\\%s" % NAME)
	OS.set_environment("OneDrive", "C:\\Users\\%s\\OneDrive - Example Firm" % NAME)
	OS.set_environment("COMPUTERNAME", PC)
	wipe(at)
	DirAccess.make_dir_recursive_absolute(desk)
	DirAccess.make_dir_recursive_absolute(at.path_join("dumps"))
	texts()
	windows()
	await life()
	cost()
	wipe(at)
	print("PASS crash report" if bad == 0 else "FAIL crash report: failures=%d" % bad)
	quit(1 if bad else 0)


func check(ok: bool, what: String) -> void:
	if not ok:
		bad += 1
		print("  not so: ", what)


func wipe(dir: String) -> void:
	if not DirAccess.dir_exists_absolute(dir): return
	for d in DirAccess.get_directories_at(dir): wipe(dir.path_join(d))
	for f in DirAccess.get_files_at(dir): DirAccess.remove_absolute(dir.path_join(f))
	DirAccess.remove_absolute(dir)


# ---- the parts, on their own

func texts() -> void:
	var cut := Crash.cleaner()
	for t in ["Cannot open C:\\Users\\jürgen testmann\\AppData\\Local\\x.log", "c:/users/JÜRGEN TESTMANN/Downloads/game", "{\"p\":\"C:\\\\Users\\\\Jürgen Testmann\\\\a\"}",
			"D:\\Users\\Somebody Else\\b", "\\\\?\\C:\\Users\\JRGENT~1\\AppData", "C:\\Users\\Jürgen Testmann\\OneDrive - Example Firm\\Desktop", "file:///C:/Users/J%C3%BCrgen%20Testmann/x",
			"saved by JÜRGEN TESTMANN on testpc-4711", "write to " + MAIL + " now", "S-1-5-21-1004336348-1177238915-682003330-512"]:
		var c := Crash.clean(t, cut).to_lower()
		for n in ["testmann", "rgen", "jrgent", "4711", "firm", "example", "somebody", "1004336348"]:
			check(not c.contains(n), "%s is still in: %s" % [n, c])
	check(Crash.clean("WINDOW mode 2 client (1920, 1080)", cut) == "WINDOW mode 2 client (1920, 1080)", "a plain line is left as it is")
	check(Crash.clean("Cannot open C:\\Users\\Jürgen Testmann\\a.log: 5", cut) == "Cannot open (user's folder)\\a.log: 5", "only the folder goes")


func windows() -> void:
	var c := Crash.new()
	var s: String = c._script(0, 60, "C:\\Users\\O'Neil\\a.txt")
	check(not s.contains('"') and RegEx.create_from_string("<[A-Z]+>").search(s) == null, "the script is one argument with nothing left to fill in: " + s)
	check(s.contains("O''Neil") and s.contains("1970-01-01T00:01:00.000Z"), "the script's file and times")
	var g := {"end": 1000}
	var by := Crash._parse_windows("## driver\n990|Display|4101|nvlddmkm\n## power\n1010|EventLog|6006|\n## faults\n!Access is denied\n## kernel\n990|WATCHDOG\\WATCHDOG-1.dmp|512|\n## done\n")
	check(not Crash._windows_shut_down(by, g), "the driver failed first: a crash")
	by.driver = []
	check(Crash._windows_shut_down(by, g), "Windows shut down: no crash")
	by.power = [["1500", "EventLog", "6006", ""]]
	check(not Crash._windows_shut_down(by, g), "the PC was switched off much later: a crash")
	var down := [["900", "User32", "1074", ""], ["9000", "Microsoft-Windows-Kernel-Power", "41", ""], ["9005", "EventLog", "6008", ""], ["20000", "EventLog", "6006", ""], ["30000", "EventLog", "6008", ""]]
	check(Crash._until_restart(down, 1000) == down.slice(0, 3), "the PC went down with the game: kept, whenever it was started again")
	check(Crash._until_restart([["9000", "EventLog", "6006", ""], ["9900", "EventLog", "6008", ""]], 1000).is_empty(), "a later day's end is not this game's")
	by.driver = [["990", "nvlddmkm", "153", "\\Device\\Video3; pid=12, name=Some Program.exe, other.exe; C:\\Program Files\\Thing\\thing.exe"]]
	var t: String = c._windows_text(by, 900, 1600)
	by.driver.append(["100", "Display", "4101", "nvlddmkm"])
	check(RegEx.create_from_string("(?m)^\\* 1970-01-01 \\S+  nvlddmkm 153").search(c._windows_text(by, 900, 1600)) != null and RegEx.create_from_string("(?m)^  1970-01-01 \\S+  Display 4101").search(c._windows_text(by, 900, 1600)) != null, "an entry of the session has a star, one of days before has none: " + c._windows_text(by, 900, 1600))
	check(t.contains("nvlddmkm 153") and t.contains("WATCHDOG-1.dmp 512") and t.contains("Could not be read: Access is denied"), "the records are all there: " + t)
	for n in ["Some Program", "other.exe", "Thing", "thing.exe"]: check(not t.contains(n), "another program is named: " + n)
	check(Crash._parse_windows("").has("!"), "no answer is said")
	c.free()


# ---- whole games

# One game: `--play=quit` closes as it should, `wait` goes on until it is killed or told to close, `next` says what it
# found, `page` loses its page.
func play(how: String) -> void:
	var c := Crash.new()
	c.place = at.path_join("place"); c.desktop = desk; c.web_dumps = at.path_join("dumps")
	var shell := Shell.new()
	root.add_child(c)
	c.begin(shell, true)
	print("Hello from ", NAME, " (", MAIL, ") at C:\\Users\\", NAME, "\\Games on ", PC)
	print("ONLY IN ", how, " ", c.id)
	c.heard('{"t":"here","Version":"0.0","Town":"Test Island, Village","Map number":12345,"Economy number":777,"month":"Jun 2016"}')
	c.heard('{"t":"graphics","q":"ultra","overrides":{"aa":"taa"}}')
	c.heard('{"t":"city","city":{"source":{"name":"Rookwich","seed":12345,"origin":[1,2]}}}')
	for i in 12: c.heard('{"t":"eng","id":%d,"call":"iface_act","a":"act%d","b":"[null,\\"100001%04d\\",{\\"secret\\":\\"typed words\\"}]","n":0,"read":false,"parts":true}' % [i, i, i])
	c.heard('{"t":"eng","id":99,"call":"iface_call","a":"onlyread","b":"[]","n":0,"read":true}')
	for i in 3: c.heard('{"t":"eng","id":99,"call":"month_run_held","a":"{}","b":"","n":0,"read":false,"parts":true}')
	push_error("an error of the game")
	push_warning("a warning of the game")
	for i in 30: print("every frame the same")
	var other := Thread.new()
	other.start(func(): print("from another thread"))
	other.wait_to_finish()
	await process_frame
	OS.delay_msec(250)
	await create_timer(1.3).timeout
	if how == "freeze": OS.delay_msec(60000)     # (Godot's own thread stands still until it is killed)
	if how == "wake": OS.delay_msec(6500)
	if how == "page":
		c.page_died("the page is gone")
		while c.made == "": await process_frame
	FileAccess.open(mark, FileAccess.WRITE).store_string(c.id)
	if how in ["wait", "page", "wake"]:
		while not FileAccess.file_exists(mark + ".close"): await create_timer(0.1).timeout
	elif how == "next":
		var until := Time.get_ticks_msec() + 40000     # (Windows takes a while to answer)
		while c.maker and Time.get_ticks_msec() < until: await process_frame
		await process_frame
		FileAccess.open(mark + ".sent", FileAccess.WRITE).store_string(JSON.stringify(shell.sent))


func start(how: String) -> int:
	DirAccess.remove_absolute(mark)
	return OS.create_process(OS.get_executable_path(), ["--headless", "--path", ProjectSettings.globalize_path("res://"), "--script", ProjectSettings.globalize_path(get_script().resource_path), "--", "--play=" + how])


func until(ok: Callable, what: String) -> void:
	var end := Time.get_ticks_msec() + 60000
	while not ok.call() and Time.get_ticks_msec() < end: await create_timer(0.05).timeout
	check(ok.call(), "waited a minute for " + what)


func gone(pid: int) -> void:
	await until(func(): return not OS.is_process_running(pid), "a game to close")


func up() -> String:
	await until(func(): return FileAccess.file_exists(mark) and FileAccess.get_file_as_string(mark) != "", "a game to start")
	return FileAccess.get_file_as_string(mark)


func left() -> PackedStringArray:
	return DirAccess.get_files_at(at.path_join("place"))


func next() -> Array:
	DirAccess.remove_absolute(mark + ".sent")
	await gone(start("next"))
	return JSON.parse_string(FileAccess.get_file_as_string(mark + ".sent"))


func life() -> void:
	await gone(start("quit"))
	check(left().is_empty(), "closed: nothing is left, not %s" % left())
	check((await next()).is_empty() and DirAccess.get_files_at(desk).is_empty(), "closed: no report")

	# a second copy while the first runs, then the first killed
	var first := start("wait")
	var id := await up()
	check((await next()).is_empty() and left() == PackedStringArray([id + ".log", id + ".txt"]), "a second copy: no report, and the first's mark stays: %s" % left())
	FileAccess.open(at.path_join("dumps/aaaa-bbbb.dmp"), FileAccess.WRITE).store_buffer(PackedByteArray([1, 2, 3]))
	OS.kill(first)
	var sent := await next()
	var zips := DirAccess.get_files_at(desk)
	check(zips.size() == 1 and left().is_empty(), "killed: one zip and nothing left: %s, %s" % [zips, left()])
	check(sent.size() == 1 and sent[0].t == "report" and sent[0].why == "closed" and sent[0].desktop and zips.has(sent[0].name), "killed: the page is told: %s" % [sent])
	if not zips.is_empty(): inside(desk.path_join(zips[0]), id)
	check((await next()).is_empty() and DirAccess.get_files_at(desk).size() == 1, "and only once")
	wipe(desk); DirAccess.make_dir_recursive_absolute(desk)

	# the page dies; the game goes on, then dies as well
	first = start("page")
	id = await up()
	zips = DirAccess.get_files_at(desk)
	check(zips.size() == 1, "the page died: a zip at once")
	if not zips.is_empty(): check(read(desk.path_join(zips[0])).get("report.txt", "").contains("the page is gone"), "and it says so")
	OS.kill(first)
	await gone(first)
	# (its name has to be on disk before the zip is: a second zip shows only when the minute has changed in between)
	check(FileAccess.get_file_as_string(at.path_join("place/%s.txt" % id)).contains(" " + zips[0] if not zips.is_empty() else "?"), "a game that dies as its zip appears has the zip's name on disk")
	await next()
	check(DirAccess.get_files_at(desk) == zips, "the same zip again, not a second: %s" % DirAccess.get_files_at(desk))
	# it goes on, then closes as it should
	first = start("page")
	await up()
	FileAccess.open(mark + ".close", FileAccess.WRITE).store_string("x")
	await gone(first)
	check(left().is_empty() and (await next()).is_empty(), "the page died and the game was closed: no second report")
	DirAccess.remove_absolute(mark + ".close")
	wipe(desk)

	# a freeze, ended from outside: when it began is in the next start's file; and one that the game comes back from
	DirAccess.make_dir_recursive_absolute(desk)
	var frozen := start("freeze")
	first = start("wake")
	await create_timer(12).timeout
	OS.kill(frozen)
	await until(func(): return FileAccess.file_exists(mark), "the game to come back from its freeze")
	OS.kill(first)
	await next()
	var all := {}
	for f in DirAccess.get_files_at(desk): all = read(desk.path_join(f))
	var both: Array = [all.get("report.txt", ""), all.get("earlier 1/report.txt", "")]
	both.sort_custom(func(a, _b): return a.contains("THE PICTURE FROZE at "))
	check(RegEx.create_from_string("THE PICTURE FROZE at \\d\\d:\\d\\d:\\d\\d and did not move again").search(both[0]) != null and both[0].contains("no new picture since ") and both[0].contains("Last done: "), "a frozen game says when: %s" % [all])
	check(not both[1].contains("THE PICTURE FROZE at ") and both[1].contains("the picture moves again after 6 s"), "a game that came back says so: %s" % both[1])
	wipe(desk)

	# no Desktop: the game's own folder
	first = start("wait")
	await up()
	OS.kill(first)
	sent = await next()
	check(sent.size() == 1 and not sent[0].desktop and FileAccess.file_exists(at.path_join("place/reports").path_join(sent[0].name)), "no Desktop: %s" % [sent])


func read(path: String) -> Dictionary:
	var z := ZIPReader.new()
	var out := {}
	if z.open(path) == OK:
		for f in z.get_files(): out[f] = z.read_file(f).get_string_from_utf8()
	return out


func inside(path: String, id: String) -> void:
	var all := read(path)
	check(all.keys() == ["report.txt", "game.log", "windows.txt", "panels crash files.txt", "godot.log"], "the files in it: %s" % [all.keys()])
	for name in ["game.log", "godot.log"]:
		var log: String = all.get(name, "")
		check(log.contains("SESSION " + id) and log.contains("ONLY IN wait " + id), "%s is that session's" % name)
		check(log.contains("Hello from (user) ((mail address)) at (user's folder)\\Games on (this PC)"), "%s: the names are cut out" % name)
	var timed: String = all.get("game.log", "")
	for line in ["SESSION", "ONLY IN wait", "ERROR: an error of the game", "WARNING: a warning of the game", "MONTH Jun 2016 at", "SLOW FRAME", "from another thread"]:
		check(RegEx.create_from_string("(?m)^\\d\\d:\\d\\d:\\d\\d " + line).search(timed) != null, "game.log has the time before: " + line)
	check(timed.count("every frame the same") == 1 and timed.contains("(the same again, 29 times)"), "a line said thirty times at once is one line and a count")
	var r: String = all.get("report.txt", "")
	for s in ["closed unexpectedly", "Town: Test Island, Village", "Map number: 12345", "Economy number: 777", "Town last built: Rookwich, map number 12345", "Game month: Jun 2016", "Graphics: ultra", "Window: ", "act11 1000010011", "  the clock runs"]:
		check(r.contains(s), "the report says %s" % s)
	for s in ["onlyread", "typed words", "act2 "]: check(not r.contains(s), "the report must not say %s" % s)
	check(all.get("panels crash files.txt", "").contains("aaaa-bbbb.dmp"), "the crash file is listed")
	for f in all:
		var low: String = all[f].to_lower()
		for n in ["testmann", "jürgen", "4711", "example-firm"] + ([OS.get_environment("HOME").to_lower() + "/"] if OS.get_environment("HOME").length() > 1 else []): check(not low.contains(n), "%s is in %s" % [n, f])
	if arg("show") != "":
		for f in all: print("---- ", f, "\n", all[f])


# ---- what it costs

func cost() -> void:
	var c := Crash.new()
	c.place = at.path_join("place")
	root.add_child(c)
	c.begin(Shell.new(), true)
	c.due = 1 << 60
	var say := func(what: String, n: int, f: Callable):
		var t := Time.get_ticks_usec()
		for i in n: f.call()
		var with := Time.get_ticks_usec() - t
		t = Time.get_ticks_usec()
		for i in n: noop.call()
		print("  %-34s %6.2f us" % [what, maxf(0.0, (with - (Time.get_ticks_usec() - t)) / float(n))])
	var big := '{"t":"eng","id":5,"call":"state_hold","a":"%s","b":"","n":0,"read":false,"parts":true}' % "x".repeat(1 << 20)
	print("COST (this machine, a debug build; a rough guide)")
	say.call("a frame", 100000, c._process.bind(0.01))
	say.call("a line of the log, with its time", 5000, func(): c.timed.last = ""; c.timed.put("SIGNS 12 changed"))
	say.call("a pointer message", 100000, c.heard.bind('{"t":"ptr","k":"move","x":0.5,"y":0.5}'))
	say.call("a read", 20000, c.heard.bind('{"t":"eng","id":99,"call":"iface_call","a":"onlyread","b":"[]","n":0,"read":true}'))
	say.call("an act", 2000, c.heard.bind('{"t":"eng","id":9,"call":"iface_call","a":"buy","b":"[\\"1000010001\\"]","n":0,"read":false,"parts":true}'))
	say.call("a megabyte of state", 2000, c.heard.bind(big))
	say.call("the second's look, without an engine", 2000, c._second.bind(0))
	c.queue_free()


func noop() -> void:
	pass
