"use client";

import { useEffect, useState } from "react";
import { JobCard } from "@/components/jobs/job-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Job } from "@/lib/api";

const PLATFORMS = ["", "naukri", "foundit", "shine", "linkedin", "indeed", "wellfound", "instahyre"];

export default function JobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [platform, setPlatform] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  async function load() {
    try {
      const params = new URLSearchParams({ top_only: "false", page_size: "50" });
      if (platform) params.set("platform", platform);
      if (status) params.set("status", status);
      const data = await api<{ items: Job[] }>(`/jobs?${params.toString()}`);
      setJobs(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load jobs");
    }
  }

  useEffect(() => {
    load();
  }, [platform, status]);

  async function onStatus(id: string, next: "saved" | "ignored" | "applied") {
    await api(`/jobs/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: next }) });
    await load();
  }

  const filtered = jobs.filter((j) => {
    if (!q) return true;
    const hay = `${j.title} ${j.company?.name || ""} ${j.location || ""}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold">Jobs</h1>
        <p className="mt-1 text-muted-foreground">Filter, save, ignore, or apply on official pages.</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Input placeholder="Search company or role…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
        >
          {PLATFORMS.map((p) => (
            <option key={p || "all"} value={p}>
              {p ? p : "All platforms"}
            </option>
          ))}
        </select>
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="new">New</option>
          <option value="saved">Saved</option>
          <option value="applied">Applied</option>
          <option value="ignored">Ignored</option>
        </select>
        <Button variant="outline" onClick={load}>
          Refresh
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {filtered.map((job, i) => (
          <JobCard key={job.id} job={job} onStatus={onStatus} index={i} />
        ))}
      </div>
      {!filtered.length && <p className="text-sm text-muted-foreground">No jobs match your filters.</p>}
    </div>
  );
}
