"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  useEffect(() => {
    const token = localStorage.getItem("ajf_access_token");
    if (!token) router.replace("/login");
  }, [router]);

  return <AppShell>{children}</AppShell>;
}
