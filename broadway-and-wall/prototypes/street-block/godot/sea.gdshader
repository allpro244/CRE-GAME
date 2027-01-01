// THE WATER of the photographic look (photo_look.gd, part "sea"): harbour, stream and ponds. sea_waves.gd puts it in the place of
// water.gdshader, with the same parameters, and back.
// Water is two things. It gives back some four parts in a hundred of the light that goes in, olive; and it mirrors the
// sky in every one of its slopes, which for looks flatter than some 20 degrees is most of what one sees. All of that comes from
// how steep the water is at a pixel and how widely the waves too small for it scatter (sea_waves.gd, day_light.gdshaderinc).
shader_type spatial;
render_mode cull_back, specular_occlusion_disabled;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform float city_season;   // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)

uniform sampler2D waves : hint_default_black, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D ripples : hint_default_black, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D outline : hint_default_black, filter_linear, repeat_enable;      // the town's, line by line
uniform vec3 town = vec3(0.0);    // its middle (metres east and north) and how far those lines reach; 0: there is none
uniform sampler2D far_bank : hint_default_transparent, filter_linear_mipmap, repeat_disable;      // the far bank's map: walls' colours, and how high in 100 m
uniform vec3 far_at = vec3(0.0);  // its corner, metres east and south, and how wide it is; 0: there is none
uniform bool worked_out = false;  // these pictures are there
// For ponds, streams and the water along the shore: how high the town stands in red (the rest its walls' colour times that), and where its trees are
uniform sampler2D heights : hint_default_black, filter_linear, repeat_disable;
uniform vec4 heights_at = vec4(0.0);      // that map's corner, metres east and north, and its size
uniform sampler2D crowns : hint_default_black, filter_linear_mipmap, repeat_disable;
uniform bool park_pond = false;
uniform float shallow = 0.0;      // 1: a stream or a pond
uniform float chop = 0.55;        // the wind: 0.55 a light breeze of 4.5 m/s
// the shore (atmosphere.gd _shore_field): near (~8 m), far (~30 m), soft shore, tight (~4 m)
uniform sampler2D shore_near : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_calm : hint_default_black, filter_linear, repeat_disable;      // (the share of land round a spot, some 50 m wide: a true mean. shore_far of the look before reads single points, in blocks)
uniform sampler2D shore_soft : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_tight : hint_default_black, filter_linear, repeat_disable;
uniform vec4 shore_rect = vec4(-1000.0, -1000.0, 2000.0, 2000.0);   // payload metres x0, y0 (north), w, h
uniform sampler2D shore_built : hint_default_black, filter_linear, repeat_disable;     // 1 along walls and broken stone that the plan calls a beach (photo_shore.gd)
uniform vec4 built_at = vec4(0.0);        // that map's corner and size, as shore_rect; 0: there is none
uniform float ice = 0.0;          // winter: 0 open water .. 1 ponds frozen hard, shelf ice on soft shores (atmosphere.gd)
uniform float ice_snow = 0.0;     // snow lying on the ice

#include "res://harbor_clouds.gdshaderinc"
#include "res://day_light.gdshaderinc"
#include "res://city_light.gdshaderinc"

const vec2 WIND = vec2(0.923, -0.385);      // where it blows, east and south: with the clouds (atmosphere.gd CLOUD_WIND)
const vec2 ACROSS = vec2(0.955, 0.296);     // 40 degrees off it, for the second reading
const float WAVES = 0.00595;                // the mean square slopes of the two pictures (sea_waves.gd SLOPES and SHIPS_SLOPE)
const float RIPPLES = 0.0125;
const float FAR_GRAIN = 1.7;                // how much far_grain adds to the gusts

// Boats (boats.gd). Each keeps to a lane round the town. `lanes` says where those run, a 128th of a turn from corner to corner about
// `lanes_mid`: how far out the innermost is, how much that grows to the next corner, how far beyond it the outermost is, and how much
// that grows; then the metres travelled along the innermost up to here, what the outermost has more, and both at the next corner.
const int LANES = 128;
const int BOATS = 6;
uniform vec2 lanes_mid;
uniform vec4 lanes[256];
uniform vec4 boat_at[BOATS];      // its lane, 0 the innermost to 1; how far along that it is; how long that is
uniform vec4 boat_is[BOATS];      // its speed (m/s, below 0 the other way round), half its beam, metres from its middle to its stern, its foam

// Patches of chance, 0 to 1, one unit wide: vnoise (harbor_clouds.gdshaderinc) for little more than half its price, for the chances of
// all four corners come from one product each. This water asks for a dozen of them.
float patches(vec2 p) {
	vec2 a = floor(p);
	vec2 f = p - a;
	vec2 u = f * f * (3.0 - 2.0 * f);
	vec4 g = fract(vec4(a, a + 1.0) * vec4(0.1031, 0.1137, 0.1031, 0.1137));
	g *= g + 33.33;
	vec4 h = fract(g.xzxz * g.yyww);
	vec2 m = mix(h.xz, h.yw, u.x);
	return mix(m.x, m.y, u.y);
}

// The same of whole numbers mixed bit by bit, for cells of a few pixels: in patches() some rows and columns come out low, one and all,
// and so small they stood on the river as straight lines.
float chance(vec2 p) {
	vec2 a = floor(p), f = p - a;
	vec2 u = f * f * (3.0 - 2.0 * f);
	uvec2 i = uvec2(ivec2(a));
	uvec4 h = (uvec4(i.x, i.x + 1u, i.x, i.x + 1u) * 1597334677u) ^ (uvec4(i.y, i.y, i.y + 1u, i.y + 1u) * 3812015801u);
	h = (h ^ (h >> 15u)) * 2246822519u;
	vec4 v = vec4(h >> 8u) / 16777216.0;
	vec2 m = mix(v.xz, v.yw, u.x);
	return mix(m.x, m.y, u.y);
}

