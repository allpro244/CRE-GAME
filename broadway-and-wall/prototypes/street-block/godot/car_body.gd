# One car's motion: its own model, no physics engine (why: DRIVING.md, "Why not Godot's own").
#
# The body slides and turns over the ground as one rigid thing (three ways of moving: along, across, and turning) and
# rides on four wheels (up and down, nose dip, lean). Each wheel has a spring and a damper to the body, a tyre that
# gives under it, its own spin, and a grip that depends on how much weight is on it and how far it slips. Everything
# the driver feels comes out of those: weight going forward under the brakes, the inside wheels going light in a bend,
# the rear stepping out when the handbrake locks it. It cannot roll over or leave the street: it has no such motion.
#
# It runs at one fixed step whatever the frame rate, and a frame draws between the last two steps (pose).
# Frame: Godot's ground, x and z. Yaw 0 looks along -z and grows to the left, as the camera's does.
extends RefCounted

const STEP := 1.0 / 240.0
const G := 9.81
const AIR := 1.2            # kg/m3
const SLOW := 3.0           # m/s under which slip is measured against this speed, so a standing car stands still
const SHAPE := 1.5          # how the grip falls off past its peak: 0.85 of it is left in a slide, 0.71 with a wheel locked
const PEAK := 2.6           # and how far past a gentle slip that peak is
const LEAN_MOST := 0.16     # radians: the bump stops
const DIP_MOST := 0.12

var k := {}                 # this kind's figures (car_kinds.gd)

# the body
var p := Vector2.ZERO       # over the ground, the middle of its weight
var yaw := 0.0
var v := Vector2.ZERO       # m/s
var w := 0.0                # turning, radians a second, left positive
var heave := 0.0            # metres up from standing still on a level street
var pitch := 0.0            # nose up
var roll := 0.0             # leaning right
var heave_v := 0.0
var pitch_v := 0.0
var roll_v := 0.0
# the wheels: front left, front right, rear left, rear right
var hub := PackedFloat64Array([0, 0, 0, 0])      # metres up from a level street
var hub_v := PackedFloat64Array([0, 0, 0, 0])
var spin := PackedFloat64Array([0, 0, 0, 0])     # radians a second
var turned := PackedFloat64Array([0, 0, 0, 0])   # radians turned so far, for drawing
var ground := PackedFloat64Array([0, 0, 0, 0])   # the street's height under each, eased over the tyre's own length
var load_ := PackedFloat64Array([0, 0, 0, 0])    # newtons on the ground
# A mixer's two rear axles share a beam that tips: the body rides on the middle of the two, and each wheel on its own bit of street.
# The heights under the near left and right and the far left and right; above that middle, now and a step ago.
var pair := PackedFloat64Array([0, 0, 0, 0])
var _tip := Vector4.ZERO
var _tip_was := Vector4.ZERO
var slip := PackedFloat64Array([0, 0, 0, 0])     # how far past its grip: 1 is the peak
var side := PackedFloat64Array([0, 0, 0, 0])     # the tyre's sideways give (it builds up over a short roll)
var wheel_angle := 0.0      # the front wheels, left positive

# what the driver asks for (drive.gd sets these between steps)
var gas := 0.0              # 0 to 1
var brake := 0.0
var steer := 0.0            # -1 right to 1 left
var hand := false           # the handbrake
var back := false           # in reverse

# the engine
var gear := 1
var rpm := 800.0
var shift_t := 0.0

var ground_at := Callable() # (x, z) -> the street's height there; none: level
var forward := 0.0          # m/s along the car, and across it
var across := 0.0
var steps := 0

