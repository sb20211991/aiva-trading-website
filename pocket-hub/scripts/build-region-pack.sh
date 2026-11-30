#!/usr/bin/env bash
# Builds one Aiva Maps region pack: map tiles (Planetiler, OpenMapTiles schema), the offline road graph (osmium +
# map-route-graph.mjs), the search index, piece checksums, and a byte-for-byte check against Protomaps' pmtiles CLI.
# Usage: build-region-pack.sh <id> <name> <group> <geofabrik .osm.pbf URL> <out dir> <work dir> [<GTFS zip URL(s), space separated> <GTFS source and licence>]
# The optional GTFS timetable (open data only, e.g. England's Bus Open Data Service, OGL v3) is cut to the pack area.
# Needs: java 21, node 22, gh (GH_TOKEN) for the pinned tool releases; installs osmium-tool if missing.
# Map data © OpenStreetMap contributors (ODbL), from Geofabrik's free extracts.
set -euo pipefail
ID=$1; NAME=$2; GROUP=$3; PBF=$4; OUT=$(realpath -m "$5"); WORK=$(realpath -m "$6"); GTFS=${7:-}; GTFS_SOURCE=${8:-}
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$WORK" "$OUT"; cd "$WORK"
[ -f planetiler.jar ] || gh release download "${PLANETILER_VERSION:-v0.10.2}" -R onthegomap/planetiler -p planetiler.jar
[ -x pmtiles ] || { gh release download "${PMTILES_VERSION:-v1.31.2}" -R protomaps/go-pmtiles -p '*Linux_x86_64.tar.gz' --clobber && tar xzf go-pmtiles*_Linux_x86_64.tar.gz pmtiles; }
command -v osmium >/dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq osmium-tool >/dev/null; }
curl -fL --retry 12 --retry-all-errors --retry-delay 30 --connect-timeout 30 -s -o region.osm.pbf "$PBF"
curl -fsSL --retry 12 --retry-all-errors --retry-delay 30 --connect-timeout 30 "$PBF.md5" | awk '{print $1"  region.osm.pbf"}' | md5sum -c -
echo "== $ID: $(du -h region.osm.pbf | cut -f1) of OpenStreetMap data"
t=$(date +%s)
java -Xmx"${JAVA_GB:-11}"g -jar planetiler.jar --osm-path=region.osm.pbf --output=region.pmtiles --download --force --maxzoom=14 \
  --languages=en,ar,ckb,ku,fa,tr,zh,zh-Hans,zh-Hant,fr,de,es,ru,ja,ko,hi,ur,it,pt,nl,pl,uk,he,th,vi,id,el,hy,ka,az \
  --nodemap-type=sparsearray --storage=mmap > planetiler.log 2>&1 || { tail -40 planetiler.log; exit 1; }
echo "== map tiles: $(du -h region.pmtiles | cut -f1) in $(( $(date +%s) - t )) s"
t=$(date +%s)
osmium tags-filter region.osm.pbf w/highway r/type=restriction -o roads.osm.pbf --overwrite
osmium cat roads.osm.pbf -f opl,add_metadata=false -o roads.opl --overwrite
node --max-old-space-size=12000 "$HERE/map-route-graph.mjs" --in roads.opl --out region.route.bin
rm -f roads.opl
echo "== road graph in $(( $(date +%s) - t )) s"
TRANSIT=()
if [ -n "$GTFS" ]; then
  BBOX=$(node --input-type=module -e "import { open } from 'node:fs/promises'; await import('$HERE/../public/aiva-maps-packs.js'); const f = await open('region.pmtiles'); const b = Buffer.alloc(127); await f.read(b, 0, 127, 0); console.log(globalThis.AivaMapPacks.parseHeader(new Uint8Array(b)).bbox.join(','))")
  # Several feeds may be given, separated by spaces; each is unzipped into its own folder and merged.
  rm -rf gtfs; mkdir gtfs; DIRS=(); n=0
  for U in $GTFS; do
    n=$((n + 1))
    if curl -fL --retry 12 --retry-all-errors --retry-delay 30 --connect-timeout 30 -s -o "gtfs/$n.zip" "$U" && unzip -q -o "gtfs/$n.zip" -d "gtfs/$n"; then DIRS+=("gtfs/$n"); echo "timetable feed $n: $(du -h "gtfs/$n.zip" | cut -f1) from $U"
    else echo "::warning::timetable download failed ($U): skipped"; fi
  done
  if [ ${#DIRS[@]} -gt 0 ]; then
    node --max-old-space-size=12000 "$HERE/map-transit-pack.mjs" --gtfs "$(IFS=,; echo "${DIRS[*]}")" --bbox "$BBOX" --out region.transit.bin --days 35 --source "$GTFS_SOURCE" --licence "$GTFS_SOURCE" && TRANSIT=(--transit region.transit.bin)
  else echo "::warning::no timetable could be downloaded: pack built without public transport"; fi
  rm -rf gtfs
fi
node "$HERE/map-pack-tools.mjs" build --in region.pmtiles --route region.route.bin "${TRANSIT[@]}" --id "$ID" --name "$NAME" --group "$GROUP" --out "$OUT" --source "$PBF"
node "$HERE/map-pack-tools.mjs" verify --in region.pmtiles --cli ./pmtiles --samples 60
