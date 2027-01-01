// What far street trees throw their shadows with (the photographic look; streets.gd _tree_shades): one plain hull for all six
// kinds, in the size and lean of its own tree. Only the sun sees it, where the trees' own copies throw none any more.
shader_type spatial;
render_mode unshaded, cull_disabled;
#include "res://day_light.gdshaderinc"
#include "res://tree_form.gdshaderinc"
global uniform float city_season;
uniform float from = 340.0;      // metres from the eye: nearer, the leaves themselves throw it (TREE_SHADOW, to a cell's middle)
uniform float to = 1560.0;

void vertex() {
	// (the instance's colour is its kind's crown: half its width, half its height, how high its middle is, half its depth)
	vec2 origin = MODEL_MATRIX[3].xz;
	mat3 turned = mat3(MODEL_MATRIX);
	float away = distance(MODEL_MATRIX[3].xyz, MAIN_CAM_INV_VIEW_MATRIX[3].xyz);
	vec3 mid = turned * tree_bend(vec3(0.0, COLOR.b, 0.0), origin);
	vec3 at = turned * tree_bend(vec3(0.0, COLOR.b, 0.0) + VERTEX * COLOR.rga, origin);
	at += normalize(at - mid) * (0.62 - clump_at(at * vec3(1.0, 1.35, 1.0), BOUGH, tree_dice(origin, 0.47)).w) * 2.2;
	// (on the crown's far side, as foliage.gdshader has it: no tree is to lie in its own shadow)
	at -= day_sun.xyz * max(dot(at - mid, day_sun.xyz) + 0.35 * COLOR.r * length(MODEL_MATRIX[0].xyz), 0.0);
	VERTEX = away < from || away > to || city_season > 0.85 ? vec3(0.0) : inverse(turned) * at;
}