var _gas := 0.0
var _brake := 0.0
var _steer := 0.0
var _steer_v := 0.0
# worked out once from the figures
var _a := PackedFloat64Array([0, 0, 0, 0])       # each wheel ahead of the weight, and to its right
var _b := PackedFloat64Array([0, 0, 0, 0])
var _rest := PackedFloat64Array([0, 0, 0, 0])
var _spring := PackedFloat64Array([0, 0, 0, 0])
var _damp := PackedFloat64Array([0, 0, 0, 0])
var _sway := PackedFloat64Array([0, 0])
var _tyre_k := 2.0e5
var _hub_m := 40.0
var _hub_i := 1.2
var _turn_i := 2500.0
var _pitch_i := 2500.0
var _roll_i := 600.0
var _ease := 0.16           # the slip angle (radians) at which a tyre grips most
var _ease_f := 0.18
var _lock := 0.6            # the most the front wheels turn (as one wheel in the middle)
var weight_at := 0.0        # the weight ahead of the model's middle
# the step before, to draw between
var _was := PackedFloat64Array()
var _now := PackedFloat64Array()


func setup(kind: Dictionary) -> void:
	k = kind
	var m: float = k["mass"]
	var wb: float = k["wheelbase"]
	var fr: float = k["front"]                   # the share of the weight on the front wheels
	var ahead: float = wb * (1.0 - fr)           # the weight's middle behind the front axle
	weight_at = float(k["axle"]) - ahead
	var half: float = float(k["track"]) * 0.5
	for i in 4:
		_a[i] = ahead if i < 2 else ahead - wb
		_b[i] = -half if i % 2 == 0 else half
	_hub_m = k["hub"]
	var body := m - 4.0 * _hub_m
	for i in 4:
		var on: float = body * (fr if i < 2 else 1.0 - fr) * 0.5
		_rest[i] = on * G
		var f: float = TAU * float(k["bounce"][0 if i < 2 else 1])
		_spring[i] = f * f * on
		_damp[i] = 2.0 * float(k["damping"]) * f * on
	# the sway bars: what is left of the lean the real car shows, after its springs have had their share
	var lean: float = deg_to_rad(float(k["lean"]))          # radians at one g sideways
	var need: float = body * G * float(k["tall"]) / lean
	var have := 0.0
	for i in 4: have += _spring[i] * half * half
	var bar := maxf(0.0, need - have) / (4.0 * half * half)
	_sway[0] = bar * 2.0 * float(k["bar"])
	_sway[1] = bar * 2.0 * (1.0 - float(k["bar"]))
	_tyre_k = k["tyre_k"]
	var r: float = k["wheel"]
	_hub_i = 0.7 * float(k["rim"]) * r * r
	_turn_i = m * ahead * (wb - ahead) * float(k["yaw_i"])      # (mass times the two axles' distances: 1.0 to 1.03 of it measured, SAE 1999-01-1336)
	_pitch_i = _turn_i * 0.95
	_roll_i = body * pow(0.36 * float(k["wide"]), 2.0) + body * pow(0.2 * float(k["tall"]), 2.0)
	# full lock from the turning circle on the maker's sheet, which the outer front wheel draws
	var outer: float = float(k["circle"]) * 0.5
	var inner := sqrt(maxf(outer * outer - wb * wb, 1.0)) - half
	_lock = atan(wb / inner)
	_ease = atan(PEAK * float(k["hold"]) / float(k["stiff_y"]))
	_ease_f = atan(PEAK * float(k["hold"]) / (float(k["stiff_y"]) * float(k["front_give"])))
	place(p, yaw)


# stand still at `at`, facing `heading`
func place(at: Vector2, heading: float, speed := 0.0) -> void:
	p = at
	yaw = heading
	v = fwd() * speed
	w = 0.0
	heave = 0.0; pitch = 0.0; roll = 0.0
	heave_v = 0.0; pitch_v = 0.0; roll_v = 0.0
	forward = speed; across = 0.0
	_gas = 0.0; _brake = 0.0; _steer = 0.0; _steer_v = 0.0
	wheel_angle = 0.0
	back = false
	shift_t = 0.0
	var mean := 0.0
	for i in 4:
		var q := wheel_place(i)
		ground[i] = float(ground_at.call(q.x, q.y)) if ground_at.is_valid() else 0.0
		if i > 1 and k.has("twin"): _two(i, INF)
		hub[i] = ground[i]
		hub_v[i] = 0.0
		spin[i] = speed / float(k["wheel"])
		side[i] = 0.0
		load_[i] = _rest[i] + _hub_m * G
		slip[i] = 0.0
		mean += ground[i] * 0.25
	heave = mean
	gear = 1
	while gear < k["gears"].size() and _rpm_in(gear) > float(k["rpm"]) * 0.55:
		gear += 1
	_note(); _was = _now.duplicate()
	_tip_was = _tip


