"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CornerUpRight, Eye, FileText, Globe2, Sparkles } from "lucide-react";
import type {
  Citation,
  ConversationMessage,
  FeedbackSentiment,
} from "@/lib/api";
import { getTelemetryBatcher } from "@/lib/telemetryBatcher";

export interface ReadingMetrics {
  scroll_depth_pct: number;
  dwell_time_ms: number;
}

interface ReadingResponseProps {
  message: ConversationMessage;
  selected: boolean;
  followupClicked: boolean;
  onSelect: (messageId: string) => void;
  onBranch: (messageId: string) => void;
  onFollowupClick: (messageId: string) => void;
  onMetrics: (messageId: string, metrics: ReadingMetrics) => void;
  onAllowSmartSearch: (originalQuery: string) => void;
  onFeedback: (messageId: string, sentiment: FeedbackSentiment) => Promise<void>;
}

function CitationBadges({ citations }: { citations: Citation[] }) {
  if (citations.length === 0) return null;
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {citations.map((citation, index) => (
        <span
          key={
            citation.chunk_id ??
            citation.message_id ??
            `${citation.title}-${index}`
          }
          title={
            citation.source_type === "past_chat"
              ? `Past conversation: ${citation.title}`
              : citation.chunk_index === undefined
                ? citation.title
                : `${citation.title} · chunk ${citation.chunk_index + 1}`
          }
          className="inline-flex items-center gap-1.5 rounded-full border border-[#6366F1]/25 bg-[#222338] px-2.5 py-1 text-[11px] font-medium text-[#C4B5FD]"
        >
          {citation.source_type === "web" ? <Globe2 size={12} /> : <FileText size={12} />}
          {citation.source_type === "past_chat" ? citation.title : `Source ${index + 1}`}
        </span>
      ))}
    </div>
  );
}

