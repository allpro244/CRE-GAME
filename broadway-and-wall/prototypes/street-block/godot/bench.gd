# THE PC BENCHMARK (owner, 2026-12-16): the whole lag check, played by the game itself, one results file.
#
#   "Broadway and Wall.exe" -- --pcbench [--pcbench-town=somewhere] [--pcbench-size=giant] [--pcbench-dev=metropolis] [--pcbench-seed=20261216]
#                               [--pcbench-secs=30] [--pcbench-cam=one|full|quick|none|clicks] [--pcbench-years=1,10,20]
#                               [--pcbench-out=<file.json>] [--ts-engine --ts-page]
#   (tools/bench.ps1 runs the usual set and also records memory, CPU and GPU use from Windows)
#
# The page drives the game (src/godot/bench.ts: a new game, months, years, panels); this node drives the
# camera and times every frame. Both sides talk in the shell's ipc messages:
#   page → here   {t:"bench-seg", name, on}            a stretch of time to measure (months, panels): frames,
#                                                       and the page's messages handled meanwhile
#                 {t:"bench-cam", id, pass, q, secs, off}  fly a camera pass at a graphics quality, with some
#                                                       systems switched off; answered {t:"bench-done", id, stats}
#                 {t:"bench-part", name}               a part of the one benchmark starts (cam=one): noted beside the
#                                                       results file for the launcher, which stops one that hangs
#                 {t:"bench-save", page}               the page's own numbers: written with ours to one file
#   here → page   {t:"bench-built", ms, at}            the city message was built (sent from shell.gd)
#                 {t:"bench-done", id, stats}          a pass finished
#                 {t:"bench-saved", path}
# Every frame: wall time, the GPU's and the CPU's render time (RenderingServer's measured times), the scripts'
# process time, draw calls, triangles, objects, and the ms spent handling page messages (shell.gd). The worst
# frames of a stretch are kept with what the camera saw and which messages landed in them.
# Nothing here changes a rule or a number of the game; it only moves the camera and hides parts to time them.
extends Node

var s                      # shell.gd
var cfg := {"town": "", "size": "giant", "dev": "metropolis", "seed": "20261216", "secs": "30", "cam": "full", "years": "1,10,20", "out": "", "runseed": "777", "q": "", "parts": "graphics,months,clicks", "of": "4", "launched": ""}
var part := ""             # the part of the one benchmark that is running
var t0_unix := 0.0
var segs: Array = []       # finished stretches
var cur: Dictionary = {}   # the stretch being measured ({} when none)
var cam_job: Dictionary = {}
var last_us := 0
var vp_rid: RID
# the page's messages this frame (shell.gd _on_ipc adds to these)
var ipc_frame_ms := 0.0
var ipc_frame_types: Array = []
# whole run: every page message and every message to the page, by type
var ipc_in := {}           # type -> [count, bytes, handle ms total, handle ms max]
var ipc_out := {}          # type -> [count, bytes]
var built: Array = []      # the city builds: [{ms, at}]
var mem_reports: Array = []   # where the memory is (mem.gd), at the menu, the city, each quality and the end
var restore_q := ""
var restore_vsync := 0
var stamp := Time.get_datetime_string_from_system().replace(":", "-").replace("T", "_")   # one file name for the run

const DOWNTOWN_N := 40     # the most valuable lots: their middle is downtown


func _init(shell) -> void:
	s = shell
	for a in OS.get_cmdline_user_args() + OS.get_cmdline_args():
		if a.begins_with("--pcbench-") and a.contains("="):
			var kv := a.substr(10).split("=", true, 1)
			cfg[kv[0]] = kv[1]
	process_priority = 1000      # after the shell and the city have placed the camera
	t0_unix = Time.get_unix_time_from_system()


func page_query() -> String:
	var q := "bench=1"
	for k in ["town", "size", "dev", "seed", "cam", "years", "secs", "runseed", "q", "parts", "of"]:
		q += "&b%s=%s" % [k, str(cfg[k]).uri_encode()]
	return q


# Months and clicks run at the player's own frame rate: how long a click waits depends on it.
func uncapped() -> bool:
	return part == "graphics" or part == "tour" if str(cfg["cam"]) == "one" else str(cfg["cam"]) != "clicks"


# What the graphics part flies under, whatever the player last pressed: month 0's own sky on the benchmark's map seed, the
# hour a game opens at, and fullscreen, as it is played. The month's real sky comes back after it.
const PIN_SKY := {"t": "sky", "month": 1, "weather": "clear", "precipitation": 0.0, "overcast": 0.0, "snow": 0.0}
const PIN_HOUR := 15.5
var sky_was := {}

func _part(name: String) -> void:
	if name == "graphics" or name == "tour":
		sky_was = s.atmo.game_sky
		if str(sky_was.get("weather", "")) != "clear" or int(sky_was.get("month", 0)) != 1: print("BENCH sky pinned; it was ", s.atmo.game_sky)
		s.atmo.set_sky(PIN_SKY)
		s.atmo.set_time_of_day(PIN_HOUR)
		s.set_display("fullscreen")
	elif part == "graphics" or part == "tour":
		if not sky_was.is_empty(): s.atmo.set_sky(sky_was)
		if s.graphics != "": s.apply_graphics(s.graphics, s.graphics_overrides)   # the game's own settings, all of them
	part = name
	print("BENCH part ", name)
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED if uncapped() else restore_vsync)
	s._apply_pause()   # the frame cap that goes with it
	_write_whole(".part", name)


