// Output-referred city finish after AgX and temporal resolve, before HUD.
// This canvas is SDR. Do not add source_color conversion to the screen copy.
shader_type canvas_item;
render_mode unshaded, blend_disabled;
uniform sampler2D screen : hint_screen_texture, filter_nearest, repeat_disable;
uniform float clarity : hint_range(0.0, 1.0) = 0.0;
uniform float grade : hint_range(0.0, 1.0) = 0.0;
uniform float warm_light : hint_range(0.0, 1.0) = 0.0;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float luminance_at(vec2 uv) {
	return dot(textureLod(screen, uv, 0.0).rgb, LUMA);
}

void fragment() {
	vec2 uv = SCREEN_UV;
	vec4 source = textureLod(screen, uv, 0.0);
	vec3 rgb = source.rgb;
	float y = dot(rgb, LUMA);
	float headroom = min(min(rgb.r, rgb.g), rgb.b);
	float ceiling = 1.0 - max(max(rgb.r, rgb.g), rgb.b);
	float detail = 0.0;
	if (clarity > 0.0) {
		vec2 x = vec2(SCREEN_PIXEL_SIZE.x, 0.0);
		vec2 v = vec2(0.0, SCREEN_PIXEL_SIZE.y);
		vec4 n = vec4(luminance_at(uv-x), luminance_at(uv+x),
			luminance_at(uv-v), luminance_at(uv+v));
		float lo = min(y, min(min(n.r,n.g), min(n.b,n.a)));
		float hi = max(y, max(max(n.r,n.g), max(n.b,n.a)));
		float span = hi-lo;
		// Suppress sky grain and high-contrast silhouettes. A narrow band
		// of overshoot restores low-contrast mortar and mullions.
		float gain = smoothstep(0.009,0.048,span)*(1.0-smoothstep(0.18,0.46,span));
		float residual = y-dot(n,vec4(0.25));
		float bound = min(0.024, 0.16*span);
		detail = clarity*gain*clamp(residual*0.90,-bound,bound);
	}
	// Split by brightness instead of applying curves to individual
	// channels. Keep dark shop fronts, bright clouds and saturated signs.
	float mid = 4.0*y*(1.0-y);
	float shoulder = 1.0-0.68*smoothstep(0.63,0.94,y);
	float tone = 0.23*mid*(y-0.405)*shoulder;
	float chroma = 1.0-ceiling-headroom;
	float neutral = 1.0-smoothstep(0.10,0.42,chroma);
	float shade = 1.0-smoothstep(0.16,0.53,y);
	float light = smoothstep(0.43,0.83,y);
	vec3 split = shade*vec3(-0.009,0.001,0.017)
		+ light*vec3(0.022,0.004,-0.025)*(0.55+0.65*warm_light);
	split -= vec3(dot(split,LUMA));
	vec3 tint = mid*neutral*split - (rgb-vec3(y))*0.065*smoothstep(0.17,0.45,chroma);
	vec3 delta = vec3(detail+grade*tone)+grade*tint;
	// Scale all channels together at gamut limits to avoid hue shifts.
	float down = max(0.0001,-min(delta.r,min(delta.g,delta.b)));
	float up = max(0.0001,max(delta.r,max(delta.g,delta.b)));
	// Roll off before any one channel hits its limit. A hard clamp
	// flattens the red channel across sunlit clouds.
	float room = max(0.0,min((headroom-0.003)/down,(ceiling-0.003)/up));
	float safe = 1.0;
	if (room < 2.5) {
		float excess = 1.0 - 0.4*room;
		safe = room*(0.4 + 0.5*excess/(excess + 0.5*room));
	}
	COLOR = vec4(rgb+safe*delta,source.a);
}
