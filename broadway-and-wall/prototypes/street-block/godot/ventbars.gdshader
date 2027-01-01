// A sidewalk vent grate's bars (streets: ventgrate): steel flats 2 cm wide every 4.5 cm
// across the grate, the dark shaft between them; far off a mid grey, so it does not shimmer.
shader_type spatial;
#include "res://city_light.gdshaderinc"

varying vec2 lq;

void vertex() {
	lq = VERTEX.xz;
}

void fragment() {
	float u = lq.y / 0.045;
	float bar = step(0.28, abs(fract(u) - 0.5));          // 2 cm of bar, 2.5 cm of gap
	float px = fwidth(u);
	bar = mix(bar, 0.45, smoothstep(0.3, 0.7, px));
	ALBEDO = mix(vec3(0.015), vec3(0.32, 0.32, 0.31), bar);
	METALLIC = 0.7 * bar;
	ROUGHNESS = mix(0.9, 0.4, bar);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
