"""Prepare the user-provided public aggregate health tables for the demonstration site.

Run: python prepare-clinical.py --source-zip /absolute/path/to/데이터_csv.zip
The generated JSON contains only published aggregate figures, never API credentials.
"""
import argparse
import csv
import io
import json
import zipfile
from pathlib import Path


def read_csv(z, contains):
    matches = [name for name in z.namelist() if contains in name and name.lower().endswith('.csv')]
    if len(matches) != 1:
        raise ValueError(f'Expected one CSV containing {contains!r}, found {len(matches)}')
    return list(csv.DictReader(io.StringIO(z.read(matches[0]).decode('cp949'))))


def number(text):
    try:
        return int(str(text).strip().replace(',', ''))
    except ValueError:
        return None


def normalized(text):
    return text.strip().replace('전라북도', '전북특별자치도').replace('강원도', '강원특별자치도')


parser = argparse.ArgumentParser()
parser.add_argument('--source-zip', required=True)
args = parser.parse_args()
with zipfile.ZipFile(args.source_zip) as z:
    hypertension = read_csv(z, '고혈압의료이용률_')
    sleep = read_csv(z, '수면장애 관련 주상병별')
    mood = read_csv(z, '연도별 시도별 불안 우울')
    national = read_csv(z, '질병소분류별 다빈도')
    provinces = read_csv(z, '3단상병별 시도별')

output = {
    'hypertension': {'district': {}, 'province': {}},
    'sleep2024': {},
    'mood2024': {},
    'national2024': [],
    'province2025': {},
}
for row in hypertension:
    if row['지표연도'].strip() != '2024' or row['시도'].strip() == '전국':
        continue
    value = {'rate': float(row['지표값(퍼센트)'].strip()), 'numerator': number(row['분자(명)']), 'denominator': number(row['분모(명)'])}
    region = normalized(row['시도'])
    if row['시군구'].strip() == '전체':
        output['hypertension']['province'][region] = value
    else:
        output['hypertension']['district'][region + ' ' + row['시군구'].strip()] = value
for row in sleep:
    if row['진료년도'].strip() == '2024' and row['시도'].strip() != '전국' and row['시군구'].strip() != '전체':
        count = number(row['진료인원(명)'])
        if count is not None:
            output['sleep2024'][normalized(row['시도']) + ' ' + row['시군구'].strip()] = count
for row in mood:
    code = row['상병코드'].strip()
    if row['진료년도'].strip() == '2024' and code != 'F41':
        count = number(row['환자수'])
        if count is not None:
            output['mood2024'].setdefault(normalized(row['시도']), {})[code] = count
names = {}
for row in national:
    rank, count = number(row['순위']), number(row['진료실인원(명)'])
    if rank is None or count is None:
        continue
    code = row['상병기호'].strip()
    name = row['상      병      명'].strip()
    names[code] = name
    output['national2024'].append({'rank': rank, 'code': code, 'name': name, 'count': count})
output['national2024'].sort(key=lambda x: x['rank'])
short_region = {'서울': '서울특별시', '부산': '부산광역시', '대구': '대구광역시', '인천': '인천광역시', '광주': '광주광역시', '대전': '대전광역시', '울산': '울산광역시', '세종': '세종특별자치시', '경기': '경기도', '강원': '강원특별자치도', '충북': '충청북도', '충남': '충청남도', '전북': '전북특별자치도', '전남': '전라남도', '경북': '경상북도', '경남': '경상남도', '제주': '제주특별자치도'}
for row in provinces:
    if row['진료년도'].strip() != '2025':
        continue
    region = short_region.get(row['시도구분'].strip())
    count = number(row['환자수'])
    code = row['주상병코드'].strip()
    if region and count is not None and code in names:
        output['province2025'].setdefault(region, []).append({'code': code, 'name': names[code], 'count': count})
for region, records in output['province2025'].items():
    records.sort(key=lambda x: (-x['count'], x['code']))
    output['province2025'][region] = [dict(rank=i + 1, **r) for i, r in enumerate(records[:10])]
assert len(output['national2024']) == 500
assert len(output['hypertension']['province']) == 17
assert len(output['province2025']) == 17
assert len(output['mood2024']) == 17
assert len(output['sleep2024']) > 200
path = Path('dist/clinical-2024-25.json')
path.write_text(json.dumps(output, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'Prepared {len(output["hypertension"]["district"])} hypertension districts, {len(output["sleep2024"])} sleep districts, 17 mood provinces, 500 national ranks, 17 province rank lists')
