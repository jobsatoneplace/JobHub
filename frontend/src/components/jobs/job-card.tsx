"use client";

import Image from "next/image";
import { ExternalLink, Bookmark, EyeOff, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Job } from "@/lib/api";
import { formatScore, platformLabel } from "@/lib/utils";

type Props = {
  job: Job;
  onStatus: (id: string, status: "saved" | "ignored" | "applied") => void;
  index?: number;
};

export function JobCard({ job, onStatus, index = 0 }: Props) {
  const logo = job.company?.logo_url;
  const company = job.company?.name || "Company";

  return (
    <Card
      className="group overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-md animate-fade-up"
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="flex items-start gap-3">
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
            {logo ? (
              <Image src={logo} alt={company} width={48} height={48} className="object-contain p-1" unoptimized />
            ) : (
              <span className="font-display text-lg font-semibold text-primary">{company[0]}</span>
            )}
          </div>
          <div>
            <CardTitle className="text-base leading-snug">{job.title}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              {company} · {platformLabel(job.platform)}
            </p>
          </div>
        </div>
        <div className="rounded-xl bg-primary/10 px-3 py-2 text-center">
          <p className="font-display text-lg font-bold text-primary">{formatScore(job.match_score)}</p>
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Match</p>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <p className="line-clamp-2 text-sm text-muted-foreground">{job.description}</p>

        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {job.location && <Badge>{job.location}</Badge>}
          {job.experience && <Badge>{job.experience}</Badge>}
          {job.salary && <Badge>{job.salary}</Badge>}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(job.required_skills || []).slice(0, 6).map((skill) => (
            <span key={skill} className="rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium">
              {skill}
            </span>
          ))}
        </div>

        {job.why_matched && (
          <p className="rounded-lg bg-muted/70 p-3 text-xs leading-relaxed text-muted-foreground">
            <span className="font-medium text-foreground">Why matched: </span>
            {job.why_matched}
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button asChild variant="accent" size="sm">
            <a href={job.job_url} target="_blank" rel="noopener noreferrer" onClick={() => onStatus(job.id, "applied")}>
              Apply Now
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onStatus(job.id, "saved")}>
            <Bookmark className="h-3.5 w-3.5" />
            Save
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onStatus(job.id, "ignored")}>
            <EyeOff className="h-3.5 w-3.5" />
            Ignore
          </Button>
          <Button asChild variant="ghost" size="sm">
            <a href={job.job_url} target="_blank" rel="noopener noreferrer">
              <Eye className="h-3.5 w-3.5" />
              Details
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
