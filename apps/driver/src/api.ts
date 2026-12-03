import { enqueue, type QueueItem } from "./offlineQueue.js";

const TOKEN_KEY = "pallivandi_driver_token";
const ROLE_KEY = "pallivandi_driver_role";
const NAME_KEY = "pallivandi_driver_name";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setSession(token: string | null, role?: string, name?: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  if (role) localStorage.setItem(ROLE_KEY, role);
  if (name) localStorage.setItem(NAME_KEY, name);
}
export function getRole(): string | null {
  return localStorage.getItem(ROLE_KEY);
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

/** For boarding/location writes only: tries the network once, and if that
 * fails for any reason (offline, DNS, timeout — not just a clean "offline"
 * flag, since a flaky connection often fails before the browser notices),
 * queues it in IndexedDB instead of losing the tap. */
export async function postOrQueue(kind: QueueItem["kind"], path: string, body: Record<string, unknown>, clientEventId: string): Promise<{ queued: boolean }> {
  try {
    await api(path, { method: "POST", body: JSON.stringify({ ...body, clientEventId }) });
    return { queued: false };
  } catch (err) {
    if (err instanceof ApiError) throw err; // a real server rejection (e.g. forbidden) — don't silently queue that
    await enqueue({ id: clientEventId, kind, path, body: { ...body, clientEventId }, createdAt: new Date().toISOString() });
    return { queued: true };
  }
}

export function wsUrl(): string {
  const token = getToken();
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws?token=${encodeURIComponent(token ?? "")}`;
}