// Far water. In nine photographs from the air it is uneven by 1 to 1.5 parts of L* from one pixel to the next, for a pixel there holds
// few waves, and by 0.4 to 1 over 16 pixels. The pictures of the waves are lost by then, so this is chance: cells four pixels wide and one
// and a half deep, laid along the look (in 32 ways) but fixed to the water, in powers of two that go over into each other. -0.5 to 0.5.
float far_grain(vec2 at, vec2 look, float wide, float deep) {
	float way = (floor(atan(look.y, look.x) * 32.0 / TAU) + 0.5) * TAU / 32.0;
	vec2 away = vec2(cos(way), sin(way));
	vec2 size = log2(vec2(4.0 * wide, 1.5 * deep));
	vec2 k = floor(size);
	vec2 t = size - k;
	vec2 q = vec2(dot(at, vec2(-away.y, away.x)), dot(at, away)) * exp2(-k);
	float four = mix(mix(chance(q), chance(q * vec2(0.5, 1.0) + 7.0), t.x), mix(chance(q * vec2(1.0, 0.5) + 13.0), chance(q * 0.5 + 29.0), t.x), t.y);
	vec2 left = (1.0 - t) * (1.0 - t) + t * t;      // (the mean of two chances lies nearer the middle than one)
	return (four - 0.5) * inversesqrt(left.x * left.y);
}

varying vec3 wpos;
varying vec2 steep;       // for light(): the pixel's own slope,
varying float scatter;    // that of the waves it cannot hold,
varying float open_water; // and how much of it is open water

