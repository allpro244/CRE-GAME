// Cars (traffic.gd): one material for every model. The mesh's vertex colour says what
// each part is (blender/life_kit.py): alpha 1 paint, 0.75 glass, 0.5 headlamp, 0.25 tail lamp,
// 0 matte. INSTANCE_CUSTOM.rgb = this car's paint, .a = 1 while it is braking.
shader_type spatial;
render_mode cull_back;

uniform float night = 0.0;
varying vec4 vc;
varying vec4 ic;

void vertex() {
	vc = COLOR;
	ic = INSTANCE_CUSTOM;
}

void fragment() {
	float k = vc.a;
	vec3 base = vc.rgb;
	float rough = 0.8;
	float metal = 0.0;
	vec3 em = vec3(0.0);
	if (k > 0.875) {
		base = ic.rgb;
		rough = 0.28;
		metal = 0.35;
	} else if (k > 0.625) {
		base = vec3(0.02, 0.03, 0.04);
		rough = 0.04;
		metal = 0.6;
	} else if (k > 0.375) {
		rough = 0.15;
		em = vc.rgb * night * 6.0;
	} else if (k > 0.125) {
		em = vec3(1.0, 0.04, 0.02) * (night * 2.5 + ic.a * 2.0);
	}
	ALBEDO = base;
	ROUGHNESS = rough;
	METALLIC = metal;
	EMISSION = em;
}
