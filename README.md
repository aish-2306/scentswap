# ScentSwap

**Real-time IFRA-compliant odor substitute discovery** powered by **OpenPOM** (Principal Odor Map GNN), the merged **GoodScents (TGSC) + Leffingwell** dataset (5,308 real RDKit-validated molecules), and real **IFRA/EU regulatory standards** (including the 52nd Amendment review list).

> **Zero Mock Data / Zero Synthetic Fallbacks:** Every molecule, descriptor, GNN embedding, UMAP coordinate, CAS number, and regulatory status is generated from public datasets and official models.

---

## Architecture

```text
scentswap/
├── backend/
│   ├── data/
│   │   ├── full_aroma_catalog.csv   # Merged GoodScents + Leffingwell molecules (from Hugging Face)
│   │   ├── ifra_regulations.csv     # Real CAS numbers, status, Cat 4 max %, amendment notes
│   │   ├── openpom_ckpt/            # Saved OpenPOM MPNNModel checkpoint
│   │   ├── openpom_embeddings.npy   # L2-normalized OpenPOM penultimate-layer embeddings
│   │   └── pom_umap_2d.npy          # 2D cosine UMAP projection
│   ├── scripts/
│   │   ├── 01_download_datasets.py  # Downloads HF dataset, validates SMILES with RDKit
│   │   ├── 02_train_or_embed_openpom.py # Trains/loads OpenPOM MPNNModel, extracts embeddings & UMAP
│   │   └── 03_merge_ifra.py         # PubChem PUG-REST CAS resolution + IFRA join + title enrichment
│   ├── app/
│   │   ├── main.py                  # FastAPI server with CORS
│   │   ├── schemas.py               # Pydantic response models
│   │   └── search_engine.py         # Exact cosine similarity search engine
│   └── requirements.txt
└── frontend/                        # Next.js 14 + Tailwind CSS glassmorphic lab UI
    └── src/
        ├── app/page.tsx
        ├── components/
        │   ├── SearchBar.tsx
        │   ├── FilterPanel.tsx
        │   ├── SubstituteCard.tsx
        │   └── OdorMap2D.tsx
        └── lib/api.ts
```

---

## Setup & Pipeline Execution

### 1. Create Backend Environment (Python 3.10 recommended for DGL + OpenPOM)

```powershell
uv venv --python 3.10 scentswap/backend/.venv
uv pip install --python scentswap/backend/.venv/Scripts/python.exe -r scentswap/backend/requirements.txt
```

### 2. Run the Real Data & ML Pipeline

```powershell
$PY = "scentswap/backend/.venv/Scripts/python.exe"
& $PY scentswap/backend/scripts/01_download_datasets.py
& $PY scentswap/backend/scripts/03_merge_ifra.py
& $PY scentswap/backend/scripts/02_train_or_embed_openpom.py
```

### 3. Start the FastAPI Backend

```powershell
cd scentswap/backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

Endpoints:
- `GET /health`
- `GET /api/molecules?q=<str>&status=<All|Safe|Restricted|Banned>`
- `GET /api/substitute/{molecule_id}?top_k=5&compliant_only=true&include_restricted=false&min_similarity=0.0`
- `GET /api/odor-map`

### 4. Start the Next.js Frontend

```powershell
cd scentswap/frontend
npm install
npm run build
npm run dev
```

Open http://localhost:3000.