# A small file beside the results for the launcher, written aside and renamed so it is never read half written.
func _write_whole(ending: String, text: String) -> void:
	if str(cfg["out"]) == "":
		return
	var path := str(cfg["out"]) + ending
	var f := FileAccess.open(path + ".tmp", FileAccess.WRITE)
	if f == null:
		return
	f.store_string(text)
	f.close()
	DirAccess.rename_absolute(path + ".tmp", path)


# Where the page wants a real click (benchClicks.ts), in screen pixels, for the launcher (bench.ps1) to make.
func _ask_click(m: Dictionary) -> void:
	var part_at := Vector2(float(m.get("x", 0.5)), float(m.get("y", 0.5)))
	var at := Vector2(DisplayServer.window_get_position()) + part_at * Vector2(DisplayServer.window_get_size())
	# (and as parts of the window, for a launcher whose window is not on a screen: tools/clicks-web.mjs)
	_write_whole(".click", "%d %d %d %d %.6f %.6f" % [int(m.get("id", 0)), int(at.x), int(at.y), int(m.get("wait", 0)), part_at.x, part_at.y])


# Places on the map where a press finds a building, as parts of the window: the click test presses these. The game's
# own picking answers each, so a spot that opens nothing is a fault and not a bad guess at where the building stands.
var view0 := {}
func _spots() -> void:
	view0 = {"focus": s.focus, "dist": s.dist, "yaw": s.yaw, "pitch_off": s.pitch_off}
	var size: Vector2 = s.get_viewport().get_visible_rect().size
	var out: Array = []
	for fy in [0.5, 0.6, 0.4, 0.7, 0.3]:
		for fx in [0.5, 0.6, 0.4, 0.7, 0.55, 0.65, 0.45]:
			var i: int = s._pick(Vector2(fx, fy) * size)
			if i >= 0:
				out.append({"bbl": str(s.B[i]["b"]["bbl"]), "x": fx, "y": fy})
	s._send({"t": "bench-spots", "spots": out})


# The camera back where the spots were taken (selecting a building flies it away).
func _view_back() -> void:
	if view0.is_empty():
		return
	s.fly_t = 1.0
	s.focus = view0["focus"]; s.dist = view0["dist"]; s.yaw = view0["yaw"]; s.pitch_off = view0["pitch_off"]


# WHAT EACH FRAME WAS SPENT ON. With --gpu-profile before the "--" (bench.ps1) Godot times every render pass on the card.
# What it hands over in one _process belongs to the frame drawn get_frame_delay() of them earlier, whatever frame number it
# gives (checked by switching SSIL off for one frame, 2026-12-22), so each is paired here with that frame's own time.
# Scripts are timed from the first _process of the frame (Stamp) to this one, the last: TIME_PROCESS is a peak, not a frame.
class Stamp extends Node:
	var at := 0
	func _init() -> void: process_priority = -1000000
	func _process(_d: float) -> void: at = Time.get_ticks_usec()

var stamp0 := Stamp.new()
var tick := 0              # _process calls so far
var past := {}             # the last few: tick -> [ms from it to the next, the script ms in that]
var seen_frame := -1

func _passes() -> void:
	var rd := RenderingServer.get_rendering_device()
	if rd == null or not cur.has("from"): return
	var n := rd.get_captured_timestamps_count()
	var f := rd.get_captured_timestamps_frame()
	var k := tick - rd.get_frame_delay()
	if n < 2 or f == seen_frame or k < cur["from"] or not past.has(k): return
	seen_frame = f
	var by := {}
	var sum := 0.0
	var at0 := rd.get_captured_timestamp_gpu_time(0)
	for i in n - 1:
		var at1 := rd.get_captured_timestamp_gpu_time(i + 1)
		var nm := rd.get_captured_timestamp_name(i)
		if not (nm.begins_with("<") or nm.begins_with(">")):
			var ms := (at1 - at0) / 1.0e6
			by[nm] = by.get(nm, 0.0) + ms
			sum += ms
		at0 = at1
	var all: Dictionary = cur["passes"]   # one figure a frame for every pass, 0 where the frame had none
	for nm in by:
		if not all.has(nm):
			var none := PackedFloat32Array()
			none.resize(cur["pass_frames"]); none.fill(0.0)
			all[nm] = none
	for nm in all: all[nm].append(by.get(nm, 0.0))
	cur["pass_ms"].append(past[k][0]); cur["pass_scripts"].append(past[k][1])
	cur["pass_frames"] += 1
	for by_gpu in [true, false]:
		var keep: Array = cur["slow_gpu" if by_gpu else "slow_ms"]
		var v: float = sum if by_gpu else past[k][0]
		if keep.size() == 10 and v <= keep[9]["v"]: continue
		var small := {}
		for nm in by:
			if by[nm] >= 0.05: small[nm] = snappedf(by[nm], 0.01)
		keep.append({"v": v, "ms": snappedf(past[k][0], 0.1), "gpu": snappedf(sum, 0.1), "scripts": snappedf(past[k][1], 0.1), "passes": small})
		keep.sort_custom(func(a, b): return a["v"] > b["v"])
		if keep.size() > 10: keep.resize(10)


func _ready() -> void:
	add_child(stamp0)
	vp_rid = get_viewport().get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(vp_rid, true)
	# the frame rate is measured unthrottled: v-sync off for the run (restored at the end)
	restore_vsync = DisplayServer.window_get_vsync_mode()
	if uncapped():
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	print("BENCH on: ", JSON.stringify(cfg))


