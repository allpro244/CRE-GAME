// The lit posters of bus shelters, information kiosks and bike docks: one of six designs by where the piece stands, no real brand on any.
// UV is the sheet, (0, 0) its upper left.
shader_type spatial;
#include "res://city_light.gdshaderinc"
global uniform vec4 photo_look;       // z: the measured light of day (photo_look.gd)

varying flat float pick;
varying flat float hue;

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float box(vec2 p, vec2 a, vec2 b) { vec2 w = fwidth(p); vec2 q = smoothstep(a - w, a + w, p) * (1.0 - smoothstep(b - w, b + w, p)); return q.x * q.y; }
float disc(vec2 p, vec2 c, float r) { float d = length((p - c) * vec2(1.0, 1.6)); float w = fwidth(d); return 1.0 - smoothstep(r - w, r + w, d); }
float line(vec2 p, vec2 a, vec2 b, float r) { vec2 k = vec2(1.0, 1.6); vec2 d = (b - a) * k; vec2 q = (p - a) * k; float e = length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); float w = fwidth(e); return 1.0 - smoothstep(r - w, r + w, e); }
// a line of text too small to read: words with gaps between them
float words(vec2 p, float y, float h, float x0, float x1, float seed) {
	float w = step(0.22, h1(vec2(floor(p.x * 34.0 + seed * 3.0), seed)));
	return box(p, vec2(x0, y), vec2(x1, y + h)) * mix(w, 0.75, smoothstep(0.01, 0.04, fwidth(p.x)));
}

void vertex() {
	vec2 at = floor(MODEL_MATRIX[3].xz * 0.5 + 0.5);
	pick = floor(h1(at + step(0.0, NORMAL.z + NORMAL.x) * 3.0) * 5.999);
	hue = h1(at + 5.0);
}