# the street under both of a side's rear wheels, which climb it as one does by `most` at a time
func _two(i: int, most: float) -> void:
	var t: float = k["twin"]
	for far in 2:
		var q := p + fwd() * (_a[i] + (-t if far else t)) + right() * _b[i]
		var j := i - 2 + far * 2
		pair[j] = move_toward(pair[j], float(ground_at.call(q.x, q.y)) if ground_at.is_valid() else 0.0, most)
	ground[i] = (pair[i - 2] + pair[i]) * 0.5
	_tip[i - 2] = pair[i - 2] - ground[i]
	_tip[i] = pair[i] - ground[i]


func fwd() -> Vector2:
	return Vector2(-sin(yaw), -cos(yaw))


func right() -> Vector2:
	return Vector2(cos(yaw), -sin(yaw))


func wheel_place(i: int) -> Vector2:
	return p + fwd() * _a[i] + right() * _b[i]


# the middle of the model (and of the box that hits things)
func middle() -> Vector2:
	return p - fwd() * weight_at


func speed() -> float:
	return v.length()


func lock() -> float:
	return _lock


func _rpm_in(g: int) -> float:
	return absf(forward) / float(k["wheel"]) * float(k["gears"][g - 1]) * float(k["final"]) * 60.0 / TAU


# ------------------------------------------------------------------ one step

