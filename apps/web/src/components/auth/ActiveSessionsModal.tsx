"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, LogOut, ShieldCheck, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { fetchAuthSessions, revokeAuthSession } from "@/lib/api";
import { formatCompanyDateTime } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

interface ActiveSessionsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ActiveSessionsModal({ open, onClose }: ActiveSessionsModalProps) {
  const { token, user, logoutAll } = useSession();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  const sessionsQuery = useQuery({
    queryKey: ["auth-sessions", user?.id],
    enabled: Boolean(open && token),
    queryFn: async () => (await fetchAuthSessions(token!)).data.items,
  });

  const revokeMutation = useMutation({
    mutationFn: async (sessionId: string) =>
      (await revokeAuthSession(token!, sessionId)).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
    },
  });

  if (!open) return null;

  const sessions = sessionsQuery.data ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sessions-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <Card
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto p-0 shadow-overlay"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-brand" aria-hidden="true" />
            <div>
              <h2 id="sessions-modal-title" className="text-base font-semibold text-text">
                Active Sessions
              </h2>
              <p className="text-xs text-text-subtlest">
                {user?.name} ({user?.email})
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close active sessions modal"
            onClick={onClose}
            className="rounded-sm p-1 text-text-subtle hover:bg-surface-hovered hover:text-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-[0.03em] text-text-subtle">
              Active Sessions ({sessions.length})
            </h3>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onClose();
                void logoutAll();
              }}
            >
              <LogOut className="h-3 w-3" aria-hidden="true" />
              Sign out all devices
            </Button>
          </div>

          {sessionsQuery.isLoading ? (
            <div className="h-16 animate-pulse rounded-sm bg-surface-hovered" />
          ) : (
            <ul className="divide-y divide-border rounded-sm border border-border">
              {sessions.map((ses) => (
                <li
                  key={ses.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-text-subtle" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-medium text-text">
                          {ses.user_agent || "Browser Session"}
                        </span>
                        {ses.is_current ? (
                          <Badge variant="success">Current device</Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-[11px] text-text-subtlest tabular-nums">
                        IP: {ses.ip_address || "unknown"} · Last active{" "}
                        {formatCompanyDateTime(ses.last_used_at)} · Expires{" "}
                        {formatCompanyDateTime(ses.expires_at)}
                      </div>
                    </div>
                  </div>

                  {!ses.is_current ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={revokeMutation.isPending}
                      onClick={() => revokeMutation.mutate(ses.id)}
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Revoke
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <div className="flex justify-end border-t border-border pt-4">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
