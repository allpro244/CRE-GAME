// A boat's paint (boats.gd): the tone of each part sits in the mesh's corners, alpha 0 is glass.
shader_type spatial;
#include "res://city_light.gdshaderinc"

void fragment() {
	ALBEDO = COLOR.rgb;
	ROUGHNESS = mix(0.12, 0.55, COLOR.a);
	SPECULAR = 0.5;
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
