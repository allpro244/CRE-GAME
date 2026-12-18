# A fixed-eye yaw across a staged skyline, then a hold for temporal recovery.
# From street-block, using an imported shell project without the WebView:
# LIFE_HIDE=traffic,flow xvfb-run -a godot --path /tmp/godot-dev --script "$PWD/tools/skyline-pan.gd" \
#   --rendering-method forward_plus --audio-driver Dummy --resolution 1280x800 --fixed-fps 60 -- \
#   --shot-pan=/tmp/pan --pan-city=/absolute/path/to/static-top.json --graphics=high \
#   --month=9 --time=17.65 --weather=fair --no-fit
# --shot-pan also invokes the atmosphere's still-cloud mode. Supply a new output
# directory for each run. All transforms are camera-to-world, in Godot metres.
extends SceneTree

const EYE := Vector3(-320, 205, -390)
const AIM := Vector3(0, 132, 0)

func _initialize() -> void:
	run.call_deferred()

func fail(message: String) -> void:
	push_error(message)
	quit(1)

func xyz(v: Vector3) -> Array:
	return [v.x, v.y, v.z]

func run() -> void:
	var args := {}
	for arg in OS.get_cmdline_user_args():
		var pair := arg.split("=", true, 1)
		if pair.size() == 2:
			args[pair[0]] = pair[1]
	var out: String = args.get("--shot-pan", "")
	var source: String = args.get("--pan-city", "")
	var quality: String = args.get("--graphics", "high")
	var warmup := int(args.get("--warmup", "10"))
	var steps := int(args.get("--pan-steps", "6"))
	var hold := int(args.get("--recovery", "5"))
	var step_deg := float(args.get("--yaw-step", "0.16"))
	if DisplayServer.get_name() == "headless" or ClassDB.class_exists("WebView"):
		return fail("Use an imported shell development project with a real display or Xvfb.")
	if not out.is_absolute_path() or not source.is_absolute_path() or not FileAccess.file_exists(source):
		return fail("Use absolute --shot-pan=OUTPUT_DIR and --pan-city=PAYLOAD.json paths.")
	if mini(warmup, mini(steps, hold)) < 1 or not is_finite(step_deg) or step_deg == 0.0:
		return fail("Use positive frame counts and a finite nonzero --yaw-step in degrees.")
	if args.has("--shot") or args.has("--payload-file"):
		return fail("Use --shot-pan and --pan-city without the shell's one-shot options.")
	var payload = JSON.parse_string(FileAccess.get_file_as_string(source))
	if not payload is Dictionary or not payload.get("buildings") is Array or payload.buildings.is_empty():
		return fail("Expected a shell city payload containing buildings.")
	if DirAccess.dir_exists_absolute(out) or DirAccess.make_dir_recursive_absolute(out) != OK:
		return fail("Use a new writable --shot-pan directory.")
	seed(571)
	var scene = load("res://shell.tscn").instantiate()
	root.add_child(scene)
	if not scene.GRAPHICS.has(quality):
		return fail("Unknown graphics preset: " + quality)
	scene.set_process(false)
	scene.status.visible = false
	scene._apply_city(payload)
	scene.apply_graphics(quality)
	for label in scene.district_labels + scene.near_labels + scene.badges + scene.place_labels + scene.civic_labels:
		label.visible = false
	var cam: Camera3D = scene.cam
	cam.look_at_from_position(EYE, AIM, Vector3.UP)
	scene._set_map_lighting_range(EYE.distance_to(AIM))
	scene.world.rebuild_due_cells(false)
	var start := cam.global_transform.basis
	var frames := []
	var manifest := {
		"width": root.size.x, "height": root.size.y, "horizontal_fov_deg": cam.fov,
		"payload_sha256": FileAccess.get_sha256(source), "graphics": quality,
		"renderer": RenderingServer.get_current_rendering_method(), "device": RenderingServer.get_video_adapter_name(),
		"taa": root.use_taa and RenderingServer.get_current_rendering_method() == "forward_plus",
		"scale": root.scaling_3d_scale, "mip_bias": root.texture_mipmap_bias,
		"month": scene.atmo.month, "hour": scene.atmo.hours, "weather": scene.atmo.weather,
		"life_hide": OS.get_environment("LIFE_HIDE"), "warmup": warmup, "frames": frames,
	}
	# Only wait for the renderer, so each yaw step contributes exactly one
	# history sample. The last warmup draw is the stationary baseline.
	for _i in warmup - 1:
		await RenderingServer.frame_post_draw
	for i in 1 + steps + hold:
		var yaw := step_deg * mini(i, steps)
		cam.global_transform = Transform3D(start.rotated(Vector3.UP, deg_to_rad(yaw)), EYE)
		await RenderingServer.frame_post_draw
		var image := root.get_texture().get_image()
		var file := "frame-%03d.png" % i
		if not image or image.is_empty() or image.get_size() != root.size or image.save_png(out.path_join(file)) != OK:
			return fail("Readback or PNG write failed: " + file)
		var pose := cam.global_transform
		frames.append({
			"index": i, "file": file, "phase": "baseline" if i == 0 else ("pan" if i <= steps else "recovery"),
			"yaw_deg": yaw, "origin": xyz(pose.origin), "basis_x": xyz(pose.basis.x),
			"basis_y": xyz(pose.basis.y), "basis_z": xyz(pose.basis.z),
		})
		print("PAN ", file, " yaw=", yaw)
	var stream := FileAccess.open(out.path_join("manifest.json"), FileAccess.WRITE)
	if not stream:
		return fail("Cannot write manifest.")
	stream.store_string(JSON.stringify(manifest, "\t", true, true))
	stream.flush()
	if stream.get_error() != OK:
		return fail("Manifest write failed.")
	stream.close()
	print("PAN complete: ", frames.size(), " frames in ", out)
	quit()
