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
varying flat vec4 sun_way;  // toward the sun in that measure; and how many of its leaves have fallen
varying flat vec4 size_of;  // the crown's own half size, metres; and how large its boughs are

void vertex() {
	canopy_uv = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xz / 34.0;
	shade = mix(vec3(0.095,0.077,0.064), vec3(0.29,0.28,0.27), city_snow * UV.y);      // (the trunk)
	if (photo_look.x > 0.5) {
		// The tree the nearer copies show from here (tree_form.gdshaderinc): its size and its lean.
		vec2 origin = MODEL_MATRIX[3].xz;
		vec4 form;
		vec4 hue;
		tree_dice(origin, form, hue);
		float age = tree_grown(form, hue, COLOR.a);
		mat3 turned = mat3(MODEL_MATRIX)*age;
		float big = length(MODEL_MATRIX[0].xyz)*age;
		vec3 at = turned*tree_bend(VERTEX, form, hue);
		vec3 mid = turned*tree_mid(crown_mid, form);
		at.y += tree_carried(age, VERTEX.y);
		mid.y += tree_carried(age, crown_mid.y);
		vec3 reach = crown_half*tree_size(form).xyx*big;
		size_of = vec4(reach,bough_size(crown_half.x*big));
		vec2 year = tree_year(hue, city_season);
		if (UV.x > 0.5) {
			if (FINE) {
				// Room for the round crown that fragment() draws on it. With its lower ring where the kit has it, a low eye saw the crown
				// cut off flat, an eighth of it gone at 20 degrees.
				vec3 out_to = (at-mid)/reach;
				if (out_to.y < 0.0) out_to.y = -0.7;
				at = mid+normalize(out_to)*1.22*reach;
			}
			else { at = mix(at,mid,0.4*smoothstep(0.55,0.95,year.y)); }
			vec3 own_green = photo_leaf*tree_green(hue)*tree_spring(city_season);
			vec3 side = (at-mid)/reach;      // (it turns from the top and the sunny side down)
			shade = mix(own_green,tree_gold(hue, photo_gold),turned_by(year.x+0.05*(side.y+dot(side.xz,day_sun.xz))))*tree_tint(COLOR.rgb);
		}
		in_crown = vec4(at,pixel_share*2.0*distance(MODEL_MATRIX[3].xyz+at,MAIN_CAM_INV_VIEW_MATRIX[3].xyz)/(PROJECTION_MATRIX[0][0]*VIEWPORT_SIZE.x));
		skin = vec4((at-mid)/reach,hue.w);
		sun_way = vec4(day_sun.xyz/reach,year.y);
		VERTEX = tree_back(at,mat3(MODEL_MATRIX));
	} else if (UV.x > 0.5) {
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
	}
}

