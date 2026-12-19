from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from .schemas import HealthResponse, MoleculeSummary, OdorMapResponse, SubstituteResponse
from .search_engine import ScentSwapSearchEngine

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

engine: Optional[ScentSwapSearchEngine] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global engine
    print(f"[startup] Loading ScentSwap catalog & OpenPOM embeddings from {DATA_DIR} ...")
    engine = ScentSwapSearchEngine(DATA_DIR)
    print(
        f"[startup] Ready: {engine.n_molecules:,} molecules | "
        f"embedding_dim={engine.embedding_dim} | status_counts={engine.status_counts}"
    )
    yield
    engine = None


app = FastAPI(
    title="ScentSwap API",
    description="Perceptual odor-space substitute discovery powered by OpenPOM MPNN, GoodScents/Leffingwell, and IFRA/EU standards.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_engine() -> ScentSwapSearchEngine:
    if engine is None:
        raise HTTPException(status_code=503, detail="Search engine is not initialized.")
    return engine


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    se = _get_engine()
    return HealthResponse(
        status="ok",
        molecules_loaded=se.n_molecules,
        embedding_dim=se.embedding_dim,
        model="OpenPOM-MPNN",
    )


@app.get("/api/molecules", response_model=list[MoleculeSummary])
def search_molecules(
    q: str = Query(default="", description="Search by common name, CAS number, SMILES, or odor note"),
    status: str = Query(default="All", description="Filter: All | Safe | Restricted | Banned"),
    limit: int = Query(default=20, ge=1, le=50),
):
    se = _get_engine()
    return se.search(query=q, status=status, limit=limit)


@app.get("/api/substitute/{molecule_id}", response_model=SubstituteResponse)
def get_substitutes(
    molecule_id: int,
    top_k: int = Query(default=5, ge=1, le=25),
    compliant_only: bool = Query(default=True),
    include_restricted: bool = Query(default=False),
    min_similarity: float = Query(default=0.0, ge=0.0, le=100.0),
):
    se = _get_engine()
    try:
        return se.find_substitutes(
            molecule_id=molecule_id,
            top_k=top_k,
            compliant_only=compliant_only,
            include_restricted=include_restricted,
            min_similarity=min_similarity,
        )
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Molecule ID {molecule_id} not found.")


@app.get("/api/odor-map", response_model=OdorMapResponse)
def odor_map():
    se = _get_engine()
    return se.get_odor_map()
