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
#include "res://city_light.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
#include "res://snow.gdshaderinc"
global uniform vec4 photo_look;
#include "res://wall_look.gdshaderinc"
render_mode cull_back;

// Thin cornices have nearly degenerate UV gradients at map distance.
// Trilinear mip filtering keeps the grain without black anisotropic samples on Vulkan.
uniform sampler2D tex_diff : source_color, filter_linear_mipmap, repeat_enable;

varying vec3 w_n;
varying flat float v_long;      // how many metres it runs on

void vertex() {
	w_n = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	if (photo_look.x > 0.5 && COLOR.a * 255.0 < 5.5) COLOR.rgb = wall_paint(COLOR.rgb, vec3(0.8, 0.0, 0.0), true);
	// A course drawn from the shared unit box (world.gd _boxes): UV2.x names its face (1), its soffit (2)
	// or neither, and the instance's own size turns the unit coordinates into the metres above.
	v_long = UV2.x > 0.5 ? length(MODEL_MATRIX[0].xyz) : 100.0;
	if (UV2.x > 1.5) UV *= vec2(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[2].xyz));
	else if (UV2.x > 0.5) UV = vec2(UV.x * length(MODEL_MATRIX[0].xyz), MODEL_MATRIX[3].y + UV.y * MODEL_MATRIX[1].y);
}

// Fraction of a pixel covered by the first part of a repeating profile.
// Integrate both edges, then converge to the actual duty cycle.
float profile_fill(float phase, float share, float width) {
	float d = abs(fract(phase-0.5*share+0.5)-0.5);
	float a = clamp((0.5*share-d)/width+0.5,0.0,1.0);
	float b = clamp((-0.5*share-d)/width+0.5,0.0,1.0);
	return mix(a-b,share,smoothstep(0.20,0.40,width));
}

void fragment() {
	vec2 u = UV;
	int prof = int(round(COLOR.a * 255.0));
	vec3 col = COLOR.rgb;
	float tx = photo_look.x > 0.5 ? 0.0 : texture(tex_diff, u / 2.5).r;
	float fw = max(length(vec2(pixel_share*dFdx(u.x), pixel_share*dFdy(u.x))), 0.0005);
	float fy = max(length(vec2(pixel_share*dFdx(u.y), pixel_share*dFdy(u.y))), 0.0005);
	float k = 1.0 - smoothstep(0.02, 0.08, fw);   // carving fades when it is a pixel wide
	bool soffit = w_n.y < -0.5;
	bool face = abs(w_n.y) < 0.5;
	float h = fract(u.y);
	float shade = 1.0;
	if (face) {
		float y = u.y;
		if (prof == 1) {
			shade = mix(0.55,1.0,profile_fill(u.x/0.17,0.6,fw/0.17));
		} else if (prof == 3) {
			float bracket = profile_fill(u.x/1.2,0.22,fw/1.2);
			float inner = profile_fill(u.x/1.2-0.03,0.16,fw/1.2);
			float mould = profile_fill(y/0.4+0.08,0.16,fy/0.4);
			shade = mix(0.82-0.12*mould,0.60,bracket)+0.52*inner;
		} else if (prof == 4) {
			float l = y/0.12;
			shade = 1.0-0.30*profile_fill(l,0.18,fy/0.12)+0.12*profile_fill(-l,0.15,fy/0.12);
		} else if (prof == 5) {
			shade = mix(0.6,1.0,profile_fill(u.x/0.46,0.5,fw/0.46));
		}
	} else if (soffit) {
		if (prof == 2 || prof == 1) {
			float spacing = prof == 2 ? 0.6 : 0.17;
			shade = mix(0.45,1.0,profile_fill(u.x/spacing,prof==2 ? 0.28 : 0.6,fw/spacing));
		} else {
			shade = 0.7;
		}
	}
	// Horizontal mouldings are filtered along the vertical axis.
	if (face && prof==4) k = 1.0-smoothstep(0.02,0.08,fy);
	shade = mix(mix(1.0, 0.9, float(prof > 0)), shade, k);
	ALBEDO = col * shade * (0.85 + 0.3 * tx);
	ROUGHNESS = 0.75;
	if (photo_look.x > 0.5 && prof < 6) {
		// The photographic look: the stone of the walls below, mouldings that turn to the light and from it, and from afar the
		// carving as dark as its blocks and gaps are on average (above it faded to a lighter tone).
		float mean = soffit ? (prof == 1 ? 0.78 : (prof == 2 ? 0.60 : 0.70)) :
			(!face ? 1.0 : (prof == 1 ? 0.82 : (prof == 3 ? 0.84 : (prof == 4 ? 0.96 : (prof == 5 ? 0.80 : 1.0)))));
		vec3 stone = col * (shade + (1.0 - k) * (mean - mix(1.0, 0.9, float(prof > 0))));
		float rough = 0.82;
		vec2 lean = photo_look.x > 0.75 ? wall_face(u, vec2(fw, fy), vec3(0.8, 0.0, 0.0), 0.5, stone, rough) : vec2(0.0);      // (the low settings: as before, no noise)
		if (face && v_long > 2.0 && photo_look.x > 0.75) {
			vec2 stones = wall_stones(u.x, fw);
			stone *= stones.x;
			lean.x += stones.y;
		}
		if (face && prof == 4) lean.y += 0.45 * k * sin(u.y / 0.12 * TAU);
		vec2 along = normalize(vec2(-w_n.z, w_n.x) + vec2(1e-5, 0.0));
		if (face) NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(along.x * lean.x, lean.y, along.y * lean.x, 0.0)).xyz);
		ALBEDO = stone;
		ROUGHNESS = rough;
	}
	if (prof == 6 || prof == 7) {
		// Match the Blender RoofVent and RoofFins sections without
		// instancing twelve beveled blades per 2 m bay across a city.
		bool fins = prof == 7;
		float pitch = fins ? 0.154 : 0.244;
		float run = fins ? u.x : u.y;
		float width = fins ? fw : fy;
		float blade = profile_fill(run/pitch-0.19,0.405,max(0.115,width/pitch));
		float seam = abs(fract(u.x*0.5+0.5)-0.5)*2.0;
		float rail = clamp((0.06-seam)/fw+0.5,0.0,1.0)-clamp((-0.06-seam)/fw+0.5,0.0,1.0);
		rail = mix(rail,0.06,smoothstep(0.6,1.3,fw));
		float value = face ? mix(0.22+0.65*blade,1.20,rail) : 0.83;
		ALBEDO = col*value;
		METALLIC = 0.48;
		ROUGHNESS = 0.41;
	}
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);   // light's snow.gdshaderinc
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
