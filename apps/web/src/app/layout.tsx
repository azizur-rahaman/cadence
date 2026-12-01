import type { Metadata } from "next";
import { AppHeader } from "@/components/layout/AppHeader";
import { AppProviders } from "@/providers/AppProviders";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cadence (Level 10) — Weekly Team Meeting Platform",
  description:
    "Measure. Commit. Resolve. Weekly EOS / Level 10 operating rhythm for leadership teams.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-surface-sunken font-sans text-text antialiased">
        <AppProviders>
          <AppHeader />
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
