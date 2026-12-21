# Generated architecture never changes the priced footprint. Exercise both
# ends of the scale and diagonal lots without requiring a saved city.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var w := World.new()
	w._load_finish_meshes()
	for part in ["SlabPier","SlabCoping","PairedBlade","SpineHead","SpineRiser"]:
		var mesh: Mesh = w.finish_meshes[part]
		assert(mesh.get_surface_count()==1 and mesh.get_faces().size()<600)
	var slab := World._ring2([[0,0],[74,0],[74,16],[0,16]])
	var narrow := World._ring2([[0,0],[74,0],[74,7],[0,7]])
	var glass := World._ring2([[0,0],[55,0],[55,19],[0,19]])
	var tests := 0
	for levels in [5,10,15,25,35,50,70]:
		for family in World.FAC.FAMS:
			var b := {"bbl":"test","base":0.0,"floors":levels,"height":levels*3.55,"cls":"office","year":1986}
			var saved := b.duplicate(true)
			var template := slab.duplicate()
			var a: Dictionary = w._skyline_profile(b,slab,family)
			assert(a==w._skyline_profile(b,slab,family))
			assert(b==saved and slab==template)
			if levels==5: assert(a.is_empty())
			if a.get("part")=="TwinServices":
				assert(levels in [10,15] and a.pods.size()==2)
				for pod in a.pods:
					assert(pod[0].y==b.height)
					assert(absf(pod[0].x-37.0)+pod[2]*12.0<36.0 and pod[2]*5.5<7.0)
			tests+=1
	var office := {"bbl":"slab","cls":"office","base":0.0,"height":56.8,"year":1981}
	assert(w._skyline_profile(office,slab,"parkstone#pearl").part=="TwinServices")
	assert(w._skyline_profile(office,narrow,"parkstone#pearl").is_empty())
	# Verify both mirrored choices on rotated residential roofs, including
	# one just wide enough for the smaller plant. Keep the offices paired.
	for i in 12:
		var rotation := Transform2D(float(i)*0.24, Vector2(-35,21))
		var plate := rotation * World._ring2([[0,0],[57,0],[57,10],[0,10]])
		var apartment := office.merged({"bbl":str(510+i),"cls":"multifamily"},true)
		var layout := w._skyline_profile(apartment,plate,"rivercourt")
		assert(layout.part=="TwinServices" and layout.pods.size()==2)
		w.prop_owner=apartment.bbl
		w._residential_services(layout,"rivercourt")
		assert(layout.pods.size()==1 and w.prop_cells_of[apartment.bbl].size()==3)
		var plan: Array = w.roof_clearance[apartment.bbl][0]
		assert(plan[2].size()==3 and Geometry2D.is_point_in_polygon(plan[3],plate))
		for box in plan[2]:
			assert(not box.grow(0.43).has_point(plan[1]*plan[3]))
			for corner in [box.position,box.end]:
				assert(Geometry2D.is_point_in_polygon(plan[1].affine_inverse()*corner,plate))
	w.prop_owner=""
	var plant: Mesh = w.finish_meshes.ServiceSpine
	var bounds := plant.get_aabb()
	assert(plant.get_surface_count()==1 and plant.get_faces().size()<=2400)
	assert(bounds.size.x<=36.01 and bounds.size.z<=10.01 and bounds.size.y<=9.3)
	office.height=82.0
	var spine: Dictionary = w._skyline_profile(office,slab,"madison")
	assert(spine.part=="ServiceSpine" and spine.at.y==office.height)
	assert(absf(spine.at.x-37.0)+18.0*spine.factor<=36.0 and 5.0*spine.factor<=7.0)
	assert(w._service_spine(office,narrow).is_empty())
	for i in 4:
		w._service_risers(slab[i-1],slab[i]-slab[i-1],office.height,{"bay":3.6,"fh":3.55},spine)
	assert(w.finish_batch.SpineRiser.size()==8 and w.finish_batch.SpineHead.size()==4)
	for i in 4:
		var head: Transform3D = w.finish_batch.SpineHead[i][0]
		var riser: Transform3D = w.finish_batch.SpineRiser[i*2][0]
		assert(head.origin.y==office.height and is_equal_approx(riser.origin.y,7.1))
		assert(is_equal_approx((head*(Vector3.UP*1.8)).y,(riser*Vector3.UP).y))
	office.base=54.0
	assert(w._skyline_profile(office,slab,"madison").get("part")!="ServiceSpine")
	var tower := {"bbl":"shaft","height":106.5,"base":71.0,"cls":"office","year":1996}
	var rake: Dictionary = w._skyline_profile(tower,glass,"fluted")
	assert(rake.part=="RakedGlass" and rake.blades and rake.shoulder>tower.base)
	for i in 4:
		var p: Vector3 = rake.rim[i]
		assert(p.y>=tower.height and p.y<tower.height+10.0)
		assert(Vector2(p.x,-p.z).is_equal_approx(glass[i]))
	w._glass_blades(glass[0],glass[1],71.0,106.5,rake,{"bay":3.0,"fh":3.55})
	for pair in w.finish_batch.PairedBlade:
		var xf: Transform3D = pair[0]
		assert(xf.origin.y==tower.base)
		assert(is_equal_approx((xf*Vector3.UP).y,w._rim_point(Vector2(xf.origin.x,-xf.origin.z),rake).y-0.22))
	w.free()
	print("PASS ",tests," family/height profile checks, kit bounds, service clearance and glass alignment")
	quit()