export function ReadingResponse({
  message,
  selected,
  followupClicked,
  onSelect,
  onBranch,
  onFollowupClick,
  onMetrics,
  onAllowSmartSearch,
  onFeedback,
}: ReadingResponseProps) {
  const blockRef = useRef<HTMLElement>(null);
  const maxProgressRef = useRef(0);
  const totalDwellRef = useRef(0);
  const sessionStartedAtRef = useRef<number | null>(null);
  const followupReportedRef = useRef(false);
  const [progress, setProgress] = useState(0);
  const [savingFeedback, setSavingFeedback] = useState(false);

  const reportProgress = useCallback(() => {
    const element = blockRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const visibleBottom = Math.min(window.innerHeight, rect.bottom);
    const nextProgress =
      rect.height > 0
        ? Math.min(100, Math.max(0, ((visibleBottom - rect.top) / rect.height) * 100))
        : 0;
    maxProgressRef.current = Math.max(maxProgressRef.current, nextProgress);
    const activeDwell = sessionStartedAtRef.current
      ? Date.now() - sessionStartedAtRef.current
      : 0;
    const dwellTime = totalDwellRef.current + activeDwell;
    setProgress(Math.round(maxProgressRef.current));
    onMetrics(message.id, {
      scroll_depth_pct: Math.round(maxProgressRef.current),
      dwell_time_ms: dwellTime,
    });
  }, [message.id, onMetrics]);

  const finishReadingSession = useCallback(() => {
    const startedAt = sessionStartedAtRef.current;
    if (startedAt === null) return;
    const elapsed = Date.now() - startedAt;
    totalDwellRef.current += elapsed;
    sessionStartedAtRef.current = null;
    if (elapsed < 250 && maxProgressRef.current < 1) return;

    getTelemetryBatcher().record({
      message_id: message.id,
      scroll_depth_pct: Math.round(maxProgressRef.current),
      dwell_time_ms: totalDwellRef.current,
      followup_clicked: followupClicked,
    });
    onMetrics(message.id, {
      scroll_depth_pct: Math.round(maxProgressRef.current),
      dwell_time_ms: totalDwellRef.current,
    });
  }, [followupClicked, message.id, onMetrics]);

  useEffect(() => {
    const element = blockRef.current;
    if (!element) return;
    let intervalId: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.2) {
          if (sessionStartedAtRef.current === null) {
            sessionStartedAtRef.current = Date.now();
            reportProgress();
          }
          if (intervalId === undefined) {
            intervalId = window.setInterval(reportProgress, 500);
          }
        } else if (sessionStartedAtRef.current !== null) {
          if (intervalId !== undefined) window.clearInterval(intervalId);
          intervalId = undefined;
          reportProgress();
          finishReadingSession();
        }
      },
      { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] },
    );
    observer.observe(element);
    const finishOnHide = () => {
      if (document.visibilityState === "hidden") {
        finishReadingSession();
        void getTelemetryBatcher().flush(true);
      }
    };
    const finishOnPageHide = () => {
      finishReadingSession();
      void getTelemetryBatcher().flush(true);
    };
    document.addEventListener("visibilitychange", finishOnHide);
    window.addEventListener("pagehide", finishOnPageHide);

    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", finishOnHide);
      window.removeEventListener("pagehide", finishOnPageHide);
      if (intervalId !== undefined) window.clearInterval(intervalId);
      reportProgress();
      finishReadingSession();
    };
  }, [finishReadingSession, reportProgress]);

  useEffect(() => {
    if (!followupClicked || followupReportedRef.current) return;
    followupReportedRef.current = true;
    getTelemetryBatcher().record({
      message_id: message.id,
      scroll_depth_pct: Math.round(maxProgressRef.current),
      dwell_time_ms: totalDwellRef.current,
      followup_clicked: true,
    });
  }, [followupClicked, message.id]);

  const handleBranch = () => {
    onFollowupClick(message.id);
    onBranch(message.id);
  };

  return (
    <article
      ref={blockRef}
      onClick={() => onSelect(message.id)}
      className={`group rounded-2xl border bg-[#161618] p-5 text-[#F4F4F5] transition ${
        selected
          ? "border-[#6366F1]/60 shadow-[0_8px_28px_rgba(99,102,241,0.12)]"
          : "border-[#27272A] hover:border-[#3F3F46]"
      }`}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-[#222338] text-[#A5A8FF]">
            <Eye size={14} />
          </span>
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#9CA3AF]">
            Z Tutor
          </span>
          <span className="text-xs text-[#9CA3AF]">{progress}% read</span>
        </div>
        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-[#27272A]">
          <span
            className="block h-full rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] transition-[width]"
            style={{ width: `${progress}%` }}
          />
        </span>
      </div>
      <div className="prose prose-invert max-w-none text-[14px] leading-7 prose-headings:font-semibold prose-a:text-[#A5A8FF] prose-pre:overflow-x-auto prose-pre:rounded-xl prose-pre:bg-[#0E0E10] prose-pre:text-[#F4F4F5] prose-code:rounded prose-code:bg-[#27272A] prose-code:px-1 prose-code:py-0.5 prose-code:text-[#E4E4E7] prose-code:before:content-none prose-code:after:content-none">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
      </div>
      <CitationBadges citations={message.citations} />
      {message.sources_used.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {message.sources_used.map((source) => (
            <span
              key={source}
              className="rounded-full border border-[#2C2C34] bg-[#1C1C21] px-2.5 py-1 text-[10px] font-medium capitalize text-[#9CA3AF]"
            >
              {source.replaceAll("_", " ")}
            </span>
          ))}
        </div>
      )}
      {message.source_urls.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {message.source_urls.map((source) => (
            <a
              key={source.url}
              href={source.url}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="inline-flex max-w-full items-center gap-1.5 truncate text-[11px] text-[#A5A8FF] hover:text-[#C4B5FD]"
            >
              <Globe2 size={12} className="shrink-0" />
              <span className="truncate">{source.title}</span>
            </a>
          ))}
        </div>
      )}
      {message.needs_fallback_permission && message.original_query && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onAllowSmartSearch(message.original_query!);
          }}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[#6366F1]/35 bg-[#222338] px-3.5 py-2.5 text-xs font-semibold text-[#C4B5FD] transition hover:border-[#8B5CF6]/60 hover:bg-[#292945]"
        >
          <Sparkles size={14} />
          <Globe2 size={14} />
          Allow Z to search everywhere
        </button>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#27272A] pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ["sad", "😞", "Needs work / Confusing"],
            ["neutral", "😐", "Okay / Neutral"],
            ["happy", "😊", "Helpful / Great"],
          ] as const).map(([sentiment, emoji, label]) => (
            <button
              key={sentiment}
              type="button"
              disabled={savingFeedback}
              aria-label={label}
              aria-pressed={message.feedback_sentiment === sentiment}
              title={label}
              onClick={(event) => {
                event.stopPropagation();
                setSavingFeedback(true);
                void onFeedback(message.id, sentiment).finally(() =>
                  setSavingFeedback(false),
                );
              }}
              className={`grid size-8 place-items-center rounded-lg border text-base transition disabled:opacity-50 ${
                message.feedback_sentiment === sentiment
                  ? "border-[#6366F1]/60 bg-[#222338] shadow-[0_0_12px_rgba(99,102,241,0.16)]"
                  : "border-transparent bg-transparent hover:border-[#2C2C34] hover:bg-[#1C1C21]"
              }`}
            >
              {emoji}
            </button>
          ))}
          {message.feedback_sentiment && (
            <span className="ml-1 text-[10px] text-[#9CA3AF]" role="status">
              {message.feedback_sentiment === "sad"
                ? "Thanks — Z will adapt"
                : message.feedback_sentiment === "neutral"
                  ? "Got it"
                  : "Glad it helped!"}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            handleBranch();
          }}
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[#9CA3AF] transition hover:bg-[#23232A] hover:text-[#A5A8FF]"
        >
          <CornerUpRight size={14} />
          Branch from here
        </button>
      </div>
    </article>
  );
}
