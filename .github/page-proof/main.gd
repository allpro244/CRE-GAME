extends Node
var web: Control
var n := 0
var case := ""

func log_line(s: String) -> void:
	print("[%6.1f] %s" % [Time.get_ticks_msec() / 1000.0, s])
func make() -> void:
	web = ClassDB.instantiate("WebView")
	web.set("full_window_size", true); web.set("transparent", true); web.set("forward_input_events", true)
	web.set("devtools", true); web.set("autoplay", true)
	web.set("data_directory", ProjectSettings.globalize_path("user://webview"))
	web.set("url", "res://ui/index.html?a=1")
	web.connect("ipc_message", func(m): log_line("IPC " + str(m).left(260)))
	web.connect("page_load_started", func(u): log_line("LOAD STARTED " + str(u)))
	web.connect("page_load_finished", func(u): log_line("LOAD FINISHED " + str(u)))
	var t := Time.get_ticks_msec()
	add_child(web)
	web.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	log_line("WebView made in %d ms" % (Time.get_ticks_msec() - t))
func _input(e: InputEvent) -> void:
	if e is InputEventKey: log_line("GODOT KEY " + e.as_text())
func _ready() -> void:
	OS.set_environment("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--js-flags=--no-compilation-cache")
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--case="): case = a.split("=")[1]
	log_line("CASE " + case)
	make()
	ask()
	run()
func ask() -> void:
	while true:
		await get_tree().create_timer(1.0).timeout
		if not web: continue
		n += 1
		log_line("ask %d" % n)
		web.call("eval", "window.chrome.webview.postMessage(JSON.stringify({pong:%d,ipc:typeof window.ipc,game:!!window.__game,href:location.href,text:document.body?document.body.innerText.slice(0,120):null}))" % n)
func wait(s: float) -> void:
	await get_tree().create_timer(s).timeout
func act(s: String) -> void:
	log_line("ACT " + s)
func kill(kind: String) -> void:
	act("kill the " + kind + " process")
	var match_ := "$_.CommandLine -match '--type=renderer'" if kind == "renderer" else "$_.CommandLine -notmatch '--type='"
	OS.create_process("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Where-Object { %s } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }" % match_])
func run() -> void:
	await wait(6)
	act("a key in the page"); web.call("eval", "window.key()")
	await wait(1)
	match case:
		"oom":
			act("fill the heap"); web.call("eval", "window.fill()")
			await wait(45)
			act("reload()"); web.call("reload")
			await wait(6)
			act("a key in the page"); web.call("eval", "window.key()")
			await wait(2)
			act("fill the heap again"); web.call("eval", "window.fill()")
			await wait(45)
			act("free the node and make it again"); web.queue_free(); web = null
			await get_tree().process_frame
			await get_tree().process_frame
			make()
			await wait(8)
			act("a key in the page"); web.call("eval", "window.key()")
			await wait(3)
		"kill":
			kill("renderer")
			await wait(12)
			act("load_url(game)"); web.call("load_url", "res://ui/index.html?a=2")
			await wait(6)
			act("a key in the page"); web.call("eval", "window.key()")
			await wait(2)
			act("load edge://crash"); web.call("load_url", "edge://crash")
			await wait(12)
			act("reload()"); web.call("reload")
			await wait(8)
			act("load_url(game)"); web.call("load_url", "res://ui/index.html?a=3")
			await wait(6)
			act("load chrome://crash"); web.call("load_url", "chrome://crash")
			await wait(10)
			act("reload with nothing wrong: load_url(game) then reload()"); web.call("load_url", "res://ui/index.html?a=4")
			await wait(5)
			web.call("reload")
			await wait(5)
		"busy":
			act("busy 25 s"); web.call("eval", "window.busy(25)")
			await wait(32)
			act("busy 60 s"); web.call("eval", "window.busy(60)")
			await wait(66)
		"browser":
			kill("browser")
			await wait(12)
			act("reload()"); web.call("reload")
			await wait(5)
			act("load_url(game)"); web.call("load_url", "res://ui/index.html?a=2")
			await wait(5)
			act("free the node and make it again"); web.queue_free(); web = null
			await get_tree().process_frame
			await get_tree().process_frame
			make()
			await wait(8)
	act("done")
	get_tree().quit()
