# The render layers the town's meshes stand on (every other mesh is on layer 1).
#
# THE CITY'S REFLECTION (atmosphere.gd's probe, for water and glass) draws the whole town again, all round, in one
# frame, each time the camera has gone far enough. Whole, that was 82 million triangles and 29,000 draw calls on the
# Great City: a stall about every 1.6 s in flight at Max and up (PC benchmark, 2026-12-22). It is taken from 70 m up at
# 256 pixels a side, where a pixel is 0.8 m wide at 100 m, so it is drawn from the walls, the ground, the water and the trees'
# light shapes, and near the place it is taken from the buildings' parts too (atmosphere.gd _near_in_reflection).
extends RefCounted

const SMALL := 1 << 2            # seen as ever, left out of the city's reflection: trims, props, furniture, cars, people
const REFLECTION_ONLY := 1 << 10 # for the reflection alone: no camera sees it
const WATER := 1 << 11          # sea, ponds and streams (on layer 1 as well): with the photographic look they alone mirror that reflection
const DESK := 1 << 12            # on in the Build desk's camera alone: there the town's street light does not reach (city_light.gdshaderinc)
const CARD := 1 << 13            # and this while it takes its cards' pictures, which are kept: their glass has one afternoon in any weather (glass_look.gdshaderinc)
const CAMERA := 0xFFFFF & ~REFLECTION_ONLY & ~DESK & ~CARD
