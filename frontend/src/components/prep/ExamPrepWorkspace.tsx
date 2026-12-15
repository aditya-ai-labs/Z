"use client";

import { useState, type FormEvent } from "react";
import { BadgeCheck, BookOpenCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { api, type ExamResult, type ExamSet } from "@/lib/api";

export function ExamPrepWorkspace() {
  const [subjectTag, setSubjectTag] = useState("");
  const [targetExam, setTargetExam] = useState("");
  const [questionCount, setQuestionCount] = useState(5);
  const [exam, setExam] = useState<ExamSet | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ExamResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const generated = await api.prep.generateExam({
        subject_tag: subjectTag.trim(),
        target_exam: targetExam.trim(),
        question_count: questionCount,
      });
      setExam(generated);
      setAnswers({});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate practice questions.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!exam) return;
    setBusy(true);
    setError(null);
    try {
      setResult(
        await api.prep.submitExam({
          conversation_id: exam.conversation_id,
          answers: exam.questions.map((question) => ({
            question_id: question.id,
            answer: answers[question.id] ?? "",
          })),
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not score this practice set.");
    } finally {
      setBusy(false);
    }
  };

  const updateAnswer = (questionId: string, value: string) => {
    setAnswers((current) => ({ ...current, [questionId]: value }));
  };
  const allAnswered =
    !!exam && exam.questions.every((question) => (answers[question.id] ?? "").trim().length > 0);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">
          Practice room · 02
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
          Competitive exam prep
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
          Generate syllabus-grounded mixed drills, then get readiness estimates by topic.
        </p>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(260px,0.65fr)_minmax(0,1.35fr)]">
        <aside className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2">
            <BookOpenCheck size={17} className="text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">Build a practice set</h2>
          </div>
          <form onSubmit={generate} className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Target exam</span>
              <input
                required
                maxLength={100}
                value={targetExam}
                onChange={(event) => setTargetExam(event.target.value)}
                placeholder="e.g. Civil services prelims"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-400"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Syllabus subject tag</span>
              <input
                required
                maxLength={100}
                value={subjectTag}
                onChange={(event) => setSubjectTag(event.target.value)}
                placeholder="Must match an indexed PDF"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-400"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Question count</span>
              <select
                value={questionCount}
                onChange={(event) => setQuestionCount(Number(event.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400"
              >
                {[3, 5, 8, 10].map((count) => (
                  <option key={count} value={count}>{count} questions</option>
                ))}
              </select>
            </label>
            {error && <p role="alert" className="text-xs leading-5 text-rose-600">{error}</p>}
            <button
              type="submit"
              disabled={busy || !targetExam.trim() || !subjectTag.trim()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <RefreshCw size={15} />}
              Generate practice set
            </button>
          </form>
          <p className="mt-4 text-[11px] leading-5 text-slate-400">
            Questions are generated from retrieved syllabus passages. Add a PDF in the tutor workspace first if no matching material is found.
          </p>
        </aside>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          {!exam ? (
            <div className="grid min-h-72 place-items-center text-center">
              <div>
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-700">
                  <BookOpenCheck size={20} />
                </span>
                <h2 className="mt-4 text-base font-semibold text-slate-900">Ready when you are</h2>
                <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">
                  Choose an exam and subject to create multiple-choice and short-answer drills.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">{targetExam}</p>
                  <h2 className="mt-1 text-base font-semibold text-slate-900">Practice questions</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
                  {exam.questions.length} drills
                </span>
              </div>
              <div className="space-y-4">
                {exam.questions.map((question, index) => (
                  <article key={question.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-slate-800">
                        {String(index + 1).padStart(2, "0")} · {question.topic}
                      </span>
                      <span className="rounded-full bg-slate-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                        {question.question_type === "mcq" ? "Multiple choice" : "Short answer"}
                      </span>
                    </div>
                    <p className="text-sm leading-6 text-slate-700">{question.prompt}</p>
                    {question.question_type === "mcq" && question.options ? (
                      <fieldset className="mt-3 space-y-2">
                        <legend className="sr-only">Choose an answer</legend>
                        {question.options.map((option, optionIndex) => (
                          <label
                            key={`${question.id}-${optionIndex}`}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition ${
                              answers[question.id] === option
                                ? "border-blue-300 bg-blue-50 text-blue-900"
                                : "border-slate-100 hover:border-slate-200"
                            }`}
                          >
                            <input
                              type="radio"
                              name={question.id}
                              value={option}
                              checked={answers[question.id] === option}
                              onChange={() => updateAnswer(question.id, option)}
                              className="mt-0.5 accent-blue-600"
                            />
                            <span>{option}</span>
                          </label>
                        ))}
                      </fieldset>
                    ) : (
                      <textarea
                        rows={3}
                        required
                        value={answers[question.id] ?? ""}
                        onChange={(event) => updateAnswer(question.id, event.target.value)}
                        placeholder="Write your answer…"
                        className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-xs leading-5 outline-none focus:border-blue-400"
                      />
                    )}
                  </article>
                ))}
              </div>
              {error && <p role="alert" className="mt-4 text-sm text-rose-600">{error}</p>}
              <button
                type="submit"
                disabled={busy || !allAnswered}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                {busy ? <LoaderCircle size={16} className="animate-spin" /> : <BadgeCheck size={16} />}
                Submit answers
              </button>
              {result && (
                <section className="mt-6 border-t border-slate-100 pt-5">
                  <h3 className="text-sm font-semibold text-slate-900">Topic readiness</h3>
                  <div className="mt-3 space-y-3">
                    {Object.entries(result.topic_readiness_pct).map(([topic, readiness]) => (
                      <div key={topic}>
                        <div className="mb-1.5 flex justify-between text-xs">
                          <span className="font-medium text-slate-700">{topic}</span>
                          <span className="font-semibold text-blue-700">{Math.round(readiness)}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-blue-600 transition-all"
                            style={{ width: `${Math.min(100, Math.max(0, readiness))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-5 space-y-2">
                    {result.evaluations.map((evaluation) => (
                      <p key={evaluation.question_id} className="text-xs leading-5 text-slate-500">
                        <span className="font-semibold text-slate-700">{evaluation.topic} · {evaluation.score}/10:</span>{" "}
                        {evaluation.feedback}
                      </p>
                    ))}
                  </div>
                </section>
              )}
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
