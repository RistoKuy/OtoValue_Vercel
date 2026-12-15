"""Generate Python reference fixtures for parity, stats, and brand/type compatibility."""

import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

import joblib
import pandas as pd
import xgboost as xgb
from sklearn.model_selection import train_test_split

FEATURES = ["year", "km_1", "brand", "machine_type", "location", "brand_type"]
SEED = 42


def load_reference(artifact_dir: Path):
    sys.path.insert(0, str(Path(__file__).parent))
    pre = joblib.load(artifact_dir / "preprocessing.joblib")
    booster = xgb.Booster()
    booster.load_model(str(artifact_dir / "model.json"))
    return pre, booster


def reference_prediction(pre, booster: xgb.Booster, row: dict) -> dict:
    Xt = pre.transform(pd.DataFrame([row])[FEATURES])
    dm = xgb.DMatrix(Xt, feature_names=list(pre.get_feature_names_out()), enable_categorical=True)
    price = float(booster.predict(dm)[0])
    contribs = booster.predict(dm, pred_contribs=True)[0]
    return {
        "price": price,
        "predicted_price": max(0, int(round(price))),
        "base_value": float(contribs[-1]),
        "shap": {FEATURES[i]: float(contribs[i]) for i in range(len(FEATURES))},
    }


def test_rows(dataset_path: Path, n: int = 300) -> list[dict]:
    df = pd.read_csv(dataset_path)
    df = df[df["listing__type"].isin(["Bekas", "Used"])].copy()
    df = df.rename(columns={"KM_1": "km_1"})
    df = df.drop_duplicates()
    df = df[FEATURES + ["price"]].dropna()
    _, X_test, _, _ = train_test_split(df[FEATURES], df["price"], test_size=0.2, random_state=SEED)
    rows: list[dict] = []
    for _, rec in X_test.iloc[:n].iterrows():
        rows.append({
            "year": int(rec["year"]),
            "km_1": int(rec["km_1"]),
            "brand": str(rec["brand"]),
            "machine_type": str(rec["machine_type"]),
            "location": str(rec["location"]),
            "brand_type": str(rec["brand_type"]),
        })
    return rows


def scenarios(row0: dict) -> list[tuple[str, dict, dict]]:
    def payload_from_row(r: dict, km_1=None, km_2=None) -> dict:
        return {
            "brand": r["brand"],
            "brand_type": r["brand_type"],
            "machine_type": r["machine_type"],
            "location": r["location"],
            "year": r["year"],
            "km_1": r["km_1"] if km_1 is None and km_2 is None else km_1,
            "km_2": km_2,
        }

    r_tipikal = dict(row0)
    r_km = {**row0, "km_1": 1000000}
    r_tua = {**row0, "year": 1930}
    r_asing = {**row0, "brand_type": "Playwright Unknown Model", "location": "Lokasi Baru"}
    r_fb = dict(row0)

    return [
        ("tipikal", payload_from_row(r_tipikal), r_tipikal),
        ("km-ekstrem", payload_from_row(r_km), r_km),
        ("tahun-tua", payload_from_row(r_tua), r_tua),
        ("asing", payload_from_row(r_asing), r_asing),
        ("fallback-km2", payload_from_row(r_fb, km_1=None, km_2=row0["km_1"]), r_fb),
    ]


def stats_reference(rows: list[list], filters: dict, bins: int = 12) -> dict:
    # rows: [brand, machine_type, location, year, km_1, price]
    seeded = len(rows) > 0
    filtered = []
    for r in rows:
        if filters.get("brand") and r[0] != filters["brand"]:
            continue
        if filters.get("location") and r[2] != filters["location"]:
            continue
        if filters.get("machine_type") and r[1] != filters["machine_type"]:
            continue
        if filters.get("year_min") is not None and r[3] < filters["year_min"]:
            continue
        if filters.get("year_max") is not None and r[3] > filters["year_max"]:
            continue
        filtered.append(r)

    clean_filters = {k: v for k, v in filters.items() if v is not None}
    total = len(filtered)
    if total == 0:
        return {
            "seeded": seeded,
            "filters": clean_filters,
            "total": 0,
            "price_min": None,
            "price_avg": None,
            "price_max": None,
            "year_min": None,
            "year_avg": None,
            "year_max": None,
            "km_avg": None,
            "brands": 0,
            "locations": 0,
            "top_brands": [],
            "by_location": [],
            "by_year": [],
            "by_machine": [],
            "price_histogram": [],
        }

    prices = [r[5] for r in filtered]
    years = [r[3] for r in filtered]
    kms = [r[4] for r in filtered]

    brand_stats: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    loc_counts: dict[str, int] = defaultdict(int)
    year_counts: dict[int, int] = defaultdict(int)
    machine_counts: dict[str, int] = defaultdict(int)

    for b, m, loc, y, _, p in filtered:
        brand_stats[b][0] += 1
        brand_stats[b][1] += p
        loc_counts[loc] += 1
        year_counts[y] += 1
        machine_counts[m] += 1

    top_brands = [
        {"brand": b, "count": cnt, "avg_price": float(ps / cnt)}
        for b, (cnt, ps) in sorted(brand_stats.items(), key=lambda kv: (-kv[1][0], kv[0]))[:10]
    ]
    by_location = [{"location": k, "count": loc_counts[k]} for k in sorted(loc_counts.keys())]
    by_year = [{"year": k, "count": year_counts[k]} for k in sorted(year_counts.keys())]
    by_machine = [{"machine_type": k, "count": machine_counts[k]} for k in sorted(machine_counts.keys())]

    prices_sorted = sorted(prices)
    lo, hi = prices_sorted[0], prices_sorted[-1]
    width = max(1, (hi - lo) / bins)
    buckets = [{"min": float(lo + i * width), "max": float(lo + (i + 1) * width), "count": 0} for i in range(bins)]
    for p in prices_sorted:
        buckets[min(bins - 1, int((p - lo) / width))]["count"] += 1

    return {
        "seeded": seeded,
        "filters": clean_filters,
        "total": total,
        "price_min": min(prices),
        "price_avg": float(sum(prices) / total),
        "price_max": max(prices),
        "year_min": min(years),
        "year_avg": float(sum(years) / total),
        "year_max": max(years),
        "km_avg": float(sum(kms) / total),
        "brands": len(brand_stats),
        "locations": len(loc_counts),
        "top_brands": top_brands,
        "by_location": by_location,
        "by_year": by_year,
        "by_machine": by_machine,
        "price_histogram": buckets,
    }


