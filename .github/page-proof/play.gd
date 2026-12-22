# The real shell.gd, page, web view and native engine. Only the drawing of the city is left out.
extends "res://shell.gd"
class Town extends Node3D:
	var props = null
	var streets = null
	func set_dyn(_a) -> void: pass
	func set_finishes(_a) -> void: pass
	func set_shop_vacancy(_a) -> void: pass
	func set_detail_lens(_a) -> void: pass
	func rebuild_due_cells(_a = null, _b = null) -> void: pass
	func reflection_field(_a = null) -> void: pass
	var cells_due := {}
	func settle(_ms) -> void: await get_tree().process_frame
var towns := 0
var notes := []
var phase_now := ""
var last_say := 0

func line(s: String) -> void:
	print("[%6.1f] %s" % [Time.get_ticks_msec() / 1000.0, s])
func _load_ahead() -> void: pass
func _ahead_done() -> void: pass
func _apply_city(payload: Dictionary, slice := 0.0) -> void:
	if world == null:
		towns += 1
		line("CITY %d sent and stood up: %d lots" % [towns, payload.get("parcels", []).size()])
		world = Town.new(); add_child(world); C = payload
		for k in ["ground", "linew", "points", "faces"]: C.erase(k)
		return
	var was = world
	await super._apply_city(payload, slice)
	line("CITY sent again: %s" % ("the standing one is kept" if world == was and not was.is_queued_for_deletion() else "BUILT AGAIN"))
func _rebuild_pick() -> void: pass
func _build_owned(_a) -> void: pass
func _build_marks() -> void: pass
func _make_labels() -> void: pass
func _rest_view(_on: bool) -> void: pass
func set_civic_names(_a) -> void: pass
func set_lens_data(_a) -> void: pass
func apply_graphics(_a, _b = {}) -> void: pass
func apply_tier(_t) -> void: pass
func _fly(_b, _o = 0.0) -> void: pass
func _clear_city() -> void:
	line("CLEAR")
	if world: world.queue_free()
	world = null
func _input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed: line("GODOT KEY " + e.as_text())
func _on_ipc_msg(msg: String, m: Dictionary) -> void:
	match str(m.get("t", "")):
		"note": line("PAGE " + msg.left(420)); notes.append(m)
		"phase": phase_now = str(m.get("phase", "")); line("PHASE " + phase_now)
		"game": line("MARK " + msg.left(200))
	super._on_ipc_msg(msg, m)

const KIT := """(()=>{ if (window.__kit) return; window.__kit = 1;
const S = () => window.__store.getState(), say = (o) => window.ipc.postMessage(JSON.stringify({t:'note', ...o}));
const H = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16) + ':' + s.length; };
const C = (v) => Array.isArray(v) ? v.map(C) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, C(v[k])])) : v;
window.__me = window.__me || Math.random().toString(36).slice(2, 7);
window.__busy = (s) => { const t = performance.now(); while (performance.now() - t < s * 1000); look('busy ' + s); };
const look = (why) => { const s = S(), g = s.game; say({ why, phase: s.phase, month: g && g.month, cash: g && Math.round(g.cash), own: g && Object.keys(g.holdings).join(' '), state: g && H(JSON.stringify(C(g))), me: window.__me, said: s.toast && s.toast.text, url: location.href, heap: Math.round(performance.memory.usedJSHeapSize / 1048576) }); };
window.__look = look;
window.__start = () => S().startRun('somewhere', 'hamlet', 'village', undefined, undefined, 4242).then(() => look('started'), (e) => say({ failed: String(e) }));
window.__play = async (n) => { for (let i = 0; i < n; i++) await S().advance({ quiet: true }); look('played ' + n); };
window.__buy = async () => { const l = Object.values(S().game.listings || {}).filter((x) => x.ask).sort((a, b) => a.ask - b.ask)[0]; await S().buy(l.bbl, 'cash', undefined, l.ask); S().setDebtPolicy({ rollMaxJumpBp: 77 }); look('bought ' + l.bbl); };
window.__fill = () => { const a = []; let n = 0; const go = () => { for (let i = 0; i < 25; i++) a.push(Array.from({ length: 125000 }, (_, k) => ({ k }))); if (++n % 16 === 0) say({ heap: Math.round(performance.memory.usedJSHeapSize / 1048576) }); setTimeout(go, 0); }; go(); };
window.__key = () => { document.hasFocus = () => true; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW' })); };
})();"""
func js(s: String) -> void:
	line("DO " + s)
	if web: web.call("eval", KIT + s)
