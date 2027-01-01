extends SceneTree
# Every shader of the game compiles. Godot only says "SHADER ERROR" in its log when one does not, and draws that part flat,
# so whoever runs this looks for those words (graphics-review.sh, export-shell-godot.sh).
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-shaders.gd"
func _initialize() -> void:
	var n := 0
	for file in DirAccess.get_files_at("res://"):
		file = file.trim_suffix(".remap")
		if not file.ends_with(".gdshader"): continue
		var material := ShaderMaterial.new()
		material.shader = load("res://" + file)
		if material.shader == null: push_error(file + " did not load")
		else: material.shader.get_shader_uniform_list()
		n += 1
	print("SHADERS %d compiled" % n)
	quit(0 if n > 0 else 1)
