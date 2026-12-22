extends Node
var web: Control
var k := 0
var text := "x".repeat(1 << 20)
func _ready() -> void:
	#LINE
	web = ClassDB.instantiate("WebView")
	web.set("autoplay", true)
	web.set("data_directory", ProjectSettings.globalize_path("user://webview"))
	web.set("url", "res://index.html")
	web.connect("ipc_message", _on_ipc)
	add_child(web)
	var who := []; OS.execute("whoami", ["/groups"], who); print("elevated: ", "High Mandatory" in str(who), ", user ", OS.get_environment("USERNAME"))
	print("env: ", OS.get_environment("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"))
func _on_ipc(m: String) -> void:
	if m != "more":
		print(m)
		return
	if k >= 1000:
		get_tree().quit()
		return
	for i in 5:
		k += 1
		var s := '{"t":"eng-part","id":%d,"s":"%d%s"}' % [k, k, text]
		web.call("eval", "document.dispatchEvent(new CustomEvent('message',{detail:" + s + "}))")
