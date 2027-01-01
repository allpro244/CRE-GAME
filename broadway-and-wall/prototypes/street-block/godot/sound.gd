# THE GAME'S SOUND: the town's own, music with long rests, and a short sound for what happens to you. New look only; the
# page (src/ui/Sounds.tsx) says how loud, what the market is like and which short sound is due. The files and where they
# come from: sound/sources.json, tools/make-sounds.py; why it is built like this: docs/studio-look/SOUND_PLAN.md.
#
# Nothing is loaded, and nothing here runs, until the page first asks for sound. Every level moves, none jumps.
extends Node

const DIR := "res://sound/"
const BEDS := ["high", "street", "site", "birds", "water", "rain", "wind"]
# the piece is the market's: three kinds of times, and the title page's own
const MUSIC := {"title": ["cool_vibes"], "good": ["samba_isobel", "poppers_and_prosecco", "cool_vibes"],
	"even": ["smooth_lovin", "backed_vibes", "cool_vibes"], "hard": ["past_sadness", "i_knew_a_guy", "night_on_the_docks"]}
const REST := [60.0, 150.0]        # s of the town alone between two pieces
const FIRST := 20.0                # s from the first view of the town to the first piece
const TRIM := {"City": 4.0, "Music": 6.0, "Notices": 6.0}     # dB: a slider at its first setting is a comfortable level
const SHORT := ["signed", "left", "needs", "sale", "loss", "opened", "front", "milestone", "year", "taken", "shock", "over", "error"]
# the big moments: the rest steps back while they sound
const BIG := ["front", "opened", "milestone", "taken", "shock", "over"]
const STEP := 0.25                 # s between two looks at where the camera is
const BEHIND := 0.6                # s without focus before the sound goes (a click from the town to a panel is shorter)

var host: Node                     # shell.gd
var on := false
var level := {"all": 0.0, "music": 0.0, "city": 0.0, "notices": 0.0}
var behind_too := false            # plays on behind another program's window
var scene := ""                    # "title", "play", or none
var mood := "even"
var hush := false                  # a page lies over the town
var page_front := true             # the web view has the keyboard: the town's own window then reads as left
var away_s := 0.0
var front := 1.0
var gone := 0.0                    # s left of a big moment
var still := 0.0                   # s left without music after a shock

var beds := {}                     # name -> AudioStreamPlayer
var gain := {}                     # name -> what it plays at now, 0..1
var want := {}                     # name -> where that is going
var music: AudioStreamPlayer
var music_gain := 0.0
var playing := ""
var played: Array[String] = []
var next_s := 2.0
var shorts: Array[AudioStreamPlayer] = []
var turn := 0
var bus := {}                      # name -> [index, level now]
var dull: AudioEffectLowPassFilter
var asked := {}                    # a file on its way from the disk
var step_s := 0.0
var shore: Array = []              # [PackedVector2Array] points along the water
var parks: Array[Rect2] = []


func _ready() -> void:
	set_process(false)


## {on, all, music, city, notices (0..100), behind, scene, mood, hush, front}: only what changed need be sent.
func tell(m: Dictionary) -> void:
	for k in level: if m.has(k): level[k] = clampf(float(m[k]) / 100.0, 0.0, 1.0)
	behind_too = bool(m.get("behind", behind_too))
	mood = str(m.get("mood", mood))
	hush = bool(m.get("hush", hush))
	page_front = bool(m.get("front", page_front))
	if m.has("scene") and m.scene != scene:
		scene = str(m.scene)
		next_s = 2.0 if scene == "title" else FIRST
	if m.has("on") and bool(m.on) != on:
		on = bool(m.on)
		if on: _begin()
		set_process(true)     # (off: it runs on until all is silent, _process)


func _begin() -> void:
	if not bus.is_empty(): return
	for b in ["Game", "City", "Music", "Notices"]:
		AudioServer.add_bus()
		var i := AudioServer.bus_count - 1
		AudioServer.set_bus_name(i, b)
		AudioServer.set_bus_send(i, "Master" if b == "Game" else "Game")
		AudioServer.set_bus_volume_db(i, 0.0 if b == "Game" else -80.0)
		if b != "Game": bus[b] = [i, 0.0]
	var top := AudioEffectHardLimiter.new()
	top.ceiling_db = -1.0
	AudioServer.add_bus_effect(AudioServer.get_bus_index("Game"), top)
	dull = AudioEffectLowPassFilter.new()
	dull.cutoff_hz = 16000.0
	AudioServer.add_bus_effect(bus.City[0], dull)
	for n in BEDS:
		beds[n] = _player("City")
		gain[n] = 0.0
		want[n] = 0.0
	music = _player("Music")
	music.finished.connect(_music_over)
	for i in 3: shorts.append(_player("Notices"))
	for n in SHORT: _file(n)     # (small, and each has to ring at once)