func wait(s: float) -> void: await get_tree().create_timer(s).timeout
func note(why: String, most := 120.0) -> Dictionary:
	for i in int(most * 10):
		for n in notes:
			if str(n.get("why", "")).begins_with(why): notes.erase(n); return n
		await wait(0.1)
	line("NO ANSWER for '%s' in %.0f s" % [why, most])
	return {}
func phase_is(p: String, most: float) -> bool:
	for i in int(most * 10):
		if phase_now == p: return true
		await wait(0.1)
	line("NOT '%s' after %.0f s" % [p, most])
	return false
func kill(how: String) -> void:
	line("KILL " + how); phase_now = ""
	match how:
		"kill": OS.create_process("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "C:\\proof\\p\\kill.ps1", "renderer"])
		"oom": js("window.__fill()")
		"browser": OS.create_process("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "C:\\proof\\p\\kill.ps1", "browser"])
		"crash", "loop": web.call("load_url", "edge://crash")
func _ready() -> void:
	super._ready()
	if page_ok(): story.call_deferred()
func page_ok() -> bool:
	line("web view %s, native engine %s" % ["made" if web else "NOT made: " + status.text, "on" if eng.engine else "OFF"])
	if web and eng.engine: return true
	get_tree().quit(2)
	return false
func story() -> void:
	var how := "kill"
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--how="): how = a.split("=")[1]
	if not await phase_is("menu", 90): get_tree().quit(3); return
	await wait(1)
	js("window.__start()"); await note("started", 180)
	js("window.__play(4)"); await note("played", 120)
	js("window.__buy()"); await note("bought", 60)
	await wait(8)       # (a player reading; the save is written 5 s after a change)
	js("window.__key()"); await wait(0.5)
	js("window.__look('before')")
	var was := await note("before", 20)
	if how == "busy":
		for s in [8, 25, 45]:
			js("window.__busy(%d)" % s); var b := await note("busy", 90)
			line("BUSY %d s: the same page %s, the same game %s, marks sent %d" % [s, b.get("me") == was.me, b.get("state") == was.state, get("page_watch").marks])
		js("setTimeout(() => { const t = performance.now(); while (performance.now() - t < 12000); location.reload(); }, 0)"); phase_now = ""
		line("ITS OWN RELOAD, after 12 s of work: on the menu %s, opened again by the shell %s" % [await phase_is("menu", 60), get("page_watch").opened_again])
		get_tree().quit(); return
	if how == "loop":
		for k in 4:
			kill("crash")
			if k < 3: await phase_is("playing", 60)
		await wait(12)
		line("DIES EVERY TIME: page left closed %s, the player reads: %s" % [web == null, status.text.replace("\n", " / ")])
		get_tree().quit(); return
	if how == "save":
		# the engine's state is not to be trusted (half of a decision was out): the newest save is what is left
		var m: Dictionary = JSON.parse_string(get("game_mark")); m.whole = false; m.good = false
		set("game_mark", JSON.stringify(m)); line("THE MARK NOW " + str(get("game_mark")))
	kill("kill" if how == "save" else how)
	var t := Time.get_ticks_msec()
	var up := await phase_is("playing", 150)
	line("BACK %s, %.1f s after the kill" % [up, (Time.get_ticks_msec() - t) / 1000.0])
	await wait(2)
	js("window.__look('after')")
	var now := await note("after", 20)
	line("SAME GAME %s" % (not now.is_empty() and now.state == was.state and now.month == was.month and now.own == was.own))
	js("window.__key()"); await wait(1)
	js("window.__play(1)"); var on := await note("played", 60)
	line("PLAYS ON %s" % (not on.is_empty() and on.month == was.month + 1))
	if up:
		# and with months out
		await wait(3)
		js("window.__store.getState().advanceUntil()"); await wait(0.25)
		kill("crash"); up = await phase_is("playing", 90); await wait(2)
		js("window.__look('skipped')"); now = await note("skipped", 20)
		line("SKIP CUT SHORT: month %s to %s" % [on.get("month"), now.get("month")])
	line("DONE")
	get_tree().quit()
