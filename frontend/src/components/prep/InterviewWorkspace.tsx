"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  BadgeCheck,
  FileUp,
  LoaderCircle,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  type InterviewMCQAnswerInput,
  type InterviewMCQGeneration,
  type InterviewMCQPractice,
  type InterviewMCQQuestion,
} from "@/lib/api";

const ACTIVE_INTERVIEW_PRACTICE_KEY = "project-z-active-interview-practice";
const ACTIVE_INTERVIEW_ANSWERS_KEY = "project-z-active-interview-answers";
const INTERVIEW_SOURCE_KEY = "project-z-interview-source";
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
type Confidence = InterviewMCQAnswerInput["confidence"];
interface SelectedAnswer {
  option: number;
  confidence: Confidence;
}

function letterGrade(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readInterviewAnswerDraft(
  practiceId: string,
  questions: InterviewMCQQuestion[],
): { answers: Record<string, SelectedAnswer>; error: string | null } {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_INTERVIEW_ANSWERS_KEY);
    if (!raw) return { answers: {}, error: null };
    const draft: unknown = JSON.parse(raw);
    if (!isRecord(draft) || draft.practiceId !== practiceId) {
      return { answers: {}, error: null };
    }
    if (!isRecord(draft.answers)) {
      return { answers: {}, error: "Saved interview answers are invalid and could not be restored." };
    }

    const answers: Record<string, SelectedAnswer> = {};
    for (const question of questions) {
      const answer = draft.answers[question.id];
      if (answer === undefined) continue;
      if (
        !isRecord(answer) ||
        typeof answer.option !== "number" ||
        !Number.isInteger(answer.option) ||
        answer.option < -1 ||
        answer.option >= question.options.length ||
        (answer.confidence !== "low" &&
          answer.confidence !== "medium" &&
          answer.confidence !== "high")
      ) {
        return {
          answers: {},
          error: "Saved interview answers are invalid and could not be restored.",
        };
      }
      answers[question.id] = {
        option: answer.option,
        confidence: answer.confidence,
      };
    }
    return { answers, error: null };
  } catch {
    return { answers: {}, error: "Could not read saved interview answers from this tab session." };
  }
}

function saveInterviewAnswerDraft(
  practiceId: string,
  answers: Record<string, SelectedAnswer>,
): string | null {
  try {
    window.sessionStorage.setItem(
      ACTIVE_INTERVIEW_ANSWERS_KEY,
      JSON.stringify({ practiceId, answers }),
    );
    return null;
  } catch {
    return "Could not save your interview answers in this tab session.";
  }
}

function clearInterviewAnswerDraft(): string | null {
  try {
    window.sessionStorage.removeItem(ACTIVE_INTERVIEW_ANSWERS_KEY);
    return null;
  } catch {
    return "Could not clear the saved interview answers from this tab session.";
  }
}

function QuestionReview({
  question,
  answer,
}: {
  question: InterviewMCQQuestion;
  answer?: InterviewMCQPractice["answers"][number];
}) {
  return (
    <article className="rounded-xl border border-slate-200 p-4">
      <p className="text-xs font-semibold text-slate-800">{question.topic}</p>
      <p className="mt-2 text-sm leading-6 text-slate-700">{question.prompt}</p>
      <div className="mt-3 space-y-2">
        {question.options.map((option, index) => (
          <div
            key={`${question.id}-${index}`}
            className={`rounded-lg border px-3 py-2.5 text-xs ${
              question.correct_option === index
                ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                : answer?.selected_option === index
                  ? "border-rose-200 bg-rose-50 text-rose-800"
                  : "border-slate-100 text-slate-600"
            }`}
          >
            <span className="mr-2 font-bold">{String.fromCharCode(65 + index)}.</span>
            {option}
            {question.correct_option === index && (
              <span className="ml-2 font-semibold">Correct answer</span>
            )}
            {answer?.selected_option === index && (
              <span className="ml-2 font-semibold">Your answer</span>
            )}
          </div>
        ))}
      </div>
      {answer && (
        <p className="mt-3 text-xs leading-5 text-slate-600">
          {answer.feedback} · Confidence: {answer.confidence}
        </p>
      )}
      {question.rationale && (
        <p className="mt-2 text-xs leading-5 text-slate-500">{question.rationale}</p>
      )}
    </article>
  );
}