func _player(to: String) -> AudioStreamPlayer:
	var p := AudioStreamPlayer.new()
	p.bus = to
	add_child(p)
	return p


# A file, when it is there: asked for once, read on another thread.
func _file(n: String) -> AudioStream:
	var path := DIR + n + ".ogg"
	if not asked.has(n):
		asked[n] = ResourceLoader.load_threaded_request(path) == OK
	if not asked[n]: return null
	if asked[n] is AudioStream: return asked[n]
	match ResourceLoader.load_threaded_get_status(path):
		ResourceLoader.THREAD_LOAD_LOADED: asked[n] = ResourceLoader.load_threaded_get(path)
		ResourceLoader.THREAD_LOAD_IN_PROGRESS: return null
		_:
			asked[n] = false
			push_warning("sound: %s is missing" % path)
			return null
	return asked[n]


func _process(delta: float) -> void:
	delta = minf(delta, 0.1)
	_in_front(delta)
	step_s -= delta
	if step_s <= 0.0:
		step_s = STEP
		_listen()
	gone = maxf(0.0, gone - delta)
	still = maxf(0.0, still - delta)
	_beds(delta)
	_music(delta)
	var open: float = front if on else 0.0
	_bus("City", open * level.all * level.city, 0.4 if hush else 1.0, 0.56 if gone > 0.0 else 1.0, delta)
	_bus("Music", open * level.all * level.music, 1.0, 0.25 if gone > 0.0 else 1.0, delta)
	_bus("Notices", open * level.all * level.notices, 1.0, 1.0, delta)
	var cut := 1100.0 if hush else 16000.0
	if absf(dull.cutoff_hz - cut) > 1.0: dull.cutoff_hz = exp(move_toward(log(dull.cutoff_hz), log(cut), delta * 7.0))
	if not on and bus.values().all(func(b): return b[1] <= 0.0):
		for p in beds.values() + [music]: p.stop()
		for n in gain: gain[n] = 0.0
		playing = ""
		set_process(false)


# A slider is heard as it is set: half way is a quarter of the strength. `aside`: a page over the town; `back`: a big moment.
func _bus(n: String, slider: float, aside: float, back: float, delta: float) -> void:
	var b: Array = bus[n]
	var to := slider * slider * aside * back
	if is_equal_approx(b[1], to): return
	b[1] = move_toward(b[1], to, delta * 2.5)
	AudioServer.set_bus_volume_db(b[0], linear_to_db(maxf(b[1], 0.0001)) + TRIM[n])


# Behind another program's window there is silence, and the music stands still. The panels are a window of their own inside
# this one: with a click on a panel this window reads as left, and the page says that it has it (Sounds.tsx).
func _in_front(delta: float) -> void:
	var w := get_window()
	var here := behind_too or page_front or w.has_focus()
	if w.mode == Window.MODE_MINIMIZED and not behind_too: here = false
	away_s = 0.0 if here else away_s + delta
	front = move_toward(front, 1.0 if away_s < BEHIND else 0.0, delta * 2.5)


# ------------------------------------------------------------------------------------------------------------- the town
# Where the camera looks, and what is near it there.
func _listen() -> void:
	var w = host.world
	if scene != "play" or w == null or host.raising:
		for n in BEDS: want[n] = 0.0
		return
	var at: Vector3 = host.cam.global_position
	var far := maxf(at.y, 1.0)
	if at.y > 30.0:
		var ahead: Vector3 = -host.cam.global_basis.z
		far = clampf(at.y / maxf(0.05, -ahead.y), at.y, 3000.0)
		at += ahead * far
	var here := Vector2(at.x, -at.z)
	var sky: Dictionary = host.atmo.game_sky if host.atmo else {}
	want = town({"far": far, "shore": _shore(here), "park": _park(here), "site": _site(here), "month": int(sky.get("month", 6)),
		"wet": float(sky.get("precipitation", 0.0)), "snowing": str(sky.get("weather", "")) == "snow", "snow": float(sky.get("snow", 0.0))})


## What is heard from `far` metres away of a place so near to the shore, a park and a building site. Pure: tools/check-sound.gd.
static func town(s: Dictionary) -> Dictionary:
	var low := func(from: float, to: float) -> float: return 1.0 - smoothstep(from, to, s.far)
	var falls: bool = s.wet > 0.0
	var winter: bool = s.month >= 11 or s.month <= 3
	return {
		"high": smoothstep(120.0, 800.0, s.far),
		"street": low.call(110.0, 520.0) * (0.5 if s.snow > 0.35 else 1.0) * (0.45 if s.park <= 0.0 else 1.0),
		"site": low.call(160.0, 720.0) * (1.0 - smoothstep(40.0, 420.0, s.site)),
		"birds": 0.0 if falls or s.month < 4 or s.month > 9 else low.call(80.0, 320.0) * (1.0 - smoothstep(0.0, 90.0, s.park)),
		"water": low.call(260.0, 1100.0) * (1.0 - smoothstep(30.0, 340.0, s.shore)),
		"rain": 0.0 if not falls or s.snowing else (0.45 + 0.55 * minf(1.0, s.wet / 0.7)) * (0.55 + 0.45 * low.call(200.0, 1500.0)),
		"wind": maxf(0.9 if s.snowing else 0.55 if winter else 0.0, 0.5 * smoothstep(1100.0, 2400.0, s.far)),
	}


