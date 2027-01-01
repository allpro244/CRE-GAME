// Leaf cards for the kit's street tree (streets.gd swaps the 'leaves' material for this).
// Each card is a spray drawn here: a stem from its base (u 0) to its tip (u 1) along the middle, and a grid of
// cells, one leaf per cell, standing off the stem to both sides, thinning out toward the card's rim.
// Alpha-scissored (no sorting); the instance colour tints the planting.
shader_type spatial;
#include "res://day_light.gdshaderinc"
#include "res://city_light.gdshaderinc"
#include "res://tree_form.gdshaderinc"
render_mode cull_disabled;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform vec4 photo_look;     // x: the trees as photographs have them

uniform vec4 leaf : source_color = vec4(0.27, 0.42, 0.16, 1.0);
uniform vec3 photo_leaf = vec3(0.055, 0.088, 0.032);   // the share of the light a leaf of this kind gives back
uniform vec3 photo_gold = vec3(0.24, 0.17, 0.045);      // ... and once it has turned
uniform vec3 crown_mid = vec3(0.0, 6.0, 0.0);   // the kit's crown: its middle and half its size, metres
uniform vec3 crown_half = vec3(4.0, 3.2, 4.0);
uniform float cells = 7.0;
uniform float leaf_apart = 0.07;      // (the photographic look: metres from one leaf to the next, two thirds of a leaf's length)
uniform int leaf_kind = 0;            // ... and its shape: 0 a plane's, five pointed lobes; 1 a locust's, a feather of leaflets; 2 a pear's, an oval with a tip
uniform bool every_leaf = false;   // work out the leaves and twigs that cannot show too, as before (the benchmark's switch)

global uniform float city_snow;     // 0 none .. 1 deep
global uniform float city_season;   // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)

varying vec3 tint;
varying flat float turn_offset;
varying float canopy_light;
varying flat float spray;
varying flat float grain;
varying vec3 crown_normal;  // (in the photographic look: where it is in its bough, in sizes of one)
varying float branch_light;
varying vec4 in_crown;      // metres from the tree's foot, along the town's own axes; and what a pixel is there, metres
varying vec4 skin;          // the same from the crown's middle, in halves of its size; and the tree's own number
varying flat vec4 sun_way;  // the way to the sun, in that measure; and the tree's own time of year
varying flat vec4 gold;     // its leaves' colour once they turn; and how many have fallen