func step() -> void:
	var dt := STEP
	steps += 1
	_was = _now.duplicate()
	_tip_was = _tip
	var f := fwd()
	var s := right()
	var m: float = k["mass"]
	var r: float = k["wheel"]
	forward = v.dot(f)
	across = v.dot(s)
	_driver(dt)

	# ---- the springs, the sway bars and the tyres' own give, up and down
	var lift := 0.0
	var tip := 0.0
	var tilt := 0.0
	var moved: float = (absf(forward) + absf(across)) * dt
	for i in 4:
		# the street under the wheel: a round tyre climbs a kerb over its own length, not at a stroke
		if ground_at.is_valid() and (moved > 1e-5 or steps < 4):
			if i > 1 and k.has("twin"):
				_two(i, moved * 0.55 + 0.0002)
				continue
			var q := p + f * _a[i] + s * _b[i]
			var g := float(ground_at.call(q.x, q.y))
			ground[i] = move_toward(ground[i], g, moved * 0.55 + 0.0002)
	for i in 4:
		var at: float = heave + _a[i] * pitch - _b[i] * roll
		var at_v: float = heave_v + _a[i] * pitch_v - _b[i] * roll_v
		var ax := 0 if i < 2 else 2
		var other: int = ax + 1 if i == ax else ax
		var press: float = hub[i] - at                     # the spring shorter than at rest
		var push: float = _rest[i] + _spring[i] * press + _damp[i] * (hub_v[i] - at_v) * (1.0 if hub_v[i] > at_v else 1.35)
		push += _sway[0 if i < 2 else 1] * ((hub[i] - at) - (hub[other] - (heave + _a[other] * pitch - _b[other] * roll))) * 0.5
		var stop: float = k["travel"]
		if press > stop: push += (press - stop) * _spring[i] * 8.0
		elif press < -stop: push = maxf(0.0, push + (press + stop) * _spring[i] * 4.0)
		var on: float = _rest[i] + _hub_m * G + _tyre_k * (ground[i] - hub[i]) - 0.06 * sqrt(_tyre_k * _hub_m) * hub_v[i]
		load_[i] = maxf(0.0, on)
		hub_v[i] += (load_[i] - _hub_m * G - push) / _hub_m * dt
		lift += push
		tip += push * _a[i]
		tilt -= push * _b[i]

	# ---- the tyres on the street
	var along := 0.0
	var acr := 0.0
	var turn := 0.0
	var mu_a: float = k["grip"]
	var mu_b: float = k["hold"]
	var wb: float = k["wheelbase"]
	var half: float = float(k["track"]) * 0.5
	# inner and outer wheel each square to the same middle (Ackermann)
	var t := tan(wheel_angle)
	var steer_l := atan(t * wb / (wb - t * half))
	var steer_r := atan(t * wb / (wb + t * half))
	var pull := _engine(dt)
	var hold: float = k["brake"]
	for i in 4:
		var front := i < 2
		var d := 0.0
		if front: d = steer_l if i == 0 else steer_r
		var cd := cos(d)
		var sd := sin(d)
		var va := forward + w * _b[i]
		var vb := across - w * _a[i]
		var u := va * cd - vb * sd
		var x := va * sd + vb * cd
		var load: float = load_[i]
		var still := maxf(absf(u), SLOW)
		side[i] += (x / still - side[i]) * (1.0 - exp(-(absf(u) + 4.0) * dt / float(k["relax"])))
		var rest: float = _rest[i] + _hub_m * G
		# a tyre pressed harder grips harder, but less so for each newton
		var tired := (1.0 - float(k["load_loss"]) * (load / rest - 1.0)) * load
		var cap := mu_a * tired
		var cap_b := mu_b * tired
		var inertia: float = _hub_i
		var drive: float = pull * float(k["drive"][0 if front else 1]) * 0.5
		if drive != 0.0 or float(k["drive"][0 if front else 1]) > 0.0:
			inertia += 0.07 * pow(float(k["gears"][gear - 1]) * float(k["final"]), 2.0) * float(k["fly"])
		if cap < 1.0:
			spin[i] += drive / inertia * dt
			slip[i] = 0.0
			turned[i] += spin[i] * dt
			continue
		var cx: float = float(k["stiff_x"]) * load
		var cy: float = float(k["stiff_y"]) * load * (float(k["front_give"]) if front else 1.0)
		var sx := (spin[i] * r - u) / still * cx / cap
		var sy: float = side[i] * cy / cap_b
		var far := sqrt(sx * sx + sy * sy)
		var share := 1.0 if far < 1e-4 else sin(SHAPE * atan(far / SHAPE)) / far
		slip[i] = far / PEAK
		var fy := -cap_b * share * sy
		# brakes: all four share the work by the weight on them, and hold each tyre just short of locking (ABS)
		var left := cap * sqrt(maxf(1.0 - fy * fy / (cap_b * cap_b), 0.06))
		var stop: float = minf(_brake * hold * m * G * (load / (m * G)) * r, left * r * 0.97)
		if hand and not front: stop = cap * r * 1.6
		# and the engine is held back once a tyre it drives lets go (not on the handbrake)
		if not hand: drive = clampf(drive, -left * r * float(k["spin"]), left * r * float(k["spin"]))
		# the wheel's spin and its grip depend on each other: solved together, so it is steady at any speed
		var ks := share * cx / still
		var lower := inertia + dt * r * r * ks
		var sp: float = (inertia * spin[i] + dt * (drive + r * ks * u)) / lower
		sp = move_toward(sp, 0.0, dt * (stop + 0.011 * load * r) / lower)
		var fx := clampf(ks * (sp * r - u), -cap, cap)
		spin[i] = sp
		turned[i] = fposmod(turned[i] + sp * dt, TAU * 64.0)
		var fa := fx * cd + fy * sd
		var fb := -fx * sd + fy * cd
		along += fa
		acr += fb
		turn += fa * _b[i] - fb * _a[i]

	# ---- the body
	var tall: float = k["tall"]
	var body := m - 4.0 * _hub_m
	heave_v += (lift / body - G) * dt
	pitch_v += (tip + along * tall) / _pitch_i * dt
	roll_v += (tilt - acr * tall) / _roll_i * dt
	var drag: float = 0.5 * AIR * float(k["cda"]) * v.length()
	v += (f * along + s * acr - v * drag) / m * dt
	w += turn / _turn_i * dt
	# a car that turns faster than its tyres can carry it round is held back, as its stability control would, unless the
	# handbrake is on: a slide starts when it is asked for, and ends
	if not hand and forward > 4.0:
		var most := minf(absf(forward * tan(wheel_angle) / (float(k["wheelbase"]) * (1.0 + forward * forward / 484.0))) + 0.1, 0.97 * mu_b * G / forward) + 0.05
		if absf(w) > most: w = move_toward(w, signf(w) * most, (absf(w) - most) * float(k["calm"]) * dt)
	if _gas < 0.01 and v.length_squared() < 0.0016 and absf(w) < 0.01:
		v = Vector2.ZERO; w = 0.0
	p += v * dt
	yaw += w * dt
	heave += heave_v * dt
	pitch += pitch_v * dt
	roll += roll_v * dt
	if absf(pitch) > DIP_MOST: pitch = clampf(pitch, -DIP_MOST, DIP_MOST); pitch_v = 0.0
	if absf(roll) > LEAN_MOST: roll = clampf(roll, -LEAN_MOST, LEAN_MOST); roll_v = 0.0
	for i in 4:
		hub[i] += hub_v[i] * dt
	_note()


