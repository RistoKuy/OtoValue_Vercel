"""Export frozen xgb-v1 artifacts and Bekas/Used listings to static runtime JSON."""

import argparse
import copy
import csv
import gzip
import hashlib
import json
import math
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

FEATURES = ["year", "km_1", "brand", "machine_type", "location", "brand_type"]
CATEGORICAL_FEATURES = ["brand", "machine_type", "location", "brand_type"]
DROPPED_TREE_FIELDS = ("base_weights", "loss_changes", "parents", "id", "tree_param")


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


def validate_model_schema(raw_model: dict, categories: dict[str, list[str]]) -> None:
    learner = raw_model.get("learner", {})
    obj_name = learner.get("objective", {}).get("name")
    if obj_name != "reg:squarederror":
        raise ValueError(f"unsupported objective: {obj_name}")

    booster_name = learner.get("gradient_booster", {}).get("name")
    if booster_name != "gbtree":
        raise ValueError(f"unsupported gradient booster: {booster_name}")

    if learner.get("feature_names") != FEATURES:
        raise ValueError(f"unexpected feature_names: {learner.get('feature_names')}")

    feature_types = learner.get("feature_types")
    if not isinstance(feature_types, list) or len(feature_types) != len(FEATURES):
        raise ValueError(f"unexpected feature_types: {feature_types}")
    for feat, ftype in zip(FEATURES, feature_types):
        if feat in CATEGORICAL_FEATURES:
            if ftype != "c":
                raise ValueError(f"expected categorical feature_type 'c' for {feat}, got {ftype}")
        elif ftype not in ("q", "int", "float"):
            raise ValueError(f"expected numeric feature_type for {feat}, got {ftype}")

    cat_limits = {f: len(categories[f]) for f in CATEGORICAL_FEATURES}
    trees = learner.get("gradient_booster", {}).get("model", {}).get("trees", [])
    for t_idx, tree in enumerate(trees):
        nodes = tree.get("categories_nodes", [])
        segs = tree.get("categories_segments", [])
        sizes = tree.get("categories_sizes", [])
        cats = tree.get("categories", [])
        split_indices = tree["split_indices"]
        for k, node_id in enumerate(nodes):
            feat = FEATURES[split_indices[node_id]]
            limit = cat_limits.get(feat)
            if limit is None:
                raise ValueError(f"categorical split on non-categorical feature {feat} at tree {t_idx}")
            start = segs[k]
            end = start + sizes[k]
            for code in cats[start:end]:
                if not isinstance(code, int) or code < 0 or code >= limit:
                    raise ValueError(f"out-of-range category code {code} for {feat} (limit {limit}) at tree {t_idx}")


def prune_model_for_runtime(raw_model: dict) -> dict:
    pruned = copy.deepcopy(raw_model)
    for tree in pruned["learner"]["gradient_booster"]["model"]["trees"]:
        for field in DROPPED_TREE_FIELDS:
            tree.pop(field, None)
        tree["split_conditions"] = [
            None if isinstance(v, float) and math.isnan(v) else v
            for v in tree["split_conditions"]
        ]
    return pruned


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
    raw_model = json.loads((artifact_dir / "model.json").read_text(encoding="utf-8"))
    validate_model_schema(raw_model, categories)
    pruned_model = prune_model_for_runtime(raw_model)
    gz_bytes = gzip.compress(
        json.dumps(pruned_model, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8"),
        compresslevel=9,
        mtime=0,
    )
    gz_path = out_dir / "model.json.gz"
    gz_path.write_bytes(gz_bytes)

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
        "model_gz_sha256": sha256(gz_path),
        "dataset_sha256": sha256(dataset_path),
        "listing_rows": len(rows),
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    write_json(out_dir / "manifest.json", manifest, compact=False)
    print(f"exported {model_version}: {len(rows)} listings, {len(pairs)} brand/type pairs -> {out_dir}")


if __name__ == "__main__":
    main()
