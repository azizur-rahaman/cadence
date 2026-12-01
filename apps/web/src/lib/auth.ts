import type { ApiResponse, LoginResponseDto } from "./types";

let inMemoryAccessToken: string | null = null;
let refreshInFlight: Promise<LoginResponseDto | null> | null = null;

type TokenListener = (token: string | null) => void;
type ExpiredListener = (reason?: string) => void;

const tokenListeners = new Set<TokenListener>();
const expiredListeners = new Set<ExpiredListener>();

const TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

export type AuthBroadcastMessage =
  | {
      type: "SESSION_SYNC";
      payload: LoginResponseDto;
      senderTabId: string;
    }
  | {
      type: "LOGOUT";
      senderTabId: string;
    };

export function getTabId(): string {
  return TAB_ID;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
  tokenListeners.forEach((fn) => fn(token));
}

export function subscribeAccessToken(listener: TokenListener): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function subscribeSessionExpired(listener: ExpiredListener): () => void {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}

export function notifySessionExpired(reason = "expired"): void {
  setAccessToken(null);
  expiredListeners.forEach((fn) => fn(reason));
}

export function broadcastAuthEvent(
  event:
    | { type: "LOGOUT" }
    | { type: "SESSION_SYNC"; payload: LoginResponseDto },
): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return;
  }
  const channel = new BroadcastChannel("cadence_auth");
  channel.postMessage({ ...event, senderTabId: TAB_ID } satisfies AuthBroadcastMessage);
  channel.close();
}

export function sanitizeNextPath(nextPath: string | null | undefined): string {
  if (!nextPath) return "/";
  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }
  if (trimmed.startsWith("/login")) {
    return "/";
  }
  return trimmed;
}

/**
 * Single-flight refresh call: concurrent 401s share one POST /api/v1/auth/refresh
 * request so rotating refresh tokens never trigger false-positive reuse detection.
 */
export async function refreshAccessTokenSingleFlight(): Promise<LoginResponseDto | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const res = await fetch("/api/v1/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        cache: "no-store",
      });
      if (!res.ok) {
        setAccessToken(null);
        return null;
      }
      const parsed = (await res.json()) as ApiResponse<LoginResponseDto>;
      if (!parsed.success || !parsed.data?.access_token) {
        setAccessToken(null);
        return null;
      }
      setAccessToken(parsed.data.access_token);
      broadcastAuthEvent({ type: "SESSION_SYNC", payload: parsed.data });
      return parsed.data;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}
