"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { loginWithPassword, logoutAllSessions, logoutSession } from "@/lib/api";
import {
  type AuthBroadcastMessage,
  broadcastAuthEvent,
  getAccessToken,
  getTabId,
  refreshAccessTokenSingleFlight,
  setAccessToken,
  subscribeAccessToken,
  subscribeSessionExpired,
} from "@/lib/auth";
import type { LoginResponseDto, TeamDto, UserWithTeamsDto } from "@/lib/types";

const TEAM_STORAGE_KEY = "cadence_active_team_id";

interface SessionContextValue {
  token: string | null;
  sessionId: string | null;
  user: UserWithTeamsDto | null;
  teams: TeamDto[];
  activeTeamId: string | null;
  isLoadingSession: boolean;
  sessionError: string | null;
  login: (email: string, password: string) => Promise<LoginResponseDto>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  setActiveTeamId: (teamId: string) => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function SessionProviderInner({
  children,
  queryClient,
}: {
  children: ReactNode;
  queryClient: QueryClient;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [token, setTokenState] = useState<string | null>(() => getAccessToken());
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [user, setUser] = useState<UserWithTeamsDto | null>(null);
  const [activeTeamId, setActiveTeamIdState] = useState<string | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bootstrappedRef = useRef(false);
  const applyLoginRef = useRef<(payload: LoginResponseDto) => void>(() => {});
  const clearSessionRef = useRef<() => void>(() => {});

  const selectTeamForUser = useCallback((u: UserWithTeamsDto, preferredTeamId?: string | null) => {
    const urlTeam =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("team")
        : null;
    if (urlTeam) {
      setActiveTeamIdState(urlTeam);
      return;
    }

    const storedTeam =
      preferredTeamId ??
      (typeof window !== "undefined" ? sessionStorage.getItem(TEAM_STORAGE_KEY) : null);

    if (storedTeam && u.teams.some((t) => t.id === storedTeam)) {
      setActiveTeamIdState(storedTeam);
      return;
    }

    const fallback = u.teams[0]?.id ?? null;
    setActiveTeamIdState(fallback);
    if (fallback && typeof window !== "undefined") {
      sessionStorage.setItem(TEAM_STORAGE_KEY, fallback);
    }
  }, []);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const clearClientSession = useCallback(() => {
    clearRefreshTimer();
    setAccessToken(null);
    setTokenState(null);
    setSessionId(null);
    setUser(null);
    setActiveTeamIdState(null);
    queryClient.clear();
  }, [clearRefreshTimer, queryClient]);

  const scheduleProactiveRefresh = useCallback(
    (expiresInSeconds: number) => {
      clearRefreshTimer();
      // Rotate 60s before access_token expires (minimum 5s safety floor).
      const delayMs = Math.max(5_000, (expiresInSeconds - 60) * 1000);
      refreshTimerRef.current = setTimeout(() => {
        void (async () => {
          const refreshed = await refreshAccessTokenSingleFlight();
          if (refreshed) {
            setTokenState(refreshed.access_token);
            setSessionId(refreshed.session_id);
            setUser(refreshed.user);
            scheduleProactiveRefresh(refreshed.expires_in);
          } else {
            clearClientSession();
            if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
              const next = `${window.location.pathname}${window.location.search}`;
              router.replace(`/login?reason=expired&next=${encodeURIComponent(next)}`);
            }
          }
        })();
      }, delayMs);
    },
    [clearClientSession, clearRefreshTimer, router],
  );

  const applyLoginPayload = useCallback(
    (payload: LoginResponseDto) => {
      setAccessToken(payload.access_token);
      setTokenState(payload.access_token);
      setSessionId(payload.session_id);
      setUser(payload.user);
      selectTeamForUser(payload.user);
      scheduleProactiveRefresh(payload.expires_in);
    },
    [scheduleProactiveRefresh, selectTeamForUser],
  );

  applyLoginRef.current = applyLoginPayload;
  clearSessionRef.current = clearClientSession;

  // Keep local state in sync when apiFetch silently rotates the access token.
  useEffect(() => {
    return subscribeAccessToken((nextToken) => {
      setTokenState(nextToken);
    });
  }, []);

  // Redirect to /login when refresh fails after a 401 anywhere in the app.
  useEffect(() => {
    return subscribeSessionExpired((reason) => {
      clearSessionRef.current();
      broadcastAuthEvent("LOGOUT");
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        const next = `${window.location.pathname}${window.location.search}`;
        router.replace(
          `/login?reason=${encodeURIComponent(reason || "expired")}&next=${encodeURIComponent(next)}`,
        );
      }
    });
  }, [router]);