func now_ms() -> float:
	return (Time.get_unix_time_from_system() - t0_unix) * 1000.0


# ------------------------------------------------------------------ messages

func note_in(type: String, bytes: int, ms: float) -> void:
	var r: Array = ipc_in.get(type, [0, 0, 0.0, 0.0])
	r[0] += 1; r[1] += bytes; r[2] += ms; r[3] = maxf(r[3], ms)
	ipc_in[type] = r
	ipc_frame_ms += ms
	if ipc_frame_types.size() < 12:
		ipc_frame_types.append("%s:%dB:%.1fms" % [type, bytes, ms])
	if not cur.is_empty():
		var c: Dictionary = cur["ipc"]
		var r2: Array = c.get(type, [0, 0, 0.0, 0.0])
		r2[0] += 1; r2[1] += bytes; r2[2] += ms; r2[3] = maxf(r2[3], ms)
		c[type] = r2


func note_out(type: String, bytes: int) -> void:
	var r: Array = ipc_out.get(type, [0, 0])
	r[0] += 1; r[1] += bytes
	ipc_out[type] = r


func handle(m: Dictionary) -> void:
	match str(m.get("t", "")):
		"bench-seg":
			if bool(m.get("on", true)):
				if mem_reports.is_empty(): _mem_report("menu")
				_begin(str(m.get("name", "?")))
			elif not cur.is_empty():
				var st := _end()
				segs.append(st)
				print("BENCH %-40s %6.1f fps  max %7.1f ms  frames %d" % [st["name"], st["fps"], st["max_ms"], st["frames"]])
				s._send({"t": "bench-seg-done", "name": st["name"], "stats": st})
		"bench-cam":
			_start_cam(m)
		"bench-part":
			_part(str(m.get("name", "")))
		"bench-click":
			_ask_click(m)
		"bench-spots":
			_spots()
		"bench-view":
			_view_back()
		"bench-save":
			_save(m.get("page", {}), bool(m.get("partial", false)))


func city_built(ms: float) -> void:
	built.append({"ms": ms, "at": now_ms(), "static_mb": OS.get_static_memory_usage() / 1048576.0})
	_mem_report("city built")
	s._send({"t": "bench-built", "ms": ms, "at": now_ms()})


# ------------------------------------------------------------------ stretches of frames

func _begin(name: String) -> void:
	if not cur.is_empty():
		segs.append(_end())
	cur = {"name": name, "start": now_ms(), "ms": PackedFloat32Array(), "gpu": PackedFloat32Array(), "cpu": PackedFloat32Array(),
		"proc": PackedFloat32Array(), "calls": PackedFloat32Array(), "prims": PackedFloat32Array(), "objs": PackedFloat32Array(),
		"ipcms": PackedFloat32Array(), "worst": [], "ipc": {}, "paused_frames": 0,
		"scripts": PackedFloat32Array(), "passes": {}, "pass_frames": 0, "slow_gpu": [], "slow_ms": [], "pass_ms": PackedFloat32Array(), "pass_scripts": PackedFloat32Array()}
	last_us = 0


func _pct(a: PackedFloat32Array, p: float) -> float:
	if a.is_empty():
		return 0.0
	var b := a.duplicate()
	b.sort()
	return b[clampi(int(ceil(b.size() * p)) - 1, 0, b.size() - 1)]


func _avg(a: PackedFloat32Array) -> float:
	var t := 0.0
	for v in a: t += v
	return t / maxf(1.0, a.size())


func _max(a: PackedFloat32Array) -> float:
	var m := 0.0
	for v in a: m = maxf(m, v)
	return m


# LONG FRAMES AT A STEADY RHYTHM (a stall every 1.6 s hid in the averages, owner's run of 2026-12-22): the frames over 1.5
# times the median, how far apart they come (a run of them counts once), and what they spent more on than the others.
func _stalls(c: Dictionary) -> Dictionary:
	var ms: PackedFloat32Array = c["ms"]
	var mid := _pct(ms, 0.5)
	if ms.size() < 20 or mid <= 0.0: return {}
	var at := 0.0
	var n := 0; var was := -1.0e9
	var starts := PackedFloat32Array()
	for v in ms:
		if v > mid * 1.5:
			n += 1
			if at - was > 250.0: starts.append(at)
			was = at
		at += v
	var out := {"long_frames": n, "median_ms": snappedf(mid, 0.01), "times": starts.size()}
	if starts.size() >= 3:
		var gaps := PackedFloat32Array()
		for i in starts.size() - 1: gaps.append(starts[i + 1] - starts[i])
		var usual := _pct(gaps, 0.5)
		var near := 0
		for g in gaps:
			if absf(g - usual) <= usual * 0.2: near += 1
		out["every_s"] = snappedf(usual / 1000.0, 0.01)
		out["steady"] = near >= gaps.size() * 0.6
	# (the timed frames only: Godot hands the card's times over later, and not for every frame)
	var pm: PackedFloat32Array = c["pass_ms"]
	var long_n := 0
	for v in pm:
		if v > mid * 1.5: long_n += 1
	if long_n > 0 and long_n < pm.size():
		var grew := []
		var more := func(a: PackedFloat32Array) -> float:
			var l := 0.0; var o := 0.0
			for i in pm.size():
				if pm[i] > mid * 1.5: l += a[i]
				else: o += a[i]
			return l / long_n - o / (pm.size() - long_n)
		for k in c["passes"]:
			var d: float = more.call(c["passes"][k])
			if d >= 0.3: grew.append([k, snappedf(d, 0.1)])
		grew.sort_custom(func(a, b): return a[1] > b[1])
		out["grew"] = grew.slice(0, 5)
		out["scripts_grew_ms"] = snappedf(more.call(c["pass_scripts"]), 0.1)
	return out


