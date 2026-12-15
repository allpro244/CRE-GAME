// A lot's outline drawn over the model, as the old map drew its lot lines above the 3D layer
// (MapView "bw-select-top"): what you clicked, and the lots touching it, are outlined even where
// a building stands on them or in front of them. The line keeps a width in screen pixels at any
// distance: each vertex sits on the lot's edge and is pushed sideways (CUSTOM0.xy, the mitred
// outward direction in world x/z; the far side carries the negative) by half the width,
// measured at that vertex's distance from the camera.
shader_type spatial;
render_mode unshaded, cull_disabled, depth_test_disabled, blend_mix, shadows_disabled, fog_disabled;

uniform vec4 col : source_color = vec4(0.95, 0.76, 0.33, 1.0);
uniform float px = 4.0;   // the line's width in pixels

void vertex() {
	vec3 wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float d = length(wp - CAMERA_POSITION_WORLD);
	// one pixel at distance d: 2 d tan(fov/2) / height = 2 d / (height * P[1][1])
	float m = 2.0 * d / (VIEWPORT_SIZE.y * PROJECTION_MATRIX[1][1]);
	VERTEX.xz += CUSTOM0.xy * px * 0.5 * m;
}

void fragment() {
	ALBEDO = col.rgb;
	ALPHA = col.a;
}
