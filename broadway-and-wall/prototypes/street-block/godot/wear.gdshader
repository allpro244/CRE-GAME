// Carriageway wear (streets.gd _wear): a strip laid along a lane, darkened most down its
// middle and feathered to nothing at its edges (UV.y runs 0..1 across), broken up by noise
// so it reads as polish and oil, not paint.
shader_type spatial;
#include "res://city_light.gdshaderinc"
global uniform float air_lost;         // what the air takes of a light a metre (atmosphere.gd), where a pass draws the haze before these
global uniform vec4 day_side;          // its last number: how far off that haze begins
render_mode blend_mix, depth_draw_never, shadows_disabled;

uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
uniform vec4 tone : source_color = vec4(0.05, 0.05, 0.05, 1.0);
uniform float amount = 0.25;
uniform float rough = 0.5;
uniform float wheel = 1.0;      // 1: a wheel path (in snow: grey-brown slush tracks), 0: the oil stripe
global uniform float city_snow;
global uniform float city_wet;

varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float across = 1.0 - abs(UV.y * 2.0 - 1.0);
	float n = texture(noise, wp.xz / 9.0).r;
	float n2 = texture(noise, wp.xz / 1.7 + 0.3).r;
	float a = amount * smoothstep(0.0, 0.7, across) * (0.55 + 0.6 * n) * (0.8 + 0.4 * n2);
	vec3 c = tone.rgb;
	float r = rough;
	// snow: the tyres cut dark wet tracks through the packed snow, grey slush at their edges;
	// the oil stripe between them is under the snow
	float sn = smoothstep(0.1, 0.5, city_snow);
	float sl = sn * wheel;
	// [city-light, weather board] the road is ploughed dark (ground.gdshader): the wheel
	// paths are only a darker, wetter sheen in it, not pale ruts
	c = mix(c, vec3(0.06, 0.06, 0.06), sl);
	a = mix(a, smoothstep(0.2, 0.8, across) * (0.8 + 0.2 * n) * 0.45, sl);
	r = mix(r, 0.12, sl);
	a *= 1.0 - sn * (1.0 - wheel);
	// rain: the wheel paths shine
	r = mix(r, 0.08, city_wet * 0.8);
	ALBEDO = c;
	ROUGHNESS = r;
	ALPHA = a * exp(-air_lost * max(length(VERTEX) - day_side.w, 0.0));
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