export function InterviewWorkspace() {
  const [targetRole, setTargetRole] = useState("");
  const [questionCount, setQuestionCount] = useState(5);
  const [sourceFile, setSourceFile] = useState<{ id: string; name: string } | null>(null);
  const [practice, setPractice] = useState<InterviewMCQGeneration | null>(null);
  const [answers, setAnswers] = useState<Record<string, SelectedAnswer>>({});
  const [result, setResult] = useState<InterviewMCQPractice | null>(null);
  const [history, setHistory] = useState<InterviewMCQPractice[]>([]);
  const [historyReview, setHistoryReview] = useState<InterviewMCQPractice | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allAnswered = useMemo(
    () =>
      !!practice &&
      practice.questions.every((question) => (answers[question.id]?.option ?? -1) >= 0),
    [answers, practice],
  );

  const updateAnswer = (questionId: string, answer: SelectedAnswer) => {
    const updated = { ...answers, [questionId]: answer };
    setAnswers(updated);
    const draftError = practice
      ? saveInterviewAnswerDraft(practice.id, updated)
      : null;
    if (draftError) setError(draftError);
  };

  useEffect(() => {
    let active = true;
    const storedPracticeId = window.localStorage.getItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
    const storedSourceId = window.localStorage.getItem(INTERVIEW_SOURCE_KEY);
    const loadStoredPractice = (
      id: string | null,
      storageKey: string,
    ): Promise<InterviewMCQPractice | null> => {
      if (!id) return Promise.resolve(null);
      return api.prep.interviewMCQPractice(id).catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 404) {
          if (window.localStorage.getItem(storageKey) === id) {
            window.localStorage.removeItem(storageKey);
          }
          return null;
        }
        throw cause;
      });
    };

    Promise.all([
      api.prep.interviewMCQHistory(),
      loadStoredPractice(storedPracticeId, ACTIVE_INTERVIEW_PRACTICE_KEY),
      loadStoredPractice(storedSourceId, INTERVIEW_SOURCE_KEY),
    ])
      .then(([saved, current, storedSource]) => {
        if (!active) return;
        setHistory(saved);
        if (storedSource?.source_filename && !storedSource.completed_at) {
          setSourceFile({
            id: storedSource.id,
            name: storedSource.source_filename,
          });
        } else if (storedSourceId) {
          window.localStorage.removeItem(INTERVIEW_SOURCE_KEY);
        }

        if (current && current.questions.length > 0) {
          if (current.completed_at) {
            setResult(current);
            const draftError = clearInterviewAnswerDraft();
            if (draftError) setError(draftError);
          } else {
            const draft = readInterviewAnswerDraft(
              current.id,
              current.questions,
            );
            if (draft.error) setError(draft.error);
            setAnswers(draft.answers);
            setPractice({
              id: current.id,
              target_role: current.target_role ?? "",
              source_filename: current.source_filename,
              question_count: current.question_count,
              questions: current.questions,
              created_at: current.created_at,
            });
          }
        } else if (current?.source_filename && !current.completed_at) {
          setSourceFile({ id: current.id, name: current.source_filename });
          window.localStorage.setItem(INTERVIEW_SOURCE_KEY, current.id);
          if (window.localStorage.getItem(ACTIVE_INTERVIEW_PRACTICE_KEY) === current.id) {
            window.localStorage.removeItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
          }
        } else if (storedPracticeId && current && !current.completed_at) {
          window.localStorage.removeItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not load interview practice.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const uploadSource = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = "";
    setError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("Interview prep files must be 10 MiB or smaller.");
      return;
    }

    setBusy(true);
    try {
      const uploaded = await api.prep.uploadInterviewSource(file);
      if (sourceFile) await api.prep.removeInterviewSource(sourceFile.id);
      setSourceFile({ id: uploaded.id, name: uploaded.source_filename });
      setPractice(null);
      setAnswers({});
      setResult(null);
      setHistoryReview(null);
      window.localStorage.removeItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
      const draftError = clearInterviewAnswerDraft();
      if (draftError) setError(draftError);
      window.localStorage.setItem(INTERVIEW_SOURCE_KEY, uploaded.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload this prep file.");
    } finally {
      setBusy(false);
    }
  };

  const removeSource = async () => {
    if (!sourceFile) return;
    setBusy(true);
    setError(null);
    try {
      await api.prep.removeInterviewSource(sourceFile.id);
      setSourceFile(null);
      if (window.localStorage.getItem(INTERVIEW_SOURCE_KEY) === sourceFile.id) {
        window.localStorage.removeItem(INTERVIEW_SOURCE_KEY);
      }
      if (window.localStorage.getItem(ACTIVE_INTERVIEW_PRACTICE_KEY) === sourceFile.id) {
        window.localStorage.removeItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
      }
      if (practice?.id === sourceFile.id) {
        setPractice(null);
        setAnswers({});
        const draftError = clearInterviewAnswerDraft();
        if (draftError) setError(draftError);
      }
      if (result?.id === sourceFile.id) setResult(null);
      if (historyReview?.id === sourceFile.id) setHistoryReview(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove this prep file.");
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    if (!targetRole.trim()) return;
    setBusy(true);
    setError(null);
    setHistoryReview(null);
    setResult(null);
    setPractice(null);
    setAnswers({});
    window.localStorage.removeItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
    const draftError = clearInterviewAnswerDraft();
    if (draftError) setError(draftError);
    try {
      const generated = await api.prep.generateInterviewMCQ({
        target_role: targetRole.trim(),
        question_count: questionCount,
        source_session_id: sourceFile?.id,
      });
      setPractice(generated);
      setAnswers({});
      window.localStorage.setItem(ACTIVE_INTERVIEW_PRACTICE_KEY, generated.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate interview questions.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!practice || !allAnswered) return;
    setBusy(true);
    setError(null);
    try {
      const submittedAnswers = practice.questions.map((question) => ({
        question_id: question.id,
        selected_option: answers[question.id].option,
        confidence: answers[question.id].confidence,
      }));
      const completed = await api.prep.submitInterviewMCQ(practice.id, submittedAnswers);
      setResult(completed);
      setHistory((current) => [
        completed,
        ...current.filter((item) => item.id !== completed.id),
      ]);
      window.localStorage.setItem(ACTIVE_INTERVIEW_PRACTICE_KEY, completed.id);
      const draftError = clearInterviewAnswerDraft();
      if (draftError) setError(draftError);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not score this interview.");
    } finally {
      setBusy(false);
    }
  };

  const reviewHistory = async (practiceId: string) => {
    setBusy(true);
    setError(null);
    try {
      setHistoryReview(await api.prep.interviewMCQPractice(practiceId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open this saved session.");
    } finally {
      setBusy(false);
    }
  };

  const removeHistoryItem = async (practiceId: string) => {
    setRemovingId(practiceId);
    setError(null);
    try {
      await api.prep.deleteInterviewMCQPractice(practiceId);
      setHistory((current) => current.filter((item) => item.id !== practiceId));
      if (historyReview?.id === practiceId) setHistoryReview(null);
      if (result?.id === practiceId) setResult(null);
      if (window.localStorage.getItem(ACTIVE_INTERVIEW_PRACTICE_KEY) === practiceId) {
        window.localStorage.removeItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
        const draftError = clearInterviewAnswerDraft();
        if (draftError) setError(draftError);
        setPractice(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this session.");
    } finally {
      setRemovingId(null);
    }
  };

  const activeReview = historyReview ?? result;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">
          Practice room · 01
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
          Mock interview
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
          Prepare with file-grounded multiple-choice questions, instant grading, and focused review.
        </p>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(270px,0.7fr)_minmax(0,1.3fr)]">
        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <FileUp size={17} className="text-blue-600" />
              <h2 className="text-sm font-semibold text-slate-900">Interview prep file</h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              Upload a PDF, TXT, or Markdown resume/notes. When attached, questions are grounded only in this file.
            </p>
            {sourceFile ? (
              <div className="mt-4 flex items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2">
                <span className="truncate text-xs font-medium text-blue-900" title={sourceFile.name}>
                  {sourceFile.name}
                </span>
                <button
                  type="button"
                  onClick={() => void removeSource()}
                  disabled={busy}
                  aria-label={`Remove ${sourceFile.name}`}
                  title="Remove uploaded prep file"
                  className="grid size-6 shrink-0 place-items-center rounded-md text-blue-700 hover:bg-blue-100 disabled:opacity-40"
                >
                  {busy ? <LoaderCircle size={13} className="animate-spin" /> : <X size={14} />}
                </button>
              </div>
            ) : (
              <label
                htmlFor="interview-prep-file"
                className={`mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-3 text-xs font-semibold text-slate-600 hover:border-blue-300 hover:bg-blue-50/50 ${
                  practice ? "pointer-events-none opacity-50" : ""
                }`}
              >
                <Upload size={14} />
                Choose prep file
              </label>
            )}
            {!sourceFile && (
              <p className="mt-3 text-[11px] leading-5 text-amber-700">
                No file attached: questions use general role knowledge only and will not search other documents.
              </p>
            )}
            <input
              id="interview-prep-file"
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
              onChange={(event) => void uploadSource(event)}
              disabled={busy || practice !== null}
              className="sr-only"
            />
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <RefreshCw size={16} className="text-blue-600" />
              <h2 className="text-sm font-semibold text-slate-900">Build a mock interview</h2>
            </div>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Target role</span>
              <input
                required
                minLength={2}
                maxLength={150}
                value={targetRole}
                onChange={(event) => setTargetRole(event.target.value)}
                placeholder="e.g. Backend engineer"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-400"
              />
            </label>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Number of questions</span>
              <select
                value={questionCount}
                onChange={(event) => setQuestionCount(Number(event.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400"
              >
                {Array.from({ length: 18 }, (_, index) => index + 3).map((count) => (
                  <option key={count} value={count}>{count} questions</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => void generate()}
              disabled={busy || loading || practice !== null || targetRole.trim().length < 2}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <RefreshCw size={15} />}
              Generate MCQs
            </button>
            <p className="mt-3 text-[11px] leading-5 text-slate-400">
              Each question has four choices (A–D). Confidence ratings help identify topics that need more review.
            </p>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Saved history</h2>
            {loading ? (
              <p className="mt-3 text-xs text-slate-400">Loading saved sessions…</p>
            ) : history.length === 0 ? (
              <p className="mt-3 text-xs leading-5 text-slate-400">Completed sessions will appear here.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {history.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 rounded-lg border border-slate-100 p-2.5">
                    <button
                      type="button"
                      onClick={() => void reviewHistory(item.id)}
                      disabled={busy}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate text-xs font-semibold text-slate-800">
                        {item.target_role || "Mock interview"}
                      </span>
                      <span className="mt-1 block text-[10px] text-slate-500">
                        {item.grade} · {Math.round(item.score_pct ?? 0)}% · {item.question_count} questions
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeHistoryItem(item.id)}
                      disabled={removingId === item.id}
                      aria-label={`Delete saved mock interview for ${item.target_role ?? "this role"}`}
                      title="Delete saved session"
                      className="grid size-7 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                    >
                      {removingId === item.id
                        ? <LoaderCircle size={14} className="animate-spin" />
                        : <Trash2 size={14} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          {historyReview && (
            <button
              type="button"
              onClick={() => setHistoryReview(null)}
              className="mb-4 text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              Back to current practice
            </button>
          )}

          {activeReview ? (
            <div>
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 pb-5">
                <span className="grid size-14 place-items-center rounded-2xl bg-blue-50 text-xl font-bold text-blue-700">
                  {activeReview.grade ?? letterGrade(activeReview.score_pct ?? 0)}
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                    {activeReview.target_role || "Mock interview"} · Overall score
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-slate-950">
                    {Math.round(activeReview.score_pct ?? 0)}%
                  </p>
                </div>
                <BadgeCheck size={20} className="ml-auto text-emerald-600" />
              </div>
              {activeReview.source_filename && (
                <p className="mt-4 text-xs text-slate-500">Based on {activeReview.source_filename}</p>
              )}
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <section className="rounded-xl bg-rose-50 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-800">Weak points</h3>
                  {activeReview.weak_points.length ? (
                    <ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-5 text-rose-900">
                      {activeReview.weak_points.map((point) => <li key={point}>{point}</li>)}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-rose-800">No weak points flagged. Keep practising to maintain recall.</p>
                  )}
                </section>
                <section className="rounded-xl bg-blue-50 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-800">Focus areas</h3>
                  {activeReview.focus_areas.length ? (
                    <ul className="mt-2 list-inside list-disc space-y-1 text-xs leading-5 text-blue-900">
                      {activeReview.focus_areas.map((area) => <li key={area}>{area}</li>)}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-blue-800">Continue with a more advanced question set.</p>
                  )}
                </section>
              </div>
              <div className="mt-5 space-y-3">
                {activeReview.questions.map((question) => (
                  <QuestionReview
                    key={question.id}
                    question={question}
                    answer={activeReview.answers.find((answer) => answer.question_id === question.id)}
                  />
                ))}
              </div>
              {result && !historyReview && (
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setPractice(null);
                    setAnswers({});
                    setHistoryReview(null);
                    window.localStorage.removeItem(ACTIVE_INTERVIEW_PRACTICE_KEY);
                    const draftError = clearInterviewAnswerDraft();
                    if (draftError) setError(draftError);
                  }}
                  className="mt-5 text-xs font-semibold text-blue-700 hover:text-blue-900"
                >
                  Start another mock interview
                </button>
              )}
            </div>
          ) : practice ? (
            <div>
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">{practice.target_role}</p>
                  <h2 className="mt-1 text-base font-semibold text-slate-900">Choose one answer for each question</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
                  {practice.questions.length} MCQs
                </span>
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
                className="space-y-4"
              >
                {practice.questions.map((question, questionIndex) => (
                  <article key={question.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-slate-800">
                        {String(questionIndex + 1).padStart(2, "0")} · {question.topic}
                      </span>
                      <label className="flex items-center gap-2 text-[10px] font-medium text-slate-500">
                        Confidence
                        <select
                          value={answers[question.id]?.confidence ?? "medium"}
                          onChange={(event) => {
                            const confidence = event.target.value as Confidence;
                            updateAnswer(question.id, {
                              option: answers[question.id]?.option ?? -1,
                              confidence,
                            });
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px]"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </label>
                    </div>
                    <p className="text-sm leading-6 text-slate-700">{question.prompt}</p>
                    <fieldset className="mt-3 space-y-2">
                      <legend className="sr-only">Choose an answer</legend>
                      {question.options.map((option, optionIndex) => (
                        <label
                          key={`${question.id}-${optionIndex}`}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition ${
                            answers[question.id]?.option === optionIndex
                              ? "border-blue-300 bg-blue-50 text-blue-900"
                              : "border-slate-100 hover:border-slate-200"
                          }`}
                        >
                          <input
                            type="radio"
                            name={question.id}
                            value={optionIndex}
                            checked={answers[question.id]?.option === optionIndex}
                            onChange={() =>
                              updateAnswer(question.id, {
                                option: optionIndex,
                                confidence: answers[question.id]?.confidence ?? "medium",
                              })
                            }
                            className="mt-0.5 accent-blue-600"
                          />
                          <span>
                            <strong className="mr-1">{String.fromCharCode(65 + optionIndex)}.</strong>
                            {option}
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  </article>
                ))}
                <button
                  type="submit"
                  disabled={busy || !allAnswered}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  {busy ? <LoaderCircle size={16} className="animate-spin" /> : <BadgeCheck size={16} />}
                  Submit and see results
                </button>
              </form>
            </div>
          ) : (
            <div className="grid min-h-80 place-items-center text-center">
              <div className="max-w-sm">
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-700">
                  {loading ? <LoaderCircle size={20} className="animate-spin" /> : <BadgeCheck size={20} />}
                </span>
                <h2 className="mt-4 text-base font-semibold text-slate-900">
                  {loading ? "Restoring your practice…" : "Ready when you are"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Upload your interview notes, choose a target role and question count, then generate an MCQ-only practice set.
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
