// What far street trees throw their shadows with (the photographic look; streets.gd _trees_wear): one plain hull for all six
// kinds, in the size and lean of its own tree. Only the sun sees it, where the trees' own copies throw none any more.
shader_type spatial;
render_mode unshaded, cull_disabled;
#include "res://day_light.gdshaderinc"
#include "res://tree_form.gdshaderinc"
global uniform float city_season;
uniform vec4 crowns[6];          // the kinds' crowns: half their width, half their height, how high their middle is, half their depth
uniform float from = 450.0;      // metres from the eye to the middle of a tree's cell: nearer, its own leaves and limbs throw it
uniform float to = 1500.0;       // (streets.gd _batch: past it a cell's trees are no longer drawn)

varying vec3 at_crown;      // metres from the tree's foot
varying vec3 skin;          // the same from the crown's middle, in halves of its size
varying flat vec4 sun_way;  // the way to the sun in that measure; and how large the crown's boughs are

void vertex() {
	// (the instance's colour: the way to the middle of its cell, metres, and its kind)
	vec4 crown = crowns[int(COLOR.a + 0.5)];
	vec4 form;
	vec4 hue;
	tree_dice(MODEL_MATRIX[3].xz, form, hue);
	mat3 turned = mat3(MODEL_MATRIX);
	float big = length(MODEL_MATRIX[0].xyz);
	vec3 eye = MAIN_CAM_INV_VIEW_MATRIX[3].xyz;
	vec3 mid = turned * tree_mid(vec3(0.0, crown.b, 0.0), form);
	vec3 at = turned * tree_bend(vec3(0.0, crown.b, 0.0) + 1.16 * VERTEX * crown.rga, form, hue);
	vec3 reach = crown.rga * tree_size(form).xyx * big;
	at_crown = at;
	skin = (at - mid) / reach;
	sun_way = vec4(normalize(day_sun.xyz / reach), bough_size(crown.r * big));
	// (on the crown's far side, as foliage.gdshader has it: no tree is to lie in its own shadow)
	at -= day_sun.xyz * max(dot(at - mid, day_sun.xyz) + 0.35 * reach.x, 0.0);
	float off = distance(MODEL_MATRIX[3].xyz + COLOR.rgb, eye);
	bool wanted = off >= from && off < to;
	VERTEX = wanted ? at * turned / (big * big) : vec3(0.0);
}

void fragment() {
	float out_from = length(skin - sun_way.xyz * dot(skin, sun_way.xyz));
	if (city_season > 0.85) {
		// Out of leaf it holds back a fifth of the sun, most of it in the middle where the limbs are: so many squares of every
		// nine, each as large as a texel of the shadow map, whose own soft edge runs them into a haze. (They lie fixed to the tree,
		// so that the haze does not crawl when the camera moves.)
		vec2 at = (VIEW_MATRIX * vec4(at_crown, 0.0)).xy;
		float texel = exp2(round(log2(max(length(dFdx(at)), 0.01))));
		float turn = fract(52.983 * fract(dot(floor(at / texel), vec2(0.06711, 0.00584))));
		if (turn > 0.58 - 0.52 * out_from + 0.3 * (spot(floor(at_crown / 0.6)).x - 0.5)) discard;
	} else {
		// Its rim is ragged: how far out it reaches goes by the bough, and by the spray.
		if (out_from > 1.19 - 0.62 * clump_at(at_crown, sun_way.w, 0.3).w - 0.22 * spot(floor(at_crown / 0.8)).x) discard;
	}
}