def normalize_name(value: str) -> str:
    return " ".join(re.sub(r"[\W_]+", " ", value.casefold()).split())


def brands_for_type(pairs_raw: list[list[str]], brand_type: str) -> set[str]:
    pairs = {(brand, normalize_name(model)) for brand, model in pairs_raw}
    name = normalize_name(brand_type)
    if not name:
        return set()
    brands = sorted({normalize_name(brand) for brand, _ in pairs}, key=len, reverse=True)
    for known_brand in brands:
        if name.startswith(f"{known_brand} "):
            name = name[len(known_brand) + 1:]
            break
    return {brand for brand, model in pairs if model == name or model.startswith(f"{name} ")}


def main() -> None:
    artifact_dir = Path(os.getenv("SOURCE_ARTIFACT_DIR", "source/artifacts/xgb-v1"))
    dataset_path = Path(os.getenv("SOURCE_DATASET_PATH", "source/dataset.csv"))
    runtime_dir = Path(os.getenv("RUNTIME_DATA_DIR", "data/runtime"))
    out_dir = Path("tests/fixtures")
    out_dir.mkdir(parents=True, exist_ok=True)

    pre, booster = load_reference(artifact_dir)
    manifest = json.loads((runtime_dir / "manifest.json").read_text(encoding="utf-8"))

    rows300 = test_rows(dataset_path, n=300)
    parity_cases = []
    for idx, row in enumerate(rows300):
        payload = {
            "brand": row["brand"],
            "brand_type": row["brand_type"],
            "machine_type": row["machine_type"],
            "location": row["location"],
            "year": row["year"],
            "km_1": row["km_1"],
            "km_2": None,
        }
        parity_cases.append({
            "name": f"test-{idx:03d}",
            "payload": payload,
            "row": row,
            "expected": reference_prediction(pre, booster, row),
        })

    for name, payload, row in scenarios(rows300[0]):
        parity_cases.append({
            "name": name,
            "payload": payload,
            "row": row,
            "expected": reference_prediction(pre, booster, row),
        })

    (out_dir / "parity_cases.json").write_text(
        json.dumps({"model_version": manifest["model_version"], "cases": parity_cases}, ensure_ascii=False),
        encoding="utf-8",
    )

    listings_rows = json.loads((runtime_dir / "listings.json").read_text(encoding="utf-8"))["rows"]
    filter_sets = [
        {},
        {"brand": "Toyota"},
        {"machine_type": "Manual", "year_min": 2015, "year_max": 2020},
        {"location": "DKI Jakarta"},
        {"brand": "Tidak Ada"},
        {"year_min": 2020, "year_max": 2010},
    ]
    stats_cases = [{"filters": f, "expected": stats_reference(listings_rows, f)} for f in filter_sets]
    (out_dir / "stats_expected.json").write_text(
        json.dumps({"cases": stats_cases}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    brand_pairs = json.loads((runtime_dir / "brand_types.json").read_text(encoding="utf-8"))["pairs"]
    compat_inputs = [
        ("Toyota", "Avanza"),
        ("Geely", "Avanza"),
        ("Datsun", "Honda City"),
        ("Honda", "City"),
        ("Honda", "City 1.5 E Sedan"),
        ("Honda", "Honda City 1.5 E Sedan"),
        ("toyota", "AVANZA"),
        ("Honda", "city-1.5"),
        ("Honda", "Playwright Unknown Model"),
        ("Honda", "Honda"),
    ]
    compat_cases = []
    for brand, brand_type in compat_inputs:
        matches = brands_for_type(brand_pairs, brand_type)
        norm_brand = normalize_name(brand)
        compat_cases.append({
            "brand": brand,
            "brand_type": brand_type,
            "expected": {
                "is_known": bool(matches),
                "matches_brand": norm_brand in {normalize_name(b) for b in matches},
            },
        })
    (out_dir / "compat_expected.json").write_text(
        json.dumps({"cases": compat_cases}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(f"wrote {len(parity_cases)} parity cases, {len(stats_cases)} stats cases, {len(compat_cases)} compat cases")


if __name__ == "__main__":
    main()
