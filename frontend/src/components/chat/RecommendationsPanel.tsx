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
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">Next best prompts</h2>
          </div>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Grounded follow-ups adapt to the learner’s reading signals.
          </p>
        </div>
        <button
          type="button"
          disabled={!conversationId || loading || messages.length === 0 || actionsDisabled}
          onClick={() => void generate()}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? <LoaderCircle size={14} className="animate-spin" /> : <Lightbulb size={14} />}
          Generate
        </button>
      </div>
      {error && <p className="mt-3 text-xs text-rose-600">{error}</p>}
      <div className="mt-4 space-y-3">
        {visibleItems.map((item) => (
          <article
            key={item.id}
            className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
          >
            <p className="text-sm font-medium leading-5 text-slate-800">
              {item.suggested_prompt}
            </p>
            <p className="mt-2 text-[11px] leading-4 text-slate-500">
              <span className="font-semibold text-slate-600">Why this:</span> {item.gap_reason}
            </p>
            <button
              type="button"
              disabled={item.is_adopted || loading || actionsDisabled}
              onClick={() => void adopt(item)}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 disabled:cursor-default disabled:text-emerald-700"
            >
              {item.is_adopted ? "Added to dialogue" : "Ask this next"}
              <ArrowUpRight size={13} />
            </button>
          </article>
        ))}
        {conversationId && visibleItems.length === 0 && !error && (
          <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center">
            <p className="text-xs text-slate-500">No prompts generated for this dialogue yet.</p>
          </div>
        )}
        {!conversationId && (
          <p className="rounded-xl bg-slate-50 px-4 py-5 text-center text-xs text-slate-400">
            Start a dialogue to get targeted study prompts.
          </p>
        )}
      </div>
    </section>
  );
}
