"""Convert supplied SHP ZIPs to compact map layers and station-level geometry joins.

Uses the system GDAL ogr2ogr to honor each source projection. Train counts and
aircraft noise levels are not inferred from these spatial layers.
"""

import io
import json
import math
import subprocess
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
UPLOAD = ROOT.parent / "upload"
STATIONS = json.loads((ROOT / "dist" / "stations.json").read_text(encoding="utf-8"))
PROVINCES = json.loads((ROOT / "dist" / "provinces.json").read_text(encoding="utf-8"))["features"]
RAIL_CODES = {"RRC001": "고속철도", "RRC002": "보통철도", "RRC003": "특수철도", "RRC004": "지하철(지상)"}


def source_features(outer_path, wanted):
    with zipfile.ZipFile(outer_path) as outer, tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        for name in outer.namelist():
            if not name.endswith(".zip") or not wanted(Path(name).stem):
                continue
            with zipfile.ZipFile(io.BytesIO(outer.read(name))) as inner:
                region = Path(name).stem
                target = root / region
                target.mkdir()
                for entry in inner.infolist():
                    if Path(entry.filename).suffix.lower() in {".shp", ".shx", ".dbf", ".prj", ".cpg"}:
                        (target / Path(entry.filename).name).write_bytes(inner.read(entry))
                shape = next(target.glob("*.shp"))
                output = root / (region + ".geojson")
                subprocess.run(["ogr2ogr", "-f", "GeoJSON", "-t_srs", "EPSG:4326", "-oo", "ENCODING=CP949", str(output), str(shape)], check=True, capture_output=True)
                yield region, json.loads(output.read_text(encoding="utf-8"))["features"]


def lines(geometry):
    if geometry["type"] == "LineString":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiLineString":
        return geometry["coordinates"]
    return []


def nearest_segment_m(station, line):
    lat, lon = station["lat"], station["lon"]
    sx = 111320 * math.cos(math.radians(lat))
    sy = 110950
    closest = float("inf")
    for (ax, ay), (bx, by) in zip(line, line[1:]):
        x1, y1 = (ax - lon) * sx, (ay - lat) * sy
        x2, y2 = (bx - lon) * sx, (by - lat) * sy
        dx, dy = x2 - x1, y2 - y1
        t = max(0, min(1, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy))) if dx * dx + dy * dy else 0
        closest = min(closest, math.hypot(x1 + t * dx, y1 + t * dy))
    return closest


def ring_contains(lon, lat, ring):
    inside = False
    previous = ring[-1]
    for point in ring:
        x1, y1 = previous
        x2, y2 = point
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
        previous = point
    return inside


def polygon_contains(station, geometry):
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return any(ring_contains(station["lon"], station["lat"], polygon[0]) and not any(ring_contains(station["lon"], station["lat"], hole) for hole in polygon[1:]) for polygon in polygons)


def region_for_point(point):
    for feature in PROVINCES:
        if polygon_contains({"lon": point[0], "lat": point[1]}, feature["geometry"]):
            return feature["properties"]["CTP_KOR_NM"].replace("강원도", "강원특별자치도").replace("전라북도", "전북특별자치도")
    return ""


def station_key(station):
    return station["region"] + "|" + station["name"]


rail_near = {station_key(s): {"distanceM": float("inf")} for s in STATIONS}
rail_map = []
rail_counts = Counter()
for source, features in source_features(UPLOAD / "국가기본도철도중심선.zip", lambda _: True):
    for feature in features:
        attrs = feature["properties"]
        kind = attrs.get("rlroad_se")
        rail_counts[kind] += 1
        if kind not in RAIL_CODES:
            continue
        for line in lines(feature["geometry"]):
            if len(line) < 2:
                continue
            minlon, maxlon = min(p[0] for p in line), max(p[0] for p in line)
            minlat, maxlat = min(p[1] for p in line), max(p[1] for p in line)
            display_line = False
            for station in STATIONS:
                current = rail_near[station_key(station)]
                margin = max(.04, min(.2, current["distanceM"] / 75000)) if math.isfinite(current["distanceM"]) else .2
                if not (minlon - margin <= station["lon"] <= maxlon + margin and minlat - margin <= station["lat"] <= maxlat + margin):
                    continue
                distance = nearest_segment_m(station, line)
                if distance < 3000:
                    display_line = True
                if distance < current["distanceM"]:
                    rail_near[station_key(station)] = {"distanceM": round(distance), "type": RAIL_CODES[kind], "name": attrs.get("rlway_nm") or "이름 없음"}
            if not display_line:
                continue
            # One point per ~30 m of shape detail is enough to draw the map; the
            # distance calculation above always uses the full original line.
            sparse = [line[0]]
            for point in line[1:-1]:
                if math.hypot((point[0] - sparse[-1][0]) * 85000, (point[1] - sparse[-1][1]) * 111000) > 30:
                    sparse.append(point)
            sparse.append(line[-1])
            rail_map.append({"region": region_for_point(line[len(line)//2]) or source, "type": RAIL_CODES[kind], "coordinates": [[round(x, 5), round(y, 5)] for x, y in sparse]})

zones = []
covered = set()
air_regions = {"강원특별자치도": "강원특별자치도", "경남": "경상남도", "부산": "부산광역시", "서울": "서울특별시", "인천": "인천광역시", "제주": "제주특별자치도"}
for source, features in source_features(UPLOAD / "공항소음 소음대책지역.zip", lambda name: "_5174_" not in name):
    region = next((label for key, label in air_regions.items() if source.endswith("_" + key)), source)
    covered.add(region)
    for feature in features:
        zones.append({"region": region, "remark": feature["properties"].get("REMARK") or "구역 정보 없음", "geometry": feature["geometry"]})

air_membership = {}
for station in STATIONS:
    match = next((z for z in zones if polygon_contains(station, z["geometry"])), None)
    air_membership[station_key(station)] = {"status": "inside" if match else "outside" if station["region"] in covered else "uncovered", "remark": match["remark"] if match else None}

rail_near = {k: v for k, v in rail_near.items() if math.isfinite(v["distanceM"])}
output = {"railLines": rail_map, "railNearest": rail_near, "airportZones": zones, "airportMembership": air_membership, "airportCoveredRegions": sorted(covered), "railCounts": rail_counts}
(ROOT / "dist" / "spatial-2026.json").write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"rail features: {sum(rail_counts.values())}, map lines: {len(rail_map)}, nearest: {len(rail_near)}/{len(STATIONS)}")
print(f"airport zones: {len(zones)}, covered regions: {len(covered)}, measured stations inside: {sum(x['status'] == 'inside' for x in air_membership.values())}")