func _end() -> Dictionary:
	var c := cur
	cur = {}
	var ms: PackedFloat32Array = c["ms"]
	var over := func(lim: float) -> int:
		var n := 0
		for v in ms:
			if v > lim: n += 1
		return n
	var avg := _avg(ms)
	var ipc := {}
	for k in c["ipc"]:
		var r: Array = c["ipc"][k]
		ipc[k] = {"n": r[0], "kb": snappedf(r[1] / 1024.0, 0.1), "ms": snappedf(r[2], 0.01), "max_ms": snappedf(r[3], 0.01)}
	var passes := {}   # render pass -> [average, 95th percentile] ms on the card; one absent from a frame took none
	for k in c["passes"]:
		var a: PackedFloat32Array = c["passes"][k]
		var avg_k := _avg(a)
		if avg_k >= 0.005: passes[k] = [snappedf(avg_k, 0.001), snappedf(_pct(a, 0.95), 0.001)]
	var w: Array = c["worst"]
	w.sort_custom(func(a, b): return a["ms"] > b["ms"])
	return {
		"name": c["name"], "start_ms": snappedf(c["start"], 1), "end_ms": snappedf(now_ms(), 1), "frames": ms.size(),
		"fps": snappedf(1000.0 / avg, 0.1) if avg > 0.0 else 0.0, "avg_ms": snappedf(avg, 0.01),
		"p50_ms": snappedf(_pct(ms, 0.5), 0.01), "p95_ms": snappedf(_pct(ms, 0.95), 0.01), "p99_ms": snappedf(_pct(ms, 0.99), 0.01),
		"max_ms": snappedf(_max(ms), 0.01), "low1_fps": snappedf(1000.0 / _pct(ms, 0.99), 0.1) if not ms.is_empty() else 0.0,
		"over_33ms": over.call(33.4), "over_50ms": over.call(50.0), "over_100ms": over.call(100.0), "over_250ms": over.call(250.0),
		"gpu_avg_ms": snappedf(_avg(c["gpu"]), 0.01), "gpu_p95_ms": snappedf(_pct(c["gpu"], 0.95), 0.01), "gpu_max_ms": snappedf(_max(c["gpu"]), 0.01),
		"cpu_render_avg_ms": snappedf(_avg(c["cpu"]), 0.01), "cpu_render_p95_ms": snappedf(_pct(c["cpu"], 0.95), 0.01),
		"process_avg_ms": snappedf(_avg(c["proc"]), 0.01), "process_p95_ms": snappedf(_pct(c["proc"], 0.95), 0.01), "process_max_ms": snappedf(_max(c["proc"]), 0.01),
		"ipc_frame_avg_ms": snappedf(_avg(c["ipcms"]), 0.01), "ipc_frame_max_ms": snappedf(_max(c["ipcms"]), 0.01),
		"draw_calls_avg": int(_avg(c["calls"])), "draw_calls_max": int(_max(c["calls"])),
		"triangles_avg_m": snappedf(_avg(c["prims"]) / 1e6, 0.01), "objects_avg": int(_avg(c["objs"])),
		"paused_frames": c["paused_frames"], "ipc_in": ipc, "worst": w,
		"scripts_avg_ms": snappedf(_avg(c["scripts"]), 0.01), "scripts_p95_ms": snappedf(_pct(c["scripts"], 0.95), 0.01), "scripts_max_ms": snappedf(_max(c["scripts"]), 0.01),
		"stalls": _stalls(c), "passes": passes, "pass_frames": c["pass_frames"], "slow_gpu": c["slow_gpu"], "slow_ms": c["slow_ms"],
		"mem": _mem(), "window": [int(get_viewport().get_visible_rect().size.x), int(get_viewport().get_visible_rect().size.y)],
	}


func _mem() -> Dictionary:
	return {"static_mb": snappedf(OS.get_static_memory_usage() / 1048576.0, 0.1),
		"static_peak_mb": snappedf(OS.get_static_memory_peak_usage() / 1048576.0, 0.1),
		"video_mb": snappedf(Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0, 0.1),
		"texture_mb": snappedf(Performance.get_monitor(Performance.RENDER_TEXTURE_MEM_USED) / 1048576.0, 0.1),
		"buffer_mb": snappedf(Performance.get_monitor(Performance.RENDER_BUFFER_MEM_USED) / 1048576.0, 0.1),
		"objects": int(Performance.get_monitor(Performance.OBJECT_COUNT)), "nodes": int(Performance.get_monitor(Performance.OBJECT_NODE_COUNT))}


# Never during a stretch being timed: the count walks every node of the city.
func _mem_report(label: String) -> void:
	var r: Dictionary = preload("res://mem.gd").report(s, label)
	r["at"] = now_ms()
	mem_reports.append(r)