void vertex() {
	tint = COLOR.rgb;
	// Match the distant crown by planting position. Local height is
	// independent of the orbit camera and stable when a tree is scaled.
	vec2 origin = MODEL_MATRIX[3].xz;
	turn_offset = (fract(dot(origin,vec2(0.1831,0.2719)))-0.5)*0.135;
	// Change the fill and pigment of each spray without shifting its
	// vertices away from the branch tips, including during leaf fall.
	float form = fract(dot(origin,vec2(0.3721,0.1277)));
	spray = fract(dot(NORMAL,vec3(13.1,29.8,43.2))+form);
	// Let the same branch-sized patches fall in and out of shade
	// across adjacent sprays. Sample in tree space at both detail levels.
	vec3 limb = VERTEX*vec3(1.46,1.95,1.71);
	branch_light = sin(limb.x+limb.y+form*6.28)*cos(limb.y-limb.z);
	float rim_light = smoothstep(0.6,3.4,length(VERTEX.xz));
	branch_light = 0.80 + 0.16*rim_light + 0.22*branch_light;
	if (photo_look.x > 0.5) {
		// The spray goes where this tree's branches went, and then as a whole toward the middle of its bough: gaps open between.
		vec4 form;
		vec4 hue;
		tree_dice(origin, form, hue);
		float age = tree_grown(form, hue, COLOR.a);
		mat3 turned = mat3(MODEL_MATRIX)*age;
		float big = length(MODEL_MATRIX[0].xyz)*age;
		vec2 grown = tree_size(form);
		float size = big*max(UV2.y,0.3);
		float full = FINE ? (UV2.x > 1.05 ? 1.08 : 1.2)*sqrt(grown.x) : 1.0;      // (a wider crown has more leaves, not thinner ones; the light copy's few sprays are large as they are)
		vec3 from_stem = turned*(VERTEX-CUSTOM0.xyz)*full;
		vec3 at = turned*tree_bend(CUSTOM0.xyz, form, hue);
		vec3 mid = turned*tree_mid(crown_mid, form);
		at.y += tree_carried(age, CUSTOM0.y);
		mid.y += tree_carried(age, crown_mid.y);
		vec3 reach = crown_half*grown.xyx*big;
		crown_normal = vec3(0.0);
		if (FINE) {
			float size_of = bough_size(crown_half.x*big);
			vec4 near = clump_at(at, size_of, hue.w);
			vec3 off = near.xyz/SQUAT;
			vec3 heart = at-off;      // (the middle of its bough)
			crown_normal = (off+from_stem)*SQUAT/size_of;
			canopy_light = size_of;
			// One or two sprays in ten are not there: most of those between two boughs, where one sees the limbs and the sky, and those
			// that hung alone outside the crown. Low in the crown some boughs are half bare, on one tree more than on the next, or every
			// crown ended in the same flat bottom; and each bough stands out a little more or less than the kit's, which was one round
			// ball. Far off all of them are back before distant_tree.gdshader takes over, whose crowns are whole.
			float of_bough = fract(dot(floor(heart*8.0+0.5),vec3(0.137,0.291,0.713)));
			float of_spray = fract(dot(CUSTOM0.xyz,vec3(5.31,7.77,9.13)));
			float few = 0.45*smoothstep(0.45,0.70,near.w)+0.06*of_bough*of_bough;
			if (heart.y-mid.y < -0.22*reach.y && fract(of_bough*7.3+hue.z) < 0.15+0.30*hue.x) few = max(few,0.58);
			// As its leaves fall every spray comes back and goes to its own branch, or the twigs of a bare crown hang beside the limbs.
			float leafed = 1.0-tree_year(hue, city_season).y;
			few *= (1.0-smoothstep(300.0,650.0,distance(MODEL_MATRIX[3].xyz,MAIN_CAM_INV_VIEW_MATRIX[3].xyz)))*leafed;
			if (of_spray < few || length((at-mid)/reach)*leafed > 0.94) from_stem = vec3(0.0);
			off *= 0.40*leafed;
			at -= off*clamp(0.5+dot(off,at-mid)/(length(off)*length(at-mid)+0.01),0.0,1.0);      // (never outward: a bough's middle can lie outside the crown)
			at += (heart-mid)*0.26*(of_bough-0.50)*leafed;
		}
		at += from_stem;
		float pixel = pixel_share*distance(MODEL_MATRIX[3].xyz+at,MAIN_CAM_INV_VIEW_MATRIX[3].xyz)
			*(IN_SHADOW_PASS ? 0.00107 : 2.0/(PROJECTION_MATRIX[0][0]*VIEWPORT_SIZE.x));
		in_crown = vec4(at,pixel);
		tint = tree_tint(COLOR.rgb)*tree_green(hue);
		grain = size*full/leaf_apart;      // (leaves keep their size on a small tree and a large one; further off as below)
		grain = max(min(grain,3.0),grain*exp2(-floor(max(0.0,log2(pixel*grain/(size*full*0.36)))+0.8*fract(dot(NORMAL,vec3(53.1,17.8,31.2))))));
		// where it is in its crown, in halves of it from its middle
		skin = vec4((at-mid)/reach,hue.w);
		vec2 year = tree_year(hue, city_season);
		sun_way = vec4(day_sun.xyz/reach,year.x);
		gold = vec4(tree_gold(hue, photo_gold)*tree_tint(COLOR.rgb),year.y);
		// The crown shades itself by the sums in fragment(), which hold at any distance; the shadow map would draw each spray's
		// hard shadow on the next. So what casts the shadow is pressed flat onto the crown's far side, down the light: what lies
		// behind the tree gets the same shadow as before.
		vec3 sun = day_sun.xyz;
		float ahead = IN_SHADOW_PASS ? max(dot(at-mid,sun)+0.35/length(sun_way.xyz),0.0) : 0.0;
		VERTEX = tree_back(at-sun*ahead,mat3(MODEL_MATRIX));
	} else {
		// a bigger tree has more leaves, not bigger ones
		grain = cells*clamp(length(MODEL_MATRIX[0].xyz),0.8,2.1)*max(1.0,UV2.x);
		// Farther off each cell is two leaves wide, then four: a spray stays a spray of leaves until it is a few pixels, and never one
		// big ragged leaf. By the player's distance, so its shadow is the same spray; each spray changes over at a distance of its own.
		float size = length(MODEL_MATRIX[0].xyz)*max(UV2.y,0.3);
		float px = 0.00107*pixel_share*distance((MODEL_MATRIX*vec4(VERTEX,1.0)).xyz,MAIN_CAM_INV_VIEW_MATRIX[3].xyz);
		grain = max(min(grain,3.0),grain*exp2(-floor(max(0.0,log2(px*grain/(size*0.36)))+0.8*fract(dot(NORMAL,vec3(53.1,17.8,31.2))))));
		canopy_light = smoothstep(2.0,8.5,VERTEX.y);
		// Blend toward the envelope of the crown so little flat leaf cards
		// share a light and shadow gradient across adjacent sprays.
		vec3 outward = normalize(vec3(VERTEX.x,0.65+2.6*canopy_light,VERTEX.z));
		crown_normal = mat3(MODELVIEW_MATRIX)*outward;
		tint *= mix(vec3(0.90,0.92,0.94),vec3(1.07,1.04,0.94),form);
	}
}

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// a cell's own four numbers, 0 to 1
vec4 cell_dice(vec2 cell) {
	vec4 q = fract(cell.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099));
	q += dot(q, q.wzxy + 33.33);
	return fract((q.xxyz + q.yzzw) * q.zywx);
}

