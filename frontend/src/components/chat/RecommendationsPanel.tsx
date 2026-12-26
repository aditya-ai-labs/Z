"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Lightbulb, LoaderCircle, Sparkles } from "lucide-react";
import { api, type AdaptiveRecommendation, type ConversationMessage } from "@/lib/api";

interface RecommendationsPanelProps {
  conversationId: string | null;
  messages: ConversationMessage[];
  actionsDisabled?: boolean;
  onAdoptPrompt: (prompt: string, sourceMessageId: string) => void;
  onFollowupClick: (messageId: string) => void;
}

export function RecommendationsPanel({
  conversationId,
  messages,
  actionsDisabled = false,
  onAdoptPrompt,
  onFollowupClick,
}: RecommendationsPanelProps) {
  const [items, setItems] = useState<AdaptiveRecommendation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messageIds = useMemo(() => new Set(messages.map((message) => message.id)), [messages]);

  useEffect(() => {
    let active = true;
    if (!conversationId) return;
    api.recommendations
      .list()
      .then((recommendations) => {
        if (active) setItems(recommendations);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load recommendations.");
      });
    return () => {
      active = false;
    };
  }, [conversationId]);

  const visibleItems = useMemo(
    () => items.filter((item) => messageIds.has(item.source_message_id)),
    [items, messageIds],
  );

  const generate = async () => {
    if (!conversationId) return;
    setLoading(true);
    setError(null);
    try {
      const created = await api.recommendations.generate(conversationId, true);
      setItems((current) => [...created, ...current]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate study prompts.");
    } finally {
      setLoading(false);
    }
  };

  const adopt = async (item: AdaptiveRecommendation) => {
    setLoading(true);
    setError(null);
    try {
      const updated = await api.recommendations.adopt(item.id);
      setItems((current) => current.map((entry) => (entry.id === item.id ? updated : entry)));
      onFollowupClick(item.source_message_id);
      onAdoptPrompt(item.suggested_prompt, item.source_message_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not adopt this prompt.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[#27272A] bg-[#161618] p-5 text-[#F4F4F5]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-[#A5A8FF]" />
            <h2 className="text-sm font-semibold text-[#F4F4F5]">Next best prompts</h2>
          </div>
          <p className="mt-1 text-xs leading-5 text-[#9CA3AF]">
            Grounded follow-ups adapt to the learner’s reading signals.
          </p>
        </div>
        <button
          type="button"
          disabled={!conversationId || loading || messages.length === 0 || actionsDisabled}
          onClick={() => void generate()}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? <LoaderCircle size={14} className="animate-spin" /> : <Lightbulb size={14} />}
          Generate
        </button>
      </div>
      {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
      <div className="mt-4 space-y-3">
        {visibleItems.map((item) => (
          <article
            key={item.id}
            className="rounded-xl border border-[#27272A] bg-[#1C1C21] p-3.5"
          >
            <p className="text-sm font-medium leading-5 text-[#F4F4F5]">
              {item.suggested_prompt}
            </p>
            <p className="mt-2 text-[11px] leading-4 text-[#9CA3AF]">
              <span className="font-semibold text-[#D4D4D8]">Why this:</span> {item.gap_reason}
            </p>
            <button
              type="button"
              disabled={item.is_adopted || loading || actionsDisabled}
              onClick={() => void adopt(item)}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#A5A8FF] hover:text-[#C4B5FD] disabled:cursor-default disabled:text-emerald-400"
            >
              {item.is_adopted ? "Added to dialogue" : "Ask this next"}
              <ArrowUpRight size={13} />
            </button>
          </article>
        ))}
        {conversationId && visibleItems.length === 0 && !error && (
          <div className="rounded-xl border border-dashed border-[#2C2C34] px-4 py-6 text-center">
            <p className="text-xs text-[#9CA3AF]">No prompts generated for this dialogue yet.</p>
          </div>
        )}
        {!conversationId && (
          <p className="rounded-xl bg-[#1C1C21] px-4 py-5 text-center text-xs text-[#9CA3AF]">
            Start a dialogue to get targeted study prompts.
          </p>
        )}
      </div>
    </section>
  );
}
