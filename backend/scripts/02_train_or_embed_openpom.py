"""
02_train_or_embed_openpom.py

Uses the official BioMachineLearning/openpom package (GraphFeaturizer +
MPNNPOMModel via DeepChem) on the 5,308 real GoodScents + Leffingwell molecules
in backend/data/full_aroma_catalog.csv.

- Trains (or loads saved checkpoint from backend/data/openpom_ckpt/) MPNNPOMModel
  on the 50 real multi-label odor tasks using the dataset's train/val/test split.
- Logs real validation & test macro ROC-AUC.
- Extracts penultimate-layer 256D Principal Odor Map embeddings via
  model.predict_embedding(), L2-normalizes them, and saves to
  backend/data/openpom_embeddings.npy.
- Fits umap.UMAP(n_components=2, metric='cosine', random_state=42) and saves to
  backend/data/pom_umap_2d.npy.

Zero mock data or synthetic fallbacks.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from typing import List

# Ensure DGL uses PyTorch backend without failing if ~/.dgl is restricted
os.environ.setdefault("DGLBACKEND", "pytorch")

import numpy as np
import pandas as pd
import torch
import umap
import deepchem as dc
from deepchem.models.optimizers import ExponentialDecay
from openpom.feat.graph_featurizer import GraphConvConstants, GraphFeaturizer
from openpom.models.mpnn_pom import MPNNPOMModel
from sklearn.metrics import roc_auc_score

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"
CATALOG_CSV = DATA_DIR / "full_aroma_catalog.csv"
LABELS_JSON = DATA_DIR / "odor_labels.json"
CKPT_DIR = DATA_DIR / "openpom_ckpt"
EMB_PATH = DATA_DIR / "openpom_embeddings.npy"
UMAP_PATH = DATA_DIR / "pom_umap_2d.npy"
METRICS_PATH = DATA_DIR / "openpom_metrics.json"


def compute_class_imbalance_ratios(y: np.ndarray) -> List[float]:
    ratios: List[float] = []
    for col in range(y.shape[1]):
        pos = float(np.sum(y[:, col] == 1))
        neg = float(np.sum(y[:, col] == 0))
        ratio = neg / pos if pos > 0 else 1.0
        # Cap extreme ratio slightly for numerical stability while keeping real balance
        ratios.append(float(np.clip(ratio, 0.1, 100.0)))
    return ratios


def compute_macro_roc_auc(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    aucs = []
    for col in range(y_true.shape[1]):
        yt = y_true[:, col]
        if len(np.unique(yt)) < 2:
            continue
        try:
            aucs.append(float(roc_auc_score(yt, y_pred[:, col])))
        except ValueError:
            continue
    return float(np.mean(aucs)) if aucs else 0.0


def build_model(
    n_tasks: int,
    class_imbalance_ratio: List[float],
    batch_size: int,
    learning_rate: float,
    device_name: str,
    embedding_dim: int = 256,
) -> MPNNPOMModel:
    return MPNNPOMModel(
        n_tasks=n_tasks,
        class_imbalance_ratio=class_imbalance_ratio,
        loss_aggr_type="sum",
        node_out_feats=64,
        edge_hidden_feats=128,
        edge_out_feats=64,
        num_step_message_passing=3,
        mpnn_residual=True,
        message_aggregator_type="sum",
        mode="classification",
        number_atom_features=GraphConvConstants.ATOM_FDIM,
        number_bond_features=GraphConvConstants.BOND_FDIM,
        n_classes=1,
        readout_type="set2set",
        num_step_set2set=4,
        num_layer_set2set=2,
        ffn_hidden_list=[300],
        ffn_embeddings=embedding_dim,
        ffn_activation="relu",
        ffn_dropout_p=0.1,
        ffn_dropout_at_input_no_act=True,
        weight_decay=1e-5,
        self_loop=False,
        optimizer_name="adam",
        learning_rate=learning_rate,
        batch_size=batch_size,
        model_dir=str(CKPT_DIR),
        device_name=device_name,
    )


def has_checkpoint(ckpt_dir: Path) -> bool:
    if not ckpt_dir.exists():
        return False
    return any(ckpt_dir.glob("checkpoint*.pt"))


def main() -> None:
    parser = argparse.ArgumentParser(description="Train/load OpenPOM MPNN and extract odor embeddings.")
    parser.add_argument("--epochs", type=int, default=20, help="Number of training epochs (if no checkpoint)")
    parser.add_argument("--batch-size", type=int, default=128, help="Batch size for OpenPOM training/inference")
    parser.add_argument("--lr", type=float, default=1e-3, help="Initial learning rate")
    parser.add_argument("--embedding-dim", type=int, default=256, help="Penultimate FFN embedding dimension")
    parser.add_argument("--force-retrain", action="store_true", help="Ignore existing checkpoint and retrain")
    args = parser.parse_args()

    if not CATALOG_CSV.exists():
        raise FileNotFoundError(f"Missing {CATALOG_CSV}. Run 01_download_datasets.py first.")
    if not LABELS_JSON.exists():
        raise FileNotFoundError(f"Missing {LABELS_JSON}. Run 01_download_datasets.py first.")

    df = pd.read_csv(CATALOG_CSV, keep_default_na=False)
    label_cols: List[str] = json.loads(LABELS_JSON.read_text(encoding="utf-8"))
    n_tasks = len(label_cols)

    print(f"[data] Loaded {len(df):,} molecules and {n_tasks} odor descriptor tasks", flush=True)

    smiles_list = df["smiles"].astype(str).tolist()
    y_all = df[label_cols].astype(np.float32).to_numpy()
    splits = df["split"].astype(str).to_numpy()

    device_name = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"[device] Using {device_name.upper()} (PyTorch {torch.__version__})", flush=True)

    # Set deterministic seeds
    np.random.seed(42)
    torch.manual_seed(42)

    print("[featurize] Running official OpenPOM GraphFeaturizer over all SMILES...", flush=True)
    featurizer = GraphFeaturizer()
    graphs = featurizer.featurize(smiles_list)

    # Sanity check all graphs succeeded
    bad_idx = [i for i, g in enumerate(graphs) if not hasattr(g, "node_features")]
    if bad_idx:
        raise RuntimeError(f"GraphFeaturizer failed on {len(bad_idx)} molecules: {bad_idx[:5]}")

    full_ds = dc.data.NumpyDataset(X=graphs, y=y_all, ids=df["molecule_id"].to_numpy())

    train_idx = np.where(splits == "train")[0]
    val_idx = np.where(splits == "val")[0]
    test_idx = np.where(splits == "test")[0]

    train_ds = dc.data.NumpyDataset(X=graphs[train_idx], y=y_all[train_idx], ids=train_idx)
    val_ds = dc.data.NumpyDataset(X=graphs[val_idx], y=y_all[val_idx], ids=val_idx)
    test_ds = dc.data.NumpyDataset(X=graphs[test_idx], y=y_all[test_idx], ids=test_idx)

    print(
        f"[splits] train={len(train_ds):,} | val={len(val_ds):,} | test={len(test_ds):,}",
        flush=True,
    )

    ratios = compute_class_imbalance_ratios(y_all[train_idx])
    CKPT_DIR.mkdir(parents=True, exist_ok=True)

    lr_schedule = ExponentialDecay(initial_rate=args.lr, decay_rate=0.95, decay_steps=200)
    model = build_model(
        n_tasks=n_tasks,
        class_imbalance_ratio=ratios,
        batch_size=args.batch_size,
        learning_rate=lr_schedule,
        device_name=device_name,
        embedding_dim=args.embedding_dim,
    )

    if has_checkpoint(CKPT_DIR) and not args.force_retrain:
        print(f"[ckpt] Restoring existing OpenPOM checkpoint from {CKPT_DIR} ...", flush=True)
        model.restore()
    else:
        print(
            f"[train] Training OpenPOM MPNNPOMModel for {args.epochs} epochs "
            f"(batch_size={args.batch_size}, embedding_dim={args.embedding_dim})...",
            flush=True,
        )
        best_val_auc = -1.0
        chunk = 5
        done_epochs = 0
        while done_epochs < args.epochs:
            step_epochs = min(chunk, args.epochs - done_epochs)
            loss_val = model.fit(train_ds, nb_epoch=step_epochs, checkpoint_interval=0)
            done_epochs += step_epochs
            val_preds = model.predict(val_ds)
            val_auc = compute_macro_roc_auc(y_all[val_idx], val_preds)
            print(
                f"  [epoch {done_epochs:02d}/{args.epochs:02d}] "
                f"avg_loss={float(loss_val):.4f} | val_macro_ROC_AUC={val_auc:.4f}",
                flush=True,
            )
            if val_auc > best_val_auc:
                best_val_auc = val_auc
                model.save_checkpoint(max_checkpoints_to_keep=1)
        print(f"[ckpt] Saved best checkpoint (val_macro_ROC_AUC={best_val_auc:.4f}) to {CKPT_DIR}", flush=True)
        model.restore()

    # Final evaluation on real held-out splits
    val_preds = model.predict(val_ds)
    test_preds = model.predict(test_ds)
    val_auc = compute_macro_roc_auc(y_all[val_idx], val_preds)
    test_auc = compute_macro_roc_auc(y_all[test_idx], test_preds)
    print(f"[eval] Final val_macro_ROC_AUC={val_auc:.4f} | test_macro_ROC_AUC={test_auc:.4f}", flush=True)

    # Extract penultimate-layer Principal Odor Map embeddings for ALL 5,308 molecules
    print("[embed] Extracting penultimate-layer OpenPOM embeddings for all molecules...", flush=True)
    raw_emb = model.predict_embedding(full_ds)
    raw_emb = np.asarray(raw_emb, dtype=np.float32)

    if raw_emb.shape[0] != len(df):
        raise RuntimeError(f"Embedding row mismatch: got {raw_emb.shape[0]}, expected {len(df)}")

    # L2-normalize embeddings so inner product == exact cosine similarity
    norms = np.linalg.norm(raw_emb, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    norm_emb = (raw_emb / norms).astype(np.float32)

    np.save(EMB_PATH, norm_emb)
    print(f"[done] Saved L2-normalized OpenPOM embeddings {norm_emb.shape} -> {EMB_PATH}", flush=True)

    # Fit 2D UMAP projection (cosine metric)
    print("[umap] Fitting 2D UMAP (metric='cosine', random_state=42)...", flush=True)
    reducer = umap.UMAP(
        n_components=2,
        n_neighbors=15,
        min_dist=0.1,
        metric="cosine",
        random_state=42,
    )
    coords_2d = reducer.fit_transform(norm_emb).astype(np.float32)
    np.save(UMAP_PATH, coords_2d)
    print(f"[done] Saved 2D UMAP projection {coords_2d.shape} -> {UMAP_PATH}", flush=True)

    metrics = {
        "model": "OpenPOM-MPNNPOMModel",
        "molecules": int(len(df)),
        "n_tasks": int(n_tasks),
        "embedding_dim": int(norm_emb.shape[1]),
        "epochs": int(args.epochs),
        "device": device_name,
        "val_macro_roc_auc": round(val_auc, 4),
        "test_macro_roc_auc": round(test_auc, 4),
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"[metrics] Saved {METRICS_PATH}: {metrics}", flush=True)


if __name__ == "__main__":
    main()