void fragment() {
	vec2 p = UV;
	vec3 c;
	if (pick < 1.0) {                    // the neighbourhood's map
		c = vec3(0.87, 0.85, 0.79);
		vec2 g = fract(vec2(p.x + p.y * 0.18, p.y * 1.6 - p.x * 0.1) * 6.0);
		c = mix(c, vec3(1.0), clamp(step(0.86, g.x) + step(0.88, g.y), 0.0, 1.0));
		c = mix(c, vec3(0.5, 0.72, 0.42), box(p, vec2(0.55, 0.3), vec2(0.8, 0.47)));
		c = mix(c, vec3(0.42, 0.66, 0.82), step(p.x, 0.16 + 0.05 * sin(p.y * 9.0)));
		c = mix(c, vec3(0.8, 0.12, 0.1), line(p, vec2(0.3, 0.12), vec2(0.42, 0.9), 0.012));
		c = mix(c, vec3(0.1, 0.35, 0.7), line(p, vec2(0.15, 0.62), vec2(0.95, 0.5), 0.012));
		c = mix(c, vec3(0.85, 0.1, 0.1), disc(p, vec2(0.4, 0.58), 0.03));
		c = mix(c, vec3(0.03, 0.12, 0.28), step(p.y, 0.09));
		c = mix(c, vec3(1.0), words(p, 0.03, 0.03, 0.08, 0.6, 2.0));
	} else if (pick < 2.0) {             // an evening at the theatre
		c = mix(vec3(0.05, 0.02, 0.09), vec3(0.62, 0.07, 0.1), smoothstep(0.2, 0.8, p.y));
		float beam = max(line(p, vec2(0.1, 0.0), vec2(0.42, 0.72), 0.05 + p.y * 0.07), line(p, vec2(0.9, 0.0), vec2(0.58, 0.72), 0.05 + p.y * 0.07));
		c += vec3(0.5, 0.38, 0.16) * beam * 0.5;
		c = mix(c, vec3(0.02), max(disc(p, vec2(0.5, 0.5), 0.05), max(line(p, vec2(0.5, 0.55), vec2(0.5, 0.7), 0.045), max(line(p, vec2(0.5, 0.57), vec2(0.34, 0.48), 0.018), line(p, vec2(0.5, 0.57), vec2(0.68, 0.5), 0.018)))));
		c = mix(c, vec3(0.95, 0.75, 0.3), max(words(p, 0.8, 0.055, 0.14, 0.86, 1.0), words(p, 0.885, 0.018, 0.25, 0.75, 4.0)));
	} else if (pick < 3.0) {             // a drink, on ice
		vec3 k = 0.5 + 0.4 * cos(6.283 * (hue + vec3(0.0, 0.33, 0.67)));
		c = mix(k, k * 0.45, p.y);
		c = mix(c, vec3(1.0), 0.35 * disc(p, vec2(0.5, 0.45), 0.36));
		float glass = box(p, vec2(0.36 + (p.y - 0.25) * 0.08, 0.24), vec2(0.64 - (p.y - 0.25) * 0.08, 0.7));
		c = mix(c, mix(vec3(0.98, 0.8, 0.35), vec3(0.75, 0.25, 0.05), smoothstep(0.3, 0.7, p.y)), glass);
		c = mix(c, vec3(1.0), glass * 0.5 * step(0.62, h1(floor(p * vec2(14.0, 22.0)))) * step(p.y, 0.5));
		c = mix(c, vec3(0.85, 0.1, 0.1), line(p, vec2(0.56, 0.3), vec2(0.68, 0.12), 0.012));
		c = mix(c, vec3(1.0), max(words(p, 0.78, 0.06, 0.12, 0.88, 6.0), words(p, 0.87, 0.02, 0.2, 0.8, 3.0)));
	} else if (pick < 4.0) {             // a museum: big plain shapes
		c = vec3(0.88, 0.86, 0.8);
		c = mix(c, vec3(0.82, 0.13, 0.08), disc(p, vec2(0.4, 0.34), 0.27));
		c = mix(c, vec3(0.06, 0.16, 0.4), box(p, vec2(0.45, 0.28), vec2(0.86, 0.62)));
		c = mix(c, vec3(0.92, 0.68, 0.1), step(p.x + p.y * 1.6, 1.18) * box(p, vec2(0.12, 0.48), vec2(0.62, 0.7)));
		c = mix(c, vec3(0.05), max(words(p, 0.78, 0.045, 0.12, 0.7, 8.0), max(words(p, 0.85, 0.016, 0.12, 0.8, 9.0), words(p, 0.885, 0.016, 0.12, 0.62, 11.0))));
	} else if (pick < 5.0) {             // somewhere to fly to
		c = mix(vec3(0.95, 0.6, 0.35), vec3(0.2, 0.5, 0.75), smoothstep(0.55, 0.05, p.y));
		c = mix(c, vec3(1.0, 0.92, 0.7), disc(p, vec2(0.68, 0.33), 0.09));
		c = mix(c, vec3(0.3, 0.24, 0.4), step(0.5 - 0.09 * abs(sin(p.x * 7.0 + 1.0)) - 0.04 * sin(p.x * 17.0), p.y));
		c = mix(c, vec3(0.08, 0.3, 0.42) * (1.0 + 0.25 * sin(p.y * 170.0)), step(0.56, p.y));
		c = mix(c, vec3(0.96), step(0.76, p.y));
		c = mix(c, vec3(0.08, 0.2, 0.35), max(words(p, 0.8, 0.05, 0.1, 0.72, 5.0), max(words(p, 0.875, 0.016, 0.1, 0.85, 7.0), words(p, 0.91, 0.016, 0.1, 0.66, 12.0))));
	} else {                             // the week's news
		c = vec3(0.93);
		c = mix(c, vec3(0.05, 0.3, 0.55), step(p.y, 0.14));
		c = mix(c, vec3(1.0), words(p, 0.045, 0.05, 0.08, 0.7, 13.0));
		float row = floor((p.y - 0.18) / 0.2);
		vec2 q = vec2(p.x, fract((p.y - 0.18) / 0.2));
		vec3 pic = 0.45 + 0.35 * cos(6.283 * (h1(vec2(row, hue)) + vec3(0.0, 0.2, 0.45)));
		if (p.y > 0.18 && p.y < 0.98) {
			c = mix(c, pic * (0.7 + 0.5 * q.y), box(q, vec2(0.08, 0.1), vec2(0.4, 0.86)));
			c = mix(c, vec3(0.1), words(q, 0.14, 0.17, 0.46, 0.92, 14.0 + row));
			for (float i = 0.0; i < 3.0; i += 1.0) c = mix(c, vec3(0.42), words(q, 0.44 + i * 0.15, 0.06, 0.46, 0.88 - i * 0.07, 20.0 + row * 4.0 + i));
		}
	}
	c = pow(c, vec3(1.35));
	ALBEDO = c * 0.55;
	EMISSION = c * (photo_look.z > 0.5 ? 0.12 : 0.8);      // (a lit case gives about 900 cd/m2: by day that is little beside the sun)
	ROUGHNESS = 0.12;
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
