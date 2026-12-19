export type ComplianceStatus = "Safe" | "Restricted" | "Banned";

export interface HealthResponse {
  status: string;
  molecules_loaded: number;
  embedding_dim: number;
  model: string;
}

export interface MoleculeSummary {
  molecule_id: number;
  common_name: string;
  cas_number: string;
  smiles: string;
  descriptors: string[];
  compliance_status: ComplianceStatus;
  max_usage_limit_pct: number | null;
  amendment_note: string;
  x: number;
  y: number;
}

export interface SubstituteMatch extends MoleculeSummary {
  similarity_score: number;
  shared_descriptors: string[];
  rank: number;
}

export interface SubstituteResponse {
  query: MoleculeSummary;
  substitutes: SubstituteMatch[];
  total_candidates_checked: number;
  filters: {
    top_k: number;
    compliant_only: boolean;
    include_restricted: boolean;
    min_similarity: number;
  };
}

export interface OdorMapPoint {
  id: number;
  n: string;
  c: string;
  s: string;
  d: string;
  st: ComplianceStatus;
  lim: number | null;
  x: number;
  y: number;
}

export interface OdorMapResponse {
  count: number;
  points: OdorMapPoint[];
  status_counts: Record<string, number>;
}

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ||
  "http://127.0.0.1:8000";

async function fetchJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    signal,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return fetchJSON<HealthResponse>("/health", signal);
}

export function searchMolecules(
  query: string,
  status: "All" | ComplianceStatus = "All",
  limit = 20,
  signal?: AbortSignal
): Promise<MoleculeSummary[]> {
  const params = new URLSearchParams({
    q: query,
    status,
    limit: String(limit),
  });
  return fetchJSON<MoleculeSummary[]>(`/api/molecules?${params.toString()}`, signal);
}

export function getSubstitutes(
  moleculeId: number,
  options: {
    topK: number;
    compliantOnly: boolean;
    includeRestricted: boolean;
    minSimilarity: number;
  },
  signal?: AbortSignal
): Promise<SubstituteResponse> {
  const params = new URLSearchParams({
    top_k: String(options.topK),
    compliant_only: String(options.compliantOnly),
    include_restricted: String(options.includeRestricted),
    min_similarity: String(options.minSimilarity),
  });
  return fetchJSON<SubstituteResponse>(
    `/api/substitute/${moleculeId}?${params.toString()}`,
    signal
  );
}

export function getOdorMap(signal?: AbortSignal): Promise<OdorMapResponse> {
  return fetchJSON<OdorMapResponse>("/api/odor-map", signal);
}
