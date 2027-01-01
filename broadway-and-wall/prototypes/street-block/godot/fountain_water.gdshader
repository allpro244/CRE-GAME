// Still water in a fountain's bowls (streets.gd): clear and shallow, the basin's tiled floor
// showing through, rings spreading from the jet at the bowl's centre (the instance origin).
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back;

global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform vec4 photo_look;     // the photographic look (photo_look.gd); its last number is the water
global uniform float air_lost;      // what the air takes of a light a metre (atmosphere.gd), where a pass draws the haze before this
global uniform vec4 day_side;          // its last number: how far off that haze begins

uniform vec4 tint : source_color = vec4(0.25, 0.55, 0.6, 1.0);
uniform float clarity = 0.55;

varying vec3 wp;
varying vec3 centre;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	centre = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
}

// the slopes of a noise whose cells are 1 long (photographic look)
vec2 ruffle(vec2 p) {
	vec2 a = floor(p);
	vec2 f = p - a;
	vec2 u = f * f * (3.0 - 2.0 * f);
	vec4 n = mod(a.x + vec4(0.0, 1.0, 0.0, 1.0), 289.0) * 34.0 + mod(a.y + vec4(0.0, 0.0, 1.0, 1.0), 289.0);
	vec4 h = fract(sin(mod(n, 9973.0) * 0.61803) * 437.585);
	return 6.0 * f * (1.0 - f) * vec2(mix(h.y - h.x, h.w - h.z, u.y), mix(h.z - h.x, h.w - h.y, u.x));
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
	if (photo_look.w > 0.5) {
		// As photographed: dark olive water one hardly sees into, the sky mirrored in small ripples, and rings that run out from
		// the jet, broken up by them.
		if (photo_look.x > 0.75) {      // (the lower settings keep the rings above: two noises more are not for them)
			vec2 wide = pixel_share*fwidth(wp.xz);
			float own = 1.0 - smoothstep(0.10, 0.45, max(wide.x, wide.y));
			vec2 s = 0.085 * ruffle(mat2(vec2(2.2, 1.3), vec2(-1.3, 2.2)) * wp.xz - TIME * vec2(2.1, 1.0));
			s += 0.095 * ruffle(mat2(vec2(5.1, -1.9), vec2(1.9, 5.1)) * wp.xz + TIME * vec2(1.7, -2.9));
			s += normalize(d + 1e-4) * sin(r * 11.0 - TIME * 5.0 + 14.0 * (s.x - s.y)) * 0.08 * exp(-r * 0.35);
			NORMAL = normalize((VIEW_MATRIX * vec4(normalize(vec3(-own * s.x, 1.0, -own * s.y)), 0.0)).xyz);
			ROUGHNESS = mix(0.10, 0.04, own);
		}
		ALBEDO = vec3(0.030, 0.036, 0.021);
		SPECULAR = 0.3536;      // (a fiftieth, straight down)
		ALPHA = (1.0 - 0.05 * (1.0 - pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 5.0))) * exp(-air_lost * max(length(VERTEX) - day_side.w, 0.0));
	}
}
