"""Prepare 2024 district-level depression and ischemic-heart utilization data.

Inputs are user-provided aggregate workbooks. Output keys use the Site's 2023
SIG_CD geography. Nonmatching survey geographies are left missing rather than
being redistributed across districts.
"""

import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

from openpyxl import load_workbook


ROOT = Path(__file__).resolve().parent
DISTRICTS = ROOT / "dist" / "districts.json"
PROVINCES = {
    "서울": "서울특별시", "부산": "부산광역시", "대구": "대구광역시",
    "인천": "인천광역시", "광주": "광주광역시", "대전": "대전광역시",
    "울산": "울산광역시", "세종": "세종특별자치시", "경기": "경기도",
    "강원": "강원특별자치도", "충북": "충청북도", "충남": "충청남도",
    "전북": "전북특별자치도", "전남": "전라남도", "경북": "경상북도",
    "경남": "경상남도", "제주": "제주특별자치도",
    "전라북도": "전북특별자치도", "강원도": "강원특별자치도",
}


def norm(text):
    value = str(text or "").strip()
    value = PROVINCES.get(value, value)
    return value.replace("전라북도", "전북특별자치도").replace("강원도", "강원특별자치도")


def integer(value):
    if value is None or str(value).strip() == "":
        return None
    return int(str(value).replace(",", "").strip())


def rate_cell(value):
    if value is None or str(value).strip() in {"", "-", "…", "·"}:
        return {"rate": None, "standard_error": None, "marker": None}
    match = re.fullmatch(r"\s*([0-9,]+(?:\.\d+)?)\s*(?:\(([0-9.]+)\))?\s*(\*)?\s*", str(value))
    if not match:
        raise ValueError(f"Unrecognized rate cell format: {value!r}")
    return {
        "rate": float(match.group(1).replace(",", "")),
        "standard_error": float(match.group(2)) if match.group(2) else None,
        "marker": match.group(3) or None,
    }


def read_depression(path, site_by_name):
    wb = load_workbook(path, read_only=True, data_only=True)
    result = {name: {} for name in ("mood_experience", "phq9_symptoms")}
    sheet_map = {
        "18.우울감": "mood_experience",
        "19.우울증상": "phq9_symptoms",
    }
    for sheet, indicator in sheet_map.items():
        ws = wb[sheet]
        current_province = ""
        for row in ws.iter_rows(min_row=14, values_only=True):
            if row[2]:
                current_province = norm(row[2])
            if not row[3]:
                continue
            area = str(row[3]).strip()
            if current_province == "세종특별자치시" and area == "세종시":
                area = "세종특별자치시"
            source_name = f"{current_province} {area}"
            district_name = source_name
            n = integer(row[52])
            crude = rate_cell(row[53])
            standardized = rate_cell(row[54])
            if n is None and crude["rate"] is None and standardized["rate"] is None:
                continue  # Historical geographies with no 2024 result.
            if district_name not in site_by_name:
                continue  # Do not apportion a city/health-area value to its wards.
            if district_name in result[indicator]:
                if result[indicator][district_name]["n"] is None and n is not None:
                    pass  # Prefer a 2024 row over a blank historical row.
                else:
                    raise ValueError(f"Duplicate 2024 value for {indicator}: {district_name}")
            result[indicator][district_name] = {
                "n": n,
                "crude_percent": crude["rate"],
                "standardized_percent": standardized["rate"],
                "standardized_se_percent": standardized["standard_error"],
                "standardized_marker": standardized["marker"],
                "source_area": source_name,
                "match_method": "exact_2023_sgg_name",
            }
    wb.close()
    return result


