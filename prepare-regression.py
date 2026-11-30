"""Create the compact regression payload used by the public demo."""

import csv
import json
from pathlib import Path


ROOT = Path(__file__).parent
SOURCE = ROOT.parent / 'outputs' / 'integrated_regression_2025' / 'intermediate'


def rows(name):
    with open(SOURCE / name, encoding='utf-8-sig', newline='') as handle:
        return list(csv.DictReader(handle))


model = next(r for r in rows('회귀모형_비교.csv') if r['모형'] == 'M3_전체6요인_데모')
coef_rows = [r for r in rows('회귀계수_표준화.csv') if r['모형'] == 'M3_전체6요인_데모']
vif_rows = [r for r in rows('다중공선성_VIF.csv') if r['모형'] == 'M3_전체6요인_데모']
demo_rows = rows('데모_예측및요인기여도.csv')

factor_columns = {
    'road': ('도로교통량', '기여_도로교통량_dBA'),
    'commerce': ('상권', '기여_상권_dBA'),
    'rail': ('철도', '기여_철도_dBA'),
    'factory': ('공장', '기여_공장_dBA'),
    'people': ('유동활동(대중교통)', '기여_유동활동(대중교통)_dBA'),
    'air': ('항공', '기여_항공_dBA'),
}

coefs = {r['요인']: {
    'betaStd': float(r['표준화계수_dBA']),
    'p': float(r['p값']),
    'ciLow': float(r['95CI_하한']),
    'ciHigh': float(r['95CI_상한']),
} for r in coef_rows}

stations = {}
for r in demo_rows:
    region = r['측정소_2023행정구역'].split()[0]
    key = region + '|' + r['측정소명']
    stations[key] = {
        'stationId': r['station_id'],
        'observedAnnual': float(r['소음_2025연평균_dBA']),
        'fullPrediction': float(r['회귀예측소음_dBA']),
        'residual': float(r['예측잔차_관측빼기예측_dBA']),
        'imputed': int(r['대체입력변수수']),
        'status': r['데모예측상태'],
        'contributions': {factor_id: float(r[column]) for factor_id, (_, column) in factor_columns.items()},
        'raw': {
            'roadAadt': float(r['대표_AADT']) if r['대표_AADT'] else None,
            'nightStores500m': int(float(r['야간활동가능업소수_500m'])) if r['야간활동가능업소수_500m'] else None,
            'allStores500m': int(float(r['상가수_500m'])) if r['상가수_500m'] else None,
            'railDistanceM': float(r['nearest_rail_distance_m']) if r['nearest_rail_distance_m'] else None,
            'factoryCountSgg': int(float(r['factory_count_sgg'])) if r['factory_count_sgg'] else None,
            'transitDailySgg': float(r['transit_avg_daily_total']) if r['transit_avg_daily_total'] else None,
            'airportName': r['최근접_공항명'] or None,
            'airportDistanceKm': float(r['최근접_공항거리_km']) if r['최근접_공항거리_km'] else None,
            'airportDailyFlights': float(r['최근접_공항_일평균운항편수']) if r['최근접_공항_일평균운항편수'] else None,
        },
    }

payload = {
    'model': {
        'name': model['모형'],
        'outcome': '2025년 측정소별 연평균 소음도(dBA)',
        'trainingN': int(model['N']),
        'factorCount': int(model['설명변수수']),
        'intercept': coefs['절편']['betaStd'],
        'r2': float(model['R2']),
        'adjustedR2': float(model['수정_R2']),
        'loocvRmse': float(model['LOOCV_RMSE_dBA']),
        'loocvMae': float(model['LOOCV_MAE_dBA']),
        'maxVif': max(float(r['VIF']) for r in vif_rows),
        'interpretation': '표준화 설명변수의 탐색적 다중선형회귀. 요인 선택은 해당 지점의 모형 성분을 평균 수준(0)으로 되돌리는 시연이며 물리적 제거 또는 인과효과가 아님',
    },
    'coefficients': {factor_id: coefs[name] for factor_id, (name, _) in factor_columns.items()},
    'stations': stations,
}

(ROOT / 'dist' / 'regression-2025.json').write_text(
    json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f"Regression payload: {len(stations)} stations, N={model['N']}, adjusted R2={float(model['수정_R2']):.3f}")
