"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  HelpCircle,
  MessageSquare,
  Send,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import {
  createSavedReplyAction,
  sendInboxReplyAction,
  updateInboxThreadMetaAction,
} from "@/server/actions/inbox";
import type {
  InboxThreadDTO,
  SavedReplyDTO,
  TeamAssigneeDTO,
} from "@/server/core/inbox-insights-queries";

type FilterTab = "all" | "open" | "questions" | "negative" | "mine" | "done";

export function UnifiedInbox({
  workspaceId,
  workspaceSlug,
  currentUserId,
  canReply,
  initialThreads,
  savedReplies,
  assignees,
}: {
  workspaceId: string;
  workspaceSlug: string;
  currentUserId: string;
  canReply: boolean;
  initialThreads: InboxThreadDTO[];
  savedReplies: SavedReplyDTO[];
  assignees: TeamAssigneeDTO[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [threads, setThreads] = useState<InboxThreadDTO[]>(initialThreads);
  const [filter, setFilter] = useState<FilterTab>("all");
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(
    initialThreads[0]?.threadId ?? null
  );
  const [replyText, setReplyText] = useState("");
  const [showNewSavedReply, setShowNewSavedReply] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const filteredThreads = threads.filter((t) => {
    if (filter === "open") return t.status === "open";
    if (filter === "questions") return t.sentiment === "question" && t.status !== "done";
    if (filter === "negative") return t.sentiment === "negative" && t.status !== "done";
    if (filter === "mine") return t.assigneeId === currentUserId && t.status !== "done";
    if (filter === "done") return t.status === "done";
    return true;
  });

  const activeThread =
    filteredThreads.find((t) => t.threadId === selectedThreadId) ?? filteredThreads[0] ?? null;

  function handleSendReply() {
    if (!activeThread || !replyText.trim()) return;
    setBannerMsg(null);
    const bodyToSend = replyText.trim();

    startTransition(async () => {
      const res = await sendInboxReplyAction({
        workspaceId,
        workspaceSlug,
        rootItemId: activeThread.rootItemId,
        replyText: bodyToSend,
      });

      if (!res.ok) {
        setBannerMsg(res.error ?? "Failed to send reply");
        return;
      }

      // Optimistically append creator reply bubble
      setThreads((prev) =>
        prev.map((t) =>
          t.threadId === activeThread.threadId
            ? {
                ...t,
                status: "replied",
                messages: [
                  ...t.messages,
                  {
                    id: `local_${Date.now()}`,
                    authorName: "You",
                    authorHandle: null,
                    isFromCreator: true,
                    body: bodyToSend,
                    createdAtIso: new Date().toISOString(),
                  },
                ],
              }
            : t
        )
      );
      setReplyText("");
      if (!res.demoMode) {
        router.refresh();
      }
    });
  }

  function handleStatusToggle(thread: InboxThreadDTO) {
    const nextStatus = thread.status === "done" ? "open" : "done";
    setThreads((prev) =>
      prev.map((t) =>
        t.threadId === thread.threadId ? { ...t, status: nextStatus } : t
      )
    );
    startTransition(async () => {
      await updateInboxThreadMetaAction({
        workspaceId,
        workspaceSlug,
        rootItemId: thread.rootItemId,
        status: nextStatus,
      });
      router.refresh();
    });
  }

  function handleAssigneeChange(thread: InboxThreadDTO, nextUserId: string) {
    const resolvedId = nextUserId || null;
    const foundName = assignees.find((a) => a.userId === resolvedId)?.name ?? null;
    setThreads((prev) =>
      prev.map((t) =>
        t.threadId === thread.threadId
          ? { ...t, assigneeId: resolvedId, assigneeName: foundName }
          : t
      )
    );
    startTransition(async () => {
      await updateInboxThreadMetaAction({
        workspaceId,
        workspaceSlug,
        rootItemId: thread.rootItemId,
        assigneeId: resolvedId,
      });
      router.refresh();
    });
  }

  const filterItems: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: "all", label: "All Conversations", count: threads.length },
    { id: "open", label: "Needs Reply", count: threads.filter((t) => t.status === "open").length },
    {
      id: "questions",
      label: "Questions (?)",
      count: threads.filter((t) => t.sentiment === "question" && t.status !== "done").length,
    },
    {
      id: "negative",
      label: "Priority / Negative",
      count: threads.filter((t) => t.sentiment === "negative" && t.status !== "done").length,
    },
    {
      id: "mine",
      label: "Assigned to Me",
      count: threads.filter((t) => t.assigneeId === currentUserId && t.status !== "done").length,
    },
    { id: "done", label: "Resolved", count: threads.filter((t) => t.status === "done").length },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Unified Community Inbox</h1>
        <p className="text-sm text-zinc-500">
          Real-time Meta comment webhooks + smart adaptive polling across Threads, LinkedIn, and YouTube Shorts.
        </p>
      </div>

      {bannerMsg ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {bannerMsg}
        </div>
      ) : null}

      {/* 3-Pane Responsive Layout */}
      <Card className="grid min-h-[600px] overflow-hidden md:grid-cols-12">
        {/* Pane 1: Filters & Saved Replies */}
        <div className="space-y-5 border-b border-zinc-200 bg-zinc-50/70 p-3.5 md:col-span-3 md:border-r md:border-b-0 dark:border-zinc-800 dark:bg-zinc-900/40">
          <div className="space-y-1">
            <div className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
              Views
            </div>
            {filterItems.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  filter === f.id
                    ? "bg-sky-500/10 text-sky-700 dark:text-sky-300"
                    : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                }`}
              >
                <span>{f.label}</span>
                <span className="rounded-full bg-zinc-200/70 px-1.5 py-0.5 text-[10px] dark:bg-zinc-800">
                  {f.count}
                </span>
              </button>
            ))}
          </div>

          <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                Saved Replies ({savedReplies.length})
              </span>
              {canReply ? (
                <button
                  type="button"
                  onClick={() => setShowNewSavedReply((prev) => !prev)}
                  className="cursor-pointer text-xs text-sky-600 hover:underline dark:text-sky-400"
                >
                  + New
                </button>
              ) : null}
            </div>

            {showNewSavedReply ? (
              <form
                action={async (fd) => {
                  await createSavedReplyAction(fd);
                  setShowNewSavedReply(false);
                }}
                className="space-y-2 rounded-lg border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <input type="hidden" name="workspaceId" value={workspaceId} />
                <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                <Input
                  name="title"
                  placeholder="Shortcut title"
                  className="h-7 text-xs"
                  required
                />
                <textarea
                  name="body"
                  rows={2}
                  placeholder="Reply template text..."
                  required
                  className="w-full rounded-md border border-zinc-200 p-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                />
                <Button type="submit" variant="primary" size="sm" className="w-full">
                  <BookmarkPlus className="h-3 w-3" />
                  Save Template
                </Button>
              </form>
            ) : null}
          </div>
        </div>

        {/* Pane 2: Conversation List */}
        <div className="divide-y divide-zinc-100 overflow-y-auto border-b border-zinc-200 md:col-span-4 md:border-r md:border-b-0 dark:divide-zinc-800/70 dark:border-zinc-800">
          {filteredThreads.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-xs text-zinc-500">
              <MessageSquare className="h-6 w-6 text-zinc-400" />
              <span>No conversations match this filter.</span>
            </div>
          ) : (
            filteredThreads.map((t) => {
              const cap = PLATFORM_CAPABILITIES[t.platform];
              const lastMsg = t.messages[t.messages.length - 1];
              const isSelected = activeThread?.threadId === t.threadId;

              return (
                <button
                  key={t.threadId}
                  type="button"
                  onClick={() => setSelectedThreadId(t.threadId)}
                  className={`flex w-full cursor-pointer flex-col gap-1.5 p-3.5 text-left transition-colors ${
                    isSelected
                      ? "bg-sky-500/5"
                      : "hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">
                      {t.messages[0]?.authorName}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${cap.badgeClass}`}>
                      {cap.label}
                    </span>
                  </div>

                  <p className="line-clamp-2 text-xs text-zinc-600 dark:text-zinc-400">
                    {lastMsg?.body}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge
                      variant={
                        t.status === "done"
                          ? "success"
                          : t.status === "replied"
                            ? "info"
                            : "warning"
                      }
                      className="text-[10px]"
                    >
                      {t.status}
                    </Badge>
                    {t.sentiment === "question" ? (
                      <Badge variant="info" className="gap-0.5 text-[10px]">
                        <HelpCircle className="h-2.5 w-2.5" /> Question
                      </Badge>
                    ) : null}
                    {t.sentiment === "negative" ? (
                      <Badge variant="danger" className="gap-0.5 text-[10px]">
                        <AlertTriangle className="h-2.5 w-2.5" /> Negative
                      </Badge>
                    ) : null}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Pane 3: Active Thread & Reply Box */}
        <div className="flex flex-col justify-between md:col-span-5">
          {!activeThread ? (
            <div className="flex h-full items-center justify-center p-8 text-xs text-zinc-500">
              Select a conversation to view and reply.
            </div>
          ) : (
            <>
              <div>
                {/* Thread Top Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                  <div>
                    <div className="text-sm font-semibold">{activeThread.channelName}</div>
                    {activeThread.postExcerpt ? (
                      <p className="line-clamp-1 max-w-xs text-[11px] text-zinc-500">
                        On post: &ldquo;{activeThread.postExcerpt}&rdquo;
                      </p>
                    ) : null}
                  </div>

                  {canReply ? (
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center gap-1 text-xs">
                        <User className="h-3.5 w-3.5 text-zinc-400" />
                        <select
                          value={activeThread.assigneeId ?? ""}
                          onChange={(e) =>
                            handleAssigneeChange(activeThread, e.target.value)
                          }
                          className="h-8 rounded-md border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                        >
                          <option value="">Unassigned</option>
                          {assignees.map((a) => (
                            <option key={a.userId} value={a.userId}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleStatusToggle(activeThread)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        {activeThread.status === "done" ? "Reopen" : "Mark Done"}
                      </Button>
                    </div>
                  ) : null}
                </div>

                {/* Messages */}
                <div className="max-h-96 space-y-3 overflow-y-auto p-4">
                  {activeThread.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.isFromCreator ? "items-end" : "items-start"
                      }`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-5 ${
                          msg.isFromCreator
                            ? "bg-sky-600 text-white"
                            : "bg-zinc-100 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                        }`}
                      >
                        <div className="mb-0.5 text-[10px] font-semibold opacity-80">
                          {msg.authorName}{" "}
                          {msg.authorHandle ? `(${msg.authorHandle})` : ""}
                        </div>
                        <p className="whitespace-pre-wrap">{msg.body}</p>
                      </div>
                      <span className="mt-1 px-1 text-[10px] text-zinc-400">
                        {new Date(msg.createdAtIso).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Saved Replies + Reply Composer */}
              {canReply ? (
                <div className="space-y-2 border-t border-zinc-200 bg-zinc-50/50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/30">
                  {savedReplies.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {savedReplies.map((sr) => (
                        <button
                          key={sr.id}
                          type="button"
                          onClick={() =>
                            setReplyText((prev) =>
                              prev ? `${prev} ${sr.body}` : sr.body
                            )
                          }
                          className="cursor-pointer rounded-full border border-zinc-200 bg-white px-2.5 py-0.5 text-[11px] text-zinc-600 hover:border-sky-500 hover:text-sky-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                        >
                          + {sr.title}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex gap-2">
                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={`Reply on ${
                        PLATFORM_CAPABILITIES[activeThread.platform].label
                      }...`}
                      className="flex-1 rounded-xl border border-zinc-200 bg-white p-2.5 text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950"
                    />
                    <Button
                      type="button"
                      variant="primary"
                      disabled={isPending || !replyText.trim()}
                      onClick={handleSendReply}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Reply
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
