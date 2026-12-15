#!/bin/sh
# Fetch the Poly Haven (CC0) textures and props the street block uses.
# Downloads are not committed; run this once before blender/build_block.py.
set -e
cd "$(dirname "$0")/../assets"
mkdir -p tex props
api() { curl -sf "https://api.polyhaven.com/files/$1"; }
pick() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }
for a in red_brick_03 brown_brick_02 dark_brick_wall concrete_wall_008 beige_wall_001 \
         concrete_pavement asphalt_02 concrete_floor_02 painted_metal_shutter \
         grass_ground granite_tile granite_wall seaworn_stone_tiles weathered_planks \
         gravel_ground_01 coast_sand_01 seaside_rock herringbone_pavement \
         square_concrete_pavers cobblestone_large_01 large_red_bricks \
         large_sandstone_blocks brown_planks_03 factory_wall plastered_wall painted_brick \
         concrete_slab_wall bark_platanus bark_brown_02 brown_mud_leaves_01 \
         brick_floor_02 stone_pavers rectangular_paving; do
  j=$(api "$a")
  for p in Diffuse:diff nor_gl:nor arm:arm; do
    k=${p%%:*}; s=${p##*:}
    [ -f "tex/${a}_$s.jpg" ] || curl -sf -o "tex/${a}_$s.jpg" "$(echo "$j" | pick "d['$k']['1k']['jpg']['url']")"
  done
done
for a in street_lamp_01 fire_hydrant metal_trash_can exterior_aircon_unit water_manhole_cover \
         tree_small_02 trashbag utility_box_01; do
  [ -f "props/$a/$a.gltf" ] && continue
  mkdir -p "props/$a"
  j=$(api "$a")
  curl -sf -o "props/$a/$a.gltf" "$(echo "$j" | pick "d['gltf']['1k']['gltf']['url']")"
  echo "$j" | pick "'\n'.join(p+' '+v['url'] for p,v in d['gltf']['1k']['gltf']['include'].items())" |
  while read -r p u; do mkdir -p "props/$a/$(dirname "$p")"; curl -sf -o "props/$a/$p" "$u"; done
done
# Props only the Blender block prototype reads (blender/build_block.py): Godot neither imports
# nor packs them (tree_small_02 alone was 56 MB imported, 97 MB on disk, in the Windows build;
# the city's trees are the street kit's own, a few hundred KB)
for a in tree_small_02 trashbag utility_box_01; do
  [ -d "props/$a" ] && touch "props/$a/.gdignore"
done
# The ground's textures (streets.gd) are VRAM-compressed with mipmaps: lossless, mipless
# imports took ~0.75 s to load and shimmer in the distance. Only these: other steps read
# their textures' images, which needs the lossless import.
for a in concrete_floor_02 square_concrete_pavers grass_ground coast_sand_01 seaside_rock asphalt_02 \
         concrete_pavement herringbone_pavement granite_tile seaworn_stone_tiles cobblestone_large_01 \
         weathered_planks gravel_ground_01 bark_platanus bark_brown_02 brown_mud_leaves_01 \
         brick_floor_02 stone_pavers rectangular_paving; do
  for s in diff nor arm; do
    f="tex/${a}_$s.jpg.import"
    if [ -f "$f" ]; then
      sed -i 's/^compress\/mode=0$/compress\/mode=2/; s/^mipmaps\/generate=false$/mipmaps\/generate=true/' "$f"
    else
      printf '[remap]\n\nimporter="texture"\ntype="CompressedTexture2D"\n\n[params]\n\ncompress/mode=2\nmipmaps/generate=true\n' > "$f"
    fi
  done
done
# and the street props' own textures (hydrant, bin, manhole cover, lamp)
for f in props/fire_hydrant/textures/*.import props/metal_trash_can/textures/*.import \
         props/water_manhole_cover/textures/*.import props/street_lamp_01/textures/*.import; do
  [ -f "$f" ] && sed -i 's/^compress\/mode=0$/compress\/mode=2/; s/^mipmaps\/generate=false$/mipmaps\/generate=true/' "$f"
done
echo "assets ready: $(ls tex | wc -l) textures, $(ls props | wc -l) props"
