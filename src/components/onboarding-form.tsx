"use client";

import { useState } from "react";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { COMMON_TIMEZONES } from "@/lib/validation/workspace";
import { createWorkspaceAction } from "@/server/actions/workspace";

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function OnboardingForm() {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  const defaultTz =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
      : "UTC";

  const timezones = Array.from(new Set([defaultTz, ...COMMON_TIMEZONES]));

  return (
    <form action={createWorkspaceAction} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="name">Workspace name</Label>
        <Input
          id="name"
          name="name"
          placeholder="Acme Studio"
          value={name}
          onChange={(e) => {
            const nextName = e.target.value;
            setName(nextName);
            if (!slugEdited) {
              setSlug(toSlug(nextName));
            }
          }}
          required
          minLength={2}
          maxLength={80}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="slug">Workspace URL</Label>
        <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 px-3 dark:border-zinc-800 dark:bg-zinc-900">
          <span className="text-xs text-zinc-500">pulsequeue.app/</span>
          <input
            id="slug"
            name="slug"
            value={slug}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(toSlug(e.target.value));
            }}
            placeholder="acme-studio"
            required
            minLength={2}
            maxLength={48}
            className="h-10 flex-1 bg-transparent pl-1 text-sm text-zinc-950 focus:outline-none dark:text-zinc-50"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="timezone">Default scheduling timezone</Label>
        <select
          id="timezone"
          name="timezone"
          defaultValue={defaultTz}
          className="flex h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50"
        >
          {timezones.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
      </div>

      <Button type="submit" variant="primary" className="w-full">
        <Building2 className="h-4 w-4" />
        Create workspace
      </Button>
    </form>
  );
}
