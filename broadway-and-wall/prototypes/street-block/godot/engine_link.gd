# THE NATIVE ENGINE FOR THE PAGE (RUST_PORT_PLAN.md phase 6, PR 2).
#
# The page's engine calls reach engine-gd's BwEngine (engine-rs natively, on its own engine thread) through here:
#   page → here   {t:"eng", id, call, a, b, n, read}   one of the WebAssembly build's calls, with its strings
#   here → page   {t:"eng-r", id, out}                 its answer (the same string WebAssembly answers), or
#                 {t:"eng-r", id, err}                  when there is no native engine
#                 {t:"eng-ready", on}                   on the page's "ready" or "eng-hello": whether it may use the
#                                                       native engine
# On unless Godot is started with --ts-engine, when the extension loaded: the page then keeps its own engine
# (TypeScript, or the WebAssembly switch), as before.
extends RefCounted

var engine = null          # BwEngine, when on
var send: Callable         # shell.gd _send
var send_raw: Callable     # shell.gd _send_raw: a message already written (the engine thread's {t:"eng-r"})
var pending := {}          # BwEngine job id -> the page's id


func _init(sender: Callable, on: bool, raw_sender := Callable()) -> void:
	send = sender
	send_raw = raw_sender
	var loaded := ClassDB.class_exists("BwEngine")
	if on and loaded:
		engine = ClassDB.instantiate("BwEngine")
	# one line at start, always: whether the month will run natively, and if not, why (the first Windows run could not
	# tell "the flag was not given" from "engine_gd did not load"; godot_wry prints "Initialize godot-rust" too)
	print("ENGINE: native engine %s (engine_gd %s, --ts-engine %s)" % ["ON" if engine != null else "off", "loaded" if loaded else "NOT loaded", "not given" if on else "given"])


func ready_message() -> Dictionary:
	return {"t": "eng-ready", "on": engine != null}


func handle(m: Dictionary) -> void:
	if engine == null:
		send.call({"t": "eng-r", "id": m.get("id"), "err": "no native engine"})
		return
	# lane 1: the month ahead, on the second engine thread (CPU_USE_REPORT.md fix 2)
	var jid: int = engine.submit_on(int(m.get("lane", 0)), str(m.get("call", "")), str(m.get("a", "")), str(m.get("b", "")), int(m.get("n", 0)), bool(m.get("read", false)))
	pending[jid] = m.get("id")


# The page's {t:"eng"} message as it came (CPU_USE_REPORT.md fix 4): the engine thread parses it and writes the whole
# answer, so a 36 MB state is never parsed or written here on Godot's main thread. Whether it was taken: not when there
# is no native engine (or no raw sender), when the caller parses it and calls `handle` as before.
func handle_raw(msg: String) -> bool:
	if engine == null or not send_raw.is_valid() or not engine.has_method("submit_raw"):
		return false
	pending[engine.submit_raw(msg)] = null
	return true


# Each frame: the answers the engine thread has finished, back to the page in the order they finished.
func poll() -> void:
	if engine == null or pending.is_empty():
		return
	for p in engine.poll():
		var jid := int(p[0])
		if pending.has(jid):
			if p.size() > 2 and p[2]:
				send_raw.call(p[1])        # the engine thread wrote the {t:"eng-r"} message
			else:
				send.call({"t": "eng-r", "id": pending[jid], "out": p[1]})
			pending.erase(jid)