func _process(delta: float) -> void:
	var now := Time.get_ticks_usec()
	var ms := (now - last_us) / 1000.0 if last_us > 0 else delta * 1000.0
	last_us = now
	tick += 1
	# (`ms` runs from the end of the last frame's scripts to the end of this one's: that frame's drawing, then these scripts)
	var scripts := (now - stamp0.at) / 1000.0
	past[tick] = [0.0, 0.0]
	if past.has(tick - 1): past[tick - 1] = [ms, scripts]
	past.erase(tick - 12)
	var counting := true
	if shadow_near and s.sun: s.sun.directional_shadow_max_distance = 1.0   # (the camera sets its own every frame, before this)
	if not cam_job.is_empty():
		counting = _cam_step(ms / 1000.0)
	if counting and not cur.is_empty():
		if not cur.has("from"): cur["from"] = tick
		if not cam_job.is_empty() or part in ["months", "tour"]: _passes()
		cur["scripts"].append(scripts)
		var gpu := RenderingServer.viewport_get_measured_render_time_gpu(vp_rid)
		var cpu := RenderingServer.viewport_get_measured_render_time_cpu(vp_rid) + RenderingServer.get_frame_setup_time_cpu()
		var proc := Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0
		var calls := Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)
		var prims := Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)
		cur["ms"].append(ms); cur["gpu"].append(gpu); cur["cpu"].append(cpu); cur["proc"].append(proc)
		cur["calls"].append(calls); cur["prims"].append(prims)
		cur["objs"].append(Performance.get_monitor(Performance.RENDER_TOTAL_OBJECTS_IN_FRAME))
		cur["ipcms"].append(ipc_frame_ms)
		if s.paused: cur["paused_frames"] += 1
		# the worst frames, with what was on screen and what landed in them
		var w: Array = cur["worst"]
		if w.size() < 10 or ms > w[w.size() - 1]["ms"]:
			var p: Vector3 = s.cam.global_position
			w.append({"ms": snappedf(ms, 0.1), "gpu": snappedf(gpu, 0.1), "cpu_render": snappedf(cpu, 0.1), "process": snappedf(proc, 0.1), "scripts": snappedf(scripts, 0.1),
				"ipc_ms": snappedf(ipc_frame_ms, 0.1), "ipc": ipc_frame_types.duplicate(), "at_ms": snappedf(now_ms(), 1),
				"cam": [snappedf(p.x, 1), snappedf(p.y, 1), snappedf(p.z, 1)], "draw_calls": int(calls), "triangles_m": snappedf(prims / 1e6, 0.01),
				"walking": s.walking, "paused": s.paused})
			w.sort_custom(func(a, b): return a["ms"] > b["ms"])
			if w.size() > 10: w.resize(10)
	ipc_frame_ms = 0.0
	ipc_frame_types = []


# ------------------------------------------------------------------ camera passes

# downtown: the middle of the most valuable lots, and how far the town reaches
func _downtown() -> Dictionary:
	var ps: Array = s.C.get("parcels", []).duplicate()
	ps.sort_custom(func(a, b): return float(a.get("assessed", 0)) > float(b.get("assessed", 0)))
	var c := Vector2.ZERO; var n := 0
	for p in ps.slice(0, DOWNTOWN_N):
		var m := Vector2.ZERO
		for q in p["ring"]: m += Vector2(q[0], q[1])
		c += m / maxf(1.0, p["ring"].size()); n += 1
	c /= maxf(1.0, n)
	var ext: Array = s.C.get("source", {}).get("extent", [-800, -800, 800, 800])
	var span := maxf(float(ext[2]) - float(ext[0]), float(ext[3]) - float(ext[1]))
	return {"x": c.x, "z": -c.y, "span": span}


# parts of the picture that can be switched off, to time what each costs
func _parts(name: String) -> Array:
	var w = s.world
	var lf = s.life
	match name:
		"life": return [lf] if lf else []
		# the sun's shadow of every car but the nearest, drawn apart from the cars (flow.gd SHADOW_M; the parked ones': streets.gd)
		"carshadows": return (w.streets.car_hulls if w and w.streets else []) + (lf.flow.get_children().filter(func(c): return c is MultiMeshInstance3D and c.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY) if lf and lf.flow else [])
		"traffic", "flow", "people", "signs": return [lf.get(name)] if lf and lf.get(name) else []
		"marks": return [s.marks]
		"buildings": return w.chunks.values() + [w.mason] if w else []
		"mason": return [w.mason] if w else []
		"props": return w.props if w else []
		"streets": return [w.streets] if w and w.streets else []
		# inside the streets: the trees, and the small furniture (benches, bins, posts, hydrants...)
		"trees": return w.streets.tree_mmis + w.streets.far_shades() if w and w.streets else []
		"furniture": return w.streets.near_props if w and w.streets else []
		# the ground (road, walks, kerbs, markings) and the wheel and oil wear over the lanes
		"ground": return w.streets.ground_mis + w.streets.photo_mis if w and w.streets else []
		"wear": return w.streets.wear_mis if w and w.streets else []
		"sites": return [w.sites] if w else []      # cranes, crews and all that stands on a building site
	return []


