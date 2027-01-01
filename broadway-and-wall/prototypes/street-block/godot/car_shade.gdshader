// THE SHADE OF A PARKED CAR ON THE ROAD, for the photographic look from High up (streets.gd _under_car): a sheet 2 cm over the real road, under the
// car and a metre and more round it, that takes light off what lies there. The road keeps its stones, cracks, paint, snow and puddles
// under it, which the flat dark face in the car's own model covered (life_vehicle.gdshaderinc is_ground: that one goes on from UNDER_M off).
// A car keeps the sky off and not the sun, whose shadow falls there already: a sunlit road beside it hardly darkens.
shader_type spatial;
render_mode blend_mul, depth_draw_never, cull_back, ambient_light_disabled, specular_disabled, fog_disabled;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
#include "res://car_under.gdshaderinc"
global uniform vec4 photo_look;
varying flat vec2 half_size;      // the car's, across and along, where its sills and bumpers are
varying float shaded;             // what is left of the sky's light here
varying float sky;                // and how much that was

// How much of the sky an edge at height k keeps from a point of the road d metres outside it, over the half of the sky on that side; inside
// it (d < 0) the sills are low and let light in a hand's breadth or two. Cast with rays against a car of boxes: 0.5 at the sill,
// 0.26 and 0.16 at 0.3 and 0.5 m outside, 0.72, 0.85 and 0.95 at 0.1, 0.2 and 0.4 m inside; at a corner the two sides multiply.
float kept(float d) {
	float k = d < 0.0 ? 0.20 : 0.60;
	return 0.5 - 0.5 * d / sqrt(d * d + k * k);
}

void vertex() {
	half_size = UV2;
	if (photo_look.x < 0.75 || !under_near(CAMERA_POSITION_WORLD, MODEL_MATRIX[3].xyz)) VERTEX = vec3(0.0);
}

void fragment() {
	const vec3 Y = vec3(0.3, 0.59, 0.11);
	vec2 q = abs(UV) - half_size;
	float all = kept(q.x) * kept(q.y) * (1.0 - smoothstep(0.6, UNDER_OUT, max(q.x, q.y)));
	shaded = 1.0 - 0.88 * all;      // (the lit road round it sends some light in below: in photographs of streets the darkest under a car has codes 3 to 15)
	vec4 here = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
	sky = max(mix(0.6 * dot(day_dome.rgb, Y), dot(here.rgb, Y), here.a), 0.001);
	ALBEDO = vec3(1.0);
	EMISSION = vec3(shaded);
}

void light() {
	if (LIGHT_IS_DIRECTIONAL) {
		float sun = dot(LIGHT_COLOR, vec3(0.3, 0.59, 0.11)) / PI * max(dot(NORMAL, LIGHT), 0.0) * ATTENUATION;
		DIFFUSE_LIGHT += vec3((1.0 - shaded) * sun / (sky + sun));
	}
}