def read_ischemic(path, site_by_name):
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb.active
    direct = {}
    bucheon_parts = []
    for row in ws.iter_rows(min_row=4, values_only=True):
        province, district = row[0], row[1]
        if not province or str(province).strip() == "전체" or str(district).strip() == "전체":
            continue
        name = f"{norm(province)} {str(district).strip()}"
        record = {
            "population": integer(row[8]),
            "events": integer(row[9]),
            "crude_percent": float(row[10]) if row[10] is not None else None,
            "standardized_percent": float(row[11]) if row[11] is not None else None,
            "source_area": name,
            "match_method": "exact_2023_sgg_name",
        }
        if name in site_by_name:
            if name in direct:
                raise ValueError(f"Duplicate ischemic value for {name}")
            direct[name] = record
        elif norm(province) == "경기도" and str(district).strip() in {"부천시 원미구", "부천시 소사구", "부천시 오정구"}:
            bucheon_parts.append(record)
    wb.close()
    if bucheon_parts:
        parent = "경기도 부천시"
        if parent not in site_by_name or len(bucheon_parts) != 3:
            raise ValueError("Bucheon subdistricts cannot be reconciled with the 2023 Site boundary.")
        population = sum(r["population"] for r in bucheon_parts)
        events = sum(r["events"] for r in bucheon_parts)
        direct[parent] = {
            "population": population,
            "events": events,
            "crude_percent": round(100 * events / population, 2),
            "standardized_percent": None,
            "source_area": "부천시 원미구·소사구·오정구 합산",
            "match_method": "counts_aggregated_to_2023_bucheon; standardized_rate_not_derivable",
        }
    return direct


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--depression-xlsx", required=True)
    parser.add_argument("--ischemic-xlsx", required=True)
    args = parser.parse_args()

    features = json.loads(DISTRICTS.read_text(encoding="utf-8"))["features"]
    site_by_name = {}
    for feature in features:
        prop = feature["properties"]
        name = norm(prop["FULL_NM"])
        site_by_name[name] = str(prop["SIG_CD"])
    depression = read_depression(args.depression_xlsx, site_by_name)
    ischemic = read_ischemic(args.ischemic_xlsx, site_by_name)

    districts = []
    for name, code in sorted(site_by_name.items(), key=lambda item: item[1]):
        districts.append({
            "sig_cd": code,
            "sgg_name": name,
            "year": 2024,
            "depression_mood_experience": depression["mood_experience"].get(name),
            "depression_phq9_symptoms": depression["phq9_symptoms"].get(name),
            "ischemic_utilization": ischemic.get(name),
        })

    payload = {
        "schema_version": 1,
        "reference_year": 2024,
        "boundary_year": 2023,
        "unit": "SIG_CD / 시군구",
        "district_count": len(districts),
        "sources": {
            "depression": Path(args.depression_xlsx).name,
            "ischemic": Path(args.ischemic_xlsx).name,
        },
        "indicators": {
            "depression_mood_experience": {
                "definition": "지난 1년 중 연속 2주 이상 일상생활에 지장을 준 우울감 경험률",
                "source_sheet": "18.우울감",
                "preferred_regression_value": "standardized_percent",
                "note": "표준화율을 우선 사용하고 조율·표준오차·표식을 보존했습니다.",
            },
            "depression_phq9_symptoms": {
                "definition": "PHQ-9 총점 10점 이상 우울증상 유병률",
                "source_sheet": "19.우울증상",
                "preferred_regression_value": "standardized_percent",
                "note": "우울 진단·의료이용률과 다른 주민 설문 유병 지표입니다.",
            },
            "ischemic_utilization": {
                "definition": "2024년 허혈성 심장질환 전체 의료이용률",
                "preferred_regression_value": "standardized_percent",
                "note": "발생률·유병률이 아닌 의료이용 지표입니다. 부천시는 2023년 경계에 맞춰 분자·분모를 합산했으며 표준화율은 재계산 불가라 결측으로 둡니다.",
            },
        },
        "coverage": {
            "mood_experience_exact_districts": len(depression["mood_experience"]),
            "phq9_exact_districts": len(depression["phq9_symptoms"]),
            "ischemic_districts": len(ischemic),
            "ischemic_standardized_districts": sum(v["standardized_percent"] is not None for v in ischemic.values()),
        },
        "districts": districts,
    }
    out_json = ROOT / "dist" / "health-outcomes-2024.json"
    out_csv = ROOT / "dist" / "health-outcomes-2024.csv"
    out_json.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    columns = [
        "year", "sig_cd", "sgg_name",
        "mood_n", "mood_crude_percent", "mood_standardized_percent", "mood_standardized_se_percent", "mood_standardized_marker",
        "phq9_n", "phq9_crude_percent", "phq9_standardized_percent", "phq9_standardized_se_percent", "phq9_standardized_marker",
        "ischemic_population", "ischemic_events", "ischemic_crude_percent", "ischemic_standardized_percent", "ischemic_match_method",
    ]
    with out_csv.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns)
        writer.writeheader()
        for d in districts:
            mood = d["depression_mood_experience"] or {}
            phq9 = d["depression_phq9_symptoms"] or {}
            ish = d["ischemic_utilization"] or {}
            writer.writerow({
                "year": d["year"], "sig_cd": d["sig_cd"], "sgg_name": d["sgg_name"],
                "mood_n": mood.get("n"), "mood_crude_percent": mood.get("crude_percent"),
                "mood_standardized_percent": mood.get("standardized_percent"), "mood_standardized_se_percent": mood.get("standardized_se_percent"),
                "mood_standardized_marker": mood.get("standardized_marker"),
                "phq9_n": phq9.get("n"), "phq9_crude_percent": phq9.get("crude_percent"),
                "phq9_standardized_percent": phq9.get("standardized_percent"), "phq9_standardized_se_percent": phq9.get("standardized_se_percent"),
                "phq9_standardized_marker": phq9.get("standardized_marker"),
                "ischemic_population": ish.get("population"), "ischemic_events": ish.get("events"),
                "ischemic_crude_percent": ish.get("crude_percent"), "ischemic_standardized_percent": ish.get("standardized_percent"),
                "ischemic_match_method": ish.get("match_method"),
            })
    print(json.dumps(payload["coverage"], ensure_ascii=False))
    print(f"Wrote {out_json} and {out_csv} ({len(districts)} districts)")


if __name__ == "__main__":
    main()
