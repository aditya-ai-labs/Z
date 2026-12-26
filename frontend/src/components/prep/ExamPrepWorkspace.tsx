"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  BadgeCheck,
  BookOpenCheck,
  Clock3,
  FileText,
  LoaderCircle,
  RefreshCw,
  Trash2,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import {
  ApiError,
  api,
  type ExamQuestion,
  type ExamResult,
  type ExamSet,
  type ExamSourceFile,
} from "@/lib/api";

const ACTIVE_EXAM_KEY = "project-z-active-exam";
const ACTIVE_EXAM_ANSWERS_KEY = "project-z-active-exam-answers";
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_SOURCE_FILES = 10;
const QUESTION_COUNTS = [5, 10, 20];

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function formatDate(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "Invalid date";
  return `${new Date(timestamp).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readExamAnswerDraft(
  attemptId: string,
  questionIds: string[],
): { answers: Record<string, string>; error: string | null } {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_EXAM_ANSWERS_KEY);
    if (!raw) return { answers: {}, error: null };
    const draft: unknown = JSON.parse(raw);
    if (!isRecord(draft) || draft.attemptId !== attemptId) {
      return { answers: {}, error: null };
    }
    if (!isRecord(draft.answers)) {
      return { answers: {}, error: "Saved exam answers are invalid and could not be restored." };
    }

    const answers: Record<string, string> = {};
    for (const questionId of questionIds) {
      const answer = draft.answers[questionId];
      if (answer === undefined) continue;
      if (typeof answer !== "string") {
        return { answers: {}, error: "Saved exam answers are invalid and could not be restored." };
      }
      answers[questionId] = answer;
    }
    return { answers, error: null };
  } catch {
    return { answers: {}, error: "Could not read saved exam answers from this tab session." };
  }
}

function saveExamAnswerDraft(attemptId: string, answers: Record<string, string>): string | null {
  try {
    window.sessionStorage.setItem(
      ACTIVE_EXAM_ANSWERS_KEY,
      JSON.stringify({ attemptId, answers }),
    );
    return null;
  } catch {
    return "Could not save your answers in this tab session.";
  }
}

function clearExamAnswerDraft(): string | null {
  try {
    window.sessionStorage.removeItem(ACTIVE_EXAM_ANSWERS_KEY);
    return null;
  } catch {
    return "Could not clear the saved exam answers from this tab session.";
  }
}

function uploadedQuestionCount(total: number, hasFiles: boolean): number {
  return hasFiles ? Math.floor((total * 7 + 5) / 10) : 0;
}

function QuestionCard({
  question,
  answer,
  evaluation,
  disabled,
  onAnswer,
}: {
  question: ExamQuestion;
  answer: string;
  evaluation?: ExamResult["evaluations"][number];
  disabled: boolean;
  onAnswer: (questionId: string, value: string) => void;
}) {
  return (
    <article className="rounded-2xl border border-[#27272A] bg-[#161618] p-4 text-[#F4F4F5] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#A5A8FF]">
            {question.skill_tag || question.topic}
          </p>
          <p className="mt-1 text-sm font-medium leading-6 text-[#E4E4E7]">
            {question.prompt}
          </p>
        </div>
        <span className="rounded-full bg-[#1C1C21] px-2.5 py-1 text-[10px] font-semibold text-[#D4D4D8]">
          {question.source_origin}
        </span>
      </div>

      {question.question_type === "mcq" && question.options ? (
        <fieldset className="mt-4 space-y-2">
          <legend className="sr-only">Choose an answer</legend>
          {question.options.map((option, index) => (
            <label
              key={`${question.id}-${index}`}
              className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition ${
                answer === option
                  ? "border-[#6366F1]/50 bg-[#222338] text-[#F4F4F5]"
                  : "border-[#2C2C34] bg-[#1C1C21] text-[#D4D4D8]"
              } ${disabled ? "cursor-not-allowed opacity-75" : "cursor-pointer hover:border-[#3F3F46]"}`}
            >
              <input
                type="radio"
                name={`exam-${question.id}`}
                value={option}
                checked={answer === option}
                onChange={() => onAnswer(question.id, option)}
                disabled={disabled}
                className="mt-0.5 accent-[#8B5CF6]"
              />
              <span>
                <strong className="mr-1">{String.fromCharCode(65 + index)}.</strong>
                {option}
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <textarea
          rows={3}
          value={answer}
          onChange={(event) => onAnswer(question.id, event.target.value)}
          disabled={disabled}
          placeholder="Write your answer…"
          className="mt-4 w-full rounded-xl border border-[#2C2C34] bg-[#1C1C21] px-3 py-2.5 text-xs leading-5 text-[#F4F4F5] outline-none placeholder:text-[#71717A] focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/40 disabled:opacity-50"
        />
      )}

      {evaluation && (
        <div className="mt-4 rounded-xl bg-[#1C1C21] p-3">
          <p className="text-xs font-semibold text-[#F4F4F5]">
            {evaluation.score}/10 · {evaluation.topic}
          </p>
          <p className="mt-1 text-xs leading-5 text-[#D4D4D8]">{evaluation.feedback}</p>
        </div>
      )}
    </article>
  );
}

