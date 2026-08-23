"use client";

import { useEffect, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/input";
import { api } from "@/lib/api";

type History = {
  id: string;
  started_at: string;
  completed_at?: string;
  status: string;
  jobs_found: number;
  jobs_after_dedupe: number;
  top_jobs_selected: number;
  platforms_searched?: string[];
};

export default function HistoryPage() {
  const [rows, setRows] = useState<History[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api<History[]>("/jobs/history/list")
      .then(setRows)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load history"));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold">Search History</h1>
        <p className="mt-1 text-muted-foreground">Every automated and manual daily search run.</p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="space-y-3">
        {rows.map((row) => (
          <Card key={row.id}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-base">
                {formatInTimeZone(new Date(row.started_at), "Asia/Kolkata", "dd MMM yyyy, hh:mm a")}
              </CardTitle>
              <Badge>{row.status}</Badge>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Found {row.jobs_found} · After dedupe {row.jobs_after_dedupe} · Top selected{" "}
              {row.top_jobs_selected}
              {row.platforms_searched?.length ? (
                <p className="mt-1">Platforms: {row.platforms_searched.join(", ")}</p>
              ) : null}
            </CardContent>
          </Card>
        ))}
        {!rows.length && !error && (
          <p className="text-sm text-muted-foreground">No searches yet.</p>
        )}
      </div>
    </div>
  );
}
