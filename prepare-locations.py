"""Make map-ready airport and urban railway station points from supplied files.

These points describe locations only. A station is not a surface railway line,
and an airport point is not an aircraft noise exposure polygon.
"""

import csv
import json
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent
UPLOAD = ROOT.parent / "upload"
PROVINCES = json.loads((ROOT / "dist" / "provinces.json").read_text(encoding="utf-8"))["features"]


def in_ring(lon, lat, ring):
    inside = False
    previous = ring[-1]
    for point in ring:
        x1, y1 = previous
        x2, y2 = point
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
        previous = point
    return inside


def region_from_point(lat, lon, fallback):
    for feature in PROVINCES:
        geometry = feature["geometry"]
        polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        if any(in_ring(lon, lat, polygon[0]) and not any(in_ring(lon, lat, hole) for hole in polygon[1:]) for polygon in polygons):
            return feature["properties"]["CTP_KOR_NM"].replace("강원도", "강원특별자치도").replace("전라북도", "전북특별자치도")
    return region_from_address(fallback)


def region_from_address(address):
    first = str(address or "").split(" ")[0]
    return first.replace("강원도", "강원특별자치도").replace("전라북도", "전북특별자치도")


def main():
    railway = []
    workbook = load_workbook(UPLOAD / "전체_도시철도역사정보_20260630.xlsx", read_only=True, data_only=True)
    rows = workbook.active.values
    headings = next(rows)
    for values in rows:
        row = dict(zip(headings, values))
        try:
            lat, lon = float(row["역위도"]), float(row["역경도"])
        except (TypeError, ValueError):
            continue
        if not (33 <= lat <= 39.5 and 124 <= lon <= 132):
            continue
        railway.append({"name": str(row["역사명"] or ""), "line": str(row["노선명"] or ""),
                        "lineCode": str(row["노선번호"] or ""), "lat": round(lat, 7),
                        "lon": round(lon, 7), "region": region_from_point(lat, lon, row["역사도로명주소"])})
    workbook.close()

    airports = []
    with (UPLOAD / "한국공항공사_공항 위치정보_20260923.csv").open(encoding="cp949", newline="") as handle:
        for row in csv.DictReader(handle):
            lat, lon = float(row["위도(WGS84좌표)"]), float(row["경도(WGS84좌표)"])
            airports.append({"name": row["공항명"], "lat": lat, "lon": lon,
                             "region": region_from_point(lat, lon, row["행정구역"])})

    payload = {"rail": railway, "airports": airports,
               "railSource": "도시철도 역사정보, 2026-06-30",
               "airportSource": "한국공항공사 공항 위치정보, 2026-09-23"}
    (ROOT / "dist" / "locations-2026.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"locations: {len(railway)} urban railway stations, {len(airports)} airports")


if __name__ == "__main__":
    main()
