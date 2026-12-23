"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2, Clock, MessageSquare, RotateCcw, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PLATFORM_CAPABILITIES } from "@/lib/validation/platforms";
import {
  addPostNoteAction,
  reviewApprovalAction,
} from "@/server/actions/approvals";
import type { ApprovalItemDTO } from "@/server/core/collaborate-queries";

export function ApprovalsQueue({
  workspaceId,
  workspaceSlug,
  canApprove,
  approvals,
}: {
  workspaceId: string;
  workspaceSlug: string;
  canApprove: boolean;
  approvals: ApprovalItemDTO[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [tab, setTab] = useState<"pending" | "history">("pending");
  const [feedbackByApproval, setFeedbackByApproval] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const pendingList = approvals.filter((a) => a.decision === "pending");
  const historyList = approvals.filter((a) => a.decision !== "pending");
  const displayed = tab === "pending" ? pendingList : historyList;

  function submitDecision(approvalId: string, decision: "approved" | "changes_requested") {
    setErrorMsg(null);
    setNoticeMsg(null);
    const note = feedbackByApproval[approvalId] ?? "";

    startTransition(async () => {
      const res = await reviewApprovalAction({
        workspaceId,
        workspaceSlug,
        approvalId,
        decision,
        feedbackNote: note,
      });

      if (!res.ok) {
        setErrorMsg(res.error ?? "Failed to update approval");
        return;
      }

      if (res.demoMode) {
        setNoticeMsg(
          `Preview Mode: Simulated "${decision.replace("_", " ")}" workflow! Connect Supabase in .env.local to persist.`
        );
        return;
      }

      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Approvals & Team Review</h1>
          <p className="text-sm text-zinc-500">
            Review contributor drafts, discuss in internal post notes, and approve to auto-schedule.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-zinc-200 p-0.5 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setTab("pending")}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === "pending"
                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
            }`}
          >
            Waiting Review ({pendingList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === "history"
                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
            }`}
          >
            History ({historyList.length})
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      ) : null}

      {noticeMsg ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {noticeMsg}
        </div>
      ) : null}

      {displayed.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {tab === "pending" ? "All caught up!" : "No past reviews yet"}
            </CardTitle>
            <CardDescription>
              {tab === "pending"
                ? "No posts are waiting for approval right now."
                : "Approved and revision-requested posts will appear here."}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-4">
          {displayed.map((item) => (
            <Card key={item.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      Submitted by {item.requesterName}
                    </CardTitle>
                    <CardDescription>
                      {item.requesterEmail} ·{" "}
                      {new Date(item.createdAtIso).toLocaleString()}
                      {item.requestedScheduleAtIso
                        ? ` · Target time: ${new Date(item.requestedScheduleAtIso).toLocaleString()}`
                        : item.requestedIsQueuedSlot
                          ? " · Auto-assign next queue slot on approval"
                          : ""}
                    </CardDescription>
                  </div>

                  <Badge
                    variant={
                      item.decision === "approved"
                        ? "success"
                        : item.decision === "changes_requested"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {item.decision.replace("_", " ")}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Per-Channel Draft Variants */}
                <div className="grid gap-3 md:grid-cols-2">
                  {item.variants.map((v) => {
                    const cap = PLATFORM_CAPABILITIES[v.platform];
                    return (
                      <div
                        key={v.id}
                        className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/50"
                      >
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="font-semibold">{v.channelName}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] ${cap.badgeClass}`}>
                            {cap.label}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
                          {v.body}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Internal Team Notes & Activity Log */}
                <div className="grid gap-4 border-t border-zinc-100 pt-3 md:grid-cols-2 dark:border-zinc-800">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
                      <MessageSquare className="h-3.5 w-3.5" />
                      Team Notes ({item.notes.length})
                    </div>
                    {item.notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg bg-zinc-100/80 px-2.5 py-1.5 text-xs dark:bg-zinc-900"
                      >
                        <strong>{n.authorName}:</strong> {n.body}
                      </div>
                    ))}
                    <form action={addPostNoteAction} className="flex gap-1.5">
                      <input type="hidden" name="workspaceId" value={workspaceId} />
                      <input type="hidden" name="workspaceSlug" value={workspaceSlug} />
                      <input type="hidden" name="postId" value={item.postId} />
                      <Input
                        name="body"
                        placeholder="Add an internal team note..."
                        className="h-8 text-xs"
                        required
                      />
                      <Button type="submit" variant="outline" size="sm">
                        <Send className="h-3 w-3" />
                      </Button>
                    </form>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
                      <Clock className="h-3.5 w-3.5" />
                      Activity Audit Log
                    </div>
                    {item.activities.map((act) => (
                      <div
                        key={act.id}
                        className="flex items-center justify-between text-[11px] text-zinc-500"
                      >
                        <span className="capitalize">{act.action.replace(/_/g, " ")}</span>
                        <span>{new Date(act.createdAtIso).toLocaleTimeString()}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Reviewer Decision Controls */}
                {item.decision === "pending" && canApprove ? (
                  <div className="space-y-2.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                    <Input
                      value={feedbackByApproval[item.id] ?? ""}
                      onChange={(e) =>
                        setFeedbackByApproval((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      placeholder="Optional approval note, or required feedback when requesting changes..."
                      className="text-xs"
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isPending}
                        onClick={() => submitDecision(item.id, "changes_requested")}
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-red-500" />
                        Request Changes
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={isPending}
                        onClick={() => submitDecision(item.id, "approved")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve &amp; Auto-Schedule
                      </Button>
                    </div>
                  </div>
                ) : item.feedbackNote ? (
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                    <strong>Reviewer Note:</strong> {item.feedbackNote}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
