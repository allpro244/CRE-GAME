# The eye of walk mode (hero.gd holds one and places it every frame).
#
# The view always points exactly where the mouse says, from straight down to straight up. Only the place it looks
# from changes: over the shoulder on the level, and the more the player looks up the lower and closer behind the
# person it slides, with the person off to the side. A person in the way of the middle of the picture fades before
# they reach it; their shadow stays. First person looks from the head with no body drawn at all.
extends RefCounted

const LOOK_LIMIT := PI / 2.0 - 0.001   # straight up and straight down, and no further: no flip, no spin
const BACK := 3.4          # metres behind the person on the level
const SIDE := 0.85         # and to the right of them
const SHOULDER := 1.6      # height over their feet
const UP_BACK := 1.05      # the same three, looking up
const UP_SIDE := 0.95
const UP_LOW := 0.75
const UP_FULL := 0.96      # radians of looking up (55 degrees) at which the eye is all the way down
const HEAD := 1.68
const FOV := 70.0          # across the picture
const FOV_UP := 82.0
const SKIN := 0.28         # metres kept between the eye and a wall
const CLEAR_DEG := 1.5     # the person is gone when their outline comes this near the middle of the picture
const FADE_DEG := 5.0      # and starts to go here

var hero                   # hero.gd
var first := false         # first person
var zoom := 1.0
var eye := Vector3.ZERO
var body := 1.0            # how much of the person is drawn (0 none)

var _base := Vector3.ZERO  # where the feet are, eased
var _ready := false
var _first := 0.0          # 0 over the shoulder, 1 in the head
var _back := BACK
var _reach := 1.0          # how much of the way from the head to its place the eye gets
var _hand := 1.0           # which shoulder: 1 right, -1 left
var _hand_to := 1.0
var _fov := FOV


func reset() -> void:
	_ready = false


# the mouse wheel: nearer or further
func wheel(nearer: bool) -> void:
	zoom = clampf(zoom * (0.9 if nearer else 1.0 / 0.9), 0.5, 3.0)


static func look(yaw: float, pitch: float) -> Basis:
	return Basis.from_euler(Vector3(clampf(pitch, -LOOK_LIMIT, LOOK_LIMIT), yaw, 0.0))


# 0 on the level or looking down, 1 looking well up
static func raised(pitch: float) -> float:
	return smoothstep(0.0, UP_FULL, pitch)


# where the eye wants to be from the feet, over the right shoulder (hand 1) or the left (-1)
static func offset(yaw: float, pitch: float, back: float, hand: float) -> Vector3:
	var up := raised(pitch)
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	var behind := Vector3(sin(yaw), 0, cos(yaw))
	if pitch < 0.0:
		var along := behind * cos(pitch) + Vector3.UP * -sin(pitch)
		return Vector3(0, SHOULDER, 0) + right * hand * SIDE * back / BACK + along * back
	return Vector3(0, lerpf(SHOULDER, UP_LOW, up), 0) + right * hand * lerpf(SIDE * back / BACK, UP_SIDE, up) \
		+ behind * lerpf(back, minf(back, UP_BACK), up)


# degrees between the middle of the picture and the person's outline, seen from `from`
static func body_angle(from: Vector3, forward: Vector3, feet: Vector3, up := Vector3.UP) -> float:
	var least := 180.0
	for i in 9:
		var to := feet + up * lerpf(0.15, 1.65, i / 8.0) - from
		var d := to.length()
		if d < 0.36:
			return 0.0
		least = minf(least, rad_to_deg(forward.angle_to(to / d) - asin(minf(1.0, 0.34 / d))))
	return maxf(0.0, least)