// How far inside the outline of a leaf a point lies, in lengths of it, below 0 outside. `t` along its rib, 0 at the stalk and 1 at
// the tip, `w` off it; `fine`: a pixel can hold a locust's leaflets.
float leaf_edge(float t, float w, float fine) {
	if (leaf_kind == 0) {
		// a plane's five lobes, at 0, 55 and 110 degrees: folded over twice, they are all one
		vec2 p = vec2(t - 0.30, w);
		float reach = 0.70;
		if (p.y > 0.521 * p.x) { p = vec2(0.574 * p.x + 0.819 * p.y, abs(0.574 * p.y - 0.819 * p.x)); reach = 0.56; }
		if (p.y > 0.521 * p.x) { p = vec2(0.574 * p.x + 0.819 * p.y, abs(0.574 * p.y - 0.819 * p.x)); reach = 0.40; }
		float u = p.x / reach;
		return 0.25 * (1.0 - u) * (1.0 + 0.9 * clamp(u, 0.0, 1.0)) * min(1.0 + 6.0 * p.x, 1.0) - p.y;
	}
	float s = clamp(t, 0.0, 1.0);
	float within = min(t, 1.0 - t);
	if (leaf_kind == 1) {
		float leaflet = abs(fract(t * 6.0 - w * 3.0) - 0.5);
		// (where no pixel can hold its leaflets any more it is wider, or a far crown would thin out)
		return min(min(mix(0.62, 0.38, fine) * sqrt(s * (1.0 - s)) - w, within), mix(1.0, max((0.36 - leaflet) * 0.16, 0.012 - w), fine));
	}
	return min(0.98 * sqrt(s) * (1.0 - s) * (1.0 - 0.25 * s) - w, within);
}

// One leaf of a tuft, for a pixel at `p` (in cells): the highest that covers it is the one seen there, and `over` is the highest that
// ends close by. `r`: the leaf's own four numbers.
void leaf_at(vec2 p, vec2 stalk, vec2 heart, vec4 r, float fine, inout float high, inout float over, inout float shade, inout vec2 on_leaf, inout float best) {
	vec2 away = stalk-heart;
	float off = length(away);
	if (off > (FINE ? 1.35 : 1.2)+0.9*r.w) return;
	vec2 way = away/max(off,0.3)+vec2(r.z-0.15,r.w-0.5);
	way /= max(length(way),0.001);
	vec2 d = p-stalk;
	float size = 1.30+0.20*fract(r.y*43.7);
	// (they hang every way: some are seen from the flat, some more from the edge)
	vec2 at = vec2(dot(d,way)/size+0.5,(d.y*way.x-d.x*way.y)/(size*(0.68+0.32*fract(r.x*17.3))));
	float in_it = leaf_edge(at.x,abs(at.y),fine);
	if (in_it <= 0.0) over = max(over,r.z*smoothstep(-0.14,0.0,in_it));
	else if (r.z > high) { high = r.z; on_leaf = at; shade = fract(r.z*91.1); best = 1.0; }
}