void fragment() {
	// Keep the upward lighting on both sides of thin limbs.
	if (!FRONT_FACING) NORMAL = -NORMAL;
	vec3 sky = vec3(1.0);
	bool hole = false;
	if (photo_look.x > 0.5 && UV.x > 0.5) {
		vec3 sun = day_sun.xyz;
		float bare = sun_way.w;
		// The leaves end in tufts and not in a line, and a bare crown is a haze of twigs, thinner toward its rim: specks of it are
		// left out, each a pixel or two wide (by powers of two, so that it does not swim). In leaf its rim alone is ragged.
		float speck = exp2(ceil(log2(max(in_crown.w,0.05))));
		float gone = fract(dot(spot(floor(in_crown.xyz/speck)+floor(skin.w*40.0)),vec3(1.0,3.7,7.1)));
		vec3 to_eye = normalize((INV_VIEW_MATRIX*vec4(VIEW,0.0)).xyz);
		vec3 n;
		vec3 from_mid = skin.xyz;
		vec3 bough = vec3(0.0);
		vec4 tuft = vec4(0.0);
		float tufts = 1.0-smoothstep(0.25,0.8,1.5*in_crown.w/TUFT);      // (no leaves stand before them as in the nearer copies: they show more, and fade sooner)
		vec2 seen;
		if (FINE) {
			// The hull's 27 triangles are only what the crown is drawn on: where the eye meets it is worked out, as on a ball.
			vec3 d = normalize(to_eye/size_of.xyz);
			from_mid -= d*dot(from_mid,d);
			float off = length(from_mid);
			from_mid += d*sqrt(max(0.77-off*off,0.0));
			vec3 at = in_crown.xyz+(from_mid-skin.xyz)*size_of.xyz;
			// Leaves: the tufts and boughs are pulled about by a third of a meter, or they stood there as smooth as a bunch of grapes.
			// (the noise has 256 texels, here on 8 m, its forms 12 texels wide: gone by itself where a pixel is wider)
			vec2 leafy = (at.xz+at.y*vec2(0.61,-0.83))/8.0+skin.w;
			float fine_lod = log2(max(in_crown.w*32.0,1.0));
			leafy = vec2(textureLod(canopy_noise,leafy,fine_lod).r,textureLod(canopy_noise,leafy+vec2(0.37,0.71),fine_lod).r)-0.5;
			at += vec3(leafy,leafy.y-leafy.x)*2.2;
			// Each tuft belongs to one bough, so that no straight line runs between two.
			tuft = clump_at(at, TUFT, skin.w);
			bough = (clump_at(at-tuft.xyz*tufts/SQUAT, size_of.w, skin.w).xyz+tuft.xyz*tufts)/size_of.w;
			// Its outline goes in between the boughs, or every crown from afar was a ball.
			float between = length(bough);
			hole = gone < max(bare*(mix(0.30,0.52,smoothstep(0.30,0.75,in_crown.w))+0.42*off),0.55*smoothstep(0.60,0.95,off)) || off+0.90*between+0.28*(tuft.w-0.4)*tufts > 1.26;
			bough += to_eye*SQUAT*mound(bough,to_eye*SQUAT);
			// The nearer copies show leaves some way in as well, darker than their skin and darkest between the boughs, and no two tufts
			// alike: one in ten shines.
			float shine = fract(dot(floor((at-tuft.xyz/SQUAT)*16.0+0.5),vec3(0.137,0.291,0.713)));
			shine *= shine;
			shine = mix(1.12,0.74+1.9*shine*shine,tufts);
			between = smoothstep(0.50,0.85,between);
			seen = vec2(0.64*shine*(1.0-0.55*between),0.68*(0.6+0.4*shine)*(1.0-0.45*between))*max(1.0+leafy.x*vec2(2.0,1.2),0.1);
		} else {
			// (Low and Medium: its boughs from the one picture the other look reads here too)
			seen = vec2(mix(0.45,1.08,smoothstep(0.34,0.68,textureLod(canopy_noise, canopy_uv*1.3+skin.y*0.11, max(0.0,log2(in_crown.w*9.8))).r)));
			hole = gone < 0.6*bare;      // (twigs)
		}
		vec2 light = crown_light(bough, tuft, 0.7*tufts, from_mid, sun_way.xyz, sun, 1.0-bare, FINE, n);
		light *= mix(seen,vec2(1.0),bare);
		light.x = max(light.x,0.03);
		float behind = 0.5-0.5*dot(to_eye,sun);
		ALBEDO = mix(shade*mix(vec3(0.97,0.98,1.03),vec3(1.25,1.30,0.50),behind),mix(TWIG,TWIG_SNOW,city_snow),step(gone,bare))*light.x;
		NORMAL = normalize((VIEW_MATRIX*vec4(n,0.0)).xyz);
		BACKLIGHT = vec3(0.50,0.50,0.22)*(1.0-bare);
		ROUGHNESS = 0.8;
		SPECULAR = 0.25*sqrt(min(light.x,1.0))*(1.0-bare);
		sky = light.y/light.x*mix(SKY_THROUGH,vec3(1.0),bare);
	} else {
		float mottling = texture(canopy_noise, canopy_uv).r;
		vec3 filtered = shade * vec3(0.48,0.58,0.55) * (0.68+0.60*mottling);
		ALBEDO = mix(shade,filtered,UV.x);
		ROUGHNESS = 0.86;
		SPECULAR = 0.18;
	}
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
	IRRADIANCE.rgb *= sky;
	if (IRRADIANCE.a == 0.0 && photo_look.x > 0.5 && UV.x > 0.5) EMISSION = ALBEDO*sky_short(sky);
	if (hole) discard;      // (last: further up it makes the whole shader several times as dear)
}
