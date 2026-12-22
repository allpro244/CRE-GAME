# The same frame drawn with a graphics change off, on, and off again, in one run with the clock stopped, so the
# only differences left are the change and the renderer's own frame-to-frame noise (off against off again).
# Pictures only: a cloud machine draws in software and its times mean nothing.
#   xvfb-run -a -s '-screen 0 1600x900x24' godot --path /tmp/godot-dev --script "$PWD/tools/compare-settings.gd" \
#     --rendering-method forward_plus --audio-driver Dummy --resolution 1280x720 --fixed-fps 30 -- \
#     --shot-compare=/abs/new/dir --city=/abs/payload.json --change=gihalf --views=skyline,street \
#     --month=9 --time=16 --weather=fair [--graphics=ultra] [--warm=40] [--settle=14] [--move=0]
# --move=N also saves N frames of a sideways camera move for "off" and "on", from the same start.
# Then: python3 tools/compare-settings.py /abs/new/dir
# --looks=ultra,ultrahalf,maxfsr2 draws whole settings side by side in place of --change (LOOKS), with --move=N frames
# of a sideways move each. --screen=2560 makes the window the middle piece of a picture that wide, at its real size.
extends SceneTree

# eye x, north, height, then the point looked at (payload metres, as shell.gd's --eye)
const VIEWS := {
	"skyline": [-320, 165, 152, -51.8, -79.7, 88],
	"district": [-320, 390, 205, 0, 0, 20],
	"street": [-236, 131, 7, -120, 40, 14],
	"water": [-400, -790, 60, 10, -570, 24],
	"facade": [-166, -34, 60, -100, -90, 55],
	"high": [-300, 300, 618, 0, 0, 0],
}
# a graphics setting with its overrides, as Settings sends them, and whether the bounced light is gathered at half size
const LOOKS := {
	"ultra": ["ultra", {}, false], "ultrahalf": ["ultra", {}, true],
	"max": ["max", {}, false], "maxfsr2": ["max", {"aa": "fsr2", "scale": 100}, false],
}
var scene

func _initialize() -> void:
	run.call_deferred()

func change(which: String, on: bool) -> void:
	var vp := root
	match which:
		"none": pass
		"gihalf": RenderingServer.gi_set_use_half_resolution(on)
		"nosdfgi": scene.env.sdfgi_enabled = not on
		"fsr2native":
			vp.use_taa = not on
			vp.scaling_3d_scale = 1.0 if on else 2.0
			vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR2 if on else Viewport.SCALING_3D_MODE_BILINEAR
		_:
			push_error("unknown change " + which); quit(1)

func look(which: String) -> void:
	var l: Array = LOOKS[which]
	scene.apply_graphics(l[0], l[1])
	RenderingServer.gi_set_use_half_resolution(l[2])

func frames(n: int) -> void:
	for i in n: await RenderingServer.frame_post_draw

func save(path: String) -> void:
	if root.get_texture().get_image().save_png(path) != OK: push_error("cannot write " + path)

func run() -> void:
	var a := {}
	for arg in OS.get_cmdline_user_args():
		var kv := arg.split("=", true, 1)
		if kv.size() == 2: a[kv[0]] = kv[1]
	var out: String = a["--shot-compare"]
	DirAccess.make_dir_recursive_absolute(out)
	var warm := int(a.get("--warm", "40"))
	var settle := int(a.get("--settle", "14"))
	var move := int(a.get("--move", "0"))
	var what: String = a.get("--change", "none")
	seed(571)
	scene = load("res://shell.tscn").instantiate()
	root.add_child(scene)
	scene.set_process(false)
	scene.status.visible = false
	scene._apply_city(JSON.parse_string(FileAccess.get_file_as_string(a["--city"])))
	scene.apply_graphics(a.get("--graphics", "ultra"))
	for l in scene.district_labels + scene.near_labels + scene.badges + scene.place_labels + scene.civic_labels: l.visible = false
	scene.world.rebuild_due_cells(false)
	Engine.time_scale = 0.0
	print("COMPARE scale ", root.scaling_3d_scale, " taa ", root.use_taa, " sdfgi ", scene.env.sdfgi_enabled, " on ", RenderingServer.get_video_adapter_name())
	for v in a.get("--views", "skyline").split(","):
		var e: Array = VIEWS[v]
		var eye := Vector3(e[0], e[2], -e[1])
		var aim := Vector3(e[3], e[5], -e[4])
		var cam: Camera3D = scene.cam
		if a.has("--screen"):
			cam.fov = rad_to_deg(2.0 * atan(tan(deg_to_rad(36.0)) * root.size.x / float(a["--screen"])))
		# about two pixels a frame at the point looked at: a slow pan, where shimmer shows most
		var step_m := 2.0 * 2.0 * eye.distance_to(aim) * tan(deg_to_rad(cam.fov * 0.5)) / root.size.x
		cam.look_at_from_position(eye, aim, Vector3.UP)
		scene._set_map_lighting_range(eye.distance_to(aim))
		var home := cam.global_transform
		# the bounced light settles just as well in a small picture, and far sooner
		var full := root.scaling_3d_scale
		root.scaling_3d_scale = 0.25
		await frames(warm)
		root.scaling_3d_scale = full
		if a.has("--looks"):
			for l in a["--looks"].split(","):
				look(l)
				cam.global_transform = home
				await frames(settle)
				save(out.path_join("%s-%s.png" % [v, l]))
				print("COMPARE ", v, " ", l, " scale ", root.scaling_3d_scale, " mode ", root.scaling_3d_mode, " taa ", root.use_taa)
				for i in move:
					cam.global_position = home.origin + home.basis.x * step_m * (i + 1)
					await frames(1)
					save(out.path_join("%s-move-%s-%02d.png" % [v, l, i]))
			look("ultra")
			continue
		for step in [["off", false], ["on", true], ["off2", false]]:
			change(what, step[1])
			await frames(settle)
			save(out.path_join("%s-%s.png" % [v, step[0]]))
			print("COMPARE ", v, " ", step[0])
			print("VIDEO ", v, " ", step[0], " total ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) / 1048576.0, " textures ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED) / 1048576.0, " buffers ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_BUFFER_MEM_USED) / 1048576.0)
		if move > 0:
			for step in [["off", false], ["on", true]]:
				change(what, step[1])
				cam.global_transform = home
				await frames(settle)
				for i in move:
					cam.global_position = home.origin + home.basis.x * step_m * (i + 1)
					await frames(1)
					save(out.path_join("%s-move-%s-%02d.png" % [v, step[0], i]))
			change(what, false)
	print("LIMIT ", ProjectSettings.get_setting("rendering/limits/cluster_builder/max_clustered_elements"), " decals ", scene.find_children("*", "Decal", true, false).size(), " probes ", scene.find_children("*", "ReflectionProbe", true, false).size(), " lamps ", scene.find_children("*", "OmniLight3D", true, false).size() + scene.find_children("*", "SpotLight3D", true, false).size())
	quit()
