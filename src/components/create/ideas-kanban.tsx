"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { Lightbulb, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { useComposer } from "@/components/composer/composer-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import type { IdeaColumn } from "@/db/schema";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import {
  createIdeaAction,
  deleteIdeaAction,
  moveIdeaColumnAction,
} from "@/server/actions/ideas";
import type { IdeaCardDTO } from "@/server/core/collaborate-queries";
import type { ChannelDTO } from "@/server/core/publishing-queries";
import { repurposeIdeaForPlatform } from "@/server/core/repurpose";

const COLUMNS: Array<{ id: IdeaColumn; label: string; description: string }> = [
  { id: "backlog", label: "Backlog", description: "Raw sparks & links" },
  { id: "writing", label: "Writing", description: "Scripting & media prep" },
  { id: "ready", label: "Ready to Schedule", description: "Turn into multi-channel posts" },
];

export function IdeasKanban({
  workspaceId,
  workspaceSlug,
  channels,
  initialIdeas,
  initialSearch,
  initialTag,
}: {
  workspaceId: string;
  workspaceSlug: string;
  channels: ChannelDTO[];
  initialIdeas: IdeaCardDTO[];
  initialSearch: string;
  initialTag: string;
}) {
  const router = useRouter();
  const { openComposer } = useComposer();
  const [, startTransition] = useTransition();

  const [showNewForm, setShowNewForm] = useState(false);
  const [searchText, setSearchText] = useState(initialSearch);
  const [dragOverCol, setDragOverCol] = useState<IdeaColumn | null>(null);
  const [repurposingIdea, setRepurposingIdea] = useState<IdeaCardDTO | null>(null);
  const [repurposeChannels, setRepurposeChannels] = useState<string[]>(() =>
    channels.map((c) => c.id)
  );

  const [optimisticIdeas, applyOptimisticColumn] = useOptimistic(
    initialIdeas,
    (state: IdeaCardDTO[], update: { id: string; col: IdeaColumn }) =>
      state.map((idea) =>
        idea.id === update.id ? { ...idea, columnStatus: update.col } : idea
      )
  );

  const allTags = Array.from(
    new Set(optimisticIdeas.flatMap((idea) => idea.tags))
  ).toSorted();

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (searchText.trim()) params.set("q", searchText.trim());
    if (initialTag) params.set("tag", initialTag);
    const qs = params.toString();
    router.push(`/${workspaceSlug}/create${qs ? `?${qs}` : ""}`);
  }

  function handleDropIdea(targetCol: IdeaColumn, ideaId: string) {
    setDragOverCol(null);
    startTransition(async () => {
      applyOptimisticColumn({ id: ideaId, col: targetCol });
      await moveIdeaColumnAction({
        workspaceId,
        workspaceSlug,
        ideaId,
        columnStatus: targetCol,
      });
      router.refresh();
    });
  }

  function launchRepurposedComposer(idea: IdeaCardDTO) {
    const chosen = channels.filter((c) => repurposeChannels.includes(c.id));
    const overrides: Record<string, string> = {};
    let ytTitle: string | undefined;

    for (const ch of chosen) {
      const adapted = repurposeIdeaForPlatform({
        title: idea.title,
        notes: idea.notes,
        tags: idea.tags,
        platform: ch.platform,
      });
      overrides[ch.id] = adapted.body;
      if (adapted.youtubeTitle) {
        ytTitle = adapted.youtubeTitle;
      }
    }

    setRepurposingIdea(null);
    openComposer({
      defaultChannelIds: chosen.map((c) => c.id),
      initialMasterBody: idea.notes ? `${idea.title}\n\n${idea.notes}` : idea.title,
      initialChannelOverrides: overrides,
      initialYoutubeTitle: ytTitle,
    });
  }

  return (
    <div className="space-y-5">
      {/* Header + Search + New Idea Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Create · Ideas Board</h1>
          <p className="text-sm text-zinc-500">
            Capture content ideas, drag across stages, search via Postgres FTS, and repurpose into per-channel drafts in 1 click.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => setShowNewForm((prev) => !prev)}
        >
          <Plus className="h-3.5 w-3.5" />
          New Idea
        </Button>
      </div>

      {/* Search & Tag Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="flex w-full max-w-md items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Full-text search titles, notes, or tags..."
              className="h-9 pl-9 text-xs"
            />
          </div>
          <Button type="submit" variant="outline" size="sm">
            Search
          </Button>
        </form>

        {allTags.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => router.push(`/${workspaceSlug}/create`)}
              className={`cursor-pointer rounded-full px-2.5 py-0.5 text-xs ${
                !initialTag
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                  : "bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400"
              }`}
            >
              All
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() =>
                  router.push(`/${workspaceSlug}/create?tag=${encodeURIComponent(tag)}`)
                }
                className={`cursor-pointer rounded-full px-2.5 py-0.5 text-xs ${
                  initialTag === tag
                    ? "bg-sky-600 text-white"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-400"
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Quick Create Idea Drawer */}
      {showNewForm ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Lightbulb className="h-4 w-4 text-amber-500" />
              Capture New Idea
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              action={async (fd) => {
                await createIdeaAction(fd);
                setShowNewForm(false);
              }}
              className="grid gap-3 sm:grid-cols-2"
            >
              <input type="hidden" name="workspaceId" value={workspaceId} />
              <input type="hidden" name="workspaceSlug" value={workspaceSlug} />

              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="idea-title">Hook / Title</Label>
                <Input
                  id="idea-title"
                  name="title"
                  placeholder="e.g. 5 hooks that doubled our Reel retention"
                  required
                  maxLength={160}
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="idea-notes">Outline / Talking Points</Label>
                <textarea
                  id="idea-notes"
                  name="notes"
                  rows={3}
                  placeholder="Bullet points, links, or script draft..."
                  className="w-full rounded-lg border border-zinc-200 bg-white p-2.5 text-sm dark:border-zinc-800 dark:bg-zinc-900"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="idea-tags">Tags (comma separated)</Label>
                <Input
                  id="idea-tags"
                  name="tagsCsv"
                  placeholder="reels, growth, bts"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="idea-col">Stage</Label>
                <select
                  id="idea-col"
                  name="columnStatus"
                  defaultValue="backlog"
                  className="flex h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-900"
                >
                  {COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-1 sm:col-span-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowNewForm(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Save Idea
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {/* 3-Column Drag-and-Drop Kanban */}
      <div className="grid gap-4 md:grid-cols-3">
        {COLUMNS.map((col) => {
          const colIdeas = optimisticIdeas.filter((i) => i.columnStatus === col.id);
          return (
            <div
              key={col.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverCol(col.id);
              }}
              onDragLeave={() => setDragOverCol((curr) => (curr === col.id ? null : curr))}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain");
                if (id) handleDropIdea(col.id, id);
              }}
              className={`flex min-h-96 flex-col rounded-xl border p-3.5 transition-colors ${
                dragOverCol === col.id
                  ? "border-sky-500 bg-sky-500/5"
                  : "border-zinc-200 bg-zinc-100/50 dark:border-zinc-800 dark:bg-zinc-900/40"
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">{col.label}</h2>
                  <p className="text-[11px] text-zinc-500">{col.description}</p>
                </div>
                <Badge>{colIdeas.length}</Badge>
              </div>

              <div className="flex-1 space-y-2.5">
                {colIdeas.map((idea) => (
                  <div
                    key={idea.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", idea.id)}
                    className="cursor-grab rounded-xl border border-zinc-200 bg-white p-3.5 shadow-2xs active:cursor-grabbing dark:border-zinc-800 dark:bg-zinc-950"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold leading-snug">{idea.title}</h3>
                      <form action={deleteIdeaAction}>
                        <input type="hidden" name="workspaceId" value={workspaceId} />
                        <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                        <input type="hidden" name="ideaId" value={idea.id} />
                        <button
                          type="submit"
                          className="cursor-pointer text-zinc-400 hover:text-red-500"
                          title="Delete idea"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </div>

                    {idea.notes ? (
                      <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-xs text-zinc-600 dark:text-zinc-400">
                        {idea.notes}
                      </p>
                    ) : null}

                    {idea.tags.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {idea.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <div className="mt-3 flex items-center justify-end border-t border-zinc-100 pt-2.5 dark:border-zinc-900">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setRepurposeChannels(channels.map((c) => c.id));
                          setRepurposingIdea(idea);
                        }}
                      >
                        <Sparkles className="h-3 w-3 text-sky-500" />
                        Repurpose Post
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Repurpose to Multi-Channel Drafts Modal */}
      {repurposingIdea ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle className="text-base">Repurpose Idea into Channel Drafts</CardTitle>
              <p className="text-xs text-zinc-500">
                Auto-trims and formats &ldquo;{repurposingIdea.title}&rdquo; using each selected channel&apos;s character &amp; hashtag limits.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                {channels.map((ch) => {
                  const cap = PLATFORM_CAPABILITIES[ch.platform];
                  const checked = repurposeChannels.includes(ch.id);
                  return (
                    <label
                      key={ch.id}
                      className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-800"
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setRepurposeChannels((prev) =>
                              prev.includes(ch.id)
                                ? prev.filter((id) => id !== ch.id)
                                : [...prev, ch.id]
                            )
                          }
                        />
                        {ch.displayName}
                      </span>
                      <span className="text-zinc-400">max {cap.maxChars.toLocaleString()}c</span>
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRepurposingIdea(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={repurposeChannels.length === 0}
                  onClick={() => launchRepurposedComposer(repurposingIdea)}
                >
                  Open in Composer
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