# the driver's feet and hands: nothing goes on or off at a stroke, and the wheel is calmer the faster the car goes
func _driver(dt: float) -> void:
	_gas = move_toward(_gas, gas, dt / (0.16 if gas > _gas else 0.08))
	_brake = move_toward(_brake, brake, dt / (0.14 if brake > _brake else 0.08))
	# (back to the middle, or over to the other side, quicker than out)
	var quick: float = float(k["hands"]) / (1.0 + absf(forward) * 0.022) * (1.0 if absf(steer) > absf(_steer) and steer * _steer >= 0.0 else 1.5)
	_steer_v += ((steer - _steer) * quick * quick - 2.0 * quick * _steer_v) * dt
	_steer += _steer_v * dt
	# the most the wheels turn: full lock when slow, and at speed what the front tyres can still use
	var u := maxf(absf(forward), 0.1)
	var most := minf(_lock, atan(float(k["wheelbase"]) * float(k["hold"]) * G / (u * u)) * 0.9 + _ease * 0.62)
	var want := _steer * most
	# hands light on the wheel: in a slide the front wheels turn towards where the car is going, as they do by themselves
	if forward > 4.0:
		var going := atan2(w * _a[2] - across, forward)
		want += (going - clampf(going, -_ease * 0.55, _ease * 0.55)) * 0.85
		# and never past the angle at which the front tyres grip most, counted from the way they are travelling: more only scrubs
		var nose := atan2(w * _a[0] - across, forward)
		want = lerpf(want, clampf(want, nose - _ease_f, nose + _ease_f), clampf((forward - 4.0) * 0.25, 0.0, 1.0))
	wheel_angle = clampf(want, -_lock, _lock)


# ------------------------------------------------------------------ the engine

# newton metres at the driven wheels together
func _engine(dt: float) -> float:
	var gears: Array = k["gears"]
	var final: float = k["final"]
	var idle: float = k["idle"]
	var top: float = k["redline"]
	var at := 0.0
	var share: Array = k["drive"]
	at += (spin[0] + spin[1]) * 0.5 * float(share[0]) + (spin[2] + spin[3]) * 0.5 * float(share[1])
	if back:
		gear = 1
		shift_t = 0.0
		var ratio: float = float(k["reverse"]) * final
		rpm = maxf(absf(at) * ratio * 60.0 / TAU, idle + _gas * 900.0)
		if forward < -float(k["back_speed"]): return 0.0
		return -_gas * torque(rpm) * ratio * 0.9 if _gas > 0.0 else -signf(at) * _drag_of(rpm) * ratio * 0.5
	var wheel_rpm: float = absf(at) * final * 60.0 / TAU
	if shift_t > 0.0:
		shift_t -= dt
	else:
		var up := lerpf(float(k["easy"]), minf(float(k["rpm"]) * 1.04, top * 0.97), _gas * _gas)
		if gear < gears.size() and wheel_rpm * float(gears[gear - 1]) > up:
			gear += 1
			shift_t = k["shift"]
		elif gear > 1 and wheel_rpm * float(gears[gear - 2]) < up * 0.8:
			gear -= 1
			shift_t = float(k["shift"]) * 0.6
	var ratio: float = float(gears[gear - 1]) * final
	var locked := wheel_rpm * float(gears[gear - 1])
	# pulling away, the converter lets the engine run ahead of the wheels and multiplies what it gives
	var free := lerpf(idle, float(k["stall"]), _gas)
	rpm = lerpf(rpm, maxf(locked, free), 1.0 - exp(-dt * 14.0))
	var more := 1.0 + 0.8 * clampf(1.0 - locked / free, 0.0, 1.0)
	if locked > top or forward > float(k["top"]):
		return 0.0
	if _gas > 0.0:
		return _gas * torque(maxf(locked, free)) * more * ratio * float(k["through"]) * (0.35 if shift_t > 0.0 else 1.0)
	return -_drag_of(locked) * ratio if forward > 1.0 else 0.0


