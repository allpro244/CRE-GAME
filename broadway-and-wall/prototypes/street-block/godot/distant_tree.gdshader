// One opaque surface for the distant wood and foliage. Only the crown
// contracts in autumn. Forks stay open against the winter sky and snow.
shader_type spatial;
#include "res://day_light.gdshaderinc"
#include "res://city_light.gdshaderinc"
#include "res://tree_form.gdshaderinc"
render_mode cull_disabled;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform vec4 photo_look;     // x: the trees as photographs have them
global uniform float city_season;
global uniform float city_snow;
uniform vec4 leaf : source_color;
uniform vec3 photo_leaf = vec3(0.055, 0.088, 0.032);   // as in foliage.gdshader
uniform vec3 photo_gold = vec3(0.24, 0.17, 0.045);
uniform vec3 crown;
uniform vec3 crown_mid = vec3(0.0, 6.0, 0.0);
uniform vec3 crown_half = vec3(4.0, 3.2, 4.0);
uniform sampler2D canopy_noise : repeat_enable, filter_linear_mipmap;
varying vec3 shade;
varying vec2 canopy_uv;
varying vec4 in_crown;      // as in foliage.gdshader: metres from the tree's foot, and what a pixel is there
varying vec4 skin;          // the same from the crown's middle, in halves of its size; and the tree's own number
varying flat vec3 sun_way;

void vertex() {
	canopy_uv = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xz / 34.0;
	if (UV.x > 0.5) {
		// Same planting-dependent pigment as the card meshes.
		float form = fract(dot(MODEL_MATRIX[3].xz,vec2(0.3721,0.1277)));
		float offset = (fract(dot(MODEL_MATRIX[3].xz,vec2(0.1831,0.2719)))-0.5)*0.135;
		float turn = smoothstep(0.38, 0.63, city_season + offset);
		float fall = smoothstep(0.62, 0.95, city_season);
		VERTEX = mix(VERTEX, crown, fall);
		vec3 green = leaf.rgb * mix(vec3(1.05,1.15,0.7), vec3(1.0), smoothstep(0.0,0.22,city_season));
		shade = mix(green, vec3(0.46,0.265,0.079), turn) * COLOR.rgb * UV.y;
		shade *= mix(vec3(0.90,0.92,0.94),vec3(1.07,1.04,0.94),form);
		shade = mix(shade,vec3(dot(shade,vec3(0.25,0.62,0.13))),0.20);
	} else {
		shade = mix(vec3(0.095,0.077,0.064), vec3(0.29,0.28,0.27), city_snow * UV.y);
	}
	if (photo_look.x > 0.5) {
		// The tree the nearer copies show from here (tree_form.gdshaderinc): its size and lean, and a bulge for each bough.
		vec2 origin = MODEL_MATRIX[3].xz;
		float seed = tree_dice(origin, 0.47);
		mat3 turned = mat3(MODEL_MATRIX);
		vec2 grown = tree_size(origin);
		vec3 at = turned*tree_bend(VERTEX, origin);
		vec3 mid = turned*tree_bend(crown_mid, origin);
		vec3 reach = crown_half*grown.xyx*length(MODEL_MATRIX[0].xyz);
		if (UV.x > 0.5) {
			vec3 out_to = at-mid;
			float bulge = clump_at(at*vec3(1.0,1.35,1.0), BOUGH, seed).w;
			vec2 year = tree_year(origin, city_season);
			at = mid+out_to*(1.0+(0.62-bulge)*1.3/length(out_to))*(1.0-smoothstep(0.55,0.95,year.y));
			vec3 own_green = photo_leaf*tree_green(origin)*mix(vec3(1.35,1.30,0.95),vec3(1.0),smoothstep(0.0,0.2,city_season));
			shade = mix(own_green,tree_gold(origin, photo_gold),turned_by(year.x))*COLOR.rgb;
		}
		in_crown = vec4(at,0.0);
		skin = vec4((at-mid)/reach,seed);
		sun_way = day_sun.xyz/reach;
		VERTEX = inverse(turned)*at;
		in_crown.w = pixel_share*2.0*distance(MODEL_MATRIX[3].xyz+at,MAIN_CAM_INV_VIEW_MATRIX[3].xyz)/(PROJECTION_MATRIX[0][0]*VIEWPORT_SIZE.x);
	}
}

void fragment() {
	// Keep the upward lighting on both sides of thin limbs.
	if (!FRONT_FACING) NORMAL = -NORMAL;
	float mottling = texture(canopy_noise, canopy_uv).r;
	vec3 filtered = shade * vec3(0.48,0.58,0.55) * (0.68+0.60*mottling);
	ALBEDO = mix(shade,filtered,UV.x);
	ROUGHNESS = 0.86;
	SPECULAR = 0.18;
	if (photo_look.x > 0.5 && UV.x > 0.5) {
		vec3 sun = day_sun.xyz;
		vec3 n;
		vec2 light = crown_light(in_crown.xyz, skin.xyz, sun_way, sun, skin.w, in_crown.w, 1.0, n);
		light.x = max(light.x,0.03);
		float behind = 0.5-0.5*dot(normalize((INV_VIEW_MATRIX*vec4(VIEW,0.0)).xyz),sun);
		ALBEDO = shade*mix(vec3(0.94,0.97,1.08),vec3(1.25,1.30,0.50),behind)*light.x;
		NORMAL = normalize((VIEW_MATRIX*vec4(n,0.0)).xyz);
		BACKLIGHT = vec3(0.50,0.50,0.22);
		ROUGHNESS = 0.8;
		SPECULAR = 0.25*sqrt(min(light.x,1.0));
		IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
		IRRADIANCE.rgb *= light.y/light.x;
	} else {
		IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
	}
}