void fragment() {
	vec2 uv = UV;
	float rim = length(uv - 0.5) * 2.0;
	// When the leaves are below a pixel, resolve a single irregular
	// spray instead of evaluating nine individual leaf candidates.
	vec2 g = uv * vec2(1.35,1.0) * grain;
	float span = length(pixel_share*fwidth(g));
	bool photo = photo_look.x > 0.5;
	float cluster = photo ? smoothstep(0.34,1.0,span) : smoothstep(0.52,1.42,span);
	float fall = photo ? gold.w : smoothstep(0.62,0.95,city_season);
	vec2 id = floor(g);
	vec2 own = floor(vec2(spray*61.0,spray*17.0));   // (no two sprays alike)
	float best = 0.0;
	float shade = 0.0;
	float rib = 0.0;
	float fringe = h1(id*1.3+own);
	// side shoots: the outline goes in and out along the stem, each side in its own turn
	float shoots = 0.13*sin(uv.x*(15.0+5.0*spray)+step(0.5,uv.y)*2.6+spray*9.0);
	float keep = step(rim+shoots,0.93-0.26*fringe);
	vec2 on_leaf = vec2(0.5, 0.0);      // where on its leaf, as leaf_edge has it, the side of the rib as its sign
	float high = 0.0;      // how high that leaf lies in its spray, 0 to 1, and the highest that ends close by it
	float over = 0.0;
	if (photo) {
		// Leaves stand in tufts round the ends of shoots, three cells wide, and point away from the middle of theirs; toward the card's
		// rim whole tufts are missing, so that no spray is a disk of even dots. A leaf lies within a quarter of its cell's middle and
		// reaches three quarters from its own: only the four cells round a pixel can have one there. From High up a cell has two.
		// What is cheap to know comes first, for most pixels of a card have no leaf: nothing past the rim or on a bare tree, and no
		// tuft worked out for a cell whose leaves are past it or have fallen.
		if (cluster < 1.0 && rim < 1.0 && fall*1.05 < 1.0) {
			vec2 corner = floor(g-0.5);
			vec2 a_cell = 2.0/(vec2(1.35,1.0)*grain);
			float last = min(0.93,1.0-1.0/grain);
			float fine = 1.0-smoothstep(0.08,0.20,span);
			for (int k = 0; k < 4; k++) {
				vec2 c = corner+vec2(float(k & 1),float(k >> 1));
				vec4 r = cell_dice(c+own);
				vec2 stalk = c+0.5+(r.xy-0.5)*0.5;
				bool there = length(stalk*a_cell-1.0) < last && fract(r.w*57.3) >= fall*1.05;
				vec4 r2 = vec4(0.0);
				vec2 second = vec2(0.0);
				bool two = false;
				if (FINE) {
					r2 = fract(r.yzwx*vec4(31.7,71.3,11.9,23.3));
					second = c+0.5+(r2.xy-0.5)*0.5;
					two = length(second*a_cell-1.0) < last && fract(r2.w*57.3) >= fall*1.05;
				}
				if (!there && !two) continue;
				vec4 tuft = cell_dice(floor(c/3.0)+own+7.0);
				vec2 heart = 3.0*(floor(c/3.0)+0.25+0.5*tuft.xy);
				if (length(heart*a_cell-1.0) > (FINE ? 1.03 : 0.95)-0.5*tuft.z) continue;      // (two leaves share a tuft there)
				if (there) leaf_at(g,stalk,heart,r,fine,high,over,shade,on_leaf,best);
				if (two) leaf_at(g,second,heart,r2,fine,high,over,shade,on_leaf,best);
			}
		}
	}
	// Outside the rim no leaf is kept, so none is looked for (but its shade still colours a clump, or a twig as leaves fall).
	else if (cluster < 1.0 && (keep > 0.0 || cluster > 0.0 || fall > 0.0 || every_leaf)) {
		for (int dx = -1; dx <= 1; dx++) {
			for (int dy = -1; dy <= 1; dy++) {
				vec2 c = id + vec2(float(dx), float(dy));
				// a leaf lies within 0.4 of its cell's middle and reaches 0.69 from its own: further than both, it cannot be here
				vec2 away = abs(g - c - 0.5);
				if (max(away.x, away.y) > 1.095 && !every_leaf) { continue; }
				float r = h1(c+own);
				if (r < 0.1) { continue; }   // (a gap here and there)
				vec2 o = c + 0.5 + (vec2(h1(c + 3.7), h1(c + 9.1)) - 0.5) * 0.8;
				float a = (o.y > 0.5*grain ? 0.85 : -0.85) + (h1(c+own+5.3)-0.5)*1.9;
				vec2 d = g - o;
				d = mat2(vec2(cos(a), -sin(a)), vec2(sin(a), cos(a))) * d;
				// a leaf: an ellipse pointed at both ends
				float e = length(d / vec2(0.69, 0.365));
				float pt = abs(d.x) / 0.62;
				float inside = 1.0 - smoothstep(0.85, 1.0, e + pt * pt * 0.25);
				if (inside > best) { best = inside; shade = r; rib = sign(d.y); }
			}
		}
	}
	float core = 1.0 - smoothstep(0.46,0.92,rim);
	if (photo) keep = step(rim,1.0);
	float leaves = best*keep*(photo ? 1.0 : step(fall*1.05,shade));
	// The edge varies per clump. Keep the gaps between branches open,
	// and drop clusters progressively instead of scattering black dots.
	// Gradually smooth the scalloped fringes as the entire card recedes.
	// Break the round card silhouette into branching lobes. The
	// broad lobes follow the card, while fine notches disappear
	// before the card is smaller than a few pixels.
	vec2 tip = (uv-0.5)*2.0;
	vec2 twice = vec2(tip.x*tip.x-tip.y*tip.y,2.0*tip.x*tip.y);
	vec2 lobes = vec2(dot(twice,vec2(tip.x,-tip.y)),dot(twice.yx,tip));
	float shape = dot(lobes,vec2(0.34,-0.23)*sign(vec2(spray-0.48,abs(spray-0.5)-0.26)));
	float edge = (fringe-0.5)*0.42*(1.0-smoothstep(1.2,3.1,span));
	float bound = rim+0.18*(spray-0.5)+edge+shape/max(1.0,rim*rim);
	float clump = (1.0-smoothstep(0.59,1.0,bound))*(1.0-smoothstep(0.87,1.03,rim));
	// (on photographs one sees through a crown here and there, and its outline is twigs: the clumps too stand apart, the more the farther out)
	if (FINE) clump *= step(mix(0.16,0.62,rim*rim)*(1.0-smoothstep(1.6,3.2,span)),fract(fringe*7.31+spray));
	float leafa = mix(leaves,clump*step(fall*1.05,spray),cluster);
	if (photo) {      // (a spray seen from its edge is a line, and no leaf is: the flatter one looks along it, the fewer of its leaves are there)
		float whose = mix(shade,fringe,step(0.5,cluster));
		leafa *= step(0.06+0.62*whose*whose,abs(dot(normalize(NORMAL),IN_SHADOW_PASS ? vec3(0.0,0.0,1.0) : VIEW)));
	}
	// and the card shows its twig: the stem, and side shoots off it, forward and alternate, thinner toward the rim
	float v = abs(uv.y-0.5);
	float thin = pixel_share*fwidth(uv.y);
	float stem = step(v,max((0.007+0.008*(1.0-uv.x))*(photo ? 0.4+0.6*fall : 1.0),0.45*thin));   // (never under a pixel wide, or it breaks into specks)
	stem *= step(uv.x,photo ? 0.50+0.40*fall : 0.9)*step(thin,photo ? mix(0.015,0.30,fall) : 0.05);
	float twig = stem;
	if (fall > 0.0 || every_leaf) {   // (in leaf the shoots are not drawn at all)
		float along = (uv.x-v*0.85)*7.0+step(0.5,uv.y)*0.5;
		float px = pixel_share*fwidth(along);
		float shoot = abs(fract(along+0.2*(h1(vec2(floor(along),1.7)+own)-0.5))-0.5);
		if (photo) {
			// (from the air a bare crown is a haze of twigs: each as wide as a pixel can still hold, and the fewer of them)
			float wide = max(0.032*(1.15-rim),min(0.30*px,0.25));
			float there = h1(vec2(floor(along),step(0.5,uv.y))+own);
			twig = max(twig,step(shoot,wide)*step(rim+shoots,0.92)*step(0.25+0.55*smoothstep(0.05,0.40,px),there))*step(0.30,fract(spray*7.7));
		} else {
			twig = max(twig,(1.0-smoothstep(0.02,0.085*(1.15-rim),shoot))*step(rim,0.9)*(1.0-smoothstep(0.12,0.3,px)));
		}
	}
	float wood = stem*(1.0-best*keep)*(1.0-cluster);

	float shown = max(max(leafa, twig * fall), wood);
	ALPHA = shown;
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	if (photo) {
		if (shown > 0.5) {      // (nothing to light where nothing is)
			vec3 sun = day_sun.xyz;
			float pixel = in_crown.w;
			// Each leaf (or the clump of them a pixel holds) is lit as one, by where it hangs: a little off the flat of its spray.
			float one = mix(shade,fringe,step(0.5,cluster));
			vec3 loose = fract(one*vec3(17.3,43.7,91.1))-0.5;
			vec3 n;
			vec3 to_eye = normalize((INV_VIEW_MATRIX*vec4(VIEW,0.0)).xyz);
			vec3 bough = crown_normal;
			vec4 tuft = vec4(0.0);
			float tufts = FINE ? 0.6*(1.0-smoothstep(0.05,0.30,pixel/TUFT)) : 0.0;
			if (FINE) {
				float ahead = mound(bough,to_eye*SQUAT)*smoothstep(0.01,0.05,pixel);
				bough += to_eye*SQUAT*ahead;
				if (tufts > 0.0) tuft = clump_at(in_crown.xyz+loose*0.55+to_eye*ahead*canopy_light, TUFT, skin.w);
			}
			vec2 light = crown_light(bough, tuft, tufts, skin.xyz, sun_way.xyz, sun, 1.0-fall, FINE, n);
			if (!FINE) light *= mix(1.0,clamp(1.0+2.8*(branch_light-0.90),0.3,1.7),1.0-fall);      // (boughs by the other look's two waves, worked out above for it anyway)
			// Each leaf lies over some and under others: those below are darker, most of all where one ends right above them.
			float leafy = 1.0-smoothstep(0.012,0.075,pixel);
			float is_twig = step(leafa,0.5)*max(step(0.01,fall),step(0.5,wood));
			float under = leafy*(1.0-cluster)*(1.0-is_twig);
			light *= mix(1.0,mix(0.62,1.65,high)*(1.0-0.60*clamp(2.2*(over-high),0.0,1.0)),under);
			float sunny = light.x;
			// Close up a leaf has the sun or has it not: as many have it as the sums say, and the rest get a little through the others.
			// So it is with the clumps that stand for them farther off, the less the more leaves a pixel holds.
			float luck = fract(one*57.31+0.13);
			float apart = (FINE ? max(0.8*leafy,0.45*(1.0-smoothstep(0.10,0.80,pixel))) : 0.8*leafy)*(1.0-is_twig);
			sunny = mix(sunny,0.10*sunny+1.15*smoothstep(luck-0.22,luck+0.22,sunny*0.80),apart);
			// Its two halves are folded at the rib, each with its own share of the light, and the rib shines.
			float near_by = (1.0-smoothstep(0.12,0.50,span))*(1.0-is_twig);
			n = normalize(n+(loose*1.1+near_by*sign(on_leaf.y)*(2.2*fract(one*vec3(31.7,71.3,11.9))-1.1))*(1.0-cluster)*(1.0-is_twig));
			// (rib and veins are gone before a pixel is wider than they are, or they would crawl as one walks)
			float vein = near_by*(0.40*(on_leaf.x-0.5)+0.35*(1.0-smoothstep(0.012,0.045,abs(on_leaf.y)))*(1.0-smoothstep(0.06,0.16,span))
				+0.09*sin(38.0*(on_leaf.x-0.9*abs(on_leaf.y)))*(1.0-smoothstep(0.12,0.24,span)));
			// With the sun behind it a leaf shows the light that came through it, yellower than what it gives back.
			float behind = 0.5-0.5*dot(to_eye,sun);
			// Close up it is the green of a leaf, with 1.3 to 1.9 times as much green as red (two photographs taken under street trees);
			// a crown from the air, with its twigs and dust, has 1.2 times as much. And close up it is paler, by the sky it mirrors here
			// and there: a saturation of 0.3 to 0.5 on street photographs, where crowns from the air have 0.45 to 0.6.
			vec3 own_green = photo_leaf*tint*tree_spring(city_season)*mix(vec3(1.0),vec3(0.88,1.01,1.05),leafy);
			// (it turns leaf by leaf, from the top and the sunny side down; from afar one clump in ten shines)
			float when = sun_way.w+0.07*(one-0.5)+0.05*(skin.y+dot(skin.xz,sun.xz));
			vec3 its = mix(own_green,gold.rgb,turned_by(when))*mix(0.80+0.40*one,0.79+1.05*one*one*one*one,cluster)*mix(vec3(0.97,0.98,1.03),vec3(1.25,1.27,0.58),behind)*(1.0+vein);
			// (ALBEDO carries the sun's share, so the sky's light is divided by it)
			sunny = max(sunny,0.03);
			ALBEDO = mix(its,mix(TWIG,TWIG_SNOW,city_snow)*(0.7+0.6*spray),is_twig)*sunny;
			NORMAL = normalize((VIEW_MATRIX*vec4(n,0.0)).xyz);
			BACKLIGHT = vec3(0.50,0.50,0.22)*(1.0-is_twig);
			ROUGHNESS = mix(0.8,0.46,leafy);
			SPECULAR = mix(0.25,0.48,leafy)*sqrt(min(sunny,1.0))*(1.0-is_twig);      // (a waxy leaf's sheen, where the sun gets to it)
			vec3 sky = light.y/sunny*mix(mix(vec3(1.15,1.25,0.92),SKY_THROUGH,min(light.y,1.0)),vec3(1.0),is_twig);      // (the deeper in, the more leaves it came through)
			// (What it mirrors is half other leaves, and no more sky than its street sees: with the open sky in them some leaves were gray blue.)
			mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
			IRRADIANCE = lit[0];
			vec3 mirrored = lit[1].rgb;
			IRRADIANCE.rgb *= sky;
			if (IRRADIANCE.a == 0.0) {
				EMISSION = ALBEDO*sky_short(sky);
				mirrored = 0.14*day_dome.rgb+0.18*day_beam.rgb*max(day_sun.y,0.2);      // (half of Godot's even light from the sky, as there)
				SPECULAR *= 0.6;      // (on Medium and High the city's reflection probe, open sky for the most part, takes the place of six sevenths of it)
			}
			RADIANCE = vec4(mirrored*mix(0.35,1.0,min(light.y,1.0))*vec3(1.15,1.00,0.70),1.0);
		}
	} else {
		float sunlit = mix(shade, 0.26+0.37*spray+0.20*fringe, cluster);
		vec3 col = leaf.rgb * tint * (0.78 + 0.42 * sunlit) * (1.0 - 0.18 * core) * (1.0 + 0.09*rib*(1.0-cluster));
		// spring fresh yellow-green; autumn turns leaf by leaf to yellow, orange and russet
		col = mix(col * vec3(1.05, 1.15, 0.7), col, smoothstep(0.0, 0.22, city_season));
		float turn = smoothstep(0.38, 0.63, city_season + turn_offset + (sunlit - 0.5) * 0.10);
		vec3 autumn = mix(vec3(0.51, 0.35, 0.092), vec3(0.40, 0.16, 0.065), mix(h1(id * 2.1 + shade), 0.46, cluster));
		col = mix(col, autumn * tint * (0.73 + 0.25 * sunlit) * (1.0 - 0.2 * core), turn);
		// the lower, inner side of the crown is in its own shade
		// Orient the lighting to the foliage volume on both sides. Some
		// card normal remains to model small, directional highlights.
		NORMAL = normalize(mix(NORMAL,normalize(crown_normal),mix(0.56,0.77,cluster)));
		float up = (INV_VIEW_MATRIX*vec4(NORMAL,0.0)).y;
		col = mix(col,vec3(dot(col,vec3(0.25,0.62,0.13))),0.26);
		col *= branch_light;
		col *= (0.77+0.23*canopy_light)*(0.85+0.15*up);
		col = mix(col, vec3(0.12, 0.1, 0.085), step(leafa, 0.5) * max(fall, step(0.5, wood)));   // bare wood, grey-brown
		ALBEDO = col;
		ROUGHNESS = 0.75;
		SPECULAR = 0.16;
		BACKLIGHT = mix(vec3(0.091,0.114,0.066), vec3(0.128,0.092,0.051),turn)*(1.0-fall);
		IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
	}
}
