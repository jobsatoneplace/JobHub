const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

export type TokenPair = {
  access_token: string;
  refresh_token: string;
  token_type: string;
};

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("ajf_access_token");
}

export function setTokens(tokens: TokenPair) {
  localStorage.setItem("ajf_access_token", tokens.access_token);
  localStorage.setItem("ajf_refresh_token", tokens.refresh_token);
}

export function clearTokens() {
  localStorage.removeItem("ajf_access_token");
  localStorage.removeItem("ajf_refresh_token");
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
  auth = true
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (auth) {
    const token = getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    let message = "Request failed";
    try {
      const body = await res.json();
      message = body.error || body.detail || message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return res.json();
  }
  return res as unknown as T;
}

export async function downloadExcel() {
  const token = getToken();
  const res = await fetch(`${API_URL}/jobs/reports/latest`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error("Excel report not available yet");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Daily_Job_Report.xlsx";
  a.click();
  URL.revokeObjectURL(url);
}

export type User = {
  id: string;
  email: string;
  full_name?: string;
  role: string;
  preferred_location?: string;
  preferred_role?: string;
};

export type Job = {
  id: string;
  title: string;
  platform: string;
  location?: string;
  experience?: string;
  salary?: string;
  job_url: string;
  description?: string;
  required_skills?: string[];
  match_score: number;
  why_matched?: string;
  missing_skills?: string[];
  ai_recommendation?: string;
  status: string;
  posted_date?: string;
  is_top_match: boolean;
  search_date: string;
  company?: { id: string; name: string; logo_url?: string };
};

export type DashboardStats = {
  today_jobs: number;
  applied: number;
  saved: number;
  ignored: number;
  pending: number;
  avg_match_score: number;
  platform_distribution: Record<string, number>;
  top_companies: { name: string; count: number }[];
  top_roles: { name: string; count: number }[];
  top_skills: { name: string; count: number }[];
  next_scheduled_search: string;
  last_search_at?: string;
  resume_uploaded: boolean;
};

export type Resume = {
  id: string;
  original_filename: string;
  name?: string;
  email?: string;
  phone?: string;
  preferred_role?: string;
  preferred_location?: string;
  experience_years?: number;
  ats_score?: number;
  skills: { id: string; name: string; is_primary: boolean }[];
};
