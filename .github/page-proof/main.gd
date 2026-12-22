extends Node
var web: Control
var case := ""
var watch
var t_act := 0
var dir := ""
var query := "a=1"

func log_line(s: String) -> void:
	print("[%6.1f] %s" % [Time.get_ticks_msec() / 1000.0, s])
func make() -> void:
	web = ClassDB.instantiate("WebView")
	web.set("full_window_size", true); web.set("transparent", true); web.set("forward_input_events", true)
	web.set("devtools", true); web.set("autoplay", true)
	web.set("data_directory", dir)
	web.set("url", "res://ui/index.html?" + query)
	web.connect("ipc_message", _on_ipc)
	web.connect("page_load_started", func(u): log_line("LOAD STARTED " + str(u)))
	web.connect("page_load_finished", func(u): log_line("LOAD FINISHED " + str(u)))
	var t := Time.get_ticks_msec()
	add_child(web)
	web.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	log_line("WebView made in %d ms" % (Time.get_ticks_msec() - t))
	watch.watch(web, dir)
func _on_ipc(m: String) -> void:
	if watch.hear(m):
		return
	log_line("IPC " + m.left(300))
	if m == '{"t":"crash"}': web.call_deferred("load_url", "edge://crash")
func died(keep: bool) -> void:
	log_line("DIED: known %.1f s after the last act, keep %s" % [(Time.get_ticks_msec() - t_act) / 1000.0, keep])
	web.queue_free(); web = null
	if not keep: return
	await get_tree().process_frame
	await get_tree().process_frame
	query = query.replace("a=1", "a=2") if case != "loop" else "a=2&dies"
	make()
func _process(d: float) -> void:
	watch.poll(d)
func _input(e: InputEvent) -> void:
	if e is InputEventKey: log_line("GODOT KEY " + e.as_text())
func _ready() -> void:
	OS.set_environment("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--js-flags=--no-compilation-cache")
	dir = ProjectSettings.globalize_path("user://webview")
	watch = preload("res://page_watch.gd").new(died)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--case="): case = a.split("=")[1]
	log_line("CASE " + case)
	make()
	run()
	while true:
		await get_tree().create_timer(5.0).timeout
		log_line("  quiet %.1f here %s lockfile listed %s, opens %s" % [watch.quiet, watch.here, DirAccess.get_files_at(dir + "/EBWebView").has("lockfile"), FileAccess.file_exists(dir + "/EBWebView/lockfile")])
func wait(s: float) -> void:
	await get_tree().create_timer(s).timeout
func act(s: String) -> void:
	t_act = Time.get_ticks_msec()
	log_line("ACT " + s)
func js(s: String) -> void:
	act(s); web.call("eval", s)
func kill(kind: String) -> void:
	act("kill the " + kind + " process")
	log_line("pid %d" % OS.create_process("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "C:\\proof\\p\\kill.ps1", kind]))
func run() -> void:
	await wait(6)
	print("folder: ", DirAccess.get_files_at(dir + "/EBWebView"))
	js("window.key()")
	await wait(1)
	match case:
		"alive":
			js("document.getElementById('i').focus(); document.getElementById('i').value = 'typed'")
			js("window.busy(25)"); await wait(35)
			js("window.busy(8)"); await wait(12)
			js("window.busy(45)"); await wait(52)
			js("window.busy(12); location.reload()"); await wait(24)     # (the page's own reload, with marks waiting)
			js("window.key()"); await wait(2)
		"oom":
			js("window.fill()"); await wait(120)
			js("window.key()"); await wait(2)
		"crash":
			act("edge://crash"); web.call("load_url", "edge://crash"); await wait(15)
			js("window.key()"); await wait(2)
		"kill":
			kill("renderer"); await wait(25)
			js("window.key()"); await wait(2)
			kill("gpu-process"); await wait(15)
			js("window.busy(3)"); await wait(6)
		"browser":
			kill("browser"); await wait(30)
			if web: js("window.key()")
			await wait(3)
		"loop":
			act("edge://crash"); web.call("load_url", "edge://crash"); await wait(60)
	act("done, web is %s" % web)
	get_tree().quit()
