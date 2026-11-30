"""Prepare small, self-hosted 2023 boundaries and verified current station locations."""
import json
from pathlib import Path

ROOT = Path(__file__).parent
DATA = ROOT / 'data'
DIST = ROOT / 'dist'


def simplify(points, tolerance=.0015):
    # Douglas-Peucker on closed ring, retaining its end points.
    if len(points) < 12:
        return points
    start, end = points[0], points[-2]
    line = points[:-1]
    def dist(p, a, b):
        dx, dy = b[0]-a[0], b[1]-a[1]
        if not dx and not dy:
            return ((p[0]-a[0])**2+(p[1]-a[1])**2)**.5
        t = max(0, min(1, ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)))
        return ((p[0]-a[0]-t*dx)**2+(p[1]-a[1]-t*dy)**2)**.5
    def recur(seq):
        if len(seq) < 3:
            return [seq[0], seq[-1]]
        i = max(range(1, len(seq)-1), key=lambda k: dist(seq[k],seq[0],seq[-1]))
        if dist(seq[i],seq[0],seq[-1]) <= tolerance:
            return [seq[0],seq[-1]]
        return recur(seq[:i+1])[:-1] + recur(seq[i:])
    out = recur(line)
    return (out if len(out)>=3 else line) + [out[0] if len(out)>=3 else line[0]]


def in_ring(lon, lat, ring):
    inside = False
    prev = ring[-1]
    for cur in ring:
        x1,y1 = prev; x2,y2 = cur
        if (y1 > lat) != (y2 > lat) and lon < (x2-x1)*(lat-y1)/(y2-y1)+x1:
            inside = not inside
        prev = cur
    return inside


def in_shape(lon, lat, geometry):
    polygons = [geometry['coordinates']] if geometry['type']=='Polygon' else geometry['coordinates']
    return any(in_ring(lon,lat,poly[0]) and not any(in_ring(lon,lat,hole) for hole in poly[1:]) for poly in polygons)


def compact_geo(source, output, keys):
    src=json.loads((DATA/source).read_text())
    features=[]
    for feature in src['features']:
        geo=feature['geometry']
        polys=[geo['coordinates']] if geo['type']=='Polygon' else geo['coordinates']
        coords=[[[[round(n,5) for n in p] for p in simplify(r)] for r in poly] for poly in polys]
        newgeo={'type':geo['type'],'coordinates':coords[0] if geo['type']=='Polygon' else coords}
        features.append({'type':'Feature','properties':{k:feature['properties'][k] for k in keys},'geometry':newgeo})
    (DIST/output).write_text(json.dumps({'type':'FeatureCollection','features':features},ensure_ascii=False,separators=(',',':')))
    return src['features']


provinces=compact_geo('provinces-2023.geojson','provinces.json',['CTPRVN_CD','CTP_KOR_NM'])
districts=compact_geo('districts-2023.geojson','districts.json',['SIG_CD','FULL_NM','SIG_KOR_NM','CTPRVN_CD'])
station_rows=[]
for line in (ROOT/'stations.tsv').read_text().splitlines():
    label,lat,lon=line.split('|')
    province,name=label.split('/',1)
    lat,lon=float(lat),float(lon)
    district=next((f for f in districts if in_shape(lon,lat,f['geometry'])),None)
    if district is None:
        raise ValueError(f'No 2023 district polygon for {label}')
    station_rows.append({'name':name,'region':province,'lat':lat,'lon':lon,
                         'district':district['properties']['SIG_KOR_NM'],
                         'districtCode':district['properties']['SIG_CD'],
                         'districtFull':district['properties']['FULL_NM']})
if len(station_rows)!=86:
    raise ValueError(f'Expected 86 checked sites, got {len(station_rows)}')
(DIST/'stations.json').write_text(json.dumps(station_rows,ensure_ascii=False,separators=(',',':')))
(DIST/'health-2024.json').write_bytes((ROOT/'health-2024.json').read_bytes())
print(f'{len(provinces)} provinces, {len(districts)} districts, {len(station_rows)} located stations')
