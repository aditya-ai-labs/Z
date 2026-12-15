"use client";

import { Activity, Clock3, MousePointerClick, ScrollText } from "lucide-react";
import type {
  ConversationEngagement,
  ConversationMessage,
  TelemetrySummary,
} from "@/lib/api";
import type { ReadingMetrics } from "@/components/chat/ReadingResponse";
import { DialogueGraph } from "@/components/observability/DialogueGraph";

interface AnalyticsPanelProps {
  conversationId: string | null;
  messages: ConversationMessage[];
  summary: TelemetrySummary | null;
  liveMetrics: Record<string, ReadingMetrics>;
  selectedMessageId: string | null;
  onSelectMessage: (messageId: string) => void;
}

function percentage(value: number | null | undefined): string {
  return value == null ? "—" : `${Math.round(value)}%`;
}

function duration(milliseconds: number | null | undefined): string {
  if (milliseconds == null) return "—";
  const seconds = Math.round(milliseconds / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function branchDepth(messages: ConversationMessage[], messageId: string): number {
  const byId = new Map(messages.map((message) => [message.id, message]));
  const visited = new Set<string>();
  let depth = 0;
  let current = byId.get(messageId);
  while (current?.parent_id && byId.has(current.parent_id) && !visited.has(current.id)) {
    visited.add(current.id);
    depth += 1;
    current = byId.get(current.parent_id);
  }
  return depth;
}

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Activity;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between text-slate-400">
        <span className="text-[11px] font-semibold uppercase tracking-wider">{label}</span>
        <Icon size={16} />
      </div>
      <p className="text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
    </div>
  );
}

export function AnalyticsPanel({
  conversationId,
  messages,
  summary,
  liveMetrics,
  selectedMessageId,
  onSelectMessage,
}: AnalyticsPanelProps) {
  const conversationMetrics = summary?.conversations.find(
    (item) => item.conversation_id === conversationId,
  );
  const selectedMessage = messages.find((item) => item.id === selectedMessageId);
  const selectedLive = selectedMessageId ? liveMetrics[selectedMessageId] : undefined;
  const displayedMetrics: ConversationEngagement | ReadingMetrics | null =
    selectedLive ?? conversationMetrics ?? null;

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Messages read"
          value={String(summary?.total_messages_read ?? 0)}
          icon={Activity}
        />
        <StatCard
          label="Avg. scroll"
          value={percentage(summary?.average_scroll_depth_pct)}
          icon={ScrollText}
        />
        <StatCard
          label="Reading time"
          value={duration(summary?.total_dwell_time_ms)}
          icon={Clock3}
        />
        <StatCard
          label="Follow-up rate"
          value={percentage((summary?.followup_click_rate ?? 0) * 100)}
          icon={MousePointerClick}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(250px,0.8fr)]">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Dialogue graph</h2>
              <p className="mt-1 text-xs text-slate-500">
                Select a node to inspect its branch depth and reading engagement.
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {messages.length} nodes
            </span>
          </div>
          <DialogueGraph
            messages={messages}
            selectedMessageId={selectedMessageId}
            onSelect={onSelectMessage}
          />
        </div>

        <aside className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
            Selected message
          </p>
          {selectedMessage ? (
            <>
              <div className="mt-3 flex items-center justify-between">
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold capitalize text-blue-700">
                  {selectedMessage.role}
                </span>
                <span className="text-xs text-slate-400">
                  depth {branchDepth(messages, selectedMessage.id)}
                </span>
              </div>
              <p className="mt-4 line-clamp-5 text-sm leading-6 text-slate-600">
                {selectedMessage.content}
              </p>
              <div className="mt-5 border-t border-slate-100 pt-4">
                <p className="mb-3 text-xs font-semibold text-slate-700">
                  {selectedLive ? "This message · live" : "Conversation engagement"}
                </p>
                <dl className="space-y-2.5 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Scroll depth</dt>
                    <dd className="font-semibold text-slate-800">
                      {percentage(
                        displayedMetrics && "scroll_depth_pct" in displayedMetrics
                          ? displayedMetrics.scroll_depth_pct
                          : null,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Dwell time</dt>
                    <dd className="font-semibold text-slate-800">
                      {duration(
                        displayedMetrics && "dwell_time_ms" in displayedMetrics
                          ? displayedMetrics.dwell_time_ms
                          : null,
                      )}
                    </dd>
                  </div>
                  {!selectedLive && (
                    <p className="pt-1 text-[11px] leading-5 text-slate-400">
                      Historical metrics are available at conversation level from the API.
                    </p>
                  )}
                </dl>
              </div>
            </>
          ) : (
            <p className="mt-4 text-sm leading-6 text-slate-500">
              Select a message in the graph to view its engagement.
            </p>
          )}
        </aside>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Conversation breakdown</h2>
        <div className="mt-3 divide-y divide-slate-100">
          {(summary?.conversations ?? []).map((item) => (
            <div
              key={item.conversation_id}
              className="grid grid-cols-2 gap-3 py-3 text-xs sm:grid-cols-4"
            >
              <span className="truncate font-medium text-slate-600">
                {item.conversation_id === conversationId ? "Current chat" : item.conversation_id.slice(0, 8)}
              </span>
              <span className="text-slate-500">{item.total_messages_read} messages read</span>
              <span className="text-slate-500">
                {percentage(item.average_scroll_depth_pct)} avg. scroll
              </span>
              <span className="text-slate-500">
                {duration(item.total_dwell_time_ms)} · {percentage(item.followup_click_rate * 100)} clicks
              </span>
            </div>
          ))}
          {!summary?.conversations.length && (
            <p className="py-4 text-xs text-slate-400">No recorded reading events yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
