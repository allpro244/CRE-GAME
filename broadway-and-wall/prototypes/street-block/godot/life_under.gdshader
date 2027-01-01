// The dark under a car (flow.gd): a soft patch on the road as long and wide as the car, so it
// stands on the street at every height of the camera and in every graphics setting, sun or none.
// The mesh is a flat square 1 m a side, stretched to the model (under_m).
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

uniform vec2 under_m = vec2(1.8, 4.6);    // the model's width and length
#include "res://life_place.gdshaderinc"
#include "res://car_under.gdshaderinc"
global uniform vec4 photo_look;
varying vec2 at_m;
varying flat float bare;      // 1: the real road lies under it, and it only takes light away (car_under.gdshaderinc)

void vertex() {
	Car c = car_now(INSTANCE_CUSTOM, TIME);
	at_m = VERTEX.xz * (under_m + 0.9);
	bare = photo_look.x > 0.75 && under_near(CAMERA_POSITION_WORLD, c.at) ? 1.0 : 0.0;
	vec3 v = c.rt * at_m.x - c.fwd * at_m.y;
	VERTEX = v * c.size + c.at + vec3(0.0, 0.03, 0.0) - MODEL_MATRIX[3].xyz;
}

void fragment() {
	// full under the body, gone 0.45 m outside it
	vec2 q = max(abs(at_m) - under_m * 0.5 + 0.35, 0.0);
	ALBEDO = vec3(0.012, 0.013, 0.016) * (1.0 - bare);
	ALPHA = mix(0.72, 0.88, bare) * (1.0 - smoothstep(0.0, 0.8, length(q)));
}