var lighting_was := {}
var switched: Array = []   # [[node, visible, process_mode]]
func _switch_off(names: Array) -> void:
	for nm in names:
		match str(nm):
			"labels": s.captions_off = true
			"shadows": if s.atmo and s.atmo.sun: s.atmo.sun.shadow_enabled = false
			"webview": if s.web: s.web.visible = false
			"reflection": if s.atmo: s.atmo.hold_reflection = true   # no new captures of the city for water and glass
			"cloudvolume":
				lighting_was.clouds = s.atmo.sky_mat.get_shader_parameter("volume_enabled")
				s.atmo.sky_mat.set_shader_parameter("volume_enabled", false)
			"exposure":
				lighting_was.meter = s.cam.attributes
				s.cam.attributes = null
			"shadowdraw": shadow_near = true   # the shaders still read the shadow map, but almost nothing is drawn into it
			"thinshadows":   # small mouldings cast into every shadow layer again
				s.world.thin_cut = false
				s._shadow_step()
			"farcut":   # all of them at once: the far views and the bounced light as they were before 25 December 2026
				for k in CUTS: cut(s, k, false)
			"farprops", "carshade", "blockshade", "trimshade", "lampgroups", "lightcopies", "twolists": cut(s, str(nm), false)
			"leaves": _every_leaf(true)   # every leaf is worked out again, seen or not
			"gihalf": RenderingServer.gi_set_use_half_resolution(true)   # the bounced light at half the pixels (see _start_cam)
			"scale100", "scale150", "fsr2native", "fsr2detail", "taa":
				var v: Viewport = s.get_viewport()
				for p in ["scaling_3d_mode", "scaling_3d_scale", "use_taa", "texture_mipmap_bias"]: view_was[p] = v.get(p)
				match str(nm):
					"scale100": v.scaling_3d_scale = 1.0
					"scale150": v.scaling_3d_scale = 1.5
					"taa": v.use_taa = false
					"fsr2native":
						v.scaling_3d_scale = 1.0
						v.use_taa = false
						v.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR2
						v.texture_mipmap_bias = 0.0
					"fsr2detail":   # the same with Ultra's fine detail kept (city.gd _pixel_share)
						v.scaling_3d_scale = 1.0
						v.use_taa = false
						v.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR2
						s._pixel_share(0.5)
			"district":   # the street traced in the windows
				for m in ([s.world.wall_mat] + s.world.wall_mats.values()) if s.world else []:
					if m == null: continue
					district_was.append([m, m.get_shader_parameter("district_mix")])
					m.set_shader_parameter("district_mix", 0.0)
			"fsr2":
				var vp: Viewport = s.get_viewport()
				lighting_was.mode = vp.scaling_3d_mode
				lighting_was.taa = vp.use_taa
				vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
				vp.use_taa = true
			"photo", "photolight", "photoshadows", "photoair", "photocamera", "photoglass", "photosea", "photoshore", "photolots":   # the look before, or one part of the new one left out
				if look_was.is_empty(): look_was = [PhotoLook.on, PhotoLook.without.duplicate()]
				if str(nm) == "photo": PhotoLook.on = false
				else: PhotoLook.without[str(nm).trim_prefix("photo")] = true
				s.atmo.again()
			"ssil", "ssao":      # (the atmosphere switches them by distance as the camera flies)
				s.atmo.left_out[str(nm)] = true
				s.atmo._near_light()
			"sdfgi", "volfog", "ssr", "glow":
				var prop: String = {"sdfgi": "sdfgi_enabled", "volfog": "volumetric_fog_enabled",
					"ssr": "ssr_enabled", "glow": "glow_enabled"}[str(nm)]
				var e: Environment = s.env
				if e:
					env_was.append([prop, e.get(prop)])
					e.set(prop, false)
			_:
				for nd in _parts(str(nm)):
					if nd == null: continue
					switched.append([nd, nd.visible, nd.process_mode])
					nd.visible = false
					nd.process_mode = Node.PROCESS_MODE_DISABLED


# What a far view leaves out, each with a switch of its own that draws it as before 25 December 2026 (tools/frame-cost.gd --ab too),
# and `farcut` for all of them together:
#   farprops    far parked cars, props and near blocks' shadows       carshade    the driving cars' shadow from a coarser car
#   blockshade  far blocks' shadow from their far level               trimshade   no shadow from wall trim where the map can't hold it
#   twolists    a rebuilt block's lists on the card once (memory, and only for blocks rebuilt while it is off)
#   lightcopies one copy of a tree or a street prop in the bounced light, not all four (the longest frames on the move)
#   lampgroups  far street lamps drawn a 600 m square at a time
const CUTS := ["farprops", "carshade", "blockshade", "trimshade", "lampgroups", "lightcopies", "twolists"]
static var groups_off := false
static func cut_is(on_s, name: String) -> bool:
	var w = on_s.world
	return {"farprops": w.mason.shade_cut, "carshade": on_s.life.flow.shade_cut, "blockshade": w.mason.shade_far, "trimshade": w.hung_cut, "lampgroups": not groups_off, "twolists": w.once, "lightcopies": w.streets.light_once}[name]

static func cut(on_s, name: String, on: bool) -> void:
	var w = on_s.world
	match name:
		"farprops":
			w.streets.far_cut(on)
			w.mason.shade_cut = on
			w.mason.requality()
		"carshade": on_s.life.flow.set_shade_cut(on)
		"blockshade":
			w.mason.shade_far = on
			w.mason.requality()
		"trimshade": w.hung_cut = on
		"twolists": w.once = on
		"lightcopies": w.streets.set_light_once(on)
		"lampgroups":
			groups_off = not on
			w.streets.group_cut(on)


var shadow_near := false
func _every_leaf(on: bool) -> void:
	for m in s.world.streets._leaf_mats.values(): m.set_shader_parameter("every_leaf", on)

