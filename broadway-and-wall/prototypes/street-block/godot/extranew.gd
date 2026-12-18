# Contemporary infill. The shader owns glass, masonry and storefronts.
extends RefCounted

static func detail(w, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool) -> void:
	var length := e.length()
	if length < 1.6: return
	var brooklyn := fam.get_slice("#",0) == "brooklyntower"
	var alt := fam.contains("#")
	var bay: float = w.style_info[fam].bay
	var count := maxi(1,floori(length/bay))
	var axis := e/length
	var width := length/count/bay
	var floor_h: float = w.FLOOR_M
	var first := maxi(1,ceili(base/floor_h-0.001))
	if g==w.G_LOBBY and base<0.5:
		if top>4*floor_h: first = 2
		if entrance and length>=6.6:
			var entry := p+e*0.5
			w._finish("BKMarquee" if brooklyn else "KentPortal",w.g3(entry.x,entry.y,0.0),axis)
	var last := floori(top/floor_h+0.001)
	if last<=first: return
	for i in count:
		var mid := p+e*((i+0.5)/count)
		if brooklyn:
			# Continuous ceramic shafts span the tier. Raised pairs gather
			# toward its centre, leaving the window glass deeply recessed.
			var pos := 1.0-absf(2.0*(i+0.5)/count-1.0)
			var step := clampf((top-first*floor_h)*0.05,0.45,3.2)
			var crest := step*(0.25+0.25*floorf(pos*3.1))
			var z := first*floor_h
			w._finish("BKPearl" if alt else "BKObsidian",w.g3(mid.x,mid.y,z),axis,width,top-z+crest)
			for floor_index in range(first,last):
				w._finish("BKSpandrel",w.g3(mid.x,mid.y,floor_index*floor_h),axis,width)
		else:
			# Pair storeys with a recessed steel apron. Leave the last bay
			# single if the setback or parapet interrupts the pair.
			for floor_index in range(first,last,2):
				var pair := floor_index+1<last
				var module := "KentNickel" if alt else "KentSteel"
				if not pair: module += "Single"
				w._finish(module,w.g3(mid.x,mid.y,floor_index*floor_h),axis,width)
