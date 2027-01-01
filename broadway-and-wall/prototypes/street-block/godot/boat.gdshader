// A boat's paint (boats.gd): the tone of each part sits in the mesh's corners, its alpha says what it is: 0 glass, a half cloth
// (the sun shines through a sail), 1 paint.
shader_type spatial;
#include "res://city_light.gdshaderinc"

void fragment() {
	float cloth = 1.0 - min(abs(COLOR.a - 0.5) * 4.0, 1.0);
	ALBEDO = COLOR.rgb * (1.0 - 0.35 * cloth);
	BACKLIGHT = COLOR.rgb * 0.35 * cloth;
	ROUGHNESS = mix(0.12, 0.55, min(COLOR.a * 2.0, 1.0));
	SPECULAR = 0.5;
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
