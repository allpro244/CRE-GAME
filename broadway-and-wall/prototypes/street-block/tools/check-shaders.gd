extends SceneTree
# Every shader of the game compiles. Godot only says "SHADER ERROR" in its log when one does not, and draws that part flat,
# so whoever runs this looks for those words (graphics-review.sh, export-shell-godot.sh).
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-shaders.gd"
func _initialize() -> void:
	var n := 0
	for file in DirAccess.get_files_at("res://"):
		file = file.trim_suffix(".remap")
		if not file.ends_with(".gdshader"): continue
		var shader: Shader = load("res://" + file)
		if shader == null:
			push_error(file + " did not load")
			continue
		# ... and the second shader made of the same text, where it asks for a word of its own (#ifdef PLAIN, #ifdef LAND, #ifdef TREE)
		for word in ["", "PLAIN", "LAND", "TREE"]:
			if word != "" and not shader.code.contains("#ifdef " + word): continue
			var material := ShaderMaterial.new()
			material.shader = Shader.new()
			material.shader.code = shader.code.replace("shader_type spatial;", "shader_type spatial;\n#define " + word) if word != "" else shader.code
			material.shader.get_shader_uniform_list()
			n += 1
	print("SHADERS %d compiled" % n)
	quit(0 if n > 0 else 1)
