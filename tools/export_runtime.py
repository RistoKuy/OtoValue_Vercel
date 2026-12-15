"""Export frozen xgb-v1 artifacts and Bekas/Used listings to static runtime JSON."""

import argparse
import csv
import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

FEATURES = ["year", "km_1", "brand", "machine_type", "location", "brand_type"]
CATEGORICAL_FEATURES = ["brand", "machine_type", "location", "brand_type"]


def load_categories(artifact_dir: Path) -> dict[str, list[str]]:
    sys.path.insert(0, str(Path(__file__).parent))
    import joblib

    pre = joblib.load(artifact_dir / "preprocessing.joblib")
    return {col: [str(v) for v in pre.categories_[col]] for col in CATEGORICAL_FEATURES}


def export_listings(dataset_path: Path) -> tuple[list[list], list[list[str]]]:
    rows: list[list] = []
    pairs: set[tuple[str, str]] = set()
    with open(dataset_path, newline="", encoding="utf-8") as fp:
        for r in csv.DictReader(fp):
            if r.get("listing__type") not in ("Bekas", "Used"):
                continue
            brand = r["brand"]
            brand_type = r["brand_type"]
            rows.append([
                brand,
                r["machine_type"],
                r["location"],
                int(r["year"]),
                int(float(r["KM_1"])),
                int(float(r["price"])),
            ])
            pairs.add((brand, brand_type))
    sorted_pairs = [[b, t] for b, t in sorted(pairs)]
    return rows, sorted_pairs


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path: Path, data: object, compact: bool = False) -> None:
    kwargs = {"ensure_ascii": False}
    if compact:
        kwargs["separators"] = (",", ":")
    else:
        kwargs["indent"] = 2
    path.write_text(json.dumps(data, **kwargs), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export runtime JSON for OtoValue Vercel.")
    parser.add_argument("--artifact-dir", default=os.getenv("SOURCE_ARTIFACT_DIR", "source/artifacts/xgb-v1"))
    parser.add_argument("--dataset", default=os.getenv("SOURCE_DATASET_PATH", "source/dataset.csv"))
    parser.add_argument("--out", default=os.getenv("RUNTIME_DATA_DIR", "data/runtime"))
    args = parser.parse_args()

    artifact_dir = Path(args.artifact_dir)
    dataset_path = Path(args.dataset)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    training_config = json.loads((artifact_dir / "training_config.json").read_text(encoding="utf-8"))
    model_version = training_config["model_version"]

    shutil.copyfile(artifact_dir / "model.json", out_dir / "model.json")
    shutil.copyfile(artifact_dir / "metrics.json", out_dir / "metrics.json")

    categories = load_categories(artifact_dir)
    rows, pairs = export_listings(dataset_path)

    write_json(out_dir / "categories.json", categories, compact=True)
    write_json(
        out_dir / "listings.json",
        {"columns": ["brand", "machine_type", "location", "year", "km_1", "price"], "rows": rows},
        compact=True,
    )
    write_json(out_dir / "brand_types.json", {"pairs": pairs}, compact=True)

    manifest = {
        "model_version": model_version,
        "model_name": "xgboost",
        "features": FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "model_sha256": sha256(out_dir / "model.json"),
        "dataset_sha256": sha256(dataset_path),
        "listing_rows": len(rows),
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    write_json(out_dir / "manifest.json", manifest, compact=False)
    print(f"exported {model_version}: {len(rows)} listings, {len(pairs)} brand/type pairs -> {out_dir}")


if __name__ == "__main__":
    main()
