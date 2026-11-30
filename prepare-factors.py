"""Make small, auditable aggregates from the three user-provided 2025 files.

Run with: python prepare-factors.py --road ZIP --transit CSV --factory CSV
The raw, large files are not published with the site.
"""
import argparse
import collections
import csv
import datetime as dt
import io
import json
import math
import zipfile
from pathlib import Path

import openpyxl

ROOT = Path(__file__).parent
DIST = ROOT / 'dist'
DATA = ROOT / 'data'


def save(name, obj):
    (DIST / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')))


def km(lat1, lon1, lat2, lon2):
    a, b = map(math.radians, (lat1, lat2))
    dlat, dlon = map(math.radians, (lat2-lat1, lon2-lon1))
    h = math.sin(dlat/2)**2 + math.cos(a)*math.cos(b)*math.sin(dlon/2)**2
    return 12742*math.asin(min(1, math.sqrt(h)))


def road_data(path, stations):
    with zipfile.ZipFile(path) as archive:
        xlsx = next(name for name in archive.namelist() if name.endswith('.xlsx'))
        workbook = openpyxl.load_workbook(io.BytesIO(archive.read(xlsx)), read_only=True, data_only=True)
        sheet = workbook['X,Y좌표']
        head = next(sheet.values)
        points = []
        for vals in sheet.iter_rows(min_row=2, values_only=True):
            row = dict(zip(head, vals))
            try:
                lat, lon, aadt = float(row['XCODE']), float(row['YCODE']), float(row['AADT'])
            except (TypeError, ValueError):
                continue
            if not (33 <= lat <= 39.5 and 124 <= lon <= 132 and aadt >= 0):
                continue
            points.append({'lat': round(lat, 6), 'lon': round(lon, 6), 'aadt': round(aadt),
                           'region': PROVINCE_ALIASES.get(str(row['도/시'] or '').strip(), str(row['도/시'] or '')),
                           'type': str(row['도로종류'] or ''), 'section': str(row['구간'] or ''),
                           'site': str(row['지점번호'] or ''), 'method': str(row['구분'] or '')})
        workbook.close()
    nearest = {}
    for station in stations:
        point = min(points, key=lambda p: km(station['lat'], station['lon'], p['lat'], p['lon']))
        distance = km(station['lat'], station['lon'], point['lat'], point['lon'])
        if distance <= 3:
            nearest[station['region']+'|'+station['name']] = {**point, 'distanceKm': round(distance, 2)}
    save('road-2025.json', {'year': 2025, 'points': points, 'nearest': nearest,
                           'maxMatchKm': 3, 'source': '2025년 도로 종류별 교통량 / X,Y좌표'})
    print('Road: %s valid survey points; %s/86 stations within 3 km' % (len(points), len(nearest)))


def transit_data(path, district_codes):
    by_day = collections.defaultdict(lambda: [0, 0])
    source_codes = set()
    with open(path, encoding='cp949', newline='') as handle:
        for row in csv.DictReader(handle):
            code = row['시군구코드(법정동)']
            # 2025 Jeonbuk uses the new 52 prefix; polygons are from 2023.
            if code.startswith('52') and '45'+code[2:] in district_codes:
                code = '45'+code[2:]
            # Bucheon reintroduced three boroughs in 2024. Aggregate them
            # to the single 2023 city polygon, retaining that vintage label.
            if code in ('41192', '41194', '41196') and '41190' in district_codes:
                code = '41190'
            if code not in district_codes:
                continue
            source_codes.add(code)
            try:
                count = int(row['이용량'].replace(',', ''))
                hour = int(row['시간대'])
            except ValueError:
                continue
            k = (code, row['운행일자'])
            by_day[k][0] += count
            if hour >= 22 or hour < 6:
                by_day[k][1] += count
    agg = collections.defaultdict(lambda: [0, 0, 0, 0, 0, 0])
    for (code, date), (total, night) in by_day.items():
        row = agg[code]
        row[0] += total
        row[1] += night
        row[2] += 1
        if dt.date.fromisoformat(date).weekday() >= 5:
            row[3] += total
            row[4] += 1
        else:
            row[5] += total
    results = {}
    for code, (total, night, days, weekend, weekend_days, weekday) in agg.items():
        results[code] = {'daily': round(total/days), 'nightDaily': round(night/days),
                         'weekdayDaily': round(weekday/(days-weekend_days)) if days>weekend_days else None,
                         'weekendDaily': round(weekend/weekend_days) if weekend_days else None,
                         'observedDays': days}
    save('transit-2025.json', {'year': 2025, 'districts': results,
                              'source': '국토교통부_시군구별 시간대별 대중교통이용인원수_20251231.csv'})
    print('Transit: %s/%s 2023 boundary codes, %s daily district records' %
          (len(source_codes), len(district_codes), len(by_day)))


PROVINCE_ALIASES = {'서울':'서울특별시', '부산':'부산광역시', '대구':'대구광역시',
                    '인천':'인천광역시', '광주':'광주광역시', '대전':'대전광역시',
                    '울산':'울산광역시', '세종':'세종특별자치시', '경기':'경기도',
                    '강원':'강원도', '충북':'충청북도', '충남':'충청남도',
                    '전북':'전라북도', '전남':'전라남도', '경북':'경상북도',
                    '경남':'경상남도', '제주':'제주특별자치도',
                    '강원특별자치도':'강원도', '전북특별자치도':'전라북도'}


def factory_data(path, districts):
    # Match the complete administrative name at the START of the address.
    # Prefer the longest prefix to distinguish e.g. a city from its boroughs.
    prefixes = []
    for f in districts:
        p = f['properties']
        full = p['FULL_NM']
        for alias, expanded in PROVINCE_ALIASES.items():
            if full.startswith(expanded+' '):
                prefixes.append((alias+full[len(expanded):], p['SIG_CD']))
        prefixes.append((full, p['SIG_CD']))
    prefixes.sort(key=lambda x: -len(x[0]))
    counts = collections.Counter()
    total, missing, unmatched = 0, 0, 0
    examples = []
    with open(path, encoding='cp949', newline='') as handle:
        for row in csv.DictReader(handle):
            total += 1
            address = (row.get('공장주소') or '').strip()
            if not address:
                missing += 1
                continue
            match = next((code for prefix, code in prefixes
                          if address == prefix or (address.startswith(prefix) and
                              address[len(prefix):len(prefix)+1] in (' ', ',', '('))), None)
            if match is None:
                unmatched += 1
                if len(examples) < 8:
                    examples.append(address)
            else:
                counts[match] += 1
    save('factories-2025.json', {'year': 2025, 'districts': counts, 'rows': total,
                                'missingAddress': missing, 'unmatchedAddress': unmatched,
                                'source': '한국산업단지공단_전국등록공장현황_등록공장현황자료_20251231.csv'})
    print('Factories: %s/%s matched, %s missing, %s unmatched' %
          (sum(counts.values()), total, missing, unmatched))
    print('Unmatched address samples:', examples)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ('road', 'transit', 'factory'):
        parser.add_argument('--'+name, required=True, type=Path)
    args = parser.parse_args()
    DIST.mkdir(exist_ok=True)
    stations = json.loads((DIST/'stations.json').read_text())
    districts = json.loads((DATA/'districts-2023.geojson').read_text())['features']
    road_data(args.road, stations)
    transit_data(args.transit, {f['properties']['SIG_CD'] for f in districts})
    factory_data(args.factory, districts)