# what the engine gives at full throttle: a flat top, then the power limit
func torque(at: float) -> float:
	var most: float = k["torque"]
	var low: float = k["low"]                 # revs where the full torque starts
	var t := most * clampf(0.6 + 0.4 * at / low, 0.0, 1.0)
	return minf(t, float(k["power"]) / maxf(at * TAU / 60.0, 1.0)) if at <= float(k["rpm"]) \
		else float(k["power"]) / (at * TAU / 60.0) * clampf(1.0 - 1.5 * (at / float(k["rpm"]) - 1.0), 0.0, 1.0)


func _drag_of(at: float) -> float:
	return float(k["torque"]) * 0.12 * clampf((at - float(k["idle"])) / float(k["rpm"]), 0.0, 1.0)


# ------------------------------------------------------------------ hits

# a push of j (newton seconds) at a place on the body, `up` metres over the weight's middle
func hit(at: Vector2, j: Vector2, up := 0.0) -> void:
	v += j / float(k["mass"])
	var d := at - p
	# (turning left is from x towards -z, so the lever's sign is the other way round from a page's)
	w += (d.y * j.x - d.x * j.y) / _turn_i
	pitch_v += clampf(j.dot(fwd()) * -up / _pitch_i, -0.9, 0.9)
	roll_v += clampf(j.dot(right()) * up / _roll_i, -1.2, 1.2)


# how hard it is to push away at `at` along n: what a push of one does to the speed there
func give(at: Vector2, n: Vector2) -> float:
	var d := at - p
	var arm := d.y * n.x - d.x * n.y
	return 1.0 / float(k["mass"]) + arm * arm / _turn_i


# the speed of the body at a place on it
func speed_at(at: Vector2) -> Vector2:
	var d := at - p
	return v + Vector2(d.y, -d.x) * w


# ------------------------------------------------------------------ drawing

func _note() -> void:
	_now = PackedFloat64Array([p.x, p.y, yaw, heave, pitch, roll, wheel_angle,
		hub[0], hub[1], hub[2], hub[3], turned[0], turned[1], turned[2], turned[3]])


# forget the step before: after a move that is not driving
func settle() -> void:
	_note(); _was = _now.duplicate()
	_tip_was = _tip


# Where the model stands `part` of the way (0 to 1) from the last step but one to the last: [the model's place in the
# world, how far each wheel stands up in its arch, how far each has turned, the front wheels' angle]
func pose(part: float) -> Array:
	var q := PackedFloat64Array()
	q.resize(15)
	for i in 15:
		q[i] = lerpf(_was[i], _now[i], part)
	for i in range(11, 15):                     # (the count of turns starts again now and then)
		if absf(_now[i] - _was[i]) > PI * 32.0: q[i] = _now[i]
	var tall: float = k["tall"]
	var b := Basis(Vector3.UP, q[2]) * Basis(Vector3.RIGHT, q[4]) * Basis(Vector3.BACK, -q[5])
	var at := Vector3(q[0], tall + q[3], q[1]) - b * Vector3(0, tall, -weight_at)
	var up := Vector4.ZERO
	for i in 4:
		up[i] = q[7 + i] - (q[3] + _a[i] * q[4] - _b[i] * q[5])
	return [Transform3D(b, at), up, Vector4(q[11], q[12], q[13], q[14]), q[6], _tip_was.lerp(_tip, part)]
