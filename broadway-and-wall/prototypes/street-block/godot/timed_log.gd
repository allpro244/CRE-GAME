# THE LOG WITH THE CLOCK ON EVERY LINE (crash_report.gd). Godot's own log has no times, so nothing in it says when a
# freeze began. Godot hands each line it logs to this as well, from whichever thread it is on, and it goes to the
# session's own file at once: what was said before a crash is there after it. Nothing here may print: that would come
# straight back. (Never taken off again: another thread could be in the middle of a line. `close` ends it.)
extends Logger

const FULL := 16 << 20        # bytes: then the rest is only in Godot's own log
const LONG := 4000            # letters of one line

var gate := Mutex.new()
var file: FileAccess
var last := ""
var last_at := 0
var again := 0                # how often `last` came again: an error every frame is one line a second


func open(path: String) -> void:
	gate.lock()
	file = FileAccess.open(path, FileAccess.WRITE)
	gate.unlock()


func close() -> void:
	gate.lock()
	if file: file.close()
	file = null
	gate.unlock()


func _log_message(message: String, _error: bool) -> void:
	put(message)


func _log_error(function: String, path: String, line: int, code: String, rationale: String, _notify: bool, type: int, traces: Array[ScriptBacktrace]) -> void:
	var out := "%s: %s\n   at: %s (%s:%d)" % [["ERROR", "WARNING", "SCRIPT ERROR", "SHADER ERROR"][clampi(type, 0, 3)], rationale if rationale != "" else code, function, path, line]
	for t in traces:
		if not t.is_empty(): out += "\n" + t.format(3)
	put(out)


func put(text: String) -> void:
	gate.lock()
	if file:
		var now := Time.get_ticks_msec()
		if text == last and now - last_at < 1000:
			again += 1
		else:
			var clock := Time.get_time_string_from_system()
			if again > 0:
				file.store_line("%s (the same again, %d times)" % [clock, again])
				again = 0
			last = text
			last_at = now
			file.store_line("%s %s" % [clock, text.left(LONG).strip_edges(false, true)])
			if file.get_position() > FULL:
				file.store_line("(this log is full: the rest is in godot.log)")
				file.flush()
				file = null
		if file: file.flush()
	gate.unlock()
