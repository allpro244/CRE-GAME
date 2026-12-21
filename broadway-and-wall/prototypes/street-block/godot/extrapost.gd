extends RefCounted

# Modules follow the wall shader's floor and bay grid. Lincoln Center's
# stone colonnade and Roosevelt Island's deep duplex bays inform the two
# rhythms. Leave the ground floor available to the existing shop kit.
static func detail(w, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool, crown := true, seed := 0.5) -> void:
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
				if height-start>1.7 and top-height>2.0:
					w._finish("PWLintel7",w.g3(at.x,at.y,height),axis,scale,1,tint)
			if top-start>=1.7:
				w._finish("PWLintel7",w.g3(at.x,at.y,top),axis,scale,1,tint)
			if crown:
				w._finish("PWCrown7",w.g3(at.x,at.y,top),axis,scale,1,tint)
		else:
			# Frame each end of the elevation, leaving a run of brick
			# between the deep duplex stacks. Single-storey galleries
			# group the middle bays at intervals along the shaft.
			var edge := mini(j,count-1-j)
			var stack := edge==1
			# A smaller building has one core. Wider buildings can carry a
			# pair of duplex stacks, centred or out towards the corners.
			if count<5 or seed<0.32:
				stack = j==floori((count-1)*0.5)
			elif seed>0.67 and count>=7:
				stack = edge==2
			for floor_index in range(first,last):
				var deck := stack and floor_index%2==1 and floor_index+2<=last
				var gallery := not stack and (floor_index+floori(edge/3.0))%4==1+floori(seed*3.0)
				var part := "PWLoggia8" if deck else ("PWGallery8" if gallery else "PW8")
				var origin: Vector3 = w.g3(at.x,at.y,floor_index*fh)
				w._finish(part,origin,axis,scale)
				if deck and (floor_index+j*5)%7<3:
					w._finish("PWPlanter8",origin+Vector3(axis.x,0,-axis.y)*0.31*scale,axis,scale)
			if crown:
				w._finish("PWCrown8",w.g3(at.x,at.y,top),axis,scale)
