"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { useSession } from "@/providers/AppProviders";

export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { token, user, isLoadingSession } = useSession();

  useEffect(() => {
    if (isLoadingSession) return;
    if (!token || !user) {
      const search = typeof window !== "undefined" ? window.location.search : "";
      const nextTarget = `${pathname || "/"}${search}`;
      const params = new URLSearchParams({ reason: "expired" });
      if (nextTarget && nextTarget !== "/") {
        params.set("next", nextTarget);
      }
      router.replace(`/login?${params.toString()}`);
    }
  }, [isLoadingSession, pathname, router, token, user]);

  if (isLoadingSession || !token || !user) {
    return (
      <main className="mx-auto max-w-[1440px] px-6 py-8">
        <Card className="animate-pulse p-6">
          <div className="h-5 w-48 rounded-sm bg-surface-hovered" />
          <div className="mt-3 h-4 w-80 rounded-sm bg-surface-hovered" />
        </Card>
      </main>
    );
  }

  return <>{children}</>;
}
