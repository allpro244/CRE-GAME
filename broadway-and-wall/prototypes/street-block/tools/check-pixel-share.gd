extends SceneTree

# Every setting measures a pixel as one pixel, except FSR2 at native size on Extreme and Ultra.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-pixel-share.gd"
class View:
	extends "res://shell.gd"
	var share := -1.0
	func _ready() -> void:
		set_process(false)
	func _pixel_share(s: float) -> void:
		share = s
		super._pixel_share(s)

var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	expect(ProjectSettings.has_setting("shader_globals/pixel_share") and ProjectSettings.get_setting("shader_globals/pixel_share").value==1.0,"one by default")
	for f in ["walls","trim","roofs","ground","water","foliage"]:
		var code: String = load("res://%s.gdshader" % f).code
		expect(code.contains("global uniform float pixel_share;"),f+" knows the share")
		for line in code.split("\n"):
			var bare := line.split("//")[0]
			for call in ["fwidth(","dFdx(","dFdy("]:
				expect(bare.count(call)==bare.count("pixel_share*"+call),"%s measures with it: %s" % [f,line.strip_edges()])
	var v := View.new()
	root.add_child(v)
	v.V = JSON.parse_string(FileAccess.get_file_as_string("res://city_view.json"))
	v.cam = Camera3D.new()
	v.add_child(v.cam)
	v.sun = DirectionalLight3D.new()
	v.add_child(v.sun)
	v.env = Environment.new()
	v.atmo = load("res://atmosphere.gd").new()
	v.add_child(v.atmo)
	v.atmo.setup(v.sun,v.env)
	for q in v.GRAPHICS:
		v.apply_graphics(q)
		expect(v.share==1.0,q+" as it is")
	if RenderingServer.get_current_rendering_method()=="forward_plus":
		for q in {"ultra":0.5,"extreme":1.0/1.5,"max":1.0,"high":1.0}:
			v.apply_graphics(q,{"aa":"fsr2","scale":100})
			expect(is_equal_approx(v.share,{"ultra":0.5,"extreme":1.0/1.5,"max":1.0,"high":1.0}[q]),q+" with FSR2 at native size")
			expect(v.get_viewport().scaling_3d_mode==Viewport.SCALING_3D_MODE_FSR2,q+" uses FSR2")
		expect(is_equal_approx(v.get_viewport().texture_mipmap_bias,0.0),"high keeps its texture levels")
		v.apply_graphics("ultra",{"aa":"fsr2","scale":100})
		expect(is_equal_approx(v.get_viewport().texture_mipmap_bias,-1.0),"textures one level finer")
		expect(is_equal_approx(v.finer/v.get_viewport().scaling_3d_scale,0.5),"thin mouldings are drawn as far as at Ultra")
		v.apply_graphics("ultra")
		expect(v.share==1.0 and v.get_viewport().texture_mipmap_bias==0.0 and v.get_viewport().scaling_3d_scale==2.0,"and back to Ultra as it is")
	print("PIXEL SHARE renderer %s failures=%d" % [RenderingServer.get_current_rendering_method(),failures])
	quit(1 if failures else 0)
