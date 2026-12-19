from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd


class ScentSwapSearchEngine:
    """In-memory exact cosine similarity engine over real OpenPOM MPNN embeddings."""

    def __init__(self, data_dir: Path) -> None:
        self.data_dir = data_dir
        self.catalog_path = data_dir / "full_aroma_catalog.csv"
        self.embeddings_path = data_dir / "openpom_embeddings.npy"
        self.umap_path = data_dir / "pom_umap_2d.npy"

        if not self.catalog_path.exists():
            raise FileNotFoundError(f"Catalog not found: {self.catalog_path}")
        if not self.embeddings_path.exists():
            raise FileNotFoundError(f"OpenPOM embeddings not found: {self.embeddings_path}")
        if not self.umap_path.exists():
            raise FileNotFoundError(f"UMAP coordinates not found: {self.umap_path}")

        self.df = pd.read_csv(self.catalog_path, keep_default_na=False)
        raw_emb = np.load(self.embeddings_path).astype(np.float32)
        coords = np.load(self.umap_path).astype(np.float32)

        if len(self.df) != raw_emb.shape[0] or len(self.df) != coords.shape[0]:
            raise ValueError(
                f"Shape mismatch: catalog={len(self.df)}, embeddings={raw_emb.shape}, umap={coords.shape}"
            )

        # Ensure L2-normalized embeddings so dot product == exact cosine similarity
        norms = np.linalg.norm(raw_emb, axis=1, keepdims=True)
        norms = np.where(norms == 0, 1.0, norms)
        self.embeddings = raw_emb / norms
        self.coords = coords

        self.n_molecules = len(self.df)
        self.embedding_dim = int(self.embeddings.shape[1])

        # Precompute fast lookup arrays & parsed metadata
        self.records: List[dict] = []
        self.id_to_idx: Dict[int, int] = {}
        self.status_array: List[str] = []
        self.status_counts: Dict[str, int] = {"Safe": 0, "Restricted": 0, "Banned": 0}
        self._search_blobs: List[str] = []
        self._odor_map_points: List[dict] = []

        for idx, row in self.df.iterrows():
            mol_id = int(row["molecule_id"])
            common_name = str(row.get("common_name", "")).strip()
            cas_number = str(row.get("cas_number", "")).strip()
            smiles = str(row.get("smiles", "")).strip()
            desc_str = str(row.get("descriptors", "")).strip()
            descriptors = [d.strip() for d in desc_str.split("|") if d.strip()]
            status = str(row.get("compliance_status", "Safe")).strip()
            if status not in ("Safe", "Restricted", "Banned"):
                status = "Safe"

            raw_lim = str(row.get("max_usage_limit_pct", "")).strip()
            max_limit: Optional[float] = None
            if raw_lim != "":
                try:
                    max_limit = float(raw_lim)
                except ValueError:
                    max_limit = None

            amendment_note = str(row.get("amendment_note", "")).strip()
            x = float(self.coords[idx, 0])
            y = float(self.coords[idx, 1])

            rec = {
                "molecule_id": mol_id,
                "common_name": common_name or smiles,
                "has_common_name": bool(common_name),
                "cas_number": cas_number,
                "smiles": smiles,
                "descriptors": descriptors,
                "descriptors_pipe": desc_str,
                "compliance_status": status,
                "max_usage_limit_pct": max_limit,
                "amendment_note": amendment_note,
                "x": round(x, 4),
                "y": round(y, 4),
            }
            self.records.append(rec)
            self.id_to_idx[mol_id] = idx
            self.status_array.append(status)
            self.status_counts[status] = self.status_counts.get(status, 0) + 1

            blob = " | ".join(
                [
                    common_name.lower(),
                    cas_number.lower(),
                    smiles.lower(),
                    " ".join(descriptors).lower(),
                ]
            )
            self._search_blobs.append(blob)

            self._odor_map_points.append(
                {
                    "id": mol_id,
                    "n": rec["common_name"],
                    "c": cas_number,
                    "s": smiles,
                    "d": desc_str,
                    "st": status,
                    "lim": max_limit,
                    "x": round(x, 4),
                    "y": round(y, 4),
                }
            )

        self.status_np = np.array(self.status_array)

    def _public_record(self, idx: int) -> dict:
        r = self.records[idx]
        return {
            "molecule_id": r["molecule_id"],
            "common_name": r["common_name"],
            "cas_number": r["cas_number"],
            "smiles": r["smiles"],
            "descriptors": r["descriptors"],
            "compliance_status": r["compliance_status"],
            "max_usage_limit_pct": r["max_usage_limit_pct"],
            "amendment_note": r["amendment_note"],
            "x": r["x"],
            "y": r["y"],
        }

    def search(self, query: str = "", status: str = "All", limit: int = 20) -> List[dict]:
        q = query.strip().lower()
        status_norm = status.strip().capitalize() if status else "All"

        scored: List[Tuple[int, int, int]] = []
        for idx, rec in enumerate(self.records):
            st = rec["compliance_status"]
            if status_norm in ("Safe", "Restricted", "Banned") and st != status_norm:
                continue

            if not q:
                # Prioritize regulated/named molecules when query is empty
                rank = 0
                if st == "Banned":
                    rank = 3
                elif st == "Restricted":
                    rank = 2
                elif rec["has_common_name"]:
                    rank = 1
                scored.append((-rank, -len(rec["descriptors"]), idx))
                continue

            name_l = rec["common_name"].lower()
            cas_l = rec["cas_number"].lower()
            smi_l = rec["smiles"].lower()
            desc_l = rec["descriptors_pipe"].lower()

            match_score = -1
            if name_l == q or cas_l == q or smi_l == q:
                match_score = 100
            elif name_l.startswith(q):
                match_score = 80
            elif cas_l.startswith(q):
                match_score = 75
            elif q in name_l:
                match_score = 60
            elif q in desc_l:
                match_score = 45
            elif q in smi_l:
                match_score = 30
            elif q in self._search_blobs[idx]:
                match_score = 20

            if match_score >= 0:
                reg_bonus = 2 if st in ("Banned", "Restricted") else (1 if rec["has_common_name"] else 0)
                scored.append((-match_score, -reg_bonus, idx))

        scored.sort()
        return [self._public_record(idx) for _, _, idx in scored[:limit]]

    def find_substitutes(
        self,
        molecule_id: int,
        top_k: int = 5,
        compliant_only: bool = True,
        include_restricted: bool = False,
        min_similarity: float = 0.0,
    ) -> dict:
        if molecule_id not in self.id_to_idx:
            raise KeyError(f"Molecule ID {molecule_id} not found")

        q_idx = self.id_to_idx[molecule_id]
        q_vec = self.embeddings[q_idx]
        q_rec = self.records[q_idx]
        q_desc_set = set(q_rec["descriptors"])

        # Exact cosine similarity against all OpenPOM embeddings
        sims = self.embeddings @ q_vec
        sims = np.clip(sims, -1.0, 1.0)

        # Exclude the query molecule itself
        mask = np.ones(self.n_molecules, dtype=bool)
        mask[q_idx] = False

        # Apply compliance filter:
        # - compliant_only=True, include_restricted=False -> Safe only
        # - compliant_only=True, include_restricted=True  -> Safe + Restricted (excludes Banned)
        # - compliant_only=False                          -> All (Safe + Restricted + Banned)
        if compliant_only and not include_restricted:
            mask &= self.status_np == "Safe"
        elif compliant_only and include_restricted:
            mask &= (self.status_np == "Safe") | (self.status_np == "Restricted")

        # min_similarity can be supplied either as 0-1 or 0-100
        min_sim_val = min_similarity / 100.0 if min_similarity > 1.0 else min_similarity
        mask &= sims >= min_sim_val

        candidate_indices = np.nonzero(mask)[0]
        total_candidates = int(candidate_indices.size)

        if total_candidates == 0:
            substitutes: List[dict] = []
        else:
            cand_sims = sims[candidate_indices]
            order = np.argsort(-cand_sims)[:top_k]
            substitutes = []
            for rank, pos in enumerate(order, start=1):
                c_idx = int(candidate_indices[pos])
                c_rec = self.records[c_idx]
                raw_sim = float(cand_sims[pos])
                # Display cosine similarity scaled cleanly to 0-100%
                pct = round(max(0.0, raw_sim) * 100.0, 1)
                shared = sorted(q_desc_set.intersection(c_rec["descriptors"]))
                item = self._public_record(c_idx)
                item["similarity_score"] = pct
                item["shared_descriptors"] = shared
                item["rank"] = rank
                substitutes.append(item)

        return {
            "query": self._public_record(q_idx),
            "substitutes": substitutes,
            "total_candidates_checked": total_candidates,
            "filters": {
                "top_k": top_k,
                "compliant_only": compliant_only,
                "include_restricted": include_restricted,
                "min_similarity": min_similarity,
            },
        }

    def get_odor_map(self) -> dict:
        return {
            "count": self.n_molecules,
            "points": self._odor_map_points,
            "status_counts": self.status_counts,
        }
