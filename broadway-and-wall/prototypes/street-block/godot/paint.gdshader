// Road paint (streets.gd: lane lines, zebras, stop lines, lane edges, bicycles): a flat
// colour that shines in the rain and is half buried in snow, in drifts along its length.
shader_type spatial;
#include "res://city_light.gdshaderinc"

uniform vec4 paint : source_color = vec4(0.9, 0.9, 0.87, 1.0);
uniform vec3 photo_tone = vec3(0.0);   // its measured tone (photo_look.gd)
global uniform vec4 photo_look;        // x: measured tones
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
global uniform float city_snow;
global uniform float city_wet;
varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 col = paint.rgb;
	float rough = 0.55;
	// worn: a little of the asphalt shows through, more where wheels run
	float wear = texture(noise, wp.xz / 1.3 + 0.21).r;
	col *= 0.9 + 0.12 * wear;
	bool photo = photo_look.x > 0.5;
	// Only zebra bars and their stop line carry a repaint age in UV2.x.
	// Reuse the filtered wear field so lost paint averages out at distance.
	float weathering = UV2.x * (0.24 + 0.49 * (1.0 - smoothstep(0.29,0.62,wear)));
	col = mix(col, vec3(0.17,0.17,0.16), weathering);
	rough += 0.20 * weathering;
	if (photo) {
		// (arrows, letters and boxes: chipped and thinned as the lines of street.gdshader are, a tenth gone when new, half when old)
		float spots = photo_look.x > 0.75 ? texture(noise, wp.xz / 7.1 + 0.43).r - 0.5 : 0.0;
		float lost = 0.14 + 0.36 * UV2.x + 0.9 * spots + 2.6 * (0.5 - wear);
		col = mix(photo_tone * 1.12, vec3(0.118, 0.116, 0.114), clamp(lost, 0.0, 0.95));
		rough = 0.62;
	}
	rough = mix(rough, 0.12, city_wet * 0.85);
	col *= 1.0 - city_wet * 0.25;
	if (city_snow > 0.001) {
		float d = texture(noise, wp.xz / 2.3 + 0.61).r * 0.7 + texture(noise, wp.xz / 0.6).r * 0.3;
		float buried = smoothstep(0.15, 0.6, city_snow) * smoothstep(0.38, 0.62, d);
		col = mix(col, vec3(0.8, 0.81, 0.84), buried);
		rough = mix(rough, 0.6, buried);
	}
	ALBEDO = col;
	ROUGHNESS = rough;
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
