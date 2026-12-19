"""
01_download_datasets.py

Downloads the real GoodScents (TGSC) + Leffingwell merged molecular odor dataset
from Hugging Face (Hari5115/molecular-odor-dataset), validates SMILES with RDKit,
deduplicates into a single catalog, builds pipe-separated odor descriptors, and
saves backend/data/full_aroma_catalog.csv.

Zero mock data or synthetic fallbacks.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import List, Tuple

import pandas as pd
import requests
from rdkit import Chem

BASE_URL = "https://huggingface.co/datasets/Hari5115/molecular-odor-dataset/resolve/main/data"
FILES = ["train.csv", "val.csv", "test.csv", "labels.csv"]

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
OUTPUT_CSV = DATA_DIR / "full_aroma_catalog.csv"


def download_file(filename: str) -> Path:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    dest = RAW_DIR / filename
    if dest.exists() and dest.stat().st_size > 0:
        print(f"[cache] {filename} already exists ({dest.stat().st_size:,} bytes)")
        return dest

    url = f"{BASE_URL}/{filename}"
    print(f"[download] Fetching {url} ...")
    resp = requests.get(url, timeout=120)
    resp.raise_for_status()
    dest.write_bytes(resp.content)
    print(f"[download] Saved {dest.name} ({len(resp.content):,} bytes)")
    return dest


def detect_smiles_col(columns: List[str]) -> str:
    for candidate in ("smiles", "SMILES", "nonStereoSMILES", "canonical_smiles"):
        if candidate in columns:
            return candidate
    for col in columns:
        if "smiles" in col.lower():
            return col
    raise ValueError(f"Could not find SMILES column in: {columns}")


def load_label_names(labels_path: Path, df_columns: List[str], smiles_col: str) -> List[str]:
    # labels.csv may have no header row (e.g. 'fruity' on line 1)
    labels_no_hdr = pd.read_csv(labels_path, header=None)
    print(f"[labels] labels.csv (header=None) shape={labels_no_hdr.shape}")
    label_candidates: List[str] = []
    if labels_no_hdr.shape[1] == 1:
        raw_vals = labels_no_hdr.iloc[:, 0].astype(str).str.strip().tolist()
        # Drop first item only if it is clearly a header word not present in df_columns
        if raw_vals and raw_vals[0].lower() in ("label", "labels", "descriptor", "descriptors", "name", "odor") and raw_vals[0] not in df_columns:
            raw_vals = raw_vals[1:]
        label_candidates = raw_vals
    else:
        labels_df = pd.read_csv(labels_path)
        for col in ("label", "descriptor", "name", "odor"):
            if col in labels_df.columns:
                label_candidates = labels_df[col].astype(str).str.strip().tolist()
                break
        if not label_candidates:
            for col in labels_df.columns:
                if not pd.api.types.is_numeric_dtype(labels_df[col]):
                    label_candidates = labels_df[col].astype(str).str.strip().tolist()
                    break

    matched = [c for c in label_candidates if c in df_columns]
    if len(matched) >= 10:
        return matched

    meta_cols = {
        smiles_col,
        "id",
        "ID",
        "name",
        "common_name",
        "cas",
        "cas_number",
        "source",
        "split",
        "_split",
        "sentences",
        "descriptors",
    }
    return [c for c in df_columns if c not in meta_cols]


def canonicalize_smiles(raw: str) -> str | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    mol = Chem.MolFromSmiles(raw.strip())
    if mol is None:
        return None
    return Chem.MolToSmiles(mol, canonical=True)


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    paths = {f: download_file(f) for f in FILES}

    splits = []
    for split_name in ("train", "val", "test"):
        df = pd.read_csv(paths[f"{split_name}.csv"])
        df["_split"] = split_name
        print(f"[load] {split_name}.csv: {len(df):,} rows, {df.shape[1] - 1} cols")
        splits.append(df)

    combined = pd.concat(splits, ignore_index=True)
    print(f"[merge] Total concatenated rows: {len(combined):,}")
    print(f"[merge] Columns ({len(combined.columns)}): {list(combined.columns)}")

    smiles_col = detect_smiles_col(list(combined.columns))
    print(f"[schema] Using SMILES column: '{smiles_col}'")

    label_cols = load_label_names(paths["labels.csv"], list(combined.columns), smiles_col)
    print(f"[schema] Detected {len(label_cols)} odor descriptor columns: {label_cols[:10]}...")

    # Ensure label columns are clean numeric 0/1 ints
    for col in label_cols:
        combined[col] = pd.to_numeric(combined[col], errors="coerce").fillna(0).astype(int)
        combined[col] = (combined[col] > 0).astype(int)

    # Validate & canonicalize SMILES via RDKit
    combined["smiles"] = combined[smiles_col].apply(canonicalize_smiles)
    invalid_count = int(combined["smiles"].isna().sum())
    if invalid_count > 0:
        print(f"[rdkit] Dropping {invalid_count} rows with invalid SMILES")
        combined = combined.dropna(subset=["smiles"]).copy()

    # Track split priority: train > val > test for clean OpenPOM training
    split_priority = {"train": 0, "val": 1, "test": 2}
    combined["_split_rank"] = combined["_split"].map(split_priority).fillna(9)
    combined = combined.sort_values("_split_rank", kind="stable")

    # Deduplicate by canonical SMILES, OR-merging odor descriptor columns
    agg_dict = {col: "max" for col in label_cols}
    agg_dict["_split"] = "first"

    # Preserve any optional name/sentences columns if present in source dataset
    for optional_col in ("sentences", "name", "common_name", "cas", "cas_number"):
        if optional_col in combined.columns and optional_col not in label_cols and optional_col != smiles_col:
            agg_dict[optional_col] = "first"

    dedup = combined.groupby("smiles", sort=False, as_index=False).agg(agg_dict)
    dedup = dedup.rename(columns={"_split": "split"})

    # Build clean pipe-separated descriptors column
    label_matrix = dedup[label_cols].to_numpy()
    descriptor_strings: List[str] = []
    for row in label_matrix:
        active = [label_cols[j] for j, val in enumerate(row) if val == 1]
        descriptor_strings.append("|".join(active))
    dedup["descriptors"] = descriptor_strings

    # Build metadata placeholders (populated by 03_merge_ifra.py)
    if "common_name" not in dedup.columns:
        dedup["common_name"] = ""
    if "cas_number" not in dedup.columns:
        dedup["cas_number"] = ""
    dedup["compliance_status"] = "Safe"
    dedup["max_usage_limit_pct"] = ""
    dedup["amendment_note"] = ""

    # Assign stable integer molecule_id
    dedup.insert(0, "molecule_id", range(len(dedup)))

    # Order columns cleanly
    front_cols = [
        "molecule_id",
        "smiles",
        "common_name",
        "cas_number",
        "descriptors",
        "split",
        "compliance_status",
        "max_usage_limit_pct",
        "amendment_note",
    ]
    extra_cols = [c for c in dedup.columns if c not in front_cols and c not in label_cols]
    ordered_cols = front_cols + extra_cols + label_cols
    dedup = dedup[ordered_cols]

    # Save label column manifest for downstream OpenPOM script
    manifest_path = DATA_DIR / "odor_labels.json"
    manifest_path.write_text(json.dumps(label_cols, indent=2), encoding="utf-8")

    dedup.to_csv(OUTPUT_CSV, index=False, encoding="utf-8")

    split_counts = dedup["split"].value_counts().to_dict()
    non_empty_desc = int((dedup["descriptors"].str.len() > 0).sum())
    print(f"[done] Saved {len(dedup):,} unique RDKit-validated molecules to {OUTPUT_CSV}")
    print(f"[done] Odor descriptor columns: {len(label_cols)} (saved to {manifest_path.name})")
    print(f"[done] Split counts: {split_counts}")
    print(f"[done] Molecules with >=1 odor descriptor: {non_empty_desc:,}")


if __name__ == "__main__":
    main()
