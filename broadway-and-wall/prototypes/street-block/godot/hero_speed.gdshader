// Speed lines for the hero at pace: thin bright streaks radiating from the middle of the
// screen, only near the edges, flickering. `amount` 0..1 fades them in with speed.
shader_type canvas_item;
uniform float amount : hint_range(0.0, 1.0) = 0.0;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }

void fragment() {
	vec2 p = (UV - 0.5) * vec2(SCREEN_PIXEL_SIZE.y / SCREEN_PIXEL_SIZE.x, 1.0);
	float r = length(p);
	float a = atan(p.y, p.x);
	float k = floor(a * 70.0 / 6.2831853);
	float t = floor(TIME * 18.0);
	float on = step(0.72, hash(k + t * 13.7));
	float thin = smoothstep(0.5, 0.0, abs(fract(a * 70.0 / 6.2831853) - 0.5) * 2.0 - 0.4);
	float edge = smoothstep(0.32, 0.75, r);
	COLOR = vec4(0.92, 0.97, 1.0, on * thin * edge * amount * 0.35);
}
