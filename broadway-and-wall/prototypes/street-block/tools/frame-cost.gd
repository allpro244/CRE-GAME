# WHAT A FRAME DRAWS AND WHAT ITS SCRIPTS TAKE, SYSTEM BY SYSTEM. Counts, so they carry over from any machine: draw calls and
# triangles of the picture and of the sun's shadow, with each system left out in turn; memory; the scripts' time a frame
# while the camera moves; and what a month of a played game costs as it lands. No frame rate: that is BENCH.md's, on a PC.
#   xvfb-run -a godot --path <dev project> --resolution 1920x1080 --script <this file> -- --city=PAYLOAD.json [--months=ROWS.json]
#       [--views=NAME:x,y,dist,yaw_deg,tilt;...] [--graphics=ultra] [--parts=0] [--shots=DIR [--still] [--scale=2] [--whole]] [--time=H] [--from=0] [--play=6]
# ROWS: [{dyn, signs (the message), market, vacancy}] a month, as the page sends them (dynItems.ts, lifeItems.ts).
# With --headless it draws nothing: the scripts and the months only.
extends SceneTree

const LongFrames := preload("res://long_frames.gd")
var s                        # the game's shell
var arg := {}
var took := {}               # system -> microseconds, while `timing`
var worst := {}
var timing := false
var frames := 0

class Last extends Node:     # has its turn after every other script of the frame
	var then: Callable
	func _process(_d: float) -> void: then.call()

func _initialize() -> void: run.call_deferred()

func _note() -> void:        # (before long_frames.gd clears its sums)
	if not timing: return
	frames += 1
	var all := 0
	for k in LongFrames.frame:
		var us: int = LongFrames.frame[k]
		took[k] = int(took.get(k, 0)) + us
		worst[k] = maxi(int(worst.get(k, 0)), us)
		all += us
	took["ALL"] = int(took.get("ALL", 0)) + all
	worst["ALL"] = maxi(int(worst.get("ALL", 0)), all)

func _say_took(what: String) -> void:
	var ks := took.keys()
	ks.sort_custom(func(a, b): return took[a] > took[b])
	print("SCRIPTS %s, %d frames: %s" % [what, frames, ", ".join(ks.map(func(k): return "%s %.3f ms (worst %.1f)" % [k, took[k] / 1000.0 / maxi(1, frames), worst[k] / 1000.0]))])
	took = {}; worst = {}; frames = 0

func wait(n: int) -> void:
	for i in n: await process_frame

func msg(m: Dictionary) -> void: s._on_ipc(JSON.stringify(m))

func month(r: Dictionary) -> void:
	msg({"t": "dyn", "items": r.dyn, "of": "frame-cost"})
	if r.signs != null: msg(r.signs)
	msg({"t": "vacancy", "items": r.vacancy})
	var mk: Dictionary = r.market.duplicate()
	mk["t"] = "market"
	msg(mk)

func tris(m: Mesh) -> int:
	var n := 0
	for i in m.get_surface_count(): n += (m.surface_get_array_index_len(i) if m.surface_get_array_index_len(i) > 0 else m.surface_get_array_len(i)) / 3
	return n

# the building sites' instances, whole: what a frame draws of them where nothing is culled and no level of detail helps
func _say_sites() -> void:
	var all := {}
	var stack: Array = [s.world.sites]
	while not stack.is_empty():
		var n: Node = stack.pop_back()
		stack.append_array(n.get_children())
		if n is MultiMeshInstance3D and n.multimesh.mesh != null:
			var c: int = n.multimesh.visible_instance_count if n.multimesh.visible_instance_count >= 0 else n.multimesh.instance_count
			var k: String = "%d triangles" % tris(n.multimesh.mesh)
			for p in s.world.sites.parts: if s.world.sites.parts[p][0] == n.multimesh.mesh: k = p
			if not all.has(k): all[k] = [0, tris(n.multimesh.mesh)]
			all[k][0] += c
	var sum := 0
	for k in all: sum += all[k][0] * all[k][1]
	print("SITES %d jobs, %.2fM triangles: %s" % [s.world.sites.jobs.size(), sum / 1e6, ", ".join(all.keys().map(func(k): return "%s %d x %d" % [k, all[k][0], all[k][1]]))])

func parts_of() -> Dictionary:
	var w = s.world
	var out := {"blocks (older walls)": w.chunks.values(), "designed buildings": [w.mason], "roof and wall props": w.props,
		"streets": [w.streets], "  ground": w.streets.ground_mis, "  trees": w.streets.tree_mmis, "  furniture": w.streets.near_props, "  wear": w.streets.wear_mis,
		"building sites": [w.sites], "changed lots' props": w.dyn_prop_mmis.values().reduce(func(a, b): return a + b, []),
		"cars": [s.life.flow], "people": [s.life.people], "signs": [s.life.signs], "marks": [s.marks]}
	return out

func count() -> Array:
	await wait(2)
	await RenderingServer.frame_post_draw
	# (the picture's own from the viewport; the sun's shadow is what is left of the frame's, which Godot does not count apart)
	var vp := s.get_viewport().get_viewport_rid() as RID
	var out := [RenderingServer.viewport_get_render_info(vp, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME),
		RenderingServer.viewport_get_render_info(vp, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME)]
	out.append(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME) - out[0])
	out.append(RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) - out[1])
	return out