## Where the water and the parks are. shell.gd asks for it as a town goes up: it lets go of the ground's outlines afterwards.
func lay(w: Node) -> void:
	shore.clear(); parks.clear()
	for kind in ["beach", "seawall", "rock", "marsh", "esplanade"]:
		for poly in w.P.ground.get(kind, []):
			var line := PackedVector2Array()
			for p in w._ring2(poly["r"][0]): if line.is_empty() or line[-1].distance_squared_to(p) > 1600.0: line.append(p)
			shore.append([_box(line), line])
	for poly in w.P.ground.get("park", []): parks.append(_box(w._ring2(poly["r"][0])))


static func _box(r: PackedVector2Array) -> Rect2:
	var b := Rect2(r[0], Vector2.ZERO)
	for p in r: b = b.expand(p)
	return b


static func _to(b: Rect2, p: Vector2) -> float: return p.distance_to(p.clamp(b.position, b.end))


func _shore(p: Vector2) -> float:
	var best := 9999.0
	for s in shore:
		if _to(s[0], p) < best:
			for q in s[1]: best = minf(best, p.distance_to(q))
	return best


func _park(p: Vector2) -> float:
	var best := 9999.0
	for b in parks: best = minf(best, _to(b, p))
	return best


func _site(p: Vector2) -> float:
	var best := 9999.0
	for j in host.world.sites.jobs.values():
		if not j.get("stopped", false) and not j.lot.is_empty(): best = minf(best, p.distance_to(j.lot[0]))
	return best


func _beds(delta: float) -> void:
	for n in BEDS:
		var to: float = want.get(n, 0.0)
		if gain[n] <= 0.0 and to <= 0.01: continue
		var p: AudioStreamPlayer = beds[n]
		if not p.playing:
			var s := _file(n)
			if s == null: continue
			s.loop = true
			p.stream = s
			p.volume_db = -80.0
			p.play(randf() * s.get_length())     # (never the same opening)
		gain[n] = move_toward(gain[n], to, delta * 0.8)
		if gain[n] <= 0.005 and to <= 0.01:
			gain[n] = 0.0
			p.stop()
		else: p.volume_db = linear_to_db(gain[n])


# ------------------------------------------------------------------------------------------------------------- the music
func _music(delta: float) -> void:
	var list: Array = MUSIC.get("title" if scene == "title" else mood, MUSIC.even)
	var left: bool = scene == "" or not on or (playing != "" and (scene == "title") != (playing == "title"))
	var to := 0.0 if left or still > 0.0 else 0.35 if host.walking else 1.0
	music.stream_paused = front <= 0.0
	if playing != "":
		music_gain = move_toward(music_gain, to, delta * 0.5)
		music.volume_db = linear_to_db(maxf(music_gain, 0.0001))
		if music_gain <= 0.0 and to <= 0.0:
			music.stop()
			playing = ""
			next_s = maxf(next_s, still + FIRST if still > 0.0 else 0.0)
		return
	if left or front <= 0.0 or gone > 0.0 or still > 0.0 or level.music <= 0.0: return
	next_s -= delta
	if next_s > 0.0: return
	var fresh := list.filter(func(n): return not played.has(n))
	if fresh.is_empty(): fresh = list
	var n: String = fresh.pick_random()
	var s := _file(n)
	if s == null: return     # (on its way: asked again at the next frame)
	music.stream = s
	music_gain = 0.0
	music.play()
	playing = "title" if scene == "title" else "play"
	played.append(n)
	if played.size() > 2: played.pop_front()
	_log("MUSIC " + n)


func _music_over() -> void:
	playing = ""
	next_s = randf_range(REST[0], REST[1])


# ------------------------------------------------------------------------------------------------------------- the short ones
func cue(n: String, at := Time.get_ticks_msec()) -> void:
	if not on or front <= 0.0 or level.notices <= 0.0 or Time.get_ticks_msec() - at > 1500: return     # (late is worse than not at all)
	var s := _file(n)
	if s == null:
		if asked[n]: get_tree().create_timer(0.05).timeout.connect(cue.bind(n, at))
		return
	var p := shorts[turn]
	turn = (turn + 1) % shorts.size()
	p.stream = s
	p.play()
	if n in BIG: gone = s.get_length()
	if n == "shock" or n == "over": still = 30.0
	_log("SOUND " + n)


func _log(line: String) -> void:
	if host.has_method("_flag") and host._flag("--ipc-log"): print(line)
