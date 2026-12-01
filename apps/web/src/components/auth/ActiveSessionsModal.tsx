"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Laptop, LogOut, ShieldCheck, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  ApiClientError,
  changeUserPassword,
  fetchAuthSessions,
  revokeAuthSession,
} from "@/lib/api";
import { formatCompanyDateTime } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

interface ActiveSessionsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ActiveSessionsModal({ open, onClose }: ActiveSessionsModalProps) {
  const { token, user, logoutAll } = useSession();
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwFeedback, setPwFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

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

  const changePwMutation = useMutation({
    mutationFn: async () =>
      (await changeUserPassword(token!, currentPassword, newPassword)).data,
    onSuccess: (res) => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwFeedback({
        tone: "success",
        text: `Password updated. ${res.revoked_other_sessions} other session(s) signed out.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
    },
    onError: (err) => {
      setPwFeedback({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to update password.",
      });
    },
  });

  if (!open) return null;

  const sessions = sessionsQuery.data ?? [];

  function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPwFeedback(null);
    if (newPassword.length < 8) {
      setPwFeedback({ tone: "error", text: "New password must be at least 8 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwFeedback({ tone: "error", text: "New passwords do not match." });
      return;
    }
    changePwMutation.mutate();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sessions-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-text/50 p-4"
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
                Account Security & Active Sessions
              </h2>
              <p className="text-xs text-text-subtlest">
                {user?.name} ({user?.email})
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close security modal"
            onClick={onClose}
            className="rounded-sm p-1 text-text-subtle hover:bg-surface-hovered hover:text-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-6 p-5">
          {/* Active Sessions List */}
          <div>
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
              <div className="mt-3 h-16 animate-pulse rounded-sm bg-surface-hovered" />
            ) : (
              <ul className="mt-3 divide-y divide-border rounded-sm border border-border">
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
          </div>

          {/* Change Password */}
          <form onSubmit={handlePasswordSubmit} className="border-t border-border pt-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-brand" aria-hidden="true" />
              <h3 className="text-xs font-bold uppercase tracking-[0.03em] text-text-subtle">
                Change Password
              </h3>
            </div>
            <p className="mt-1 text-xs text-text-subtlest">
              Updating your password automatically revokes all other active sessions.
            </p>

            {pwFeedback ? (
              <div
                role="status"
                className={
                  pwFeedback.tone === "success"
                    ? "mt-3 rounded-sm border border-success-lozenge bg-success-bg px-3 py-2 text-xs text-success-text"
                    : "mt-3 rounded-sm border border-danger-lozenge bg-danger-bg px-3 py-2 text-xs text-danger-text"
                }
              >
                {pwFeedback.text}
              </div>
            ) : null}

            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="current-password"
                  className="mb-1 block text-xs font-semibold text-text-subtle"
                >
                  Current password
                </label>
                <input
                  id="current-password"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="ads-input w-full"
                />
              </div>
              <div>
                <label
                  htmlFor="new-password"
                  className="mb-1 block text-xs font-semibold text-text-subtle"
                >
                  New password (8+ chars)
                </label>
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="ads-input w-full"
                />
              </div>
              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-1 block text-xs font-semibold text-text-subtle"
                >
                  Confirm new password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="ads-input w-full"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Close
              </Button>
              <Button type="submit" size="sm" disabled={changePwMutation.isPending}>
                {changePwMutation.isPending ? "Updating..." : "Update Password"}
              </Button>
            </div>
          </form>
        </div>
      </Card>
    </div>
  );
}
