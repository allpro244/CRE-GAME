// The Rigger's hard parts: helmet shell, chest plate, pauldrons, knee caps, casters, trim.
// Semi-gloss coated plates that wear on their edges: blender/hero_kit.py bakes how convex each
// vertex is into UV2.y, so corners and rims scuff through the paint to a lighter primer
// (or to bare metal), broken up by noise. Rest-pose position (UV x, 1-V y, UV2.x z) adds
// panel lines on the helmet and fine scratches that stay put as the body moves.
shader_type spatial;

uniform vec3 base : source_color = vec3(0.12, 0.13, 0.16);
uniform vec3 worn : source_color = vec3(0.45, 0.46, 0.48);
uniform float rough = 0.42;
uniform float metal = 0.0;
uniform float worn_metal = 0.6;
uniform float wear = 1.0;
uniform float coat = 0.25;          // a thin clearcoat: semi-gloss, not plastic
uniform float brushed = 0.0;        // brushed-metal streaks (casters)
uniform float panel_lines = 0.0;    // 1 on the helmet

varying vec3 rest;
varying float convex;

const vec3 HC = vec3(0.0, 0.012, 1.7168);   // helmet centre after hero_kit's proportions

void vertex() {
	rest = vec3(UV.x, 1.0 - UV.y, UV2.x);
	convex = 1.0 - UV2.y;   // glTF stores V flipped
}

float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void fragment() {
	vec3 p = rest;
	float aa = max(fwidth(p.z) + fwidth(p.x), 0.0005);
	float n1 = noise(p * 90.0), n2 = noise(p * 400.0);
	// worn edges: convex rims, broken up so the wear is chipped, not a clean outline
	float w = smoothstep(0.3, 0.6, convex + (n1 - 0.5) * 0.3) * wear;
	// scuffs and fine scratches over the faces
	float scuff = smoothstep(0.82, 0.96, noise(p * 35.0 + 3.0)) * 0.25 * wear;
	float scratch = smoothstep(0.92, 0.99, noise(vec3(p.x * 900.0, p.y * 60.0, p.z * 900.0))) * 0.5 * wear;
	float worn_k = clamp(w + scuff * 0.4 + scratch * 0.3, 0.0, 1.0);
	// helmet panel lines: a ring round the back of the shell and a seam down each cheek
	float h = 0.0;
	if (panel_lines > 0.5) {
		vec3 q = p - HC;
		float ring = (q.y < 0.02) ? abs(q.z - 0.028) : 1.0;
		float cheek = (q.z < 0.0 && q.y > 0.0) ? abs(abs(q.x) - 0.06 - q.y * 0.25) : 1.0;
		float line = min(ring, cheek);
		h -= exp(-(line * line) / (0.0011 * 0.0011)) * 0.0012;
	}
	// brushed metal: fine streaks along the part
	float streak = brushed * (noise(vec3(p.x * 2000.0, p.y * 30.0, p.z * 2000.0)) - 0.5);
	h += scratch * -0.0002 + n2 * 0.00004;
	vec3 dpdx = dFdx(VERTEX), dpdy = dFdy(VERTEX);
	float hx = dFdx(h), hy = dFdy(h);
	vec3 r1 = cross(dpdy, NORMAL), r2 = cross(NORMAL, dpdx);
	float det = dot(dpdx, r1);
	NORMAL = normalize(abs(det) * NORMAL - sign(det) * (hx * r1 + hy * r2));

	vec3 col = base * (0.94 + 0.12 * n1);
	col = mix(col, worn * (0.85 + 0.3 * n2), worn_k);
	col *= 1.0 - (h < -0.0004 ? 0.5 : 0.0);
	ALBEDO = col + streak * 0.04;
	ROUGHNESS = clamp(rough + worn_k * 0.25 + streak * 0.2 + (n1 - 0.5) * 0.08, 0.05, 1.0);
	METALLIC = mix(metal, worn_metal, worn_k);
	CLEARCOAT = coat * (1.0 - worn_k);
	CLEARCOAT_ROUGHNESS = 0.25;
	ANISOTROPY = brushed * 0.6;
}
