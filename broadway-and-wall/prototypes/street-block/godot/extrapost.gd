extends RefCounted

# Modules follow the wall shader's floor and bay grid. Lincoln Center's
# stone colonnade and Roosevelt Island's deep duplex bays inform the two
# rhythms. Leave the ground floor available to the existing shop kit.
static func detail(w, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool) -> void:
	var lincoln := fam.get_slice("#",0)=="lincoln"
	var bay: float = w.style_info[fam].bay
	var length := e.length()
	var fh: float = w.FLOOR_M
	if length<bay*0.6 or top-base<1.0: return
	var axis := e/length
	var count := maxi(1,floori(length/bay))
	var scale := length/count/bay
	if entrance and base<0.5 and g==w.G_LOBBY and length>=6.6:
		var mid := p+e*0.5
		w._finish("PWLobby7" if lincoln else "PWLobby8",w.g3(mid.x,mid.y,0),axis)
	var first := maxi(1,ceili(base/fh-0.001))
	if lincoln and g==w.G_LOBBY and top>4*fh:
		first = maxi(first,2)
	var last := floori(top/fh+0.001)
	var tint := Color("a1b3c4") if fam=="lincoln#pewter" else Color.WHITE
	for j in count:
		var at := p+e*((j+0.5)/count)
		if lincoln:
			# One continuous shaft per bay. Carry a deep lintel every
			# four floors and terminate at the actual roof datum.
			var start := maxf(base,fh*2.0 if g==w.G_LOBBY and top>4*fh else fh)
			if top-start<1.0: continue
			w._finish("PW7",w.g3(at.x,at.y,start),axis,scale,top-start,tint)
			for floor_index in range(first,last,4):
				var height := floor_index*fh
				if height-start>0.7 and top-height>1.0:
					w._finish("PWLintel7",w.g3(at.x,at.y,height),axis,scale,1,tint)
			w._finish("PWLintel7",w.g3(at.x,at.y,top),axis,scale,1,tint)
		else:
			# Keep a full bay of masonry between loggia stacks. The
			# shared deck replaces the sill at every second floor.
			var stack := (j%3==1) if count>=3 else j==0
			for floor_index in range(first,last):
				var deck := stack and floor_index%2==1 and floor_index+2<=last
				var part := "PWLoggia8" if deck else "PW8"
				w._finish(part,w.g3(at.x,at.y,floor_index*fh),axis,scale)
