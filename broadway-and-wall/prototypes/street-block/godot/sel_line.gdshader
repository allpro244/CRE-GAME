// The line round the chosen building (lot_marks.gd _strokes): it faces the camera at a width in pixels, white with a dark
// edge so that it reads on pale stone and dark glass alike, and walls in front of it hide it. (lot_line.gdshader, for the
// lot under the pointer and your own lots, shows through them.)
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, blend_mix, shadows_disabled, fog_disabled;

uniform vec4 col : source_color = vec4(1.0);
uniform float px = 4.0;     // the white line's width in pixels
const float EDGE = 1.0;     // the dark edge's, on either side

void vertex() {
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 to = wp - CAMERA_POSITION_WORLD;
	float d = length(to);
	to /= d;
	// one pixel at distance d (as lot_line.gdshader)
	float m = 2.0 * d / (VIEWPORT_SIZE.y * PROJECTION_MATRIX[1][1]);
	vec3 side = normalize(cross(CUSTOM0.xyz, to) + vec3(1e-6));
	VERTEX += (side * CUSTOM0.w + CUSTOM0.xyz * UV.x) * (px * 0.5 + EDGE) * m;
	VERTEX -= to * (0.6 + 0.004 * d);   // clear of the kerb, and of the piers and cornices of the parapet it lies along
}

void fragment() {
	float from_mid = abs(UV.y) * (px * 0.5 + EDGE);
	float inner = 1.0 - smoothstep(px * 0.5 - 0.5, px * 0.5 + 0.5, from_mid);
	ALBEDO = mix(vec3(0.02, 0.03, 0.05), col.rgb, inner);
	ALPHA = mix(0.6, col.a, inner);
}
