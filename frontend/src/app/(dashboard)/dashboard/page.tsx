"use client";

import { useEffect, useState, KeyboardEvent } from "react";
import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { Download, Play, Upload, X, Plus, Filter } from "lucide-react";
import { AnalyticsCharts, StatsGrid } from "@/components/dashboard/stats";
import { JobCard } from "@/components/jobs/job-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  api,
  downloadExcel,
  type DashboardStats,
  type Job,
} from "@/lib/api";

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Search filter states
  const [technologies, setTechnologies] = useState<string[]>([]);
  const [techInput, setTechInput] = useState("");
  const [minExperience, setMinExperience] = useState("");
  const [maxExperience, setMaxExperience] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [searchLocation, setSearchLocation] = useState("");
  const [experienceError, setExperienceError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [s, j] = await Promise.all([
        api<DashboardStats>("/dashboard/stats"),
        api<{ items: Job[]; next_scheduled_search?: string; last_search_at?: string }>(
          "/jobs?top_only=true&page_size=10"
        ),
      ]);
      setStats(s);
      setJobs(j.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function addTechnologyTag(val: string) {
    const trimmed = val.trim().replace(/,/g, "");
    if (trimmed && !technologies.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setTechnologies([...technologies, trimmed]);
    }
    setTechInput("");
  }

  function handleTechKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTechnologyTag(techInput);
    }
  }

  function removeTechnologyTag(indexToRemove: number) {
    setTechnologies(technologies.filter((_, i) => i !== indexToRemove));
  }

  async function triggerSearch() {
    const min = minExperience ? parseFloat(minExperience) : null;
    const max = maxExperience ? parseFloat(maxExperience) : null;

    if (min !== null && max !== null && min > max) {
      setExperienceError("Minimum experience must be less than or equal to maximum experience");
      return;
    }
    setExperienceError("");
    setSearching(true);
    setMessage("");
    setError("");

    try {
      // Include any pending tech typed in input buffer
      let finalTechs = [...technologies];
      if (techInput.trim()) {
        const pending = techInput.trim().replace(/,/g, "");
        if (pending && !finalTechs.some((t) => t.toLowerCase() === pending.toLowerCase())) {
          finalTechs.push(pending);
          setTechnologies(finalTechs);
          setTechInput("");
        }
      }

      const body = {
        technologies: finalTechs,
        min_experience: min,
        max_experience: max,
        role: targetRole.trim() || null,
        location: searchLocation.trim() || null,
      };

      const res = await api<{ message: string }>("/jobs/search/trigger", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMessage(res.message + " — refreshing results in a few seconds…");
      setTimeout(load, 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSearching(false);
    }
  }

  async function onStatus(id: string, status: "saved" | "ignored" | "applied") {
    await api(`/jobs/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    await load();
  }

  if (loading && !stats) {
    return <p className="animate-pulse-soft text-muted-foreground">Loading dashboard…</p>;
  }

  return (
    <div className="space-y-6">
      {/* Header section */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-muted-foreground">
            Next scheduled search:{" "}
            <span className="font-medium text-foreground">
              {stats?.next_scheduled_search
                ? formatInTimeZone(new Date(stats.next_scheduled_search), "Asia/Kolkata", "dd MMM yyyy, hh:mm a zzz")
                : "11:00 AM IST"}
            </span>
          </p>
          {stats?.last_search_at && (
            <p className="text-sm text-muted-foreground">
              Last search:{" "}
              {formatInTimeZone(new Date(stats.last_search_at), "Asia/Kolkata", "dd MMM yyyy, hh:mm a")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!stats?.resume_uploaded ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/resume">
                <Upload className="h-4 w-4 mr-1" />
                Upload Resume (Optional Context)
              </Link>
            </Button>
          ) : (
            <Button asChild variant="ghost" size="sm">
              <Link href="/resume">
                <Upload className="h-4 w-4 mr-1" />
                Manage Resume
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => downloadExcel().catch((e) => setError(e.message))}>
            <Download className="h-4 w-4 mr-1" />
            Excel Report
          </Button>
        </div>
      </div>

      {/* User-Intent Search Filters Panel */}
      <Card className="border-primary/20 bg-card/50 shadow-sm">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg font-semibold flex items-center gap-2">
                <Filter className="h-5 w-5 text-primary" />
                Job Search Criteria
              </CardTitle>
              <CardDescription>
                Directly define the technologies, experience, role, and location you want to search for.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Technologies Tag Input */}
          <div>
            <label htmlFor="tech-tag-input" className="block text-sm font-medium mb-1.5">
              Technologies / Skills <span className="text-primary">*</span>
            </label>
            <div className="flex flex-wrap items-center gap-2 p-2 rounded-md border border-input bg-background min-h-[42px] focus-within:ring-1 focus-within:ring-ring">
              {technologies.map((tech, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 bg-primary/10 text-primary hover:bg-primary/20 px-2.5 py-1 rounded-md text-sm font-medium transition-colors"
                >
                  {tech}
                  <button
                    type="button"
                    onClick={() => removeTechnologyTag(idx)}
                    className="text-primary/70 hover:text-primary rounded-full focus:outline-none"
                    aria-label={`Remove ${tech}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
              <input
                id="tech-tag-input"
                type="text"
                value={techInput}
                onChange={(e) => setTechInput(e.target.value)}
                onKeyDown={handleTechKeyDown}
                onBlur={() => {
                  if (techInput.trim()) addTechnologyTag(techInput);
                }}
                placeholder={technologies.length === 0 ? "Type tech (e.g. C++, Qt, React) and press Enter or comma" : "Add another..."}
                disabled={searching}
                className="flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none min-w-[180px]"
              />
              {techInput.trim() && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => addTechnologyTag(techInput)}
                  className="h-7 px-2 text-xs"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Add
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Search runs exclusively on selected technologies. Add technologies manually.
            </p>
          </div>

          {/* Form grid for Experience, Role, Location */}
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
            {/* Min Experience */}
            <div>
              <label htmlFor="min-exp-input" className="block text-sm font-medium mb-1">
                Min Experience (years)
              </label>
              <input
                id="min-exp-input"
                type="number"
                min="0"
                step="0.5"
                value={minExperience}
                onChange={(e) => {
                  setMinExperience(e.target.value);
                  setExperienceError("");
                }}
                placeholder="e.g. 1"
                disabled={searching}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
              />
            </div>

            {/* Max Experience */}
            <div>
              <label htmlFor="max-exp-input" className="block text-sm font-medium mb-1">
                Max Experience (years)
              </label>
              <input
                id="max-exp-input"
                type="number"
                min="0"
                step="0.5"
                value={maxExperience}
                onChange={(e) => {
                  setMaxExperience(e.target.value);
                  setExperienceError("");
                }}
                placeholder="e.g. 3"
                disabled={searching}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
              />
            </div>

            {/* Target Role */}
            <div>
              <label htmlFor="role-input" className="block text-sm font-medium mb-1">
                Target Role <span className="text-xs text-muted-foreground">(optional)</span>
              </label>
              <input
                id="role-input"
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. C++ Software Engineer"
                disabled={searching}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
              />
            </div>

            {/* Location */}
            <div>
              <label htmlFor="location-input" className="block text-sm font-medium mb-1">
                Location <span className="text-xs text-muted-foreground">(optional)</span>
              </label>
              <input
                id="location-input"
                type="text"
                value={searchLocation}
                onChange={(e) => setSearchLocation(e.target.value)}
                placeholder="e.g. Bengaluru, Remote"
                disabled={searching}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
              />
            </div>
          </div>

          {experienceError && <p className="text-xs text-destructive">{experienceError}</p>}

          <div className="flex justify-end pt-2">
            <Button onClick={triggerSearch} disabled={searching} className="px-6">
              <Play className="h-4 w-4 mr-2" />
              {searching ? "Searching..." : "Run Search Now"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && <p className="text-sm text-destructive font-medium">{error}</p>}
      {message && <p className="text-sm text-primary font-medium">{message}</p>}

      {stats && <StatsGrid stats={stats} />}
      {stats && <AnalyticsCharts stats={stats} />}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Top Matches</CardTitle>
            <CardDescription>Highest AI-ranked roles matching your search criteria</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/jobs">View all</Link>
          </Button>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {jobs.length ? (
            jobs.map((job, i) => <JobCard key={job.id} job={job} onStatus={onStatus} index={i} />)
          ) : (
            <p className="col-span-2 text-sm text-muted-foreground">
              No jobs yet. Enter your search technologies above and click &quot;Run Search Now&quot;.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
