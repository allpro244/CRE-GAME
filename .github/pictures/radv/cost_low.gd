# What a pixel of each surface costs on a card of 2022 (RDNA 3), without one: every shader is compiled for it and asked.
#   bash cost.sh <dev project> a.gdshader,b.gdshader [tier 0..2]
# "before" and "new" are the same file with photo_look fixed to 0 and to 1, so the branch not taken is gone.
extends SceneTree
var mi := MeshInstance3D.new()
const LOW := 0.6
var log_at := 0
var path := OS.get_environment("FRONT_LOG")
func _initialize() -> void: run.call_deferred()

func flat(file: String, seen := {}) -> String:
	if seen.has(file): return ""
	seen[file] = true
	var out := PackedStringArray()
	for line in FileAccess.get_file_as_string(file).split("\n"):
		if line.strip_edges().begins_with("#include"):
			out.append(flat(line.get_slice("\"", 1), seen))
		else: out.append(line)
	return "\n".join(out)

func fixed(code: String, look: float, rest: Dictionary) -> String:
	var re := RegEx.create_from_string("(?:global )?uniform (\\w+) (\\w+)[^;\\[]*;")
	var done := {}
	var out := ""
	var at := 0
	for m in re.search_all(code):
		out += code.substr(at, m.get_start() - at)
		at = m.get_end()
		var name := m.get_string(2)
		if name == "photo_look": out += "" if done.has(name) else ("const vec4 photo_look = vec4(%.1f, 1.0, 1.0, 1.0);" % LOW if look > 0.5 else "const vec4 photo_look = vec4(0.0);")
		elif name == "city_light_grid": out += "" if done.has(name) else "const vec4 city_light_grid = vec4(90.0, 16.0, 3.0, 0.0);"      # (w: on or off)
		elif rest.has(name): out += "" if done.has(name) else "const %s %s = %s;" % [m.get_string(1), name, rest[name]]
		else: out += m.get_string(0)
		done[name] = true
	return out + code.substr(at)

func new_lines() -> PackedStringArray:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null: return []
	f.seek(log_at)
	var t := f.get_buffer(f.get_length() - log_at).get_string_from_ascii()
	var cut := t.rfind("\n")
	if cut < 0: return []
	log_at += cut + 1
	return t.substr(0, cut).split("\n", false)

func stat(line: String, key: String) -> int:
	var i := line.find("\t" + key + "=")
	return int(line.substr(i + key.length() + 2).get_slice("\t", 0)) if i >= 0 else 0

func settle() -> PackedStringArray:
	var got := PackedStringArray()
	var quiet := Time.get_ticks_msec()
	while Time.get_ticks_msec() - quiet < 900:
		await process_frame
		OS.delay_msec(10)
		var l := new_lines()
		if l.size() > 0:
			got.append_array(l)
			quiet = Time.get_ticks_msec()
	return got

func run() -> void:
	var arg := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		arg[kv[0].trim_prefix("--")] = kv[1] if kv.size() > 1 else "1"
	var w := Node3D.new()
	root.add_child(w)
	var cam := Camera3D.new()
	w.add_child(cam)
	cam.position = Vector3(0, 2, 6)
	cam.look_at(Vector3.ZERO)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-40, 30, 0)
	sun.shadow_enabled = true
	w.add_child(sun)
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	var we := WorldEnvironment.new()
	we.environment = env
	w.add_child(we)
	root.use_taa = arg.get("taa", "1") == "1"
	var st := SurfaceTool.new()
	var mesh := ArrayMesh.new()
	var ar := []
	ar.resize(Mesh.ARRAY_MAX)
	var b := BoxMesh.new().get_mesh_arrays()
	for k in [Mesh.ARRAY_VERTEX, Mesh.ARRAY_NORMAL, Mesh.ARRAY_TANGENT, Mesh.ARRAY_TEX_UV, Mesh.ARRAY_INDEX]: ar[k] = b[k]
	ar[Mesh.ARRAY_TEX_UV2] = b[Mesh.ARRAY_TEX_UV]
	var n: int = b[Mesh.ARRAY_VERTEX].size()
	var c := PackedColorArray(); c.resize(n); c.fill(Color(0.5, 0.5, 0.5))
	ar[Mesh.ARRAY_COLOR] = c
	var flags := 0
	for k in 4:
		var cu := PackedFloat32Array(); cu.resize(n * 4); cu.fill(1.0)
		ar[Mesh.ARRAY_CUSTOM0 + k] = cu
		flags |= Mesh.ARRAY_CUSTOM_RGBA_FLOAT << (Mesh.ARRAY_FORMAT_CUSTOM_BASE + k * Mesh.ARRAY_FORMAT_CUSTOM_BITS)
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, ar, [], {}, flags)
	mi.mesh = mesh
	w.add_child(mi)
	await settle()
	var fix := {}
	for kv in arg.get("fix", "").split(";", false): fix[kv.get_slice("=", 0)] = kv.get_slice("=", 1)
	print("%-24s %-7s %6s %7s %8s %6s %6s %6s" % ["shader", "look", "instr", "cycles", "latency", "reads", "vgprs", "valu"])
	var was := 0
	for file in arg.shaders.split(","):
		for look in [0.0, 1.0]:
			var s := Shader.new()
			s.code = fixed(flat("res://" + file), look, fix)
			if arg.has("own"): s.code = RegEx.create_from_string("shader_type spatial;").sub(s.code, "shader_type spatial;\nrender_mode unshaded;\n")      # (its own sums, without the lights and shadows every surface has)
			var m := ShaderMaterial.new()
			m.shader = s
			mi.material_override = m
			var best := ""
			for l in await settle():
				if l.contains("\tfragment\t") and not l.contains(" color=0 "):
					if arg.has("all"): print("   ", l.get_slice("\t", 0), " ", stat(l, "Instructions"), " ", stat(l, "Inverse Throughput"))
					if best == "" or stat(l, "Instructions") < stat(best, "Instructions"): best = l      # (the others are the slow stand-ins Godot draws with until this one is ready)
			var cyc := stat(best, "Inverse Throughput")
			if look < 0.5: was = cyc
			print("COST %-24s %-7s %6d %7d %8d %6d %6d %6d%s" % [file, "new" if look > 0.5 else "before", stat(best, "Instructions"), stat(best, "Inverse Throughput"), stat(best, "Latency"), stat(best, "VMEM"), stat(best, "VGPRs"), stat(best, "VALU"), "" if look < 0.5 else "   %+d cycles = %+.2f ms at Ultra if it filled the picture" % [cyc - was, (cyc - was) * 4.8e-4]])
	quit()
