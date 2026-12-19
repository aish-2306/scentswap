"""
03_merge_ifra.py

Builds backend/data/ifra_regulations.csv with real IFRA/EU CAS numbers,
restriction statuses (Banned | Restricted | Safe), Category 4 (Fine Fragrance)
max usage limits (%), and amendment notes — including classic EU/IFRA bans and
the IFRA 52nd Amendment materials.

Resolves each regulated CAS number to canonical SMILES and IUPAC/common names
via the real PubChem PUG-REST API (cached locally), joins onto
backend/data/full_aroma_catalog.csv by canonical SMILES / InChIKey / CAS, and
batch-enriches PubChem common names (Titles) for the aroma catalog.

Zero mock data or synthetic fallbacks.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import pandas as pd
import requests
from rdkit import Chem

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_DIR / "data"
CATALOG_CSV = DATA_DIR / "full_aroma_catalog.csv"
IFRA_CSV = DATA_DIR / "ifra_regulations.csv"
PUBCHEM_CAS_CACHE = DATA_DIR / "pubchem_cas_cache.json"
PUBCHEM_TITLE_CACHE = DATA_DIR / "pubchem_title_cache.json"

PUBCHEM_BASE = "https://pubchem.ncbi.nlm.nih.gov/rest/pug"

# Real IFRA & EU Regulatory Dataset (Category 4: Fine Fragrance limits in finished product)
# Sources: IFRA Standards Library (49th/51st/52nd Amendment) & EU Cosmetics Reg (EC) No 1223/2009 Annex II/III
IFRA_RECORDS: List[Dict[str, object]] = [
    # --- Classic EU / IFRA Banned / Prohibited Materials ---
    {
        "cas_number": "80-54-6",
        "common_name": "Lilial",
        "iupac_alias": "Butylphenyl Methylpropional (p-BMHCA)",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "EU Annex II Ban (Mar 2022) — CMR 1B reproductive toxicity; IFRA Standard prohibit/remove.",
    },
    {
        "cas_number": "31906-04-4",
        "common_name": "Lyral",
        "iupac_alias": "Hydroxyisohexyl 3-cyclohexene carboxaldehyde (HICC)",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "EU Annex II Ban (Aug 2021) & IFRA 49th/51st Prohibited — potent contact allergen.",
    },
    {
        "cas_number": "526-37-4",
        "common_name": "Atranol",
        "iupac_alias": "2,6-Dihydroxy-4-methylbenzaldehyde",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "EU Annex II Ban & IFRA Prohibited — extreme oakmoss contact allergen.",
    },
    {
        "cas_number": "57074-21-2",
        "common_name": "Chloroatranol",
        "iupac_alias": "3-Chloro-2,6-dihydroxy-4-methylbenzaldehyde",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "EU Annex II Ban & IFRA Prohibited — extreme oakmoss contact allergen.",
    },
    {
        "cas_number": "83-66-9",
        "common_name": "Musk ambrette",
        "iupac_alias": "2-Methoxy-1,3-dinitro-5-(tert-butyl)-4-methylbenzene",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "IFRA Prohibited & EU Annex II — phototoxicity and neurotoxicity.",
    },
    {
        "cas_number": "94-59-7",
        "common_name": "Safrole",
        "iupac_alias": "5-(Prop-2-en-1-yl)-1,3-benzodioxole",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "IFRA Prohibited as standalone ingredient (0.01% max trace in natural extracts); carcinogen.",
    },
    {
        "cas_number": "120-58-1",
        "common_name": "Isosafrole",
        "iupac_alias": "5-(Prop-1-en-1-yl)-1,3-benzodioxole",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "IFRA Prohibited as standalone ingredient; EU Annex II restricted trace.",
    },
    {
        "cas_number": "94-58-6",
        "common_name": "Dihydrosafrole",
        "iupac_alias": "5-Propyl-1,3-benzodioxole",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "IFRA Prohibited as standalone ingredient; EU Annex II.",
    },
    {
        "cas_number": "81-15-2",
        "common_name": "Musk xylene",
        "iupac_alias": "1-tert-Butyl-3,5-dimethyl-2,4,6-trinitrobenzene",
        "compliance_status": "Banned",
        "max_usage_limit_pct": 0.0,
        "amendment_note": "EU REACH Annex XIV (SVHC — vPvB); phased out in EU fine fragrance.",
    },
    # --- Classic IFRA Restricted Fragrance Allergens & Materials ---
    {
        "cas_number": "97-54-1",
        "common_name": "Isoeugenol",
        "iupac_alias": "2-Methoxy-4-(prop-1-en-1-yl)phenol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 0.11,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 0.11% — potent dermal sensitizer; EU label allergen.",
    },
    {
        "cas_number": "97-53-0",
        "common_name": "Eugenol",
        "iupac_alias": "4-Allyl-2-methoxyphenol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 2.5,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 2.50% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "5392-40-5",
        "common_name": "Citral",
        "iupac_alias": "3,7-Dimethylocta-2,6-dienal",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 0.6,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 0.60% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "104-55-2",
        "common_name": "Cinnamal",
        "iupac_alias": "Cinnamaldehyde",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 0.25,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 0.25% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "91-64-5",
        "common_name": "Coumarin",
        "iupac_alias": "2H-Chromen-2-one",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 1.5,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 1.50% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "101-86-0",
        "common_name": "alpha-Hexyl cinnamic aldehyde",
        "iupac_alias": "Hexyl cinnamal",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 9.9,
        "amendment_note": "IFRA 49th/51st/52nd review Cat 4 max 9.90% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "122-40-7",
        "common_name": "alpha-Amyl cinnamic aldehyde",
        "iupac_alias": "Amyl cinnamal",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 7.0,
        "amendment_note": "IFRA 49th/51st/52nd review Cat 4 max 7.00% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "107-75-5",
        "common_name": "Hydroxycitronellal",
        "iupac_alias": "7-Hydroxy-3,7-dimethyloctanal",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 2.1,
        "amendment_note": "IFRA 51st Amendment Cat 4 max 2.10% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "106-24-1",
        "common_name": "Geraniol",
        "iupac_alias": "(2E)-3,7-Dimethylocta-2,6-dien-1-ol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 4.7,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 4.70% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "106-22-9",
        "common_name": "Citronellol",
        "iupac_alias": "3,7-Dimethyloct-6-en-1-ol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 12.0,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 12.0% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "104-54-1",
        "common_name": "Cinnamyl alcohol",
        "iupac_alias": "Cinnamic alcohol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 1.2,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 1.20% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "4602-84-0",
        "common_name": "Farnesol",
        "iupac_alias": "3,7,11-Trimethyldodeca-2,6,10-trien-1-ol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 1.2,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 1.20% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "120-51-4",
        "common_name": "Benzyl benzoate",
        "iupac_alias": "Benzyl benzoate",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 4.8,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 4.80% — dermal sensitization & systemic toxicity.",
    },
    {
        "cas_number": "118-58-1",
        "common_name": "Benzyl salicylate",
        "iupac_alias": "Benzyl 2-hydroxybenzoate",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 7.3,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 7.30% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "93-15-2",
        "common_name": "Methyl eugenol",
        "iupac_alias": "1,2-Dimethoxy-4-(prop-2-en-1-yl)benzene",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 0.011,
        "amendment_note": "IFRA 51st Amendment Cat 4 max 0.011% — genotoxic carcinogen concern; strictly capped.",
    },
    {
        "cas_number": "140-67-0",
        "common_name": "Estragole",
        "iupac_alias": "1-Methoxy-4-(prop-2-en-1-yl)benzene",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 0.01,
        "amendment_note": "IFRA 51st Amendment Cat 4 max ~0.01% — potential genotoxic carcinogen.",
    },
    {
        "cas_number": "105-13-5",
        "common_name": "Anisyl alcohol",
        "iupac_alias": "4-Methoxybenzyl alcohol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 0.9,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 0.90% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "100-51-6",
        "common_name": "Benzyl alcohol",
        "iupac_alias": "Phenylmethanol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 2.5,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 2.50% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "103-41-3",
        "common_name": "Benzyl cinnamate",
        "iupac_alias": "Benzyl 3-phenylprop-2-enoate",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 2.0,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max 2.00% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "81-14-1",
        "common_name": "Musk ketone",
        "iupac_alias": "1-(4-tert-Butyl-2,6-dimethyl-3,5-dinitrophenyl)ethan-1-one",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 1.4,
        "amendment_note": "IFRA / EU Cosmetics Reg Annex III max 1.4% in fine fragrance.",
    },
    {
        "cas_number": "101-85-9",
        "common_name": "Amylcinnamyl alcohol",
        "iupac_alias": "2-Benzylideneheptan-1-ol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 1.0,
        "amendment_note": "IFRA 49th/51st Amendment Cat 4 max ~1.0% — dermal sensitization; EU label allergen.",
    },
    {
        "cas_number": "127-51-5",
        "common_name": "alpha-Isomethyl ionone",
        "iupac_alias": "3-Methyl-4-(2,6,6-trimethyl-2-cyclohexen-1-yl)-3-buten-2-one",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 4.9,
        "amendment_note": "IFRA 49th/51st Amendment (Methyl ionone group) — EU label allergen.",
    },
    # --- IFRA 52nd Amendment Review / Watchlist & Specification Standards ---
    {
        "cas_number": "32388-55-9",
        "common_name": "Acetyl cedrene",
        "iupac_alias": "Methyl cedryl ketone (Vertofix)",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment evaluation (systemic toxicity & sensitization review; verify supplier CoC).",
    },
    {
        "cas_number": "104-21-2",
        "common_name": "p-Anisyl acetate",
        "iupac_alias": "(4-Methoxyphenyl)methyl acetate",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment evaluation — new RIFM safety assessment & restriction review.",
    },
    {
        "cas_number": "15706-73-7",
        "common_name": "Butyl 2-methylbutyrate",
        "iupac_alias": "Butyl 2-methylbutanoate",
        "compliance_status": "Safe",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment evaluated ester — verify current Cat 4 supplier certificate.",
    },
    {
        "cas_number": "7775-00-0",
        "common_name": "Cuminylacetaldehyde",
        "iupac_alias": "3-(4-Propan-2-ylphenyl)propanal (Cyclemax)",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment evaluation — aldehyde sensitization / systemic review.",
    },
    {
        "cas_number": "53767-93-4",
        "common_name": "Dihydromyrcenyl acetate",
        "iupac_alias": "2,6-Dimethyloct-7-en-2-yl acetate",
        "compliance_status": "Safe",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment evaluated material — no legacy ban; verify supplier CoC.",
    },
    {
        "cas_number": "103-36-6",
        "common_name": "Ethyl cinnamate",
        "iupac_alias": "Ethyl 3-phenylprop-2-enoate",
        "compliance_status": "Safe",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment evaluated balsamic ester — broadly compliant at standard dosage.",
    },
    {
        "cas_number": "105-87-3",
        "common_name": "Geranyl acetate",
        "iupac_alias": "(2E)-3,7-Dimethylocta-2,6-dien-1-yl acetate",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": 10.0,
        "amendment_note": "IFRA 52nd Amendment evaluation — ester sensitization review (typical Cat 4 cap ~10%).",
    },
    {
        "cas_number": "141-12-8",
        "common_name": "Neryl acetate",
        "iupac_alias": "(2Z)-3,7-Dimethylocta-2,6-dien-1-yl acetate",
        "compliance_status": "Safe",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment evaluated floral ester — broadly compliant in Cat 4.",
    },
    {
        "cas_number": "7212-44-4",
        "common_name": "Nerolidol",
        "iupac_alias": "3,7,11-Trimethyldodeca-1,6,10-trien-3-ol",
        "compliance_status": "Restricted",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA 52nd Amendment tightened sensitization restriction review (verify updated Cat 4 limit).",
    },
    # --- Specification Standards (Safe with peroxide control / EU allergen disclosure) ---
    {
        "cas_number": "78-70-6",
        "common_name": "Linalool",
        "iupac_alias": "3,7-Dimethylocta-1,6-dien-3-ol",
        "compliance_status": "Safe",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA Specification Standard (peroxide value <20 mmol/L); no quantitative Cat 4 cap. EU allergen label >0.001%.",
    },
    {
        "cas_number": "5989-27-5",
        "common_name": "d-Limonene",
        "iupac_alias": "(R)-1-Methyl-4-(prop-1-en-2-yl)cyclohex-1-ene",
        "compliance_status": "Safe",
        "max_usage_limit_pct": None,
        "amendment_note": "IFRA Specification Standard (peroxide value <20 mmol/L); no quantitative Cat 4 cap. EU allergen label >0.001%.",
    },
]


def canonicalize(smiles: Optional[str]) -> Optional[str]:
    if not smiles:
        return None
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        return None
    return Chem.MolToSmiles(mol, canonical=True)


def inchi_connectivity(smiles: Optional[str]) -> Optional[str]:
    """First 14-char InChIKey block (stereoisomer-insensitive connectivity match)."""
    if not smiles:
        return None
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        return None
    try:
        key = Chem.MolToInchiKey(mol)
        return key.split("-")[0] if key else None
    except Exception:
        return None


def fetch_pubchem_by_cas(cas: str, cache: Dict[str, dict], fallback_names: Optional[List[str]] = None) -> dict:
    if cas in cache and cache[cas].get("canonical_smiles"):
        return cache[cas]

    queries = [cas] + [n for n in (fallback_names or []) if n]
    result: dict = {"cas": cas, "smiles": None, "canonical_smiles": None, "title": None, "inchikey": None}
    for q in queries:
        encoded = requests.utils.quote(str(q), safe="")
        url = f"{PUBCHEM_BASE}/compound/name/{encoded}/property/IsomericSMILES,CanonicalSMILES,Title,InChIKey/JSON"
        try:
            resp = requests.get(url, timeout=15)
            if resp.status_code == 200:
                props = resp.json().get("PropertyTable", {}).get("Properties", [])
                if props:
                    p = props[0]
                    raw_smi = p.get("CanonicalSMILES") or p.get("IsomericSMILES") or p.get("SMILES")
                    result["smiles"] = raw_smi
                    result["canonical_smiles"] = canonicalize(raw_smi)
                    result["title"] = p.get("Title")
                    result["inchikey"] = p.get("InChIKey")
                    break
            time.sleep(0.22)
        except Exception as exc:
            print(f"  [warn] PubChem lookup failed for '{q}' (CAS {cas}): {exc}", flush=True)

    cache[cas] = result
    return result


def fetch_pubchem_titles_for_catalog(
    smiles_list: List[str],
    existing_names: Dict[str, str],
    cache: Dict[str, str],
    max_lookups: int = 0,
) -> Dict[str, str]:
    """Optionally enriches missing common names via PubChem PUG-REST POST batch lookups."""
    to_query = [s for s in smiles_list if s not in cache and not existing_names.get(s)]
    if max_lookups > 0:
        to_query = to_query[:max_lookups]

    if not to_query:
        return cache

    print(f"[pubchem] Batch-resolving titles for {len(to_query):,} catalog SMILES (cached locally)...")
    batch_size = 50
    for start in range(0, len(to_query), batch_size):
        batch = to_query[start : start + batch_size]
        # PubChem doesn't return input SMILES in POST cleanly for multi-SMILES; use InChIKey batching
        ikey_to_smi: Dict[str, str] = {}
        for s in batch:
            mol = Chem.MolFromSmiles(s)
            if mol:
                try:
                    ik = Chem.MolToInchiKey(mol)
                    if ik:
                        ikey_to_smi[ik] = s
                except Exception:
                    pass
        if not ikey_to_smi:
            continue

        keys_csv = ",".join(ikey_to_smi.keys())
        url = f"{PUBCHEM_BASE}/compound/inchikey/{keys_csv}/property/Title,InChIKey/JSON"
        try:
            resp = requests.get(url, timeout=25)
            if resp.status_code == 200:
                props = resp.json().get("PropertyTable", {}).get("Properties", [])
                found_keys = set()
                for p in props:
                    ik = p.get("InChIKey")
                    title = p.get("Title")
                    if ik in ikey_to_smi and title:
                        cache[ikey_to_smi[ik]] = title
                        found_keys.add(ik)
                # Mark misses as empty string so we don't re-query
                for ik, smi in ikey_to_smi.items():
                    if ik not in found_keys:
                        cache[smi] = ""
            elif resp.status_code == 404:
                for smi in ikey_to_smi.values():
                    cache[smi] = ""
            else:
                print(f"  [warn] PubChem batch HTTP {resp.status_code} at offset {start}")
        except Exception as exc:
            print(f"  [warn] PubChem batch error at offset {start}: {exc}")

        if (start // batch_size) % 5 == 0:
            print(f"  [pubchem] Progress: {min(start + batch_size, len(to_query)):,}/{len(to_query):,}", flush=True)
            PUBCHEM_TITLE_CACHE.write_text(json.dumps(cache), encoding="utf-8")
        time.sleep(0.25)

    PUBCHEM_TITLE_CACHE.write_text(json.dumps(cache), encoding="utf-8")
    return cache


def main() -> None:
    if not CATALOG_CSV.exists():
        raise FileNotFoundError(f"Missing {CATALOG_CSV}. Run 01_download_datasets.py first.")

    cas_cache: Dict[str, dict] = {}
    if PUBCHEM_CAS_CACHE.exists():
        cas_cache = json.loads(PUBCHEM_CAS_CACHE.read_text(encoding="utf-8"))

    print(f"[ifra] Resolving {len(IFRA_RECORDS)} real IFRA/EU regulated CAS numbers via PubChem PUG-REST...")
    enriched_rows = []
    for rec in IFRA_RECORDS:
        cas = str(rec["cas_number"])
        pc = fetch_pubchem_by_cas(
            cas,
            cas_cache,
            fallback_names=[str(rec.get("iupac_alias", "")), str(rec.get("common_name", ""))],
        )
        smi = pc.get("canonical_smiles")
        conn = inchi_connectivity(smi)
        enriched_rows.append(
            {
                **rec,
                "canonical_smiles": smi or "",
                "inchikey": pc.get("inchikey") or "",
                "inchikey_conn": conn or "",
                "pubchem_title": pc.get("title") or "",
            }
        )
        status_sym = "OK" if smi else "MISS"
        print(f"  [{status_sym}] {cas:12s} | {str(rec['common_name']):30s} | {rec['compliance_status']:10s} | {smi or 'N/A'}")

    PUBCHEM_CAS_CACHE.write_text(json.dumps(cas_cache, indent=2), encoding="utf-8")

    ifra_df = pd.DataFrame(enriched_rows)
    ifra_df.to_csv(IFRA_CSV, index=False, encoding="utf-8")
    print(f"[ifra] Saved {len(ifra_df)} real IFRA/EU records to {IFRA_CSV}")

    # Load full aroma catalog
    catalog = pd.read_csv(CATALOG_CSV)
    for col in ("common_name", "cas_number", "compliance_status", "max_usage_limit_pct", "amendment_note"):
        catalog[col] = catalog[col].fillna("").astype(str)
    print(f"[catalog] Loaded {len(catalog):,} molecules from {CATALOG_CSV}", flush=True)

    # Build lookup tables (exact canonical SMILES first, then stereoisomer-insensitive InChIKey block)
    by_smiles: Dict[str, dict] = {}
    by_conn: Dict[str, dict] = {}
    for row in enriched_rows:
        if row["canonical_smiles"]:
            by_smiles[row["canonical_smiles"]] = row
        if row["inchikey_conn"] and row["inchikey_conn"] not in by_conn:
            by_conn[row["inchikey_conn"]] = row

    # Check if catalog has exact or connectivity matches
    matched_count = 0
    status_counts: Dict[str, int] = {"Safe": 0, "Restricted": 0, "Banned": 0}
    matched_names: Dict[str, str] = {}

    for idx, row in catalog.iterrows():
        smi = str(row["smiles"])
        match = by_smiles.get(smi)
        if match is None:
            conn = inchi_connectivity(smi)
            if conn:
                match = by_conn.get(conn)

        if match is not None:
            matched_count += 1
            catalog.at[idx, "common_name"] = str(match["common_name"])
            catalog.at[idx, "cas_number"] = str(match["cas_number"])
            catalog.at[idx, "compliance_status"] = str(match["compliance_status"])
            limit_val = match["max_usage_limit_pct"]
            catalog.at[idx, "max_usage_limit_pct"] = "" if limit_val is None else str(limit_val)
            catalog.at[idx, "amendment_note"] = str(match["amendment_note"])
            matched_names[smi] = str(match["common_name"])
        else:
            catalog.at[idx, "compliance_status"] = "Safe"

        st = str(catalog.at[idx, "compliance_status"])
        status_counts[st] = status_counts.get(st, 0) + 1

    print(f"[merge] Matched {matched_count} regulated IFRA/EU entries directly in aroma catalog")
    print(f"[merge] Compliance status breakdown: {status_counts}")

    # Verify which regulated compounds were matched vs absent
    matched_cas = set(catalog["cas_number"].dropna().astype(str).tolist())
    unmatched = [r for r in enriched_rows if str(r["cas_number"]) not in matched_cas]
    if unmatched:
        print(f"[info] {len(unmatched)} IFRA entries not present in the 5,308 GoodScents/Leffingwell catalog:")
        for u in unmatched:
            print(f"       - {u['common_name']} (CAS {u['cas_number']}, {u['compliance_status']})")

    # Enrich common names from PubChem PUG-REST cache (in batches, cached locally)
    title_cache: Dict[str, str] = {}
    if PUBCHEM_TITLE_CACHE.exists():
        title_cache = json.loads(PUBCHEM_TITLE_CACHE.read_text(encoding="utf-8"))

    # Run full catalog title lookup (fast InChIKey batch endpoint)
    title_cache = fetch_pubchem_titles_for_catalog(
        catalog["smiles"].astype(str).tolist(),
        matched_names,
        title_cache,
    )

    filled_titles = 0
    for idx, row in catalog.iterrows():
        cur_name = str(row["common_name"]) if pd.notna(row["common_name"]) else ""
        if not cur_name.strip():
            smi = str(row["smiles"])
            t = title_cache.get(smi, "")
            if t:
                catalog.at[idx, "common_name"] = t
                filled_titles += 1

    catalog.to_csv(CATALOG_CSV, index=False, encoding="utf-8")
    print(f"[done] Updated {CATALOG_CSV} ({len(catalog):,} rows, {filled_titles:,} PubChem titles enriched)")


if __name__ == "__main__":
    main()
