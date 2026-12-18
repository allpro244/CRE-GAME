// The visible sky and its rough reflection share the same moving weather field.
float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p, int oct) {
	float a = 0.5, s = 0.0;
	mat2 r = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8));
	for (int i = 0; i < oct; i++) {
		s += a * vnoise(p);
		p = r * p * 2.03 + 11.7;
		a *= 0.5;
	}
	return s;
}

uniform vec2 wind = vec2(0.004, 0.0015);

vec2 cloud_plane(vec3 ray, float seconds) {
	return ray.xz * (1.65 / (max(ray.y, 0.0) + 0.135)) + wind * seconds;
}

float cloud_bank(vec2 uv) {
	return fbm(uv * 0.42 + 7.0, 3);
}

// Shared endpoint for the sea mesh and the strip of sky below the far shore.
// The camera clips the sea at 9 km. Both paths must return the same radiance
// there, including the low sun's reflection and weather-dependent extinction.
uniform vec3 distant_sea : source_color = vec3(0.42,0.50,0.56);
uniform float sea_glare = 0.0;
vec3 sea_at_distance(vec3 direction, vec3 sun) {
	float forward = max(0.0,dot(direction.xz,sun.xz));
	return distant_sea + sea_glare*vec3(1.0,0.79,0.52)*(pow(forward,54.0)+4.5*pow(forward,290.0));
}
