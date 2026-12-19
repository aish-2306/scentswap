from __future__ import annotations

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

ComplianceStatus = Literal["Safe", "Restricted", "Banned"]


class HealthResponse(BaseModel):
    status: str = "ok"
    molecules_loaded: int
    embedding_dim: int
    model: str = "OpenPOM-MPNN"


class MoleculeSummary(BaseModel):
    molecule_id: int
    common_name: str
    cas_number: str
    smiles: str
    descriptors: List[str]
    compliance_status: ComplianceStatus
    max_usage_limit_pct: Optional[float] = None
    amendment_note: str = ""
    x: float
    y: float


class SubstituteMatch(MoleculeSummary):
    similarity_score: float = Field(..., description="Cosine similarity mapped to 0-100%")
    shared_descriptors: List[str]
    rank: int


class SubstituteResponse(BaseModel):
    query: MoleculeSummary
    substitutes: List[SubstituteMatch]
    total_candidates_checked: int
    filters: dict


class OdorMapPoint(BaseModel):
    id: int
    n: str
    c: str
    s: str
    d: str
    st: ComplianceStatus
    lim: Optional[float] = None
    x: float
    y: float


class OdorMapResponse(BaseModel):
    count: int
    points: List[OdorMapPoint]
    status_counts: dict
