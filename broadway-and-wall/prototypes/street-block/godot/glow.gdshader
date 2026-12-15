// A lit part of the street kit (bus shelter advert, subway globe, meter screen, shed light):
// a flat colour that glows a little. One small shader for all of them (a glTF emissive
// material compiled a whole StandardMaterial variant at load).
shader_type spatial;

uniform vec4 col : source_color = vec4(0.8, 0.8, 0.8, 1.0);
uniform vec4 glow : source_color = vec4(0.3, 0.3, 0.3, 1.0);
uniform float strength = 1.0;
uniform float rough = 0.3;

void fragment() {
	ALBEDO = col.rgb;
	EMISSION = glow.rgb * strength;
	ROUGHNESS = rough;
}
