# A block built a slice a frame (world.gd _rested) is the block built in one go: every corner of every surface, and all that hangs on it.
#   godot --headless --path <dev project> --script "$PWD/tools/check-cell-rests.gd" -- --city=PAYLOAD.json [--cells=60] [--months=ROWS.json (tools/town-months.mjs): the building sites of the last month too]
# Also says how long the longest step is each way.
extends SceneTree
func _initialize() -> void: run.call_deferred()

func made(w, key: String, slice_us: int) -> Array:
	var job: Dictionary = w._job_start(key)
	job["_capture_field"] = false
	var steps := 0; var rests := 0; var worst := 0
	while job["mesh"] == null:
		var t := Time.get_ticks_usec()
		w._job_step(job, t + slice_us if slice_us > 0 else 0)
		worst = maxi(worst, Time.get_ticks_usec() - t)
		steps += 1
		rests += int(job["half"])
	var sum := []
	for i in job["mesh"].get_surface_count():
		sum.append(hash([job["mesh"].surface_get_arrays(i)]))
	for p in ["eye_boxes", "cur_corbels", "finish_batch", "whole"]: sum.append(hash(str(job[p])))
	return [hash(sum), rests, worst]

func run() -> void:
	var arg := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		arg[kv[0]] = kv[1] if kv.size() > 1 else "1"
	var s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	s.set_process(false)
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(arg.city)))
	var w = s.world
	w.set_process(false)
	var bad := 0; var rests := 0; var whole := 0; var sliced := 0; var n := 0
	var keys: Array = w.vols_by_cell.keys().slice(0, int(arg.get("cells", "60")))
	if arg.has("months"):
		for it in JSON.parse_string(FileAccess.get_file_as_string(arg.months))[-1].dyn: w.dyn[str(it.bbl)] = it
		keys.append_array(w.dyn.keys().filter(func(b): return w._apart(w.dyn[b])).map(func(b): return w.SITE + b))
	for key: String in keys:
		var a := made(w, key, 0)
		var b := made(w, key, 1)
		n += 1
		rests += b[1]
		whole = maxi(whole, a[2]); sliced = maxi(sliced, b[2])
		if a[0] != b[0]:
			bad += 1
			print("CELL %s differs" % key)
	print("CELLS %d built both ways, %d rests, %d differ; longest step %.1f ms whole, %.1f ms with rests" % [n, rests, bad, whole / 1000.0, sliced / 1000.0])
	quit(1 if bad > 0 or rests == 0 else 0)
