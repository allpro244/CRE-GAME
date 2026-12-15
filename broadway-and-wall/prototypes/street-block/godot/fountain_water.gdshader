// Still water in a fountain's bowls (streets.gd): clear and shallow, the basin's tiled floor
// showing through, rings spreading from the jet at the bowl's centre (the instance origin).
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back;

uniform vec4 tint : source_color = vec4(0.25, 0.55, 0.6, 1.0);
uniform float clarity = 0.55;

varying vec3 wp;
varying vec3 centre;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	centre = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
}

void fragment() {
	vec2 d = wp.xz - centre.xz;
	float r = length(d);
	// rings from the jet: travelling outward, fading with distance
	float ring = sin(r * 9.0 - TIME * 3.2) * exp(-r * 0.35);
	vec2 n2 = normalize(d + 1e-4) * ring * 0.18;
	// a breeze ruffle on top
	n2 += vec2(sin(wp.x * 3.1 + TIME * 1.3), cos(wp.z * 2.7 - TIME * 1.1)) * 0.03;
	vec3 nw = normalize(vec3(n2.x, 1.0, n2.y));
	NORMAL = normalize((VIEW_MATRIX * vec4(nw, 0.0)).xyz);
	ALBEDO = tint.rgb;
	ROUGHNESS = 0.03;
	SPECULAR = 0.6;
	// clearer looking straight down, more reflective at a glancing angle (fresnel)
	float fres = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
	ALPHA = clamp(1.0 - clarity + fres * 0.6, 0.0, 1.0);
}
