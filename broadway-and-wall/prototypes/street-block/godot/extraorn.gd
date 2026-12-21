extends RefCounted

# Bayard-Condict's unbroken terra-cotta piers contrast with the repeated
# cast-iron arcades of the Haughwout Building. Keep the bay count aligned
# with walls.gdshader, including the offset of a tier above the street.
static func detail(w, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool, final_tier: bool = true) -> void:
	var key := fam.get_slice("#", 0)
	if key not in ["bayard", "haughwout"] or e.length() < 1.5:
		return
	var terra := key == "bayard"
	var axis := e.normalized()
	var floor_h: float = w.FLOOR_M
	var bay: float = w.style_info[fam].bay
	var count := maxi(1, floori(e.length() / bay))
	var width := e.length() / count
	var first := maxi(1, ceili(base / floor_h - 0.001))
	var stop := floori(top / floor_h + 0.001)
	var tint := Color.WHITE
	if "#" in fam:
		tint = Color("d2cbc5") if terra else Color("a4a8ab")
	if entrance and g == w.G_LOBBY and base < 0.5 and e.length() >= 6.0:
		var door := p + e * 0.5
		w._finish("ORNCanopy", w.g3(door.x, door.y, 0.0), axis)
	for j in count:
		var center := p + axis * (j + 0.5) * width
		for f in range(first, stop):
			var at := Vector3(center.x, floor_h * f, -center.y)
			w._finish("ORNBayardPanel" if terra else "ORNIronBelt", at, axis, width / bay, 1.0, tint)
			if terra:
				if final_tier and f == stop - 1:
					w._finish("ORNBayardTracery", at, axis, width / bay, 1.0, tint)
			else:
				var r := width * 0.34
				var spring := maxf(0.87, floor_h * 0.815 - r)
				w._finish("ORNIronArch", at + Vector3.UP * spring, axis, r, floor_h * 0.815 - spring, tint)
				if f == 1 and stop >= 4:
					w._finish("ORNIronGallery", at, axis, width / bay, 1.0, tint)
		if final_tier:
			var crest := Vector3(center.x, top, -center.y)
			w._finish("ORNBayardCrest" if terra else "ORNIronCrown", crest, axis, width / bay, 1.0, tint)
	if stop <= first:
		return
	for j in range(count + 1):
		var margin := width * (0.058 if terra else 0.081)
		var joint := p + axis * clampf(j * width, margin, e.length() - margin)
		var pos := Vector3(joint.x, first * floor_h, -joint.y)
		if terra:
			w._finish("ORNBayardPier", pos, axis, width / bay, top - pos.y, tint)
		else:
			# Fit the impost to the spring of the semicircular window.
			var spring := maxf(0.87, floor_h * 0.815 - width * 0.34)
			for f in range(first, stop):
				pos.y = f * floor_h + 0.306
				w._finish("ORNIronShaft", pos, axis, width / bay, spring - 0.306, tint)
				pos.y = f * floor_h + spring
				w._finish("ORNIronCapital", pos, axis, width / bay, 1.0, tint)
