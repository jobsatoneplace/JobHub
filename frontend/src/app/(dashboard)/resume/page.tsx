"use client";

import { FormEvent, useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, Input, Label } from "@/components/ui/input";
import { api, type Resume } from "@/lib/api";

export default function ResumePage() {
  const [resume, setResume] = useState<Resume | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [location, setLocation] = useState("");
  const [role, setRole] = useState("");

  async function load() {
    try {
      const data = await api<Resume>("/resume/me");
      setResume(data);
      setLocation(data.preferred_location || "");
      setRole(data.preferred_role || "");
    } catch {
      setResume(null);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function onUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fileInput = form.elements.namedItem("resume") as HTMLInputElement;
    const file = fileInput.files?.[0];
    if (!file) return;
    setUploading(true);
    setError("");
    setMessage("");
    try {
      const body = new FormData();
      body.append("file", file);
      const data = await api<Resume>("/resume/upload", { method: "POST", body });
      setResume(data);
      setMessage("Resume parsed and saved permanently. You won’t need to upload again.");
      setLocation(data.preferred_location || "");
      setRole(data.preferred_role || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function savePreferences(e: FormEvent) {
    e.preventDefault();
    try {
      const data = await api<Resume>("/resume/me", {
        method: "PATCH",
        body: JSON.stringify({ preferred_location: location, preferred_role: role }),
      });
      setResume(data);
      setMessage("Preferences updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold">Resume Profile</h1>
        <p className="mt-1 text-muted-foreground">Upload once. Profile stays permanent for daily matching.</p>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {message && <p className="text-sm text-primary">{message}</p>}

      {!resume ? (
        <Card>
          <CardHeader>
            <CardTitle>Upload resume</CardTitle>
            <CardDescription>PDF or DOCX · max 10MB · DevOps/Cloud focused parsing</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={onUpload}>
              <Input name="resume" type="file" accept=".pdf,.docx,application/pdf" required />
              <Button disabled={uploading}>
                <Upload className="h-4 w-4" />
                {uploading ? "Parsing with AI…" : "Upload & parse"}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{resume.name || "Your profile"}</CardTitle>
              <CardDescription>
                {resume.original_filename}
                {resume.ats_score != null && ` · ATS score ${Math.round(Number(resume.ats_score))}`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 text-sm">
                <p>
                  <span className="text-muted-foreground">Email: </span>
                  {resume.email || "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Phone: </span>
                  {resume.phone || "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Experience: </span>
                  {resume.experience_years != null ? `${resume.experience_years} years` : "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Preferred role: </span>
                  {resume.preferred_role || "—"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {resume.skills.map((s) => (
                  <Badge key={s.id} className={s.is_primary ? "border-primary/40 bg-primary/10" : ""}>
                    {s.name}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Job preferences</CardTitle>
              <CardDescription>Tune matching without re-uploading your resume</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={savePreferences}>
                <div className="space-y-2">
                  <Label htmlFor="role">Preferred role</Label>
                  <Input id="role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="DevOps Engineer" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="location">Preferred location</Label>
                  <Input
                    id="location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Bengaluru / Remote"
                  />
                </div>
                <Button type="submit">Save preferences</Button>
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