void vertex() {
	VERTEX = sea_out(VERTEX);
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

// One of the pictures laid on the water, `size` metres a side and turned to `way`: what a pixel, `dx` by `dy`, can hold of its waves
// goes to `slope`, how widely the rest of them scatter to `rest`.
void lay(sampler2D tile, vec2 at, vec2 dx, vec2 dy, float size, vec2 way, float much, inout vec2 slope, inout float rest) {
	mat2 turn = mat2(vec2(way.x, -way.y), way.yx);
	vec4 t = textureGrad(tile, turn * at / size, turn * dx / size, turn * dy / size);
	slope += much * (t.xy * turn);
	vec2 lost = max(t.zw - t.xy * t.xy, vec2(0.0));
	rest += much * much * (lost.x + lost.y);
}

// The lower looks have no pictures: the slopes of four noises, the two long ones drawn out across the wind like crests, each
// running on as fast as waves of its length do.
void few(vec2 at, float pixel, float much, inout vec2 slope, inout float rest) {
	const vec4 SIZE = vec4(3.4, 1.7, 0.85, 0.42);
	const vec4 WIDE = vec4(2.6, 2.0, 1.3, 1.0);
	const vec4 STEEP = vec4(0.192, 0.184, 0.163, 0.146);      // (each scatters by 0.0063)
	vec2 to[4] = vec2[](vec2(0.94, -0.34), vec2(0.72, -0.69), vec2(0.99, 0.14), vec2(0.60, 0.80));
	for (int i = 0; i < 4; i++) {
		float own = 1.0 - smoothstep(0.2, 0.9, pixel / SIZE[i]);
		if (own > 0.0) {
			vec2 beside = vec2(-to[i].y, to[i].x);
			vec2 p = vec2(dot(at, to[i]) / SIZE[i] - TIME * 1.77 / sqrt(SIZE[i]), dot(at, beside) / (SIZE[i] * WIDE[i]));
			vec2 a = floor(p);
			vec2 f = p - a;
			vec2 u = f * f * (3.0 - 2.0 * f);
			vec4 h = vec4(hash12(a), hash12(a + vec2(1.0, 0.0)), hash12(a + vec2(0.0, 1.0)), hash12(a + vec2(1.0)));
			vec2 g = 6.0 * f * (1.0 - f) * vec2(mix(h.y - h.x, h.w - h.z, u.y), mix(h.z - h.x, h.w - h.y, u.x) / WIDE[i]);
			slope += much * own * STEEP[i] * (g.x * to[i] + g.y * beside);
		}
		rest += much * much * (1.0 - own * own) * 0.0063;
	}
}

// A pond lies in the middle of the town. Its look goes up over the bank, through the crowns there, until it meets a house: how much of
// the sky that hides, and the light that comes from it.
float over_the_bank(vec2 at, vec3 up, float spread, out vec3 seen) {
	vec2 axis = vec2(up.x, -up.z) / heights_at.zw;
	vec2 from = (vec2(at.x, -at.y) - heights_at.xy) / heights_at.zw;
	float fine = float(textureSize(crowns, 0).x) / heights_at.z;
	vec2 ahead = up.xz * inversesqrt(max(dot(up.xz, up.xz), 1e-6));
	// (what stands over there faces the water: in the sun when that stands behind the eye)
	vec3 light = 4.0 * day_beam.rgb * (max(-dot(ahead, day_sun.xz), 0.0) + 0.07 * day_sun.y) + 0.6 * day_dome.rgb;
	vec3 leaf = mix(vec3(0.05, 0.09, 0.03), vec3(0.18, 0.092, 0.023), smoothstep(0.38, 0.63, city_season)) * (0.5 * light + 1.2 * day_beam.rgb * day_sun.y);
	float bare = smoothstep(0.62, 0.95, city_season);
	float open = 1.0;
	float way = 3.0;
	seen = vec3(0.0);
	for (int i = 0; i < 18; i++) {
		float stride = min(3.0 + 1.9 * float(i), 34.0);
		vec2 uv = from + way * axis;
		float high = way * up.y;
		if (high < 15.0) {
			vec4 c = textureLod(crowns, uv, log2(max(fine * stride * 0.6, 1.0)));      // (leaf trees low and tall in red and blue, firs in green and alpha)
			c.rb *= 1.0 - 0.75 * bare;
			float low = max(c.r, c.g) * smoothstep(0.5, 2.5, high) * (1.0 - smoothstep(7.0, 10.0, high));
			float tall = max(c.b, c.a) * smoothstep(2.0, 5.0, high) * (1.0 - smoothstep(11.0, 15.0, high));
			float hit = max(low, tall) * open;
			seen += hit * leaf;
			open -= hit;
		}
		vec4 house = textureLod(heights, uv, 0.0);
		float soft = 1.0 + way * spread;
		float hit = smoothstep(-soft, soft, house.r - high) * smoothstep(3.0, 6.0, house.r) * open;
		seen += hit * 0.85 * house.gba / max(house.r, 1.0) * light;
		open -= hit;
		if (open < 0.02) break;
		way += stride;
	}
	seen /= max(1.0 - open, 1e-3);
	return 1.0 - open;
}

// The harbour along its shore: how high the trees on the bank stand over the water there along the way `way` (east and north), as the
// tangent of the angle one looks up to them. Most are some 9 m high, the tall ones 13. Looked for no farther off than `reach` metres.
float trees_over(vec2 at, vec2 way, float reach) {
	vec2 axis = way / heights_at.zw;
	vec2 from = (vec2(at.x, -at.y) - heights_at.xy) / heights_at.zw;
	float fine = float(textureSize(crowns, 0).x) / heights_at.z;
	float bare = 1.0 - 0.75 * smoothstep(0.62, 0.95, city_season);
	float best = 0.0;
	for (float far = 3.0; far < reach; far = far * 1.35 + 1.0) {
		vec2 uv = from + far * axis;
		if (max(abs(uv.x - 0.5), abs(uv.y - 0.5)) > 0.5) continue;      // (off the map: its last trees would stand there in a row without end)
		vec4 c = textureLod(crowns, uv, log2(max(fine * far * 0.3, 1.0)));      // (leaf trees low and tall in red and blue, firs in green and alpha)
		best = max(best, max(9.0 * smoothstep(0.08, 0.40, max(c.r * bare, c.g)), 13.0 * smoothstep(0.08, 0.40, max(c.b * bare, c.a))) / (far + 3.0));
	}
	return best;
}

float ridge(vec2 p) { return 1.0 - abs(2.0 * patches(p) - 1.0); }

// Foam as it lies on water: a closed sheet where there is much of it, then with holes, then only threads between them. `much` the
// share of the water it covers; `deep` metres to a pixel: each size of thread goes over into its mean before a pixel loses it.
float lace(vec2 at, float much, float deep) {
	much = clamp(much, 0.0, 1.0);
	vec3 own = 1.0 - smoothstep(vec3(0.8, 0.35, 0.14), vec3(2.4, 1.0, 0.42), vec3(deep));
	float thick = smoothstep(0.05, 0.40, much);      // (thin foam has no large pieces)
	float kept = mix(0.45, 1.0, thick);
	if (much <= 0.01 || own.x <= 0.0) return much * kept;
	float h = 0.42 * own.x * thick * (ridge(mat2(vec2(0.33, 0.19), vec2(-0.19, 0.33)) * at) - 0.65);
	if (own.y > 0.0) h += 0.38 * own.y * mix(0.6, 1.0, thick) * (ridge(mat2(vec2(0.85, 0.64), vec2(-0.64, 0.85)) * at) - 0.65);
	if (own.z > 0.0) h += 0.32 * own.z * (ridge(mat2(vec2(1.3, -2.3), vec2(2.3, 1.3)) * at) - 0.65);
	return kept * mix(much, smoothstep(-0.48, 0.78, 1.9 * h + 1.15 * (much - 0.36)), own.x);
}

// What boats leave. Behind each a band of churned water, white at the stern, then a pale green lace with two brighter edges, last
// a smooth track; and from its bow a wedge of waves (Kelvin 1887; Rabaud and Moisy 2013). `slope` gets those, `much` is foam,
// `green` the air under it, `calm` how far the small waves are gone, `lie` where on the water the foam is, along the boat's way
// and across it: its threads lie more across. `dx` and `dy` a pixel's two ways on the water.
void wakes(vec2 at, vec2 dx, vec2 dy, float deep, inout vec2 slope, inout float much, inout float green, inout float calm, inout vec2 lie) {
	vec2 q = at - lanes_mid;
	float r = length(q);
	float turn = fract(atan(q.y, q.x) / TAU) * float(LANES);
	int k = min(int(turn), LANES - 1);
	float t = turn - float(k);
	float u = 1.0 - t;
	vec4 from = lanes[2 * k];
	vec4 to = lanes[2 * ((k + 1) % LANES)];
	vec2 out_ = from.xz + (to.xz - from.xz) * t * t * (3.0 - 2.0 * t) + from.yw * t * u * u - to.yw * t * t * u;
	if (r < out_.x - 450.0 || r > out_.x + out_.y + 450.0) return;
	vec2 grow = ((to.xz - from.xz) * 6.0 * t * u + from.yw * u * (1.0 - 3.0 * t) + to.yw * t * (3.0 * t - 2.0)) * float(LANES) / TAU;
	vec2 run = mix(lanes[2 * k + 1].xy, lanes[2 * k + 1].zw, t);
	for (int i = 0; i < BOATS; i++) {
		vec4 b = boat_is[i];
		float lane = boat_at[i].x;
		float whole_lane = boat_at[i].z;
		vec2 way_here = vec2(out_.x + lane * out_.y, grow.x + lane * grow.y);
		way_here *= inversesqrt(dot(way_here, way_here));      // round the town and away from it
		float rise = r - out_.x - lane * out_.y;
		// (it steers a gentle bend now one way, now the other, where the lanes lie wide enough apart: boats.gd _process)
		float bends = TAU * max(round(whole_lane / 430.0), 1.0) / whole_lane;
		float off = (rise - b.w * 13.0 * smoothstep(100.0, 300.0, out_.y) * sin(bends * (run.x + lane * run.y) + 2.1 * float(i))) * way_here.x;      // beside its way, outward
		float side = abs(off);
		float v = abs(b.x);
		if (v < 0.5 || side > 450.0) continue;
		float way = sign(b.x);
		float along = run.x + lane * run.y + rise * way_here.y;
		float knot = min(abs(along), abs(whole_lane - along));      // (what its foam looks like goes by this: where the lane starts over, the two ends meet)
		float x = mod((boat_at[i].y - along) * way, whole_lane);      // behind its middle
		if (x > whole_lane - b.z - 4.0) x -= whole_lane;
		float bow = x + b.z;
		if (bow < 0.0 || bow > 5000.0) continue;
		vec2 beside = (q * way_here.x - vec2(-q.y, q.x) * way_here.y) / r;
		// Its waves. At any place two trains meet, one that runs after the boat and one that runs off slantwise, in short fine lines
		// near its way and longer ones toward the edge, 19.5 degrees off. Of these it makes most those about its own length.
		float whole = TAU * v * v / 9.81;      // the length of a wave as fast as the boat, metres
		float most = min(0.6667 * whole, 2.2 * b.z);
		float slant = side / max(bow, 1.0);
		if (worked_out && slant < 0.42 && bow < 1200.0) {
			float in_it = clamp(slant, 0.004, 0.35355);
			float root = sqrt(max(1.0 - 8.0 * in_it * in_it, 0.0));
			float fade = 0.15 * pow(40.0 / (bow + 40.0), 0.3333) * b.w * (1.0 - smoothstep(500.0, 1200.0, bow)) * exp(-3025.0 * max(slant - 0.35355, 0.0) * max(slant - 0.35355, 0.0));
			vec2 back = vec2(beside.y, -beside.x) * way;
			// (the harbour's own waves bend their lines and break them)
			float bent = 3.0 * patches(at * 0.019);
			fade *= 0.3 + 1.5 * smoothstep(0.25, 0.75, patches(at * 0.033));
			for (float two = -1.0; two < 2.0; two += 2.0) {
				float lean = (1.0 + two * root) / (4.0 * in_it);
				float wave = whole / (1.0 + lean * lean);
				float off_most = log(wave / most) / 0.75;
				float own = fade * (two < 0.0 ? 0.4 : 1.0) * exp(-off_most * off_most) * (1.0 - smoothstep(0.10, 0.27, deep / wave));
				if (own > 0.002) slope += own * cos(TAU / whole * sqrt(1.0 + lean * lean) * (bow + side * lean) + bent) * inversesqrt(1.0 + lean * lean) * (back + lean * sign(off) * beside);
			}
		}
		// the white of the bow wave: along the hull at first, then off it
		if (bow < 4.0 * b.z) {
			slant = 0.35355 * sqrt(most / (0.6667 * whole));
			float hull = b.y * (1.0 - pow(max(1.0 - bow / (0.45 * b.z), 0.0), 2.2));
			float curl = side - hull + 0.25 - 0.45 * slant * bow;
			float thin = 0.35 + 0.018 * bow + 0.5 * deep;
			much += b.w * 1.3 * exp(-1.5 * bow / b.z) * (0.3 + 1.4 * patches(vec2(knot * 0.13, 2.0 * sign(off)))) * (1.0 - smoothstep(0.4 * thin, 1.4 * thin, abs(curl))) * (0.35 + 0.018 * bow) / thin;
		}
		// the track, wandering a little the older it is
		float aft = x - b.z;
		if (aft < -2.0) continue;
		float age = max(aft, 0.0) / v * (0.6 + 2.2 / b.y);      // (a small boat stirs less air in, and it is gone sooner)
		// (as wide as its stern at first, 10 m more after half a kilometre)
		float wide = b.y * (1.8 - 1.0 * exp(-aft / (8.0 * v))) + 0.020 * min(aft, 500.0);
		// (never narrower than a pixel is long across it, and fainter by as much: else a wake far off is a row of dashes)
		float least = 0.6 * length(vec2(dot(dx, beside), dot(dy, beside)));
		float less = wide / max(wide, least);
		wide = max(wide, least);
		float astray = 0.05 * min(aft, 900.0);
		if (side > 1.6 * wide + 0.5 * astray) continue;      // (no chance takes it further out)
		float drift = patches(at * 0.011);
		float frayed = patches(at * 0.09) - 0.5;
		if (worked_out && deep < 2.4) frayed += (1.0 - smoothstep(0.8, 2.4, deep)) * (patches(at * 0.37) - 0.5);
		float in_ = abs(off + (drift - 0.5) * astray) / wide + frayed * 0.35 * smoothstep(0.0, 60.0, aft);
		if (in_ > 1.25) continue;
		float body = less * (1.0 - smoothstep(0.65, 1.2, in_));
		float edge = 0.25 + 0.6 * least / wide;
		float line = less * (1.0 - smoothstep(0.0, edge, abs(in_ - 0.9))) * 0.25 / edge;
		lie = vec2(along * 0.6, off * 1.2);
		float fresh = exp(-age / 8.0);
		float streaks = 1.0 - smoothstep(0.3, 1.2, deep);
		if (fresh * streaks > 0.02) streaks *= patches(vec2(lie.x * 0.05, off * 1.4)) - 0.5;
		else streaks = 0.0;
		// (it breaks up as it ages: white at the stern, then pieces of 10 to 30 m, gone to the last threads of its edges after a minute)
		float piece = worked_out ? mix(patches(vec2(knot * 0.19 - off * 0.12, off * 0.31)), 0.5, smoothstep(1.5, 4.0, deep)) : 0.5;
		float torn = worked_out ? 0.55 * patches(vec2(knot * 0.031 + off * 0.06, off * 0.17 + 7.0 * float(i))) + 0.45 * piece : drift;
		torn = mix(0.6 + 0.8 * piece, mix(0.85, 1.7 * smoothstep(0.25, 0.75, torn), 1.0 - smoothstep(2.0, 9.0, deep)), smoothstep(1.0, 14.0, age));
		much += b.w * torn * (body * (fresh * (0.85 + 1.3 * streaks) + 0.20 * exp(-age / 16.0)) + line * (0.45 * exp(-age / 15.0) + 0.10 * exp(-age / 45.0)));
		green = max(green, b.w * body * (0.4 + 0.35 * torn) * exp(-age / 18.0));
		calm = max(calm, body * exp(-age / 90.0));
	}
}

void fragment() {
	vec2 at = wpos.xz;
	vec2 dx = pixel_share*dFdx(at);
	vec2 dy = pixel_share*dFdy(at);
	// Metres of water to a pixel. For a flat look it is long and narrow: the waves are averaged along it, and across it over no less
	// than a quarter of that. (Read as fine as it is narrow, those that run across the view were all that was left: ridges like corduroy.)
	// 0.7 of the whole: a photo keeps its smallest waves crisp.
	float deep = max(length(dx), length(dy));
	float pixel = 0.8 * max(min(length(dx), length(dy)), 0.3 * deep);
	vec2 wide_x = 0.7 * dx * max(1.0, 0.25 * deep / max(length(dx), 1e-5));
	vec2 wide_y = 0.7 * dy * max(1.0, 0.25 * deep / max(length(dy), 1e-5));
	vec3 ray = normalize(wpos - CAMERA_POSITION_WORLD);
	float dist = length(wpos - CAMERA_POSITION_WORLD);

	// the shore: payload metres (x east, y north) from the world's (x east, z south)
	vec2 sp = (vec2(at.x, -at.y) - shore_rect.xy) / shore_rect.zw;
	float still = step(0.5, shallow);
	vec4 sh = vec4(0.0);
	if (max(abs(sp.x - 0.5), abs(sp.y - 0.5)) < 0.5) sh.g = textureLod(shore_calm, sp, 0.0).r;      // (off the map its last shore would go on without end)
	if (sh.g > 0.002) {
		sh.rba = vec3(textureLod(shore_near, sp, 0.0).r, textureLod(shore_soft, sp, 0.0).r, textureLod(shore_tight, sp, 0.0).r);
		if (built_at.z > 0.0) sh.b *= 1.0 - textureLod(shore_built, (vec2(at.x, -at.y) - built_at.xy) / built_at.zw, 0.0).r;
	}
	float soft = smoothstep(0.005, 0.06, sh.b);     // (beach strips are thin: any trace of one nearby counts)

	// The wind lies a little lighter here and stronger there, and the rivers' mud drifts in the water: broad shapes that the currents
	// bend round each other (the photos' water is even to 2 parts in a hundred on a calm river, 13 in the harbour).
	float drift = patches(at * 0.0021 + 3.0);
	float swirl = worked_out ? patches(at.yx * 0.0017 + 9.0) : drift;
	float gust = mix(1.0 - drift, 0.5, smoothstep(150.0, 450.0, deep));
	float slick = 0.0;
	float mud = drift;
	if (worked_out && still < 0.5) {
		// A breeze comes down on a harbor in gusts. Where one touches, the water roughens in a ragged patch 30 to 200 m across and mirrors
		// a higher, deeper part of the sky; between them it lies smoother and paler. Three sizes, each turned another way and bent by the
		// currents' shapes, so that none of it runs on as a stripe; each goes over into its mean before a pixel loses it. Where two
		// currents meet, what floats there smooths the water in a crooked band of some 25 m, in pieces (a thin one is a scratch from the air).
		vec3 own = 1.0 - smoothstep(vec3(150.0, 18.0, 7.0), vec3(450.0, 60.0, 24.0), vec3(deep));
		vec2 bent = at + 260.0 * vec2(swirl, drift) - TIME * vec2(2.9, -1.1);
		float large = mix(0.5, patches(mat2(vec2(0.0046, -0.0017), vec2(0.0017, 0.0046)) * bent), own.x);
		float middling = mix(0.5, patches(mat2(vec2(-0.0052, -0.0112), vec2(0.0112, -0.0052)) * bent + vec2(0.8 * large, 0.0)), own.y);
		float small = mix(0.5, patches(mat2(vec2(0.0270, -0.0160), vec2(0.0160, 0.0270)) * bent + vec2(0.9 * middling, 0.0)), own.z);
		gust = smoothstep(0.24, 0.74, 0.46 * large + 0.31 * middling + 0.23 * small);
		// (from high up and far off these patches were smoke on the water, and it had no grain)
		float wide = min(length(dx), length(dy));
		float off = smoothstep(1.0, 4.0, wide);
		gust = mix(gust, 0.5, 0.5 * off);
		if (deep > 2.0) gust = max(gust + FAR_GRAIN * smoothstep(2.0, 10.0, deep) * far_grain(at - TIME * vec2(2.9, -1.1), ray.xz, wide, deep), 0.0);
		slick = (1.0 - smoothstep(0.0, 0.10, abs(0.6 * large + 0.4 * middling - 0.48) + 0.10 * (small - 0.5))) * smoothstep(0.35, 0.70, swirl) * smoothstep(0.25, 0.60, small) * own.y * (1.0 - 0.6 * off);
		mud = 0.28 * drift + 0.28 * swirl + 0.26 * middling + 0.18 * small;
	}
	// Along the shore the town breaks the wind: some 40 m of calmer water, in which the banks stand.
	float lee = smoothstep(0.0, 0.5, sh.g * (0.5 + 0.9 * swirl));
	float blow = chop / 0.55 * (worked_out ? (0.50 + 1.05 * gust) * (1.0 - 0.34 * slick) : 0.68 + 0.64 * gust) * (1.0 - 0.65 * lee);
	blow = mix(blow, park_pond ? 0.105 : 0.24, still);

	vec2 swell = vec2(0.0);
	float foam = 0.0;
	float green = 0.0;
	float calm = 0.0;
	vec2 lie = at;
	if (still < 0.5 && dist < 9000.0) {
		wakes(at, dx, dy, deep, swell, foam, green, calm, lie);
		float near = 1.0 - smoothstep(7000.0, 9000.0, dist);
		swell *= near; foam *= near; green *= near; calm *= near;
	}

	// On soft shores small broken lines of white water roll in and out (the waves are a hand high: no surf); at a wall they lap
	// against the stone, and hardly any white is to be seen.
	float band = max(sh.r, sh.g * 0.6);      // (a beach's surf is wider than a wall's)
	if (sh.g > 0.002 && still < 0.5 && deep < 20.0) {
		float broken = patches(at * 0.10 + vec2(TIME * 0.05, 0.0));
		float rollers = 0.5 + 0.5 * sin(TIME * 0.9 - band * 30.0 + broken * 5.0);
		float surf = soft * max(0.34 * smoothstep(0.28, 0.46, band) * smoothstep(0.60, 1.1, 0.55 * broken + 0.6 * rollers), 0.24 * smoothstep(0.45, 0.58, sh.r));
		surf = max(surf, (1.0 - soft) * 0.11 * smoothstep(0.34, 0.50, sh.a) * (0.5 + broken) * (0.7 + 0.3 * sin(TIME * 0.8 - sh.r * 14.0)));
		foam = max(foam, surf * (1.0 - smoothstep(8.0, 20.0, deep)));
	}
	foam = lace(lie, foam, deep);
	blow *= 1.0 - 0.6 * calm;

	// the waves: steepness held by this pixel, scatter of the rest
	vec2 slope = vec2(0.0);
	float rest = (SEA_SLOPES - WAVES - RIPPLES) * blow;
	if (worked_out) {
		float much = 0.7071 * sqrt(mix(1.0, blow, 0.85)) * (1.0 - 0.71 * max(still, 0.6 * lee));
		lay(waves, at, wide_x, wide_y, 256.0, WIND, much, slope, rest);
		lay(waves, at + 37.0, wide_x, wide_y, 187.0, ACROSS, much, slope, rest);
		// Ripples stand steeper toward the crest and the lee side of the waves that carry them: radar found 2 to 4 times the slope there
		// (Hara 2003), here 5. So waves that run across the view show as well; else all one saw was crests drawn out across it.
		blow *= clamp(1.0 - 5.0 * dot(slope, WIND), 0.5, 1.5);
		if (pixel < 0.8) {
			lay(ripples, at, wide_x, wide_y, 24.0, WIND, 0.7071 * sqrt(blow), slope, rest);      // (twice, like the waves: one alone repeats in rows)
			lay(ripples, at + 5.0, wide_x, wide_y, 17.3, ACROSS, 0.7071 * sqrt(blow), slope, rest);
		} else {
			rest += RIPPLES * blow;
		}
		// (From 300 m up and more a pixel holds a few waves, and the mean of their slopes came out half as uneven as photos show them: 1.1
		// parts in a hundred from one pixel to the next, where New York's water has 1.5 to 2.5.)
		slope *= 1.0 + 0.8 * smoothstep(0.2, 1.1, deep);
	} else {
		rest += (WAVES + RIPPLES - 0.6 * 0.0252) * blow;
		few(at, pixel, sqrt(0.6 * blow) * (1.0 - 0.75 * still), slope, rest);
	}
	slope += swell;
	// Of waves that stand up one sees the near sides, not the far ones: on this flat sheet both would show.
	vec2 level = -ray.xz * inversesqrt(max(dot(ray.xz, ray.xz), 1e-6));      // toward the eye
	float down = -ray.y * inversesqrt(max(dot(ray.xz, ray.xz), 1e-6));
	float seen = down - dot(slope, level);
	float held = 0.5 * max(SEA_SLOPES * blow - rest, 0.0);
	slope -= level * (0.5 * (seen + sqrt(seen * seen + 4.4 * held)) - seen);

	vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
	float c = clamp(-dot(ray, n), 0.0, 1.0);
	vec3 mirrored = ray + 2.0 * c * n;
	vec3 skyward = sea_sky(mirrored, rest);
	vec3 facing = normalize(skyward - ray);

	// What of that is no sky but the town: its first row of houses on that line, or what stands highest over them.
	float hidden = 0.0;
	vec3 walls = vec3(0.0);
	if (worked_out && town.z > 0.0 && still < 0.5) {
		vec2 way = vec2(mirrored.x, -mirrored.z) * inversesqrt(max(dot(mirrored.xz, mirrored.xz), 1e-6));
		vec2 from = vec2(at.x, -at.y) - town.xy;
		float beside = dot(from, vec2(-way.y, way.x)) / town.z;
		float along = dot(from, way);
		if (abs(beside) < 1.0 && along < town.z) {
			vec4 line = textureLod(outline, vec2(atan(way.y, way.x) / TAU, 0.5 + 0.5 * beside), 0.0);
			vec2 rise = line.xz / max(line.yw - along, vec2(4.0)) * step(vec2(along), line.yw);
			float high = max(rise.x, rise.y);
			// walls of all kinds with their windows; low ones stand half in each other's shade, a tower's top does not
			float sunlit = max(0.1 - 0.85 * dot(vec3(way.x, 0.0, -way.y), day_sun.xyz), 0.0);
			walls = vec3(0.25, 0.23, 0.21) * (4.0 * day_beam.rgb * (sunlit * (0.5 + 0.4 * rise.y / (rise.x + rise.y + 1e-3)) + 0.07 * day_sun.y) + 0.6 * day_dome.rgb);
			// and the trees before them, where the shore is near that way
			// (how far to look goes by the look, not by each wave: else every steep one would have a hole in it)
			float reach = min(24.0 / max(abs(ray.y), 0.1), 110.0);
			vec2 step_ = way * reach / shore_rect.zw;
			float near = max(sh.g, max(textureLod(shore_calm, sp + 0.5 * step_, 0.0).r, textureLod(shore_calm, sp + step_, 0.0).r));
			if (near > 0.01 && textureSize(crowns, 0).x > 8) {
				float trees = trees_over(at, way, reach);
				vec3 leaf = mix(vec3(0.05, 0.09, 0.03), vec3(0.18, 0.092, 0.023), smoothstep(0.38, 0.63, city_season)) * (4.0 * day_beam.rgb * (0.4 * sunlit + 0.15 * day_sun.y) + 0.3 * day_dome.rgb);
				walls = mix(walls, leaf, smoothstep(0.6, 1.1, trees / max(high, 1e-3)));
				high = max(high, trees);
			}
			hidden = sea_hidden(high * inversesqrt(1.0 + high * high), abs(mirrored.y), rest);
		}
		// The far bank with its piers: what stands highest that way, in steps that grow. First one look whether anything does.
		vec2 uv = (at - far_at.xy) / max(far_at.z, 1.0);
		if (far_at.z > 0.0 && max(abs(uv.x - 0.5), abs(uv.y - 0.5)) < 0.55) {
			vec2 ahead = mirrored.xz * inversesqrt(max(dot(mirrored.xz, mirrored.xz), 1e-6)) / far_at.z;
			float fine = float(textureSize(far_bank, 0).x) / far_at.z;
			float reach = 100.0 / (0.15 + abs(ray.y));
			if (textureLod(far_bank, uv + 0.5 * reach * ahead, log2(reach * fine)).a > 0.012) {
				float over = 0.0;
				vec3 tone = vec3(0.0);
				for (float way_ = 3.0; way_ < reach; way_ = way_ * 1.45 + 1.0) {
					vec2 p = uv + way_ * ahead;
					vec2 edge = abs(p - 0.5);      // (the map's last houses would stand in the open sea beyond it as well)
					vec4 b = textureLod(far_bank, p, log2(max(max(way_ * 0.35, deep) * fine, 1.0)));
					float rise = 100.0 * b.a / (way_ + 3.0) * (1.0 - smoothstep(0.6, 1.0, way_ / reach)) * (1.0 - smoothstep(0.475, 0.497, max(edge.x, edge.y)));
					if (rise > over) {
						over = rise;
						tone = b.rgb;
					}
				}
				float there = sea_hidden(over * inversesqrt(1.0 + over * over), abs(mirrored.y), rest);
				if (there > hidden) {
					hidden = there;
					float sunlit = max(0.1 - 0.85 * far_at.z * dot(ahead, day_sun.xz), 0.0);
					walls = max(tone * tone, vec3(0.03, 0.045, 0.018)) * (4.0 * day_beam.rgb * (0.5 * sunlit + 0.07 * day_sun.y) + 0.5 * day_dome.rgb);
				}
			}
		}
	} else if (worked_out && heights_at.z > 0.0 && still > 0.5) {
		hidden = over_the_bank(at, vec3(mirrored.x, abs(mirrored.y), mirrored.z), 0.05 + sqrt(rest), walls);
	}
	// The foot of a quay: two or three metres of wet stone stand mirrored in it, torn by the waves, and keep the sky off.
	float foot = worked_out ? (1.0 - soft) * (1.0 - still) * smoothstep(0.06, 0.42, mix(sh.r, sh.a, smoothstep(0.25, 0.70, -ray.y)) * (1.0 + 2.5 * dot(slope, level))) : 0.0;
	walls = mix(walls, vec3(0.085, 0.080, 0.070) * (0.5 * day_dome.rgb + 0.35 * day_beam.rgb), foot * (1.0 - 0.5 * hidden));
	hidden = max(hidden, 0.85 * foot);

	// What it gives back itself: more where the mud of the rivers drifts in it, and over a beach where one sees the sand.
	// (Clear it is a dark green, with their mud in it olive. Slips and streams too: their mouths lie open on the harbour. That is
	// looked down on, by 25 degrees and more: across it two photos of a clear day from the air have the river blue from bank to bank, a
	// color 22 and 33 strong (CIELAB), where the sky it mirrors came to 14 on that olive.)
	float under = smoothstep(0.20, 0.44, -ray.y);
	vec3 body = worked_out ? mix(mix(vec3(0.0225, 0.0330, 0.0410), vec3(0.0285, 0.0335, 0.0240), under), mix(vec3(0.0370, 0.0440, 0.0425), vec3(0.0540, 0.0560, 0.0315), under),
		smoothstep(0.28, 0.72, mud)) : SEA_BODY * (0.84 + 0.32 * drift);
	body = mix(body, vec3(0.060, 0.060, 0.041), 0.75 * (1.0 - still) * soft * smoothstep(0.03, 0.55, sh.g));
	body = mix(body, vec3(0.13, 0.16, 0.135), 0.8 * green);      // air under the surface
	body *= 1.0 - 0.35 * foot;
	if (park_pond) body = vec3(0.026, 0.038, 0.018);      // (green with algae, as the lakes of Central Park are in summer: 2 to 5 parts in 100)

	// Winter. Ponds and the stream freeze from the edges in, in irregular sheets; the harbour grows only shelf ice, over the
	// flats along soft shores, never against a wall where the tide keeps it broken.
	float frozen = 0.0;
	vec3 ice_tone = vec3(0.0);
	float lying = 0.0;
	if (ice > 0.001 && max(still, soft) > 0.0) {
		float blot = patches(at * 0.08) * 0.6 + patches(at * 0.5) * 0.3 + patches(at * 2.1) * 0.1;
		float pond = still * smoothstep(1.05 - ice, 1.15 - ice, blot + 0.25);
		float shelf = (1.0 - still) * soft * smoothstep(0.6, 1.0, ice) * smoothstep(0.6, 0.9, band * 1.6 + blot * 0.5 - (1.0 - ice) * 0.6);
		frozen = max(pond, shelf);
		float crack = smoothstep(0.012, 0.0, abs(patches(at * 0.17) + 0.16 * patches(at * 0.7) - 0.58)) * 0.4 * (1.0 - smoothstep(0.1, 0.6, pixel));
		ice_tone = mix(vec3(0.16, 0.20, 0.21), vec3(0.38, 0.43, 0.44), blot) + crack * 0.3;      // dark clear ice, paler where frosted
		lying = ice_snow * smoothstep(0.35, 0.6, blot + ice_snow * 0.3) * (park_pond ? 0.75 : 1.0);
		ice_tone = mix(ice_tone, vec3(0.80, 0.82, 0.85), lying);
	}

	open_water = (1.0 - foam) * (1.0 - frozen);
	float lit = 0.50;
	if (foam > 0.3 && deep < 1.5) lit += 0.28 * (1.0 - smoothstep(0.5, 1.5, deep)) * (patches(lie * 1.9 + 3.0) - 0.5);      // (churned, not flat)
	ALBEDO = mix(mix(body * (1.0 - sea_mirror(c, rest)), vec3(0.98, 1.02, 1.0) * lit, foam), ice_tone, frozen);
	facing = normalize(mix(facing, vec3(0.0, 1.0, 0.0), frozen));
	NORMAL = normalize((VIEW_MATRIX * vec4(facing, 0.0)).xyz);
	ROUGHNESS = mix(mix(clamp(0.92 * sqrt(rest), 0.03, 0.4), 0.7, foam), mix(0.3, 0.9, lying), frozen);
	SPECULAR = 0.3536;      // (a fiftieth, straight down)
	METALLIC = 0.0;
	IRRADIANCE = city_shade(VERTEX, (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz, INV_VIEW_MATRIX);
	float white = foam * (1.0 - frozen);
	// (foam mirrors nothing. A lid of cloud is pale as it is)
	float pale = mix(SEA_PALE, 0.75, under) * (park_pond ? 0.0 : 1.0) * (1.0 - frozen) * exp(-4.0 * day_sun.w);
	float none = 1.0 - (1.0 - white) * (1.0 - hidden) * (1.0 - pale);
	RADIANCE = vec4((walls * hidden + sky_green(skyward) * pale * (1.0 - hidden)) * (1.0 - white) / max(none, 1e-4), none);
	steep = slope;
	scatter = rest + 1e-4;

	// The sky goes on with the water where the camera's reach ends, 52 km off: the same light there, to the letter. (Not nearer:
	// that is the clear sky's, and under clouds the sea turned twice as pale from 4 km on.)
	float far = smoothstep(20000.0, 45000.0, dist) * (1.0 - still);
	if (far > 0.0) {
		ALBEDO *= 1.0 - far;
		open_water *= 1.0 - far;
		float gone = 1.0 - (1.0 - none) * (1.0 - far);      // (what it had fades; dropped at once it drew a line across the sea, 20 km off)
		RADIANCE = vec4(RADIANCE.rgb * none * (1.0 - far) / gone, gone);
		EMISSION = sea_from(ray) * far;
	}
	FOG = haze_to(ray, dist, vec4(0.0));      // (Low and Medium have no pass of haze)
	// A shadow has no sharp edge here: the harbour hands its light on sideways over some metres, and the waves bend what goes in.
	// (By 14 m from 280 m off on, less nearer: the engine works out the look and the mirror from there too. Ice does not wave.)
	LIGHT_VERTEX = VERTEX + (VIEW_MATRIX * vec4(slope.x, 0.0, slope.y, 0.0)).xyz * min(14.0, 0.05 * dist) * (1.0 - still) * (1.0 - frozen);
}

// The sun: on the water as on any flat thing, for what goes in and comes back; and in each slope that leans the right way, as a flash.
void light() {
	vec3 up = (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
	DIFFUSE_LIGHT += max(dot(up, LIGHT), 0.0) * ATTENUATION * LIGHT_COLOR / PI;
	if (SPECULAR_AMOUNT > 0.0) {
		vec3 v = -(INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz;
		vec3 sun = (INV_VIEW_MATRIX * vec4(LIGHT, 0.0)).xyz;
		SPECULAR_LIGHT += LIGHT_COLOR / PI * ATTENUATION * open_water * sun_on_sea(v, sun, steep, scatter);
	}
}
