# Contemporary infill. The shader owns glass, masonry and storefronts.
extends RefCounted

static func detail(w, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool, roof := true) -> void:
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
		# Continue the structural rhythm across the double-height lobby,
		# leaving a full 6.5 m opening for the canopy and doors.
		for j in range(1,count):
			if entrance and absf((float(j)/count-0.5)*length)<3.55: continue
			var at := p+e*(float(j)/count)
			w._finish("DistrictPier",w.g3(at.x,at.y,0),axis,1.0,minf(top,first*floor_h))
	var last := floori(top/floor_h+0.001)
	if last<=first: return
	for i in count:
		var mid := p+e*((i+0.5)/count)
		var edge := mini(i,count-1-i)
		if brooklyn:
			# The long paired spines line up with the crown above.
			# The central mechanical enclosure rises out of offset screens.
			var z := first*floor_h
			var at: Vector3 = w.g3(mid.x,mid.y,z)
			var module := "BKPearl" if alt else "BKObsidian"
			w._finish(module,at,axis,width,top-z)
			if roof:
				var core := (edge+0.5)*2.0/count
				var scale := clampf(top*0.084,1.25,14.0)
				var height := scale*(1.0 if core>=0.73 else (0.64 if core>=0.38 else 0.29))
				w._finish("BKCrestLight" if alt else "BKCrestDark",w.g3(mid.x,mid.y,top),axis,width,height)
			for floor_index in range(first,last):
				var pt: Vector3 = w.g3(mid.x,mid.y,floor_index*floor_h)
				w._finish("BKSpandrel",pt,axis,width)
				if floor_index>first and ((last-floor_index)%13==3 or floor_index==last-1):
					w._finish("BKSkyLoggia",pt,axis,width)
		else:
			# Pair storeys with a recessed steel apron. Space deeper winter
			# gardens in staggered pairs and keep corner sightlines open.
			for floor_index in range(first,last,2):
				var pair := floor_index+1<last
				var module := "KentNickel" if alt else "KentSteel"
				if not pair: module += "Single"
				var pt: Vector3 = w.g3(mid.x,mid.y,floor_index*floor_h)
				w._finish(module,pt,axis,width)
				if floor_index>first and (floori(edge*0.5)+floori(floor_index*0.5))%3==0:
					w._finish("KentSunDeck",pt,axis,width)
			if roof:
				var pt: Vector3 = w.g3(mid.x,mid.y,top)
				w._finish("KentCoping",pt,axis,width)
				if edge>=1:
					var step := 1.0 if edge>=2 else 0.76
					w._finish("KentPenthouse",pt,axis,width,step)
