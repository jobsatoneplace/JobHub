"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DashboardStats } from "@/lib/api";
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const COLORS = ["#0f766e", "#f59e0b", "#0369a1", "#be123c", "#4d7c0f", "#7c3aed", "#0e7490"];

export function StatsGrid({ stats }: { stats: DashboardStats }) {
  const cards = [
    { label: "Today's Jobs", value: stats.today_jobs },
    { label: "Pending", value: stats.pending },
    { label: "Saved", value: stats.saved },
    { label: "Applied", value: stats.applied },
    { label: "Ignored", value: stats.ignored },
    { label: "Avg Match", value: `${Math.round(stats.avg_match_score)}%` },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {cards.map((c, i) => (
        <Card key={c.label} className="animate-fade-up" style={{ animationDelay: `${i * 40}ms` }}>
          <CardContent className="p-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{c.label}</p>
            <p className="mt-2 font-display text-2xl font-semibold">{c.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function AnalyticsCharts({ stats }: { stats: DashboardStats }) {
  const platformData = Object.entries(stats.platform_distribution || {}).map(([name, value]) => ({
    name,
    value,
  }));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Platform Distribution</CardTitle>
        </CardHeader>
        <CardContent className="h-64">
          {platformData.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={platformData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80}>
                  {platformData.map((_, idx) => (
                    <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Top Skills in Matches</CardTitle>
        </CardHeader>
        <CardContent className="h-64">
          {stats.top_skills?.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.top_skills}>
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#0f766e" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      Run a search to populate analytics
    </div>
  );
}
