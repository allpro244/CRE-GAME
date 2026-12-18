// Cornice members (world.gd _band with a profile): the projecting courses of a cornice, given the
// carving that a box cannot have. UV = (metres along the member, metres up its face or out along
// its soffit); COLOR.rgb its paint or stone (linear), COLOR.a the profile:
//   1 dentils: a row of small blocks along the lower face
//   2 modillions: blocks under the soffit, every 0.6 m, shading the corona above
//   3 brackets: scrolled brackets standing on the frieze, panels between
//   4 mouldings: fillets and a bead, horizontal lines across the face
//   5 corbels: a brick corbel table, alternate headers stepping out
//   6 and 7 plant screens: horizontal louvers or vertical fins
// Faces and soffits are told apart by the normal; the top is plain. Detail fades with distance.
shader_type spatial;
#include "res://snow.gdshaderinc"
render_mode cull_back;

// Thin cornices have nearly degenerate UV gradients at map distance.
// Trilinear mip filtering keeps the grain without black anisotropic samples on Vulkan.
uniform sampler2D tex_diff : source_color, filter_linear_mipmap, repeat_enable;

varying vec3 w_n;

void vertex() {
	w_n = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec2 u = UV;
	int prof = int(round(COLOR.a * 255.0));
	vec3 col = COLOR.rgb;
	float tx = texture(tex_diff, u / 2.5).r;
	float fw = max(length(vec2(dFdx(u.x), dFdy(u.x))), 0.0005);
	float fy = max(length(vec2(dFdx(u.y), dFdy(u.y))), 0.0005);
	float k = 1.0 - smoothstep(0.02, 0.08, fw);   // carving fades when it is a pixel wide
	bool soffit = w_n.y < -0.5;
	bool face = abs(w_n.y) < 0.5;
	float h = fract(u.y);
	float shade = 1.0;
	if (face) {
		float y = u.y;
		if (prof == 1) {
			float b = fract(u.x / 0.17);
			shade = b > 0.6 ? 0.55 : 1.0;
		} else if (prof == 3) {
			float b = fract(u.x / 1.2);
			bool br = b < 0.22;
			shade = br ? (b < 0.03 || b > 0.19 ? 0.6 : 1.12) : 0.82;
			if (!br && abs(fract(y / 0.4) - 0.5) > 0.42) shade = 0.7;   // the panel's moulded edge
		} else if (prof == 4) {
			float l = fract(y / 0.12);
			shade = l < 0.18 ? 0.7 : (l > 0.85 ? 1.12 : 1.0);
		} else if (prof == 5) {
			float b = fract(u.x / 0.46);
			shade = b > 0.5 ? 0.6 : 1.0;
		}
	} else if (soffit) {
		if (prof == 2 || prof == 1) {
			float b = fract(u.x / (prof == 2 ? 0.6 : 0.17));
			shade = b < (prof == 2 ? 0.28 : 0.6) ? 1.0 : 0.45;
		} else {
			shade = 0.7;
		}
	}
	shade = mix(mix(1.0, 0.9, float(prof > 0)), shade, k);
	ALBEDO = col * shade * (0.85 + 0.3 * tx);
	ROUGHNESS = 0.75;
	if (prof == 6 || prof == 7) {
		// Match the Blender RoofVent and RoofFins sections without
		// instancing twelve beveled blades per 2 m bay across a city.
		bool fins = prof == 7;
		float pitch = fins ? 0.154 : 0.244;
		float run = fins ? u.x : u.y;
		float width = fins ? fw : fy;
		float blade = smoothstep(0.13,0.25,fract(run/pitch))*(1.0-smoothstep(0.54,0.65,fract(run/pitch)));
		blade = mix(blade,0.405,smoothstep(0.24,0.65,width/pitch));
		float seam = abs(fract(u.x*0.5+0.5)-0.5)*2.0;
		float rail = clamp((0.06-seam)/fw+0.5,0.0,1.0)-clamp((-0.06-seam)/fw+0.5,0.0,1.0);
		rail = mix(rail,0.06,smoothstep(0.6,1.3,fw));
		float value = face ? mix(0.22+0.65*blade,1.20,rail) : 0.83;
		ALBEDO = col*value;
		METALLIC = 0.48;
		ROUGHNESS = 0.41;
	}
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);   // light's snow.gdshaderinc
}
