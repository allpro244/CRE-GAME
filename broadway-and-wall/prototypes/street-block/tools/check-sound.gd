# Run with --headless --script against a shell-dev project (--audio-driver Dummy). What the town sounds like from a height,
# a street, a park, the shore and a building site, and sound.gd's own run: levels, one piece of music, a big moment, off.
extends SceneTree
const Sound := preload("res://sound.gd")
class Shell extends Node:
	var world = null
	var raising := false
	var walking := false
	var cam: Camera3D
	var atmo = null
	func _flag(_n: String) -> bool: return false
var bad := 0
func ok(name: String, on: bool) -> void:
	print("ok   " if on else "FAIL ", name)
	if not on: bad += 1
class Town extends Node:
	var P := {"ground": {"beach": [{"r": [[0.0, 0.0, 500.0, 0.0, 500.0, 60.0]]}], "park": [{"r": [[900.0, 0.0, 1000.0, 0.0, 1000.0, 80.0]]}]}}
	func _ring2(r: Array) -> PackedVector2Array:
		var out := PackedVector2Array()
		for i in range(0, r.size(), 2): out.append(Vector2(r[i], r[i + 1]))
		return out
func at(d := {}) -> Dictionary:
	var s := {"far": 300.0, "shore": 9999.0, "park": 9999.0, "site": 9999.0, "month": 6, "wet": 0.0, "snowing": false, "snow": 0.0}
	s.merge(d, true)
	return Sound.town(s)
func _initialize() -> void: run.call_deferred()
func run() -> void:
	ok("from high up: the town's hum, no street", at({"far": 1600.0}).high > 0.95 and at({"far": 1600.0}).street == 0.0)
	ok("on the street: the street, no hum", at({"far": 2.0}).street == 1.0 and at({"far": 2.0}).high == 0.0)
	ok("a park in June has birds, in January or rain none", at({"far": 60.0, "park": 0.0}).birds > 0.9 and at({"far": 60.0, "park": 0.0, "month": 1}).birds == 0.0 and at({"far": 60.0, "park": 0.0, "wet": 0.5}).birds == 0.0)
	ok("water at the shore only", at({"far": 60.0, "shore": 10.0}).water > 0.9 and at({"far": 60.0}).water == 0.0)
	ok("a building site near by only", at({"far": 60.0, "site": 20.0}).site > 0.9 and at({"far": 60.0, "site": 800.0}).site == 0.0)
	ok("rain falls, snow does not patter", at({"wet": 0.6}).rain > 0.5 and at({"wet": 0.6, "snowing": true}).rain == 0.0 and at({"snowing": true, "wet": 0.6}).wind > 0.8)
	ok("no wind on a summer street", at({"far": 30.0}).wind == 0.0)
	var h := Shell.new(); root.add_child(h)
	h.cam = Camera3D.new(); h.add_child(h.cam)
	var s: Node = Sound.new(); s.host = h; h.add_child(s)
	await process_frame
	var t := Town.new(); h.add_child(t)
	s.lay(t)
	t.P.erase("ground")     # (as shell.gd does once the town stands)
	ok("the shore and the parks are known once the town stands", s._shore(Vector2(490, 5)) < 45.0 and s._shore(Vector2(900, 900)) > 500.0 and s._park(Vector2(950, 40)) == 0.0 and s._park(Vector2(0, 0)) == 900.0)
	ok("nothing is set up before the page asks", AudioServer.bus_count == 1 and not s.is_processing())
	s.tell({"on": false, "all": 80, "music": 60, "city": 70, "notices": 70, "scene": "title"})
	ok("nor when it is off", AudioServer.bus_count == 1)
	# (a headless window reads as minimized: first the silence behind other windows, then the rest with that switched off)
	s.tell({"on": true})
	await create_timer(1.5).timeout
	ok("behind other windows: silent, and no music begins", s.front == 0.0 and s.playing == "" and s.bus.Music[1] == 0.0)
	s.tell({"behind": true})
	s.next_s = 0.0
	for n in Sound.BEDS + Sound.SHORT + Sound.MUSIC.title + Sound.MUSIC.good + Sound.MUSIC.even + Sound.MUSIC.hard:
		var f = load("res://sound/%s.ogg" % n)
		if not f is AudioStream or f.get_length() < 0.1: ok("a file for " + n, false)
	await create_timer(4.0).timeout
	ok("the title page has its piece", s.playing == "title" and s.music.playing and s.played == ["cool_vibes"])
	ok("the music is where its sliders say", absf(s.bus.Music[1] - 0.64 * 0.36) < 0.01)
	s.cue("opened")
	await create_timer(1.0).timeout
	ok("one that would come late stays away", s.turn == 1 and (func(): s.cue("sale", Time.get_ticks_msec() - 2000); return s.turn == 1).call())
	ok("a big moment pushes the music back", s.gone > 0.0 and s.bus.Music[1] < 0.64 * 0.36 * 0.3)
	s.gone = 0.0
	s.tell({"scene": "play", "mood": "hard"})
	await create_timer(4.0).timeout
	ok("the title's piece ends with the title page", s.playing == "" and not s.music.playing)
	s.next_s = 0.0
	await create_timer(1.5).timeout
	ok("hard times have their own music", s.playing == "play" and s.played[-1] in Sound.MUSIC.hard)
	s.tell({"on": false})
	await create_timer(4.0).timeout
	ok("off: silent, and it stops working", not s.is_processing() and not s.music.playing and s.bus.Music[1] == 0.0)
	print("check-sound: ", "ok" if bad == 0 else "%d FAILED" % bad)
	quit(1 if bad else 0)
