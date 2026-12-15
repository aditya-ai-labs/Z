"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CornerUpRight, Eye, FileText } from "lucide-react";
import type { Citation, ConversationMessage } from "@/lib/api";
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
}

function CitationBadges({ citations }: { citations: Citation[] }) {
  if (citations.length === 0) return null;
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {citations.map((citation, index) => (
        <span
          key={citation.chunk_id}
          title={`${citation.title} · chunk ${citation.chunk_index + 1}`}
          className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700"
        >
          <FileText size={12} />
          Source {index + 1}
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
}: ReadingResponseProps) {
  const blockRef = useRef<HTMLElement>(null);
  const maxProgressRef = useRef(0);
  const totalDwellRef = useRef(0);
  const sessionStartedAtRef = useRef<number | null>(null);
  const followupReportedRef = useRef(false);
  const [progress, setProgress] = useState(0);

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
      className={`group rounded-2xl border bg-white p-5 transition ${
        selected
          ? "border-blue-300 shadow-[0_8px_28px_rgba(27,79,216,0.09)]"
          : "border-slate-200 shadow-[0_3px_14px_rgba(15,23,42,0.035)] hover:border-slate-300"
      }`}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-blue-50 text-blue-700">
            <Eye size={14} />
          </span>
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
            Z Tutor
          </span>
          <span className="text-xs text-slate-400">{progress}% read</span>
        </div>
        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
          <span
            className="block h-full rounded-full bg-blue-600 transition-[width]"
            style={{ width: `${progress}%` }}
          />
        </span>
      </div>
      <div className="prose prose-slate max-w-none text-[14px] leading-7 prose-headings:font-semibold prose-a:text-blue-700 prose-pre:overflow-x-auto prose-pre:rounded-xl prose-pre:bg-slate-950 prose-pre:text-slate-100 prose-code:rounded prose-code:bg-slate-100 prose-code:px-1 prose-code:py-0.5 prose-code:text-slate-800 prose-code:before:content-none prose-code:after:content-none">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
      </div>
      <CitationBadges citations={message.citations} />
      <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            handleBranch();
          }}
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-500 transition hover:bg-blue-50 hover:text-blue-700"
        >
          <CornerUpRight size={14} />
          Branch from here
        </button>
      </div>
    </article>
  );
}
