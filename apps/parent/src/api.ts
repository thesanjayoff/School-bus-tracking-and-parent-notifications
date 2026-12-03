const TOKEN_KEY = "pallivandi_parent_token";
const NAME_KEY = "pallivandi_parent_name";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setSession(token: string | null, name?: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  if (name) localStorage.setItem(NAME_KEY, name);
}
export function getGuardianName(): string | null {
  return localStorage.getItem(NAME_KEY);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: "unknown" }));
    if (res.status === 401) setSession(null);
    throw new ApiError(res.status, body.error ?? "unknown");
  }
  return res.json();
}

export function wsUrl(): string {
  const token = getToken();
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws?token=${encodeURIComponent(token ?? "")}`;
}
