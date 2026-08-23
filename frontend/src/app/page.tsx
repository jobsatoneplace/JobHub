import Link from "next/link";
import { Cloud, ArrowRight, Clock3, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,hsl(173_55%_35%/0.18),transparent_45%),linear-gradient(320deg,hsl(32_90%_50%/0.12),transparent_40%)]" />
      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col px-6 py-8">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
              <Cloud className="h-6 w-6" />
            </span>
            <div>
              <p className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">AI Job Finder</p>
              <p className="text-sm text-muted-foreground">Infrastructure roles. Daily. Ranked.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="ghost">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild>
              <Link href="/register">Get started</Link>
            </Button>
          </div>
        </header>

        <section className="mt-16 flex flex-1 flex-col justify-center gap-10 pb-16 lg:mt-10 lg:grid lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div className="animate-fade-up space-y-6">
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card/70 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
              <Clock3 className="h-3.5 w-3.5 text-accent" />
              Auto-search every day at 11:00 AM IST
            </p>
            <h1 className="font-display text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
              Upload once.
              <span className="block text-primary">Wake up to your top 10.</span>
            </h1>
            <p className="max-w-xl text-lg text-muted-foreground">
              AI Job Finder parses your resume permanently, then hunts Cloud, AWS, Azure, DevOps, Terraform,
              Docker, Kubernetes, and SRE roles across major platforms — ranked, de-duplicated, Excel-ready.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg" variant="accent">
                <Link href="/register">
                  Start free
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/login">I already have an account</Link>
              </Button>
            </div>
          </div>

          <div className="animate-fade-up space-y-4" style={{ animationDelay: "120ms" }}>
            {[
              {
                icon: Sparkles,
                title: "AI match scoring",
                body: "Skills, role, location, and resume relevance — explained for every listing.",
              },
              {
                icon: ShieldCheck,
                title: "Official apply links",
                body: "One-click Apply Now opens the platform’s official application page.",
              },
              {
                icon: Cloud,
                title: "Infra-only focus",
                body: "Ignores Java/React/.NET/QA noise. Built for DevOps & Cloud careers.",
              },
            ].map((item) => (
              <div key={item.title} className="glass rounded-2xl p-5">
                <div className="mb-2 flex items-center gap-2">
                  <item.icon className="h-4 w-4 text-primary" />
                  <p className="font-display font-semibold">{item.title}</p>
                </div>
                <p className="text-sm text-muted-foreground">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
