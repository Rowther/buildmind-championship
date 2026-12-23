"use client";

import { Suspense } from "react";
import { ProjectProvider } from "@/lib/project";
import { AppShell } from "@/components/AppShell";
import { Spinner } from "@/components/ui";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center">
          <Spinner />
        </main>
      }
    >
      <ProjectProvider>
        <AppShell>{children}</AppShell>
      </ProjectProvider>
    </Suspense>
  );
}
