// Your buildings (lot_marks.gd set_owned): a gilt lid on the roof and a band round the parapet,
// as the old map gilded the roofs you own (RealCity paintDeed: gold [0.86, 0.64, 0.20]).
// COLOR.rgb is the band's state (gold; rust for a covenant sweep; red for a workout), COLOR.a 1
// on a listed deed: its band breathes, slowly, as the old map's listed parapet did.
shader_type spatial;
render_mode cull_disabled;

void fragment() {
	vec3 c = pow(COLOR.rgb, vec3(2.2));   // the colours are written in sRGB
	ALBEDO = c;
	ROUGHNESS = 0.42;
	METALLIC = 0.1;
	float breathe = COLOR.a * (0.5 + 0.5 * sin(TIME * 2.2));
	EMISSION = c * (0.2 + 0.8 * breathe);
}
