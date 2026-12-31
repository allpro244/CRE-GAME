# godot --headless --path DEV_PROJECT --script "$PWD/tools/check-status-box.gd"
# What the player is told when there are no panels: a box while there is something to say, nothing at all otherwise.
extends SceneTree

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	await process_frame
	var bad := []
	if s.status.text == "" or not s.status.visible: bad.append("nothing said while the panels are not there")
	if "godot" in s.status.text.to_lower() or "add-on" in s.status.text: bad.append("a programmer's words: " + s.status.text)
	s._say("")
	if s.status.visible: bad.append("an empty box is left standing")
	s._say("A line")
	if not s.status.visible: bad.append("a line is not shown")
	for b in bad: push_error(b)
	print("status box ok" if bad.is_empty() else "STATUS BOX FAIL")
	quit(0 if bad.is_empty() else 1)
