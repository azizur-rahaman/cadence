"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, ChevronRight, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ApiClientError, fetchDemoUsers } from "@/lib/api";
import { sanitizeNextPath } from "@/lib/auth";
import { formatRoleLabel } from "@/lib/utils";
import { useSession } from "@/providers/AppProviders";

const DEMO_HINTS_ENABLED = process.env.NEXT_PUBLIC_DEMO_HINTS === "true";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid work email address."),
  password: z.string().min(1, "Password is required."),
});

type LoginFormValues = z.infer<typeof loginSchema>;

function reasonMessage(reason: string | null): string | null {
  if (reason === "expired") return "Your session expired. Please sign in again.";
  if (reason === "signed_out") return "You signed out in another tab.";
  if (reason === "signed_out_all") return "Signed out from all devices.";
  return null;
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, token, isLoadingSession, login } = useSession();

  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const notice = reasonMessage(searchParams.get("reason"));

  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showDemoAccounts, setShowDemoAccounts] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const demoUsersQuery = useQuery({
    queryKey: ["demo-users-hints"],
    enabled: DEMO_HINTS_ENABLED && showDemoAccounts,
    retry: false,
    queryFn: async () => (await fetchDemoUsers()).data.items,
  });

  useEffect(() => {
    if (!isLoadingSession && token && user) {
      router.replace(nextPath);
    }
  }, [isLoadingSession, nextPath, router, token, user]);

  async function onSubmit(values: LoginFormValues) {
    setServerError(null);
    try {
      await login(values.email, values.password);
      router.replace(nextPath);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError("Unable to sign in. Please try again.");
      }
    }
  }

  return (
    <main className="flex min-h-[calc(100vh-var(--header-height))] items-center justify-center bg-surface-sunken px-4 py-10">
      <div className="w-full max-w-[420px] space-y-4">
        <Card className="p-6 shadow-raised">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/cadence-logo.png"
              alt="Cadence logo"
              className="h-7 w-auto shrink-0 object-contain"
            />
            <div>
              <h1 className="text-lg font-bold leading-5 text-text">Sign in to Cadence</h1>
              <p className="text-xs text-text-subtlest">
                Measure. Commit. Resolve. · Weekly Level 10 Workspace
              </p>
            </div>
          </div>

          {notice && !serverError ? (
            <div
              role="status"
              className="mt-4 flex items-center gap-2 rounded-sm border border-info-lozenge border-l-4 border-l-info bg-info-bg px-3 py-2 text-xs text-info-text"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-info" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          ) : null}

          {serverError ? (
            <div
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-sm border border-danger-lozenge border-l-4 border-l-danger bg-danger-bg px-3 py-2 text-xs font-medium text-danger-text"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="mb-1 block text-xs font-semibold text-text-subtle"
              >
                Work email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="blake@acme.test"
                {...register("email")}
                className="ads-input w-full"
              />
              {errors.email ? (
                <p className="mt-1 text-xs text-danger-text">{errors.email.message}</p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1 block text-xs font-semibold text-text-subtle"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  {...register("password")}
                  className="ads-input w-full pr-9"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xs p-1 text-text-subtlest hover:bg-surface-hovered hover:text-text"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password ? (
                <p className="mt-1 text-xs text-danger-text">{errors.password.message}</p>
              ) : null}
            </div>

            <Button type="submit" className="w-full justify-center" disabled={isSubmitting}>
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              {isSubmitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>
        </Card>

        {DEMO_HINTS_ENABLED ? (
          <Card className="p-3.5">
            <button
              type="button"
              onClick={() => setShowDemoAccounts((prev) => !prev)}
              className="flex w-full items-center justify-between text-xs font-semibold text-text-subtle hover:text-text"
            >
              <span className="inline-flex items-center gap-1.5">
                {showDemoAccounts ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Local Demo Accounts
              </span>
              <Badge variant="neutral" appearance="subtle">
                Dev Only
              </Badge>
            </button>

            {showDemoAccounts ? (
              <div className="mt-2.5 space-y-2 border-t border-border pt-2.5 text-xs">
                <p className="text-[11px] text-text-subtlest">
                  Default local password:{" "}
                  <code className="rounded-xs bg-surface-sunken px-1 py-0.5 font-mono text-text">
                    CadenceDemo!2026
                  </code>
                </p>
                {demoUsersQuery.isLoading ? (
                  <p className="text-[11px] text-text-subtlest">Loading personas...</p>
                ) : (
                  <ul className="space-y-1">
                    {(demoUsersQuery.data ?? []).map((u) => (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setValue("email", u.email, { shouldValidate: true });
                            setValue("password", "CadenceDemo!2026", { shouldValidate: true });
                          }}
                          className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-surface-hovered"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-text">{u.name}</div>
                            <div className="truncate text-[11px] text-text-subtlest">{u.email}</div>
                          </div>
                          <Badge
                            variant={
                              u.role === "admin"
                                ? "info"
                                : u.role === "observer"
                                  ? "warning"
                                  : "neutral"
                            }
                          >
                            {formatRoleLabel(u.role)}
                          </Badge>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </Card>
        ) : null}
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-[calc(100vh-var(--header-height))] items-center justify-center bg-surface-sunken px-4 py-10">
          <Card className="h-64 w-full max-w-[420px] animate-pulse p-6" />
        </main>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
