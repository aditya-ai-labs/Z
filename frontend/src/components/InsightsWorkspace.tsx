"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Flame,
  GraduationCap,
  MessageSquare,
  Mic,
  RefreshCw,
  Target,
} from "lucide-react";
import { api, type Insights } from "@/lib/api";

function formatActivityDate(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "Recently";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

function modeLabel(mode: string): string {
  if (mode === "mock_interview") return "Mock interview";
  if (mode === "exam_prep") return "Exam prep";
  return "AI Tutor";
}

const MODE_ROWS = [
  { mode: "ai_tutor", label: "AI Tutor", color: "from-[#6366F1] to-[#8B5CF6]" },
  { mode: "mock_interview", label: "Mock Interview", color: "from-[#8B5CF6] to-[#A855F7]" },
  { mode: "exam_prep", label: "Exam Prep", color: "from-[#A855F7] to-[#C084FC]" },
] as const;

export function InsightsWorkspace() {
  const [insights, setInsights] = useState<Insights | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    try {
      const result = await api.insights.get();
      setInsights(result);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load your insights.");
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshInsights = () => {
    setLoading(true);
    void loadInsights();
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void loadInsights(), 0);
    return () => window.clearTimeout(timer);
  }, [loadInsights]);

  if (loading && !insights) {
    return (
      <div className="space-y-6" aria-label="Loading insights">
        <div className="h-20 max-w-sm animate-pulse rounded-xl bg-[#1C1C21]" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div
              key={item}
              className="h-32 animate-pulse rounded-2xl border border-[#27272A] bg-[#1C1C21]"
            />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-2xl bg-[#1C1C21]" />
          <div className="h-64 animate-pulse rounded-2xl bg-[#1C1C21]" />
        </div>
      </div>
    );
  }

  if (error && !insights) {
    return (
      <div className="rounded-2xl border border-red-400/20 bg-[#1C1C21] p-6">
        <p role="alert" className="text-sm text-red-300">{error}</p>
        <button
          type="button"
          onClick={refreshInsights}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#23232A] px-3 py-2 text-xs font-semibold text-[#F4F4F5] hover:bg-[#2B2B33]"
        >
          <RefreshCw size={14} />
          Try again
        </button>
      </div>
    );
  }

  if (!insights) return null;
  const maximumModeCount = Math.max(
    1,
    ...Object.values(insights.activity_by_mode),
  );
  const metrics = [
    {
      label: "Total chats",
      value: insights.total_chats,
      icon: MessageSquare,
      note: "Conversations in your workspace",
    },
    {
      label: "Messages",
      value: insights.total_messages,
      icon: Activity,
      note: "Across all your conversations",
    },
    {
      label: "Study streak",
      value: `${insights.study_streak_days} days`,
      icon: Flame,
      note: "Consecutive active days",
    },
    {
      label: "Mock interviews",
      value: insights.mock_interviews_completed,
      icon: Mic,
      note: `${insights.avg_mock_score}% average score`,
    },
    {
      label: "Exams completed",
      value: insights.exams_completed,
      icon: GraduationCap,
      note: `${insights.avg_exam_accuracy}% average accuracy`,
    },
  ];

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8B5CF6]">
            Your progress
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#F4F4F5]">
            Insights
          </h1>
          <p className="mt-2 text-sm text-[#9CA3AF]">
            A clear view of your learning activity and areas to revisit.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshInsights}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-[#27272A] bg-[#1C1C21] px-3.5 py-2.5 text-xs font-medium text-[#D4D4D8] transition hover:bg-[#23232A] disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-lg bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {error}
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Progress summary">
        {metrics.map(({ label, value, icon: Icon, note }) => (
          <article
            key={label}
            className="rounded-2xl border border-[#27272A] bg-[#1C1C21] p-4"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#9CA3AF]">{label}</p>
              <span className="grid size-8 place-items-center rounded-xl bg-[#222338] text-[#A5A8FF]">
                <Icon size={16} />
              </span>
            </div>
            <p className="mt-4 text-2xl font-semibold tracking-tight text-[#F4F4F5]">
              {value}
            </p>
            <p className="mt-1 text-[11px] text-[#73737D]">{note}</p>
          </article>
        ))}
      </section>

      <section
        className="rounded-2xl border border-[#27272A] bg-[#161618] p-5 sm:p-6"
        aria-label="Response sentiment"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-[#222338] text-[#A5A8FF]">
            <Activity size={17} />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[#F4F4F5]">
              Response Sentiment / Engagement
            </h2>
            <p className="mt-0.5 text-xs text-[#73737D]">
              Feedback on your completed tutor responses
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {([
            ["happy", "😊", "Helpful"],
            ["neutral", "😐", "Okay"],
            ["sad", "😞", "Needs work"],
          ] as const).map(([key, emoji, label]) => {
            const stat = insights.response_sentiment[key];
            return (
              <div
                key={key}
                className="flex items-center justify-between rounded-xl border border-[#27272A] bg-[#1C1C21] px-3.5 py-3"
              >
                <span className="flex items-center gap-2 text-xs text-[#D4D4D8]">
                  <span className="text-base">{emoji}</span>
                  {label}
                </span>
                <span className="text-right text-xs font-semibold tabular-nums text-[#F4F4F5]">
                  {stat.count}
                  <span className="ml-1.5 font-normal text-[#9CA3AF]">
                    {stat.percentage}%
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        {(insights.response_sentiment.lower_rated_modes.length > 0 ||
          insights.response_sentiment.lower_rated_topics.length > 0) && (
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-[#9CA3AF]">
            {insights.response_sentiment.lower_rated_modes.length > 0 && (
              <span>
                Lower-rated modes:{" "}
                {insights.response_sentiment.lower_rated_modes
                  .map((item) => `${modeLabel(item.name)} ${item.low_rating_percentage}%`)
                  .join(" · ")}
              </span>
            )}
            {insights.response_sentiment.lower_rated_topics.length > 0 && (
              <span>
                Topics to clarify:{" "}
                {insights.response_sentiment.lower_rated_topics
                  .map((item) => `${item.name} ${item.low_rating_percentage}%`)
                  .join(" · ")}
              </span>
            )}
          </div>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-[#27272A] bg-[#1C1C21] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-[#222338] text-[#A5A8FF]">
              <BarChart3 size={17} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-[#F4F4F5]">Activity by mode</h2>
              <p className="mt-0.5 text-xs text-[#73737D]">Conversations in each workspace</p>
            </div>
          </div>
          <div className="mt-6 space-y-5">
            {MODE_ROWS.map(({ mode, label, color }) => {
              const count = insights.activity_by_mode[mode];
              const width = `${(count / maximumModeCount) * 100}%`;
              return (
                <div key={mode}>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="text-[#D4D4D8]">{label}</span>
                    <span className="tabular-nums text-[#9CA3AF]">{count}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#111114]">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${color}`}
                      style={{ width }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-[#27272A] bg-[#1C1C21] p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-xl bg-[#222338] text-[#A5A8FF]">
              <Target size={17} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-[#F4F4F5]">Topics to revisit</h2>
              <p className="mt-0.5 text-xs text-[#73737D]">Lowest accuracy from completed work</p>
            </div>
          </div>
          {insights.weak_topics.length ? (
            <div className="mt-5 space-y-4">
              {insights.weak_topics.map((topic) => (
                <div key={topic.topic}>
                  <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-medium text-[#E4E4E7]">{topic.topic}</span>
                    <span className="shrink-0 tabular-nums text-[#9CA3AF]">
                      {topic.accuracy_pct}% · {topic.attempts} attempts
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#111114]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#A855F7] to-[#6366F1]"
                      style={{ width: `${Math.max(0, Math.min(topic.accuracy_pct, 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-6 rounded-xl bg-[#161618] px-4 py-5 text-xs leading-5 text-[#9CA3AF]">
              Complete an exam or mock interview to see topic accuracy and personalized areas to revisit.
            </p>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-[#27272A] bg-[#1C1C21] p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-[#222338] text-[#A5A8FF]">
            <Activity size={17} />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[#F4F4F5]">Recent activity</h2>
            <p className="mt-0.5 text-xs text-[#73737D]">Your latest completed practice</p>
          </div>
        </div>
        {insights.recent_activity.length ? (
          <ul className="mt-4 divide-y divide-[#27272A]">
            {insights.recent_activity.map((activity, index) => (
              <li
                key={`${activity.timestamp}-${activity.title}-${index}`}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#E4E4E7]">
                    {activity.title}
                  </p>
                  <p className="mt-1 text-[11px] text-[#73737D]">
                    {modeLabel(activity.mode)} · {formatActivityDate(activity.timestamp)}
                  </p>
                </div>
                {activity.score !== null && (
                  <span className="rounded-lg bg-[#222338] px-2.5 py-1.5 text-xs font-semibold tabular-nums text-[#A5A8FF]">
                    {activity.score}%
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-5 rounded-xl bg-[#161618] px-4 py-5 text-xs leading-5 text-[#9CA3AF]">
            Completed exams and mock interviews will show up here.
          </p>
        )}
      </section>
    </div>
  );
}