# a switch for something this build does not have: skipped at once, and named in the results
func _absent(name: String) -> bool:
	match name:
		"sdfgi", "gihalf", "lightcopies": return not s.env or not s.env.sdfgi_enabled      # (off in every look since 27 December 2026)
		"volfog": return not s.env or not s.env.volumetric_fog_enabled      # (the new look's haze is not made of it)
		"wear": return not s.world or not s.world.streets or not s.world.streets.plain_roads.visible      # (nor its roads of a layer of wear)
		"fsr2detail": return not s.has_method("_pixel_share")
		"thinshadows": return not s.world or not ("thin_cut" in s.world)
		"farcut", "farprops", "carshade", "blockshade", "trimshade", "lampgroups", "twolists": return not s.world or not s.world.streets or not s.life or not s.life.flow
		"leaves":
			if not s.world or not s.world.streets: return true
			for m in s.world.streets._leaf_mats.values():
				if not ("every_leaf" in m.shader.code): return true
	return false

var view_was := {}         # the viewport's own settings, before a switch changed them
var district_was: Array = []
var env_was: Array = []    # [[Environment property, value]] switched off for a pass
const PhotoLook := preload("res://photo_look.gd")
var look_was: Array = []   # [the new look on, what of it was left out]
func _switch_on() -> void:
	if lighting_was.has("clouds"):
		s.atmo.sky_mat.set_shader_parameter("volume_enabled", lighting_was.clouds)
	if lighting_was.has("meter"):
		s.cam.attributes = lighting_was.meter
	if lighting_was.has("mode"):
		var vp: Viewport = s.get_viewport()
		vp.use_taa = lighting_was.taa
		vp.scaling_3d_mode = lighting_was.mode
	shadow_near = false
	if s.world and "thin_cut" in s.world and not s.world.thin_cut:
		s.world.thin_cut = true
		s._shadow_step()
	if not _absent("farcut"):
		for k in CUTS: if not cut_is(s, k): cut(s, k, true)
	if not _absent("leaves"): _every_leaf(false)
	lighting_was.clear()
	RenderingServer.gi_set_use_half_resolution(false)
	for p in ["scaling_3d_mode", "scaling_3d_scale", "use_taa", "texture_mipmap_bias"]:   # (the mode first: it decides what the rest mean)
		if view_was.has(p): s.get_viewport().set(p, view_was[p])
	if not view_was.is_empty() and not _absent("fsr2detail"): s._pixel_share(1.0)
	view_was.clear()
	for h in district_was: h[0].set_shader_parameter("district_mix", h[1])
	district_was = []
	for ev in env_was:
		if s.env: s.env.set(ev[0], ev[1])
	env_was = []
	if s.atmo and not s.atmo.left_out.is_empty():
		s.atmo.left_out.clear()
		s.atmo._near_light()
	if not look_was.is_empty():
		PhotoLook.on = look_was[0]
		PhotoLook.without = look_was[1]
		look_was = []
		s.atmo.again()
	for h in switched:
		if is_instance_valid(h[0]):
			h[0].visible = h[1]; h[0].process_mode = h[2]
	switched = []
	s.captions_off = s.photo
	if s.atmo and s.atmo.sun: s.atmo.sun.shadow_enabled = s.graphics != "low"
	if s.web: s.web.visible = true
	if s.atmo: s.atmo.hold_reflection = false


func _start_cam(m: Dictionary) -> void:
	if restore_q == "": restore_q = s.graphics
	for x in m.get("off", []):
		if _absent(str(x)):
			s._send({"t": "bench-done", "id": m.get("id"), "absent": true})
			return
	var q := str(m.get("q", ""))
	if q != "": s.apply_graphics(q)
	# the passes that say what a system costs all light the city in full, but the one that asks for half, whatever Ultra's
	# own setting is; the ordinary passes keep the game's
	if bool(m.get("cost", false)): RenderingServer.gi_set_use_half_resolution(false)
	var off: Array = m.get("off", [])
	_switch_off(off)
	if s.world and s.world.streets: s.world.streets.settle()      # (the yards change with the look, a few a frame: all of them now, before anything is timed)
	var dt := _downtown()
	cam_job = {"id": m.get("id"), "pass": str(m.get("pass", "pan")), "q": q, "off": off, "secs": float(m.get("secs", 30.0)),
		"t": 0.0, "settle": 1.5, "dt": dt, "yaw0": 0.7 if m.get("pass") == "orbit" else s.yaw}
	s.fly_t = 1.0
	if cam_job["pass"] == "hero":
		s.focus = Vector3(dt["x"], 0, dt["z"]); s.dist = 120.0
		s.set_walking(true)
	_begin("cam:%s:%s%s" % [cam_job["pass"], q, (":off=" + ",".join(off)) if not off.is_empty() else ""])
	cur["paused_at_start"] = s.paused