export function ExamPrepWorkspace() {
  const [subjectTag, setSubjectTag] = useState("");
  const [targetExam, setTargetExam] = useState("");
  const [questionCount, setQuestionCount] = useState(10);
  const [sourceFiles, setSourceFiles] = useState<ExamSourceFile[]>([]);
  const [exam, setExam] = useState<ExamSet | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ExamResult | null>(null);
  const [historyReview, setHistoryReview] = useState<ExamResult | null>(null);
  const [history, setHistory] = useState<ExamResult[]>([]);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingFileId, setRemovingFileId] = useState<string | null>(null);
  const [removingAttemptId, setRemovingAttemptId] = useState<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const answerRef = useRef<Record<string, string>>({});
  const submissionStartedRef = useRef(false);
  const timeoutTriggeredRef = useRef(false);
  const submitRef = useRef<(automatic: boolean) => void>(() => undefined);

  const currentResult = historyReview ?? result;
  const uploadedCount = uploadedQuestionCount(questionCount, sourceFiles.length > 0);
  const marketCount = questionCount - uploadedCount;
  const answeredCount = useMemo(
    () =>
      exam?.questions.filter((question) => (answers[question.id] ?? "").trim()).length ?? 0,
    [answers, exam],
  );

  useEffect(() => {
    let active = true;
    const storedAttemptId = window.localStorage.getItem(ACTIVE_EXAM_KEY);
    const attemptRequest = storedAttemptId
      ? api.prep.examAttempt(storedAttemptId).catch((cause: unknown) => {
          if (cause instanceof ApiError && cause.status === 404) {
            if (window.localStorage.getItem(ACTIVE_EXAM_KEY) === storedAttemptId) {
              window.localStorage.removeItem(ACTIVE_EXAM_KEY);
            }
            return null;
          }
          throw cause;
        })
      : Promise.resolve(null);

    Promise.all([
      api.prep.examHistory(),
      api.prep.examFiles(),
      attemptRequest,
    ])
      .then(([saved, files, current]) => {
        if (!active) return;
        setHistory(saved);
        setSourceFiles(files);
        if (!current) return;
        if (current.completed_at) {
          setResult(current);
          window.localStorage.removeItem(ACTIVE_EXAM_KEY);
          const draftError = clearExamAnswerDraft();
          if (draftError) setError(draftError);
        } else {
          if (
            !Number.isFinite(Date.parse(current.created_at)) ||
            !Number.isFinite(current.duration_seconds) ||
            current.duration_seconds <= 0
          ) {
            setError("This saved exam has invalid timing data. Start a new test to continue.");
            return;
          }
          setExam(current);
          const serverAnswers = Object.fromEntries(
            current.answers.map((answer) => [answer.question_id, answer.answer]),
          );
          const draft = readExamAnswerDraft(
            current.conversation_id,
            current.questions.map((question) => question.id),
          );
          const restoredAnswers = { ...serverAnswers, ...draft.answers };
          if (draft.error) setError(draft.error);
          setAnswers(restoredAnswers);
          answerRef.current = restoredAnswers;
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not load exam prep.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const updateAnswer = (questionId: string, value: string) => {
    const updated = { ...answerRef.current, [questionId]: value };
    answerRef.current = updated;
    setAnswers(updated);
    const draftError = exam
      ? saveExamAnswerDraft(exam.conversation_id, updated)
      : null;
    if (draftError) setError(draftError);
  };

  const uploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!selected.length) return;
    if (sourceFiles.length + selected.length > MAX_SOURCE_FILES) {
      setError(`Attach no more than ${MAX_SOURCE_FILES} exam prep files.`);
      return;
    }
    const oversized = selected.find((file) => file.size > MAX_FILE_BYTES);
    if (oversized) {
      setError(`${oversized.name} exceeds the 10 MiB per-file limit.`);
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const uploaded = await api.prep.uploadExamFiles(selected);
      setSourceFiles((current) => [
        ...uploaded,
        ...current.filter((file) => !uploaded.some((item) => item.id === file.id)),
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload exam prep files.");
    } finally {
      setUploading(false);
    }
  };

  const removeFile = async (fileId: string) => {
    const file = sourceFiles.find((item) => item.id === fileId);
    if (!file) return;
    setRemovingFileId(fileId);
    setError(null);
    setSourceFiles((current) => current.filter((item) => item.id !== fileId));
    try {
      await api.prep.removeExamFile(fileId);
    } catch (cause) {
      setSourceFiles((current) =>
        current.some((item) => item.id === fileId)
          ? current
          : [...current, file].sort(
              (left, right) =>
                Date.parse(right.created_at) - Date.parse(left.created_at),
            ),
      );
      setError(cause instanceof Error ? cause.message : "Could not remove this file.");
    } finally {
      setRemovingFileId(null);
    }
  };

  const generate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    setHistoryReview(null);
    setExam(null);
    setAnswers({});
    answerRef.current = {};
    submissionStartedRef.current = false;
    timeoutTriggeredRef.current = false;
    setTimedOut(false);
    window.localStorage.removeItem(ACTIVE_EXAM_KEY);
    const draftError = clearExamAnswerDraft();
    if (draftError) setError(draftError);

    try {
      const generated = await api.prep.generateExam({
        subject_tag: subjectTag.trim(),
        target_exam: targetExam.trim(),
        question_count: questionCount,
        source_file_ids: sourceFiles.map((file) => file.id),
      });
      if (
        !Number.isFinite(Date.parse(generated.created_at)) ||
        !Number.isFinite(generated.duration_seconds) ||
        generated.duration_seconds <= 0
      ) {
        throw new Error("The generated exam returned invalid timing data. Please try again.");
      }
      setExam(generated);
      setRemainingSeconds(generated.duration_seconds);
      window.localStorage.setItem(ACTIVE_EXAM_KEY, generated.conversation_id);
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : undefined;
      const message = cause instanceof Error ? cause.message : String(cause);
      if (status === 429) {
        console.warn("Exam generation is rate-limited.", { status, message });
      } else {
        console.error("Exam generation request failed.", { status, message });
      }
      setError(
        status === 429
          ? "AI question generation is rate-limited right now. Please check the configured Gemini quota and billing, then retry."
          : status !== undefined && status >= 500
            ? "Question generation is temporarily unavailable. Please try again."
          : cause instanceof Error
            ? cause.message
            : "Could not generate an exam.",
      );
    } finally {
      setBusy(false);
    }
  };

  const submitAttempt = useCallback(
    async (automatic: boolean) => {
      if (!exam || submissionStartedRef.current) return;
      const createdAt = Date.parse(exam.created_at);
      if (
        !Number.isFinite(createdAt) ||
        !Number.isFinite(exam.duration_seconds) ||
        exam.duration_seconds <= 0
      ) {
        setError("This exam has invalid timing data and cannot be submitted.");
        return;
      }
      submissionStartedRef.current = true;
      setBusy(true);
      setError(null);

      const elapsedSecondsRaw = Math.max(
        0,
        Math.floor((Date.now() - createdAt) / 1000),
      );
      const hasTimedOut = automatic || elapsedSecondsRaw >= exam.duration_seconds;
      const elapsedSeconds = Math.min(exam.duration_seconds, elapsedSecondsRaw);
      if (hasTimedOut) setTimedOut(true);
      try {
        const completed = await api.prep.submitExam({
          conversation_id: exam.conversation_id,
          answers: exam.questions.map((question) => ({
            question_id: question.id,
            answer: answerRef.current[question.id] ?? "",
          })),
          elapsed_seconds: elapsedSeconds,
          timed_out: hasTimedOut,
        });
        setResult(completed);
        setHistoryReview(null);
        setExam(null);
        setHistory((current) => [
          completed,
          ...current.filter((item) => item.conversation_id !== completed.conversation_id),
        ]);
        window.localStorage.removeItem(ACTIVE_EXAM_KEY);
        const draftError = clearExamAnswerDraft();
        if (draftError) setError(draftError);
        answerRef.current = {};
        setAnswers({});
      } catch (cause) {
        submissionStartedRef.current = false;
        setError(cause instanceof Error ? cause.message : "Could not submit this exam.");
      } finally {
        setBusy(false);
      }
    },
    [exam],
  );

  useEffect(() => {
    submitRef.current = (automatic) => {
      void submitAttempt(automatic);
    };
  }, [submitAttempt]);

  useEffect(() => {
    if (!exam || result) return;
    const createdAt = Date.parse(exam.created_at);
    if (
      !Number.isFinite(createdAt) ||
      !Number.isFinite(exam.duration_seconds) ||
      exam.duration_seconds <= 0
    ) {
      return;
    }
    const deadline = createdAt + exam.duration_seconds * 1000;
    const refreshTimer = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (remaining === 0 && !timeoutTriggeredRef.current) {
        timeoutTriggeredRef.current = true;
        setTimedOut(true);
        submitRef.current(true);
      }
    };
    refreshTimer();
    const timerId = window.setInterval(refreshTimer, 1000);
    return () => window.clearInterval(timerId);
  }, [exam, result]);

  const reviewHistory = async (attemptId: string) => {
    setBusy(true);
    setError(null);
    try {
      setHistoryReview(await api.prep.examAttempt(attemptId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open this exam attempt.");
    } finally {
      setBusy(false);
    }
  };

  const deleteHistory = async (attemptId: string) => {
    setRemovingAttemptId(attemptId);
    setError(null);
    try {
      await api.prep.deleteExamAttempt(attemptId);
      setHistory((current) =>
        current.filter((item) => item.conversation_id !== attemptId),
      );
      if (historyReview?.conversation_id === attemptId) setHistoryReview(null);
      if (result?.conversation_id === attemptId) setResult(null);
      if (window.localStorage.getItem(ACTIVE_EXAM_KEY) === attemptId) {
        window.localStorage.removeItem(ACTIVE_EXAM_KEY);
        const draftError = clearExamAnswerDraft();
        if (draftError) setError(draftError);
        setExam(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this exam attempt.");
    } finally {
      setRemovingAttemptId(null);
    }
  };

  const completedAnswers = new Map(
    (currentResult?.answers ?? []).map((answer) => [answer.question_id, answer.answer]),
  );
  const evaluations = new Map(
    (currentResult?.evaluations ?? []).map((evaluation) => [
      evaluation.question_id,
      evaluation,
    ]),
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#A5A8FF]">
            Practice room · 02
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F4F4F5]">
            Exam prep
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#9CA3AF]">
            Build a timed, syllabus-aware practice test and review every attempt from your saved history.
          </p>
        </div>
        {exam && !currentResult && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 ${
              remainingSeconds <= 60
                ? "border-red-500/30 bg-red-500/10 text-red-300"
                : "border-[#6366F1]/25 bg-[#222338] text-[#C4B5FD]"
            }`}
            aria-live="polite"
          >
            <Clock3 size={16} />
            <span className="text-xs font-semibold">Time remaining</span>
            <span className="font-mono text-lg font-bold tabular-nums">
              {formatClock(remainingSeconds)}
            </span>
          </div>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[350px_minmax(0,1fr)]">
        <aside className="space-y-5">
          <section className="rounded-2xl border border-[#27272A] bg-[#161618] p-5">
            <div className="flex items-center gap-2">
              <BookOpenCheck size={17} className="text-[#A5A8FF]" />
              <h2 className="text-sm font-semibold text-[#F4F4F5]">Exam setup</h2>
            </div>
            <form onSubmit={generate} className="mt-5 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-[#D4D4D8]">
                  Target exam
                </span>
                <input
                  required
                  maxLength={100}
                  value={targetExam}
                  onChange={(event) => setTargetExam(event.target.value)}
                  placeholder="e.g. Civil services prelims"
                  className="w-full rounded-xl border border-[#2C2C34] bg-[#1C1C21] px-3 py-2.5 text-sm text-[#F4F4F5] outline-none placeholder:text-[#71717A] focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/40"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-[#D4D4D8]">
                  Subject or skill
                </span>
                <input
                  required
                  maxLength={100}
                  value={subjectTag}
                  onChange={(event) => setSubjectTag(event.target.value)}
                  placeholder="e.g. Computer science"
                  className="w-full rounded-xl border border-[#2C2C34] bg-[#1C1C21] px-3 py-2.5 text-sm text-[#F4F4F5] outline-none placeholder:text-[#71717A] focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/40"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-[#D4D4D8]">
                  Number of questions
                </span>
                <select
                  value={questionCount}
                  onChange={(event) => setQuestionCount(Number(event.target.value))}
                  className="w-full rounded-xl border border-[#2C2C34] bg-[#1C1C21] px-3 py-2.5 text-sm text-[#F4F4F5] outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/40"
                >
                  {QUESTION_COUNTS.map((count) => (
                    <option key={count} value={count}>
                      {count} questions
                    </option>
                  ))}
                </select>
              </label>

              <div className="rounded-xl bg-[#1C1C21] p-3 text-xs text-[#D4D4D8]">
                <div className="flex items-center justify-between">
                  <span>Allowed time</span>
                  <strong className="text-[#F4F4F5]">{formatDuration(questionCount * 90)}</strong>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span>Question mix</span>
                  <strong className="text-[#F4F4F5]">
                    {sourceFiles.length
                      ? `${uploadedCount} file · ${marketCount} market`
                      : `${questionCount} current market`}
                  </strong>
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  busy ||
                  loading ||
                  uploading ||
                  removingFileId !== null ||
                  exam !== null ||
                  !targetExam.trim() ||
                  !subjectTag.trim()
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] px-4 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? <LoaderCircle size={16} className="animate-spin" /> : <RefreshCw size={15} />}
                Generate timed test
              </button>
            </form>
          </section>

          <section className="rounded-2xl border border-[#27272A] bg-[#161618] p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText size={17} className="text-[#A5A8FF]" />
                <h2 className="text-sm font-semibold text-[#F4F4F5]">Prep materials</h2>
              </div>
              <label
                htmlFor="exam-prep-files"
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#2C2C34] bg-[#1C1C21] px-2.5 py-1.5 text-[11px] font-semibold text-[#E4E4E7] hover:bg-[#23232A] ${
                  uploading || removingFileId !== null
                    ? "pointer-events-none opacity-50"
                    : ""
                }`}
              >
                {uploading ? (
                  <LoaderCircle size={13} className="animate-spin" />
                ) : (
                  <Upload size={13} />
                )}
                Add files
              </label>
              <input
                id="exam-prep-files"
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                onChange={(event) => void uploadFiles(event)}
                disabled={uploading || removingFileId !== null}
                className="sr-only"
              />
            </div>
            <p className="mt-2 text-xs leading-5 text-[#9CA3AF]">
              Attach up to 10 PDFs, notes, or syllabi. Each file can be up to 10 MiB.
            </p>
            {sourceFiles.length ? (
              <ul className="mt-4 space-y-2">
                {sourceFiles.map((file) => (
                  <li
                    key={file.id}
                    className="flex items-center gap-2 rounded-xl border border-[#27272A] bg-[#1C1C21] px-3 py-2"
                  >
                    <FileText size={14} className="shrink-0 text-[#A5A8FF]" />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#E4E4E7]">
                      {file.filename}
                    </span>
                    <button
                      type="button"
                      onClick={() => void removeFile(file.id)}
                      disabled={removingFileId !== null || uploading}
                      aria-label={`Remove ${file.filename}`}
                      title="Remove this file"
                      className="grid size-7 shrink-0 place-items-center rounded-lg text-[#9CA3AF] hover:bg-red-500/15 hover:text-red-400 disabled:opacity-40"
                    >
                      {removingFileId === file.id ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <X size={15} />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-xl border border-dashed border-[#2C2C34] bg-[#1C1C21] px-3 py-4 text-center text-xs text-[#9CA3AF]">
                No files attached. This test will use current exam and market standards only.
              </p>
            )}
          </section>
        </aside>

        <section className="min-h-[520px] rounded-2xl border border-[#27272A] bg-[#161618] p-5 text-[#F4F4F5] sm:p-7">
          {exam && !currentResult ? (
            <div>
              <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-[#27272A] pb-5">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#A5A8FF]">
                    {exam.target_exam} · {exam.subject_tag}
                  </p>
                  <h2 className="mt-1 text-lg font-semibold text-[#F4F4F5]">
                    Timed practice test
                  </h2>
                  <p className="mt-1 text-xs text-[#9CA3AF]">
                    {exam.questions.length} questions · {exam.uploaded_question_count} from files ·{" "}
                    {exam.market_question_count} market aligned
                  </p>
                </div>
                <span className="rounded-full bg-[#1C1C21] px-3 py-1.5 text-[11px] font-semibold text-[#D4D4D8]">
                  {answeredCount}/{exam.questions.length} answered
                </span>
              </div>

              {timedOut && (
                <div className="mb-5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-300">
                  Time&apos;s up — test closed automatically.
                </div>
              )}

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitAttempt(false);
                }}
                className="space-y-4"
              >
                {exam.questions.map((question) => (
                  <QuestionCard
                    key={question.id}
                    question={question}
                    answer={answers[question.id] ?? ""}
                    disabled={busy || timedOut}
                    onAnswer={updateAnswer}
                  />
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272A] pt-4">
                  <p className="text-xs text-[#9CA3AF]">
                    Unanswered questions are submitted as blank and scored accordingly.
                  </p>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] px-4 py-3 text-sm font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? (
                      <LoaderCircle size={16} className="animate-spin" />
                    ) : (
                      <BadgeCheck size={16} />
                    )}
                    Submit test
                  </button>
                </div>
              </form>
              {timedOut && error && (
                <button
                  type="button"
                  onClick={() => void submitAttempt(true)}
                  disabled={busy}
                  className="mt-3 text-xs font-semibold text-[#A5A8FF] hover:text-[#C4B5FD] disabled:opacity-50"
                >
                  Retry submitting answers
                </button>
              )}
            </div>
          ) : currentResult ? (
            <div>
              {historyReview && (
                <button
                  type="button"
                  onClick={() => setHistoryReview(null)}
                  className="mb-4 text-xs font-semibold text-[#A5A8FF] hover:text-[#C4B5FD]"
                >
                  {exam ? "Return to active test" : "Close review"}
                </button>
              )}
              {currentResult.timed_out ? (
                <div className="mb-5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-300">
                  Time&apos;s up — test closed automatically.
                </div>
              ) : (
                <div className="mb-5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-300">
                  You have completed the test in{" "}
                  {formatDuration(currentResult.elapsed_seconds ?? 0)}.
                </div>
              )}

              <div className="rounded-2xl border border-[#2C2C34] bg-[#0E0E10] p-5 text-[#F4F4F5] sm:p-6">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="grid size-16 place-items-center rounded-2xl border border-[#2C2C34] bg-[#1C1C21] text-2xl font-bold">
                    {currentResult.grade ?? "—"}
                  </span>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#C4B5FD]">
                      {currentResult.target_exam} · {currentResult.subject_tag}
                    </p>
                    <p className="mt-1 text-3xl font-semibold">
                      {Math.round(currentResult.score_pct ?? 0)}%
                    </p>
                    <p className="mt-1 text-xs text-[#9CA3AF]">
                      {currentResult.question_count} questions · completed{" "}
                      {currentResult.completed_at
                        ? formatDate(currentResult.completed_at)
                        : "in progress"}
                    </p>
                  </div>
                  <Trophy size={22} className="ml-auto text-amber-300" />
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <section className="rounded-xl border border-red-500/20 bg-red-500/10 p-3">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-red-300">
                      Weak points
                    </h3>
                    {currentResult.weak_points.length ? (
                      <ul className="mt-2 space-y-1.5 text-xs leading-5 text-[#F4F4F5]">
                        {currentResult.weak_points.map((point) => (
                          <li key={point}>• {point}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-[#D4D4D8]">
                        No weak points identified. Keep practising to maintain recall.
                      </p>
                    )}
                  </section>
                  <section className="rounded-xl border border-[#6366F1]/20 bg-[#222338] p-3">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#C4B5FD]">
                      Focus areas
                    </h3>
                    {currentResult.focus_areas.length ? (
                      <ul className="mt-2 space-y-1.5 text-xs leading-5 text-[#F4F4F5]">
                        {currentResult.focus_areas.map((area) => (
                          <li key={area}>• {area}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-[#D4D4D8]">
                        Continue with a more advanced question set.
                      </p>
                    )}
                  </section>
                </div>
              </div>

              <div className="mt-5">
                <h3 className="mb-3 text-sm font-semibold text-[#F4F4F5]">
                  Question-by-question review
                </h3>
                <div className="space-y-3">
                  {currentResult.questions.map((question) => (
                    <QuestionCard
                      key={question.id}
                      question={question}
                      answer={completedAnswers.get(question.id) ?? ""}
                      evaluation={evaluations.get(question.id)}
                      disabled
                      onAnswer={() => undefined}
                    />
                  ))}
                </div>
              </div>

              {!historyReview && (
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setHistoryReview(null);
                    setTimedOut(false);
                    submissionStartedRef.current = false;
                    window.localStorage.removeItem(ACTIVE_EXAM_KEY);
                    const draftError = clearExamAnswerDraft();
                    if (draftError) setError(draftError);
                  }}
                  className="mt-5 text-xs font-semibold text-[#A5A8FF] hover:text-[#C4B5FD]"
                >
                  Prepare another test
                </button>
              )}
            </div>
          ) : (
            <div className="grid min-h-[470px] place-items-center text-center">
              <div className="max-w-md">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#222338] text-[#A5A8FF]">
                  {loading ? (
                    <LoaderCircle size={22} className="animate-spin" />
                  ) : (
                    <BookOpenCheck size={22} />
                  )}
                </span>
                <h2 className="mt-4 text-base font-semibold text-[#F4F4F5]">
                  {loading ? "Loading your exam prep…" : "Ready when you are"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-[#9CA3AF]">
                  Choose an exam and subject, attach any study materials, then start a timed test.
                  Your completed attempts are saved here and in History.
                </p>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-[#27272A] bg-[#161618] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F4F4F5]">Saved exam history</h2>
            <p className="mt-1 text-xs text-[#9CA3AF]">
              Completed attempts remain available when you change your exam or subject.
            </p>
          </div>
          {loading && <LoaderCircle size={16} className="animate-spin text-[#9CA3AF]" />}
        </div>
        {history.length ? (
          <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {history.map((item) => (
              <li
                key={item.conversation_id}
                className="flex items-center gap-3 rounded-xl border border-[#27272A] bg-[#1C1C21] p-3"
              >
                <button
                  type="button"
                  onClick={() => void reviewHistory(item.conversation_id)}
                  disabled={busy}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-xs font-semibold text-[#F4F4F5]">
                    {item.target_exam} · {item.subject_tag}
                  </span>
                  <span className="mt-1 block text-[11px] text-[#9CA3AF]">
                    {item.grade} · {Math.round(item.score_pct ?? 0)}% ·{" "}
                    {item.question_count} questions
                  </span>
                  <span className="mt-1 block text-[10px] text-[#73737D]">
                    {formatDate(item.completed_at ?? item.created_at)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void deleteHistory(item.conversation_id)}
                  disabled={removingAttemptId === item.conversation_id}
                  aria-label={`Delete ${item.target_exam} ${item.subject_tag} exam attempt`}
                  title="Delete saved attempt"
                  className="grid size-8 shrink-0 place-items-center rounded-lg text-[#9CA3AF] hover:bg-red-500/15 hover:text-red-400 disabled:opacity-40"
                >
                  {removingAttemptId === item.conversation_id ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <Trash2 size={15} />
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-[#2C2C34] bg-[#1C1C21] px-4 py-6 text-center text-xs text-[#9CA3AF]">
            Completed exam attempts will appear here.
          </p>
        )}
      </section>
    </div>
  );
}
