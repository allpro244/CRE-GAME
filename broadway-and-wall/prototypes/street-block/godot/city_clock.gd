# The clock the street runs by: seconds, in step with the shaders' TIME, so the lamps
# (signal_lamp.gdshader), the cars (life_flow.gdshader) and the people at the kerb agree.
#
# TIME starts at the first frame and grows by each drawn frame's whole length. A script's delta does not
# (the engine cuts a long frame's short), nor does Time.get_ticks_msec (it began before the first
# frame, and runs on while the window is minimised and nothing is drawn). Measured against TIME read
# back from a shader. An autoload (project.godot), so it counts from the first frame; life.gd adds one
# where there is none, which then runs a fixed amount behind the lamps.
extends Node

static var t := 0.0
static var running := false
static var fixed := false            # the engine runs with --fixed-fps (a tool says so; else it is found out)

var _drawn := 0
var _step := 0.0
var _last := 0
var _deltas := 0.0


func _enter_tree() -> void:
	running = true
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -1000             # before anything that asks it the time
	_drawn = Engine.get_frames_drawn()
	_last = Time.get_ticks_usec()


func _exit_tree() -> void:
	running = false


func _process(delta: float) -> void:
	# the last frame's step counts only if that frame was drawn; this one's as if it will be
	var d := Engine.get_frames_drawn()
	if d == _drawn:
		t -= _step
	_drawn = d
	var now := Time.get_ticks_usec()
	var real := (now - _last) / 1000000.0
	_deltas += delta
	if not fixed and real > 0.25 and delta < 0.1:
		# (the engine cuts a long frame's delta at 0.13 s, never this short: --fixed-fps, where TIME
		# too grows by the delta)
		fixed = true
		t = _deltas - delta
	_step = delta if fixed else real
	_last = now
	t += _step


static func now() -> float:
	return t if running else Time.get_ticks_msec() / 1000.0