func _cam_step(dt_s: float) -> bool:
	var j := cam_job
	j["t"] += dt_s
	var t: float = j["t"] - j["settle"]
	var d: Dictionary = j["dt"]
	var c := Vector3(d["x"], 0, d["z"])
	var span: float = d["span"]
	match j["pass"]:
		"pan":        # across downtown and back at a planner's height, 1.2 km each way
			s.dist = 700.0; s.pitch_off = 0.0; s.yaw = 0.7
			var u := sin(t * TAU / 16.0)
			s.focus = c + Vector3(cos(0.7), 0, -sin(0.7)) * u * minf(1200.0, span * 0.4)
		"zoom":       # in to the street and out to the whole town, a cycle every 12 s
			s.focus = c; s.yaw = 0.7; s.pitch_off = 0.0
			var u := 0.5 - 0.5 * cos(t * TAU / 12.0)
			s.dist = exp(lerpf(log(40.0), log(clampf(span * 1.4, 1500.0, 6000.0)), u))
		"orbit":      # round downtown once every 15 s
			s.focus = c; s.dist = 450.0; s.pitch_off = 0.0
			s.yaw = float(j["yaw0"]) + t * TAU / 15.0
		"flylow":     # a loop through downtown just above the street, looking where it goes
			var r := minf(450.0, span * 0.2)
			var a := t * TAU / 30.0
			s.focus = c + Vector3(cos(a) * r, 0, sin(a) * r)
			s.yaw = -a        # facing along the loop
			s.dist = 35.0; s.pitch_off = -0.05
		"hero":       # the hero runs and swings round downtown: lines on and off, turning
			var h = s.hero
			if h:
				h.held = {"W": true}
				if fmod(t, 3.0) < 1.8: h.held["swing"] = true
				if fmod(t, 7.0) < 0.1: h.held["jump"] = true
			s.yaw = float(j["yaw0"]) + t * 0.35
	if j["t"] < j["settle"]:
		return false   # shaders compile and shadows settle: not counted
	if t >= float(j["secs"]):
		var st := _end()
		st["pass"] = j["pass"]; st["q"] = j["q"]; st["off"] = j["off"]
		segs.append(st)
		var seen_q: String = "drawn, " + str(s.graphics)   # the first pass at each quality, nothing switched off
		if j["off"].is_empty() and not mem_reports.any(func(r): return r["label"] == seen_q):
			_mem_report(seen_q)
			last_us = 0
		if j["pass"] == "hero":
			if s.hero: s.hero.held = {}
			s.set_walking(false)
		_switch_on()
		cam_job = {}
		print("BENCH %-40s %6.1f fps  p99 %6.1f ms  max %6.1f ms  gpu %5.2f ms  proc %5.2f ms  calls %d" % [
			st["name"], st["fps"], st["p99_ms"], st["max_ms"], st["gpu_avg_ms"], st["process_avg_ms"], st["draw_calls_avg"]])
		s._send({"t": "bench-done", "id": j["id"], "stats": st})
		return false
	return true


# ------------------------------------------------------------------ the file

func _system() -> Dictionary:
	var vs := get_viewport().get_visible_rect().size
	return {
		"godot": Engine.get_version_info()["string"], "os": OS.get_name() + " " + OS.get_version(),
		"cpu": OS.get_processor_name(), "cores": OS.get_processor_count(),
		"gpu": RenderingServer.get_video_adapter_name(), "gpu_vendor": RenderingServer.get_video_adapter_vendor(),
		"gpu_api": RenderingServer.get_video_adapter_api_version(), "renderer": ProjectSettings.get_setting("rendering/renderer/rendering_method", ""),
		"window": [int(vs.x), int(vs.y)], "screen": [DisplayServer.screen_get_size().x, DisplayServer.screen_get_size().y],
		"refresh_hz": DisplayServer.screen_get_refresh_rate(), "dpi": DisplayServer.screen_get_dpi(),
		"fullscreen": DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN,
		"native_engine": s.eng != null and s.eng.engine != null, "ts_engine": s._flag("--ts-engine"), "ts_page": s._flag("--ts-page"),
		"args": OS.get_cmdline_args() + OS.get_cmdline_user_args(),
	}


var whole := false   # the finished file is written: nothing saved "so far" goes over it
func _save(page, partial := false) -> void:
	if partial and whole: return
	whole = not partial
	if not partial:
		if not cam_job.is_empty():   # the page gave up on a pass still flying
			cam_job = {}
			_switch_on()
		if not cur.is_empty(): segs.append(_end())
	if not partial:
		_mem_report("end")
	var ii := {}
	for k in ipc_in:
		var r: Array = ipc_in[k]
		ii[k] = {"n": r[0], "kb": snappedf(r[1] / 1024.0, 0.1), "ms": snappedf(r[2], 0.01), "max_ms": snappedf(r[3], 0.01)}
	var oo := {}
	for k in ipc_out:
		oo[k] = {"n": ipc_out[k][0], "kb": snappedf(ipc_out[k][1] / 1024.0, 0.1)}
	var out := {"bench": 1, "started_unix": t0_unix, "cfg": cfg, "system": _system(), "city_builds": built,
		"segments": segs, "ipc_in": ii, "ipc_out": oo, "mem_end": _mem(), "memory": mem_reports, "page": page}
	out["finished"] = not partial
	var path := str(cfg["out"])
	if path == "":
		path = OS.get_executable_path().get_base_dir().path_join("bench_%s.json" % stamp)
	# (written aside: a game stopped while saving leaves the last whole file)
	var f := FileAccess.open(path + ".tmp", FileAccess.WRITE)
	if f == null:
		path = OS.get_user_data_dir().path_join("bench_%s.json" % stamp)
		f = FileAccess.open(path + ".tmp", FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(out, " "))
		f.close()
		DirAccess.rename_absolute(path + ".tmp", path)
	if partial:
		return   # saved so far; the run goes on
	print("BENCH saved to ", path)
	_write_whole(".part", "done")
	s._send({"t": "bench-saved", "path": path})
	if restore_q != "": s.apply_graphics(restore_q)
	DisplayServer.window_set_vsync_mode(restore_vsync)
	if not OS.get_cmdline_user_args().has("--pcbench-stay"):
		await get_tree().create_timer(1.0).timeout
		get_tree().quit()
