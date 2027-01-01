// What far street trees throw their shadows with (the photographic look; streets.gd _trees_wear): one plain hull for all six
// kinds, in the size and lean of its own tree. Only the sun sees it, where the trees' own copies throw none any more.
shader_type spatial;
render_mode unshaded, cull_disabled;
#include "res://day_light.gdshaderinc"
#include "res://tree_form.gdshaderinc"
global uniform float city_season;
uniform float from = 340.0;      // metres from the eye: nearer, the leaves themselves throw it (TREE_SHADOW, to a cell's middle)
uniform float to = 1560.0;

varying vec3 at_crown;      // metres from the tree's foot
varying vec3 skin;          // the same from the crown's middle, in halves of its size
varying flat vec4 sun_way;  // the way to the sun in that measure; and how large the crown's boughs are

void vertex() {
	// (the instance's colour is its kind's crown: half its width, half its height, how high its middle is, half its depth)
	vec4 form;
	vec4 hue;
	tree_dice(MODEL_MATRIX[3].xz, form, hue);
	mat3 turned = mat3(MODEL_MATRIX);
	float big = length(MODEL_MATRIX[0].xyz);
	float away = distance(MODEL_MATRIX[3].xyz, MAIN_CAM_INV_VIEW_MATRIX[3].xyz);
	vec3 mid = turned * tree_bend(vec3(0.0, COLOR.b, 0.0), form, hue);
	vec3 at = turned * tree_bend(vec3(0.0, COLOR.b, 0.0) + 1.16 * VERTEX * COLOR.rga, form, hue);
	vec3 reach = COLOR.rga * tree_size(form).xyx * big;
	at_crown = at;
	skin = (at - mid) / reach;
	sun_way = vec4(normalize(day_sun.xyz / reach), bough_size(COLOR.r * big));
	// (on the crown's far side, as foliage.gdshader has it: no tree is to lie in its own shadow)
	at -= day_sun.xyz * max(dot(at - mid, day_sun.xyz) + 0.35 * reach.x, 0.0);
	VERTEX = away < from || away > to ? vec3(0.0) : at * turned / (big * big);
}

void fragment() {
	// Its rim is ragged: how far out it reaches goes by the bough, and by the spray. Out of leaf two thirds of the sun get through.
	float out_from = length(skin - sun_way.xyz * dot(skin, sun_way.xyz));
	bool bare = city_season > 0.85;
	float bough = bare ? 0.45 : clump_at(at_crown, sun_way.w, 0.3).w;
	vec3 spray = spot(floor(at_crown / (bare ? 0.45 : 0.8)));
	if (out_from > 1.28 - 0.62 * bough - 0.22 * spray.x || (bare && spray.y < 0.66)) discard;
}