func run() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		arg[kv[0].trim_prefix("--")] = kv[1] if kv.size() > 1 else "1"
	var seen := DisplayServer.get_name() != "headless"
	s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	var last := Last.new()
	last.process_priority = 1 << 20
	last.then = _note
	root.add_child(last)
	await wait(2)
	RenderingServer.render_loop_enabled = false      # (nothing to look at until the first view)
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(arg.city)))
	var rows: Array = JSON.parse_string(FileAccess.get_file_as_string(arg.months)) if arg.has("months") else []
	if arg.has("time"): s.atmo.set_time_of_day(float(arg.time))
	s.atmo.hold_reflection = true
	if not rows.is_empty() and rows[0].signs != null: msg(rows[0].signs)
	if not rows.is_empty(): month(rows[int(arg.get("from", 0))])
	s.life.signs.work(0)
	s.world.rebuild_due_cells(false)
	s.world.streets.settle()
	s.apply_graphics(arg.get("graphics", "ultra"))
	if seen and not arg.has("whole"):
		# (none of these changes what is counted: they only make a software frame hours long)
		s.get_viewport().scaling_3d_scale = float(arg.get("scale", 0.25))
		s.get_viewport().use_taa = false
		# Godot counts a MultiMesh whose mesh has levels of detail as ONE of it, however many it draws. Without the levels
		# it counts every one, at full detail: right for what the city builds itself, the most it can be for the rest.
		if not arg.has("still"): s.get_viewport().mesh_lod_threshold = 0.0
		for e in ["sdfgi_enabled", "volumetric_fog_enabled", "ssil_enabled", "ssr_enabled", "ssao_enabled", "glow_enabled"]: s.env.set(e, false)
	s.names_on = false
	while not s.world.streets._vac_queue.is_empty(): s.world.streets._dress_vacant_some()      # (the empty lots' ground, laid by the clock)
	s.world.streets.settle()
	await wait(3)
	await _say_sites()
	for v in arg.get("views", "skyline:0,0,700,40,0").split(";"):
		var name: String = v.get_slice(":", 0)
		var n: PackedStringArray = v.get_slice(":", 1).split(",")
		s.fly_t = 1.0       # (the flight a town opens with is over)
		s.focus = Vector3(float(n[0]), 0, -float(n[1]))
		s.dist = float(n[2]); s.yaw = deg_to_rad(float(n[3])); s.pitch_off = float(n[4]) if n.size() > 4 else 0.0
		s.orbit_lens = float(n[5]) if n.size() > 5 else s.orbit_lens
		await wait(2)
		s.world.rebuild_due_cells(false)
		s.world.mason.settle(s.cam)
		s.world.streets.settle()
		for i in 2 if seen else 40: await process_frame
		RenderingServer.render_loop_enabled = true
		if seen:
			s.life.flow.process_mode = Node.PROCESS_MODE_DISABLED      # (the same cars and people in every count)
			s.life.people.process_mode = Node.PROCESS_MODE_DISABLED
			if arg.has("still"):      # for pictures to compare: nothing that moves by the clock
				s.life.flow.visible = false
				s.life.people.visible = false
				s.status.visible = false
				s.world.sites.resting = false
				s.world.sites.clock = 20.0
				s.world.sites._live_due = true
				await wait(1)
				s.world.sites.resting = true
			var c0: Array = await count()
			print("DRAWN %-12s picture %6d calls %7.2fM   shadow %6d calls %7.2fM   video memory %d MB (textures %d, buffers %d)" % [name, c0[0], c0[1] / 1e6, c0[2], c0[3] / 1e6,
				RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) >> 20, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED) >> 20, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_BUFFER_MEM_USED) >> 20])
			if arg.has("sun"): print("SUN on %s, opacity %.2f, to %.0f m, energy %.2f, layers %x, points %s, eye %s" % [s.sun.shadow_enabled, s.sun.shadow_opacity, s.sun.directional_shadow_max_distance, s.sun.light_energy, s.sun.shadow_caster_mask, -s.sun.global_basis.z, s.cam.global_position])
			if arg.has("shots"): s.get_viewport().get_texture().get_image().save_png("%s/%s.png" % [arg.shots, name])
			_say_sites()
			var parts := parts_of() if arg.get("parts", "1") != "0" else {}
			if arg.has("only"): for p in parts.keys(): if not p.strip_edges() in arg.only.split(","): parts.erase(p)
			for p in parts:
				var hid := []
				for nd in parts[p]:
					if is_instance_valid(nd) and nd.visible:
						nd.visible = false
						hid.append(nd)
				var c: Array = await count()
				for nd in hid: if is_instance_valid(nd): nd.visible = true
				print("COST  %-12s %-22s picture %6d calls %7.2fM   shadow %6d calls %7.2fM" % [name, p, c0[0] - c[0], (c0[1] - c[1]) / 1e6, c0[2] - c[2], (c0[3] - c[3]) / 1e6])
			s.life.flow.process_mode = Node.PROCESS_MODE_INHERIT
			s.life.people.process_mode = Node.PROCESS_MODE_INHERIT
		else:
			var yaw0: float = s.yaw
			for still in [true, false]:
				timing = true
				for i in 180:
					if not still: s.yaw = yaw0 + i * 0.004
					await process_frame
				timing = false
				_say_took("%s, camera %s" % [name, "still" if still else "turning"])
			s.yaw = yaw0
	for m in range(int(arg.get("from", 0)) + 1, mini(rows.size(), int(arg.get("from", 0)) + 1 + int(arg.get("play", 0)))):
		took = {}; worst = {}; frames = 0
		timing = true
		var t := Time.get_ticks_usec()
		month(rows[m])
		t = Time.get_ticks_usec() - t
		for i in 240: await process_frame
		timing = false
		_say_took("month %d lands (its messages in one frame %.1f ms)" % [m, t / 1000.0])
	quit()

