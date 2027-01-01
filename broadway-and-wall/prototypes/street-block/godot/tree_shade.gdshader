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
varying flat vec4 sun_way;  // the way to the sun in that measure; and how many of its leaves have fallen
varying flat vec3 fork;     // where its limbs part, metres from its foot

void vertex() {
	// (the instance's colour: the way to the middle of its cell, metres, and its kind, six more on a street)
	int kind = int(COLOR.a + 0.5);
	vec4 crown = crowns[kind % 6];
	vec4 form;
	vec4 hue;
	tree_dice(MODEL_MATRIX[3].xz, form, hue);
	float age = tree_grown(form, hue, kind < 6 ? 1.0 : 0.5);
	mat3 turned = mat3(MODEL_MATRIX) * age;
	float big = length(MODEL_MATRIX[0].xyz) * age;
	vec3 eye = MAIN_CAM_INV_VIEW_MATRIX[3].xyz;
	vec3 mid = turned * tree_mid(vec3(0.0, crown.b, 0.0), form);
	vec3 at = turned * tree_bend(vec3(0.0, crown.b, 0.0) + 1.16 * VERTEX * crown.rga, form, hue);
	mid.y += tree_carried(age, crown.b);
	at.y += tree_carried(age, crown.b + 1.16 * VERTEX.y * crown.g);
	vec3 reach = crown.rga * tree_size(form).xyx * big;
	at_crown = at;
	skin = (at - mid) / reach;
	sun_way = vec4(normalize(day_sun.xyz / reach), tree_year(hue, city_season).y);
	fork = mid - vec3(0.0, 0.75 * reach.y, 0.0);
	// (on the crown's far side, as foliage.gdshader has it: no tree is to lie in its own shadow)
	at -= day_sun.xyz * max(dot(at - mid, day_sun.xyz) + 0.35 * reach.x, 0.0);
	float off = distance(MODEL_MATRIX[3].xyz + COLOR.rgb, eye);
	bool wanted = off >= from && off < to;
	VERTEX = wanted ? tree_back(at, mat3(MODEL_MATRIX)) : vec3(0.0);
}

void fragment() {
	// What the sun sees of it, flat: the same for the hull's near and far side. Lengths in metres, `texel` one of the shadow map's.
	vec2 at = (VIEW_MATRIX * vec4(at_crown, 0.0)).xy;
	float texel = max(length(dFdx(at)), 0.01);
	float out_from = length(skin - sun_way.xyz * dot(skin, sun_way.xyz));
	// The fewer leaves lie in the sun's way, the more of it comes through, in flecks: hardly any in the middle, half at the rim.
	// (cells fixed to the tree, in powers of two, so that nothing crawls when the camera moves)
	float fleck = max(0.30, exp2(ceil(log2(1.5 * texel))));
	vec2 bent = at + 0.35 * sin(at.yx * vec2(2.3, 2.9) + sun_way.xz * 9.0);
	vec3 dice = spot(vec3(floor(bent / fleck), 3.0));
	float rough = spot(vec3(floor(bent / (4.0 * fleck)), 7.0)).x;
	float through = exp(-3.0 * sqrt(max(1.0 - out_from * out_from, 0.0))) + 0.5 * smoothstep(0.55, 1.05, out_from + 0.30 * (rough - 0.5));
	bool leafy = 0.75 * dice.x + 0.25 * rough > through && dice.y > sun_way.w;
	if (!leafy) {
		// Out of leaf its limbs and twigs are left, each a texel wide, and hold back a third of the sun: eleven crooked limbs from where
		// they part, and shoots off them to both sides at 35 degrees, a metre or so long and as many as the map can draw.
		if (sun_way.w < 0.05) discard;
		vec2 limbs = at - (VIEW_MATRIX * vec4(fork, 0.0)).xy + 0.30 * sin(at.yx * vec2(1.7, 1.9) + sun_way.x * vec2(20.0, 11.0));
		float far = max(length(limbs), 0.05);
		float round_it = atan(limbs.y, limbs.x) / TAU;
		bool there = false;
		float thin = min(0.6 / texel, 1.0);      // (where a texel is wider than a limb, fewer of them, or eleven ran into one dark disc)
		for (float side = -1.0; side < 1.5; side += 1.0) {
			bool shoot = side != 0.0;
			float many = shoot ? exp2(clamp(round(log2(1.5 * far / texel)), 2.0, 6.0)) : 11.0;
			float way = (round_it + 0.12 * side * log(far)) * many;
			vec3 limb = spot(vec3(floor(way), many + side + (shoot ? 3.0 * floor(3.2 * log(far + 0.3) + 0.3 * side) : 0.0), 11.0));
			float off = abs(fract(way) - 0.5 + 0.5 * (limb.x - 0.5)) * TAU * far / many;
			there = there || off < 0.5 * texel && limb.z > 1.0 - (shoot ? 0.48 : 1.0) * thin && out_from < 0.58 + 0.46 * limb.y;
		}
		if (!there) discard;
	}
}