  // Cross-tab login / logout synchronization via BroadcastChannel.
  useEffect(() => {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
      return;
    }
    const channel = new BroadcastChannel("cadence_auth");
    channel.onmessage = (ev: MessageEvent<AuthBroadcastMessage>) => {
      if (!ev.data || ev.data.senderTabId === getTabId()) return;
      if (ev.data.type === "LOGOUT") {
        clearSessionRef.current();
        if (!window.location.pathname.startsWith("/login")) {
          router.replace("/login?reason=signed_out");
        }
      } else if (ev.data.type === "LOGIN") {
        void (async () => {
          const refreshed = await refreshAccessTokenSingleFlight();
          if (refreshed) {
            applyLoginRef.current(refreshed);
          }
        })();
      }
    };
    return () => {
      channel.close();
    };
  }, [router]);

  // Bootstrap session strictly once on mount from HttpOnly refresh cookie (skip on /login).
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;

    if (typeof window !== "undefined" && window.location.pathname.startsWith("/login")) {
      setIsLoadingSession(false);
      return;
    }

    let cancelled = false;
    async function bootstrap() {
      setIsLoadingSession(true);
      setSessionError(null);
      try {
        const refreshed = await refreshAccessTokenSingleFlight();
        if (!cancelled && refreshed) {
          applyLoginRef.current(refreshed);
        }
      } catch (err) {
        if (!cancelled) {
          setSessionError(err instanceof Error ? err.message : "Failed to initialize session.");
        }
      } finally {
        if (!cancelled) {
          setIsLoadingSession(false);
        }
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
      clearRefreshTimer();
    };
  }, [clearRefreshTimer]);

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResponseDto> => {
      setSessionError(null);
      const { data } = await loginWithPassword(email, password);
      queryClient.clear();
      applyLoginPayload(data);
      broadcastAuthEvent("LOGIN");
      return data;
    },
    [applyLoginPayload, queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await logoutSession();
    } catch {
      // Clear client state even if network request fails
    } finally {
      clearClientSession();
      broadcastAuthEvent("LOGOUT");
      if (!pathname?.startsWith("/login")) {
        router.replace("/login");
      }
    }
  }, [clearClientSession, pathname, router]);

  const logoutAll = useCallback(async () => {
    const activeToken = getAccessToken() ?? token;
    try {
      if (activeToken) {
        await logoutAllSessions(activeToken);
      } else {
        await logoutSession();
      }
    } catch {
      // Clear client state even if token already expired
    } finally {
      clearClientSession();
      broadcastAuthEvent("LOGOUT");
      router.replace("/login?reason=signed_out_all");
    }
  }, [clearClientSession, router, token]);

  const setActiveTeamId = useCallback((teamId: string) => {
    setActiveTeamIdState(teamId);
    if (typeof window !== "undefined") {
      sessionStorage.setItem(TEAM_STORAGE_KEY, teamId);
      const url = new URL(window.location.href);
      if (url.searchParams.has("team")) {
        url.searchParams.set("team", teamId);
        window.history.replaceState({}, "", url.toString());
      }
    }
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      token,
      sessionId,
      user,
      teams: user?.teams ?? [],
      activeTeamId,
      isLoadingSession,
      sessionError,
      login,
      logout,
      logoutAll,
      setActiveTeamId,
    }),
    [
      token,
      sessionId,
      user,
      activeTeamId,
      isLoadingSession,
      sessionError,
      login,
      logout,
      logoutAll,
      setActiveTeamId,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
            staleTime: 10_000,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProviderInner queryClient={queryClient}>{children}</SessionProviderInner>
    </QueryClientProvider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used inside <AppProviders>");
  }
  return ctx;
}
