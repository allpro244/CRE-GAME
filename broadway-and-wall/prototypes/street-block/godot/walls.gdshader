// Building walls, drawn at run time from the game's footprints (world.gd).
// UV  = (metres along this wall segment, metres above the street)
// UV2 = (length of this wall segment, height of the volume's roof)
// COLOR.rgb = per-building tint, COLOR.a = 1 for a shop / lobby ground floor
// The windows are drawn here rather than modelled: one wall is two triangles.
shader_type spatial;
render_mode cull_back;

uniform sampler2D tex_diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_arm : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float tex_m = 3.0;        // metres per texture tile
uniform float bay = 3.3;          // window spacing along the wall
uniform float win_w = 0.5;        // window width, share of a bay
uniform float win_h = 0.55;       // window height, share of a floor
uniform float floor_h = 3.55;     // the game's storey (MapView FLOOR_M)
uniform float curtain = 0.0;      // 1 = glass curtain wall
uniform vec3 glass_col : source_color = vec3(0.10, 0.13, 0.16);
uniform float night = 0.0;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	vec2 m = UV;
	float len = UV2.x;
	float top = UV2.y;
	vec3 wall = texture(tex_diff, m / tex_m).rgb * COLOR.rgb;
	vec3 arm = texture(tex_arm, m / tex_m).rgb;
	vec3 nm = texture(tex_nor, m / tex_m).rgb;
	float n = max(1.0, floor(len / bay));
	float b = len / n;
	float cell = floor(m.x / b);
	float lu = fract(m.x / b);
	float fl = floor(m.y / floor_h);
	float fv = fract(m.y / floor_h);
	bool shop = COLOR.a > 0.5 && m.y < floor_h * 1.15;
	bool under_roof = m.y < top - 1.1;
	float r = hash(vec2(cell + top * 7.0, fl + len));

	ALBEDO = wall;
	AO = arm.r;
	ROUGHNESS = arm.g;
	METALLIC = 0.0;
	NORMAL_MAP = nm;

	if (curtain > 0.5) {
		// glass skin: mullions every 1.5 m, a spandrel band at every slab
		float mu = fract(m.x / 1.5);
		bool mullion = mu < 0.04 || mu > 0.96;
		bool spandrel = fv < 0.18;
		if (under_roof && !mullion && !spandrel) {
			ALBEDO = glass_col * (0.85 + 0.3 * r);
			ROUGHNESS = 0.04;
			METALLIC = 0.85;
			NORMAL_MAP = vec3(0.5, 0.5, 1.0);
			AO = 1.0;
			EMISSION = night * step(0.55, r) * vec3(1.0, 0.82, 0.55) * 1.6;
		} else {
			ALBEDO = mullion ? vec3(0.22) : glass_col * 0.6;
			ROUGHNESS = 0.3;
			METALLIC = 0.6;
			NORMAL_MAP = vec3(0.5, 0.5, 1.0);
		}
	} else if (len > 1.6 && under_roof) {
		bool in_x, in_y;
		if (shop) {
			// a shopfront or lobby: tall glazing, a sign band above it
			in_x = abs(lu - 0.5) < 0.42;
			in_y = m.y > 0.35 && m.y < floor_h * 0.78;
			if (m.y > floor_h * 0.82 && m.y < floor_h * 1.05) ALBEDO = wall * 0.45;
		} else {
			in_x = abs(lu - 0.5) < win_w * 0.5;
			in_y = abs(fv - 0.52) < win_h * 0.5 && m.y > floor_h * 0.9;
		}
		if (in_x && in_y) {
			ALBEDO = glass_col * (0.7 + 0.6 * r);
			ROUGHNESS = 0.06;
			METALLIC = 0.5;
			NORMAL_MAP = vec3(0.5, 0.5, 1.0);
			AO = 0.9;
			EMISSION = night * step(0.45, r) * vec3(1.0, 0.8, 0.5) * (shop ? 2.0 : 1.3);
		} else if (!shop && in_x && abs(fv - 0.52 + win_h * 0.5 + 0.03) < 0.035 && m.y > floor_h * 0.9) {
			ALBEDO = mix(wall, vec3(0.78, 0.76, 0.7), 0.7);   // stone sill
		}
	}
}