func place(delta: float, snap: bool) -> void:
	var city = hero.city
	var yaw: float = city.yaw
	var pitch: float = clampf(city.walk_pitch, -LOOK_LIMIT, LOOK_LIMIT)
	var tilted: bool = hero.state in [hero.WALL, hero.SWING]
	var feet: Vector3 = hero.global_transform * Vector3(0, 1.3, 0) - Vector3(0, 1.3, 0) if tilted else hero.at
	var speed: float = hero.vel.length()
	if not _ready or snap:
		_ready = true
		_base = feet
		_first = 1.0 if first else 0.0
		_reach = 1.0
		_back = _want_back(speed)
		_fov = _want_fov(speed, pitch)
	else:
		var h := 1.0 - exp(-delta * 18.0)
		_base.x = lerpf(_base.x, feet.x, h)
		_base.z = lerpf(_base.z, feet.z, h)
		_base.y = lerpf(_base.y, feet.y, 1.0 - exp(-delta * 12.0))      # (kerbs and steps are walked up, not jumped)
		_back = lerpf(_back, _want_back(speed), 1.0 - exp(-delta * 3.0))
		_first = move_toward(_first, 1.0 if first else 0.0, delta * 5.0)
		_fov = lerpf(_fov, _want_fov(speed, pitch), 1.0 - exp(-delta * 9.0))
	var head := _base + Vector3(0, HEAD - 0.15, 0)
	_choose_hand(head, yaw, pitch)
	_hand = _hand_to if snap else move_toward(_hand, _hand_to, delta * 5.0)
	var to := _base + offset(yaw, pitch, _back, _hand)
	# How far along the way from the head to its place the eye can go. A look at both sides sees a corner coming, so
	# the eye is already on its way in when it gets there.
	var hard := _free(head, to)
	var soft := hard
	for a in [-0.35, -0.17, 0.17, 0.35]:
		soft = minf(soft, lerpf(_free(head, head + (to - head).rotated(Vector3.UP, a)), 1.0, absf(a)))
	# a car or a passer-by stands in its place: as far out as there is room before them
	var room := hard
	while room > 0.15 and hero._in_vehicle(head.lerp(to, room)): room -= 0.1
	if snap:
		_reach = minf(soft, room)
	else:
		if room < _reach: _reach = lerpf(_reach, room, 1.0 - exp(-delta * 8.0))
		soft = minf(soft, maxf(room, _reach))
		_reach = lerpf(_reach, soft, 1.0 - exp(-delta * (18.0 if soft < _reach else 4.0)))
	_reach = minf(_reach, hard)
	eye = head.lerp(to, _reach)
	if _first > 0.0:
		eye = eye.lerp(_base + Vector3(0, HEAD, 0), smoothstep(0.0, 1.0, _first))
	eye.y = maxf(eye.y, hero._floor(eye) + 0.3)
	eye.y += _over(eye)
	var view := look(yaw, pitch)
	var cam: Camera3D = city.cam
	cam.global_transform = Transform3D(view, eye)
	cam.fov = _fov
	_fade(view, tilted)


# how far up it goes to look over a car it is at, a little before it gets there
func _over(p: Vector3) -> float:
	var up := 0.0
	for e in hero._props_near(p, 2.0):
		if e.size() < 5 or not e[4]: continue
		var out: float = (e[0] as Vector2).distance_to(Vector2(p.x, p.z)) - float(e[1])
		up = maxf(up, (float(e[2]) + float(e[3]) + SKIN - p.y) * (1.0 - smoothstep(0.1, 0.9, out)))
	return up * (1.0 - _first)


func _want_back(speed: float) -> float:
	# a little further out at speed, never so far that the person is lost in the street
	return minf((BACK + clampf((speed - 8.0) * 0.12, 0.0, 3.2)) * zoom, 8.0 * maxf(zoom, 1.0))


func _want_fov(speed: float, pitch: float) -> float:
	return lerpf(FOV, FOV_UP, raised(pitch)) + clampf((speed - 9.0) * 0.35, 0.0, 9.0) * (1.0 - raised(pitch))


# the other shoulder when a wall is too close on this one
func _choose_hand(head: Vector3, yaw: float, pitch: float) -> void:
	var here := _side_free(head, yaw, pitch, _hand_to)
	if here < 0.95 and _side_free(head, yaw, pitch, -_hand_to) > here + 0.25:
		_hand_to = -_hand_to
	elif _hand_to < 0.0 and _side_free(head, yaw, pitch, 1.0) >= 1.0 and _free(head, head + Vector3(cos(yaw), 0, -sin(yaw)) * 1.8) >= 1.0:
		_hand_to = 1.0


func _side_free(head: Vector3, yaw: float, pitch: float, hand: float) -> float:
	return _free(head, _base + offset(yaw, pitch, _back, hand))


# the share of the way from a to b that is clear of walls, trees and street furniture
func _free(a: Vector3, b: Vector3) -> float:
	var d := b - a
	var l := d.length()
	if l < 1e-3:
		return 1.0
	d /= l
	var most := 1.0
	var leaves: float = hero._leaves(a, d, l + SKIN)
	if leaves < l + SKIN:
		most = clampf((leaves - SKIN) / l, 0.0, 1.0)
	var hit: Dictionary = hero._ray(a, d, l + SKIN * 2.0, true, true)
	if hit.is_empty():
		return most
	# keep the skin square to the wall, so the eye slides along it
	var square := maxf(0.35, absf(d.dot(hit["n"]))) if hit["n"] != Vector3.UP else 1.0
	return minf(most, clampf((float(hit["t"]) - SKIN / square) / l, 0.0, 1.0))


func _fade(view: Basis, tilted: bool) -> void:
	var up: Vector3 = hero.global_transform.basis.y if tilted else Vector3.UP
	var clear := body_angle(eye, -view.z, hero.global_position, up)
	body = smoothstep(CLEAR_DEG, FADE_DEG, clear)
	body *= smoothstep(0.75, 1.25, eye.distance_to(hero.at + Vector3(0, 1.2, 0)))
	body *= 1.0 - smoothstep(0.75, 1.0, raised(hero.city.walk_pitch))
	body *= 1.0 - smoothstep(0.3, 0.9, _first)
	hero.show_body(body)
