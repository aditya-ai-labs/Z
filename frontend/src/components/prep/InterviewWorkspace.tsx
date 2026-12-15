"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, BadgeCheck, LoaderCircle, Mic2, RotateCcw } from "lucide-react";
import { api, type InterviewEvaluation, type InterviewStartResponse } from "@/lib/api";

export function InterviewWorkspace() {
  const [targetRole, setTargetRole] = useState("");
  const [subjectTag, setSubjectTag] = useState("");
  const [session, setSession] = useState<InterviewStartResponse | null>(null);
  const [answer, setAnswer] = useState("");
  const [evaluation, setEvaluation] = useState<InterviewEvaluation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [questionNumber, setQuestionNumber] = useState(1);

  const start = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setEvaluation(null);
    try {
      setSession(
        await api.prep.startInterview({
          target_role: targetRole.trim(),
          subject_tag: subjectTag.trim(),
        }),
      );
      setQuestionNumber(1);
      setAnswer("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the interview.");
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || !answer.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.prep.answerInterview(session.conversation_id, answer.trim());
      setEvaluation(result);
      setSession({ ...session, question: result.next_question });
      setQuestionNumber((current) => current + 1);
      setAnswer("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not evaluate this answer.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">
          Practice room · 01
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
          Mock interview
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
          Rehearse technical answers with syllabus-grounded questions and adaptive follow-ups.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          {!session ? (
            <form onSubmit={start} className="max-w-xl space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Set the interview context</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Questions are retrieved from the matching uploaded syllabus.
                </p>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">Target role</span>
                <input
                  required
                  minLength={2}
                  maxLength={150}
                  value={targetRole}
                  onChange={(event) => setTargetRole(event.target.value)}
                  placeholder="e.g. Backend engineer"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">Syllabus subject tag</span>
                <input
                  required
                  maxLength={100}
                  value={subjectTag}
                  onChange={(event) => setSubjectTag(event.target.value)}
                  placeholder="Use the tag applied to your syllabus PDF"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                />
              </label>
              {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
              <button
                type="submit"
                disabled={busy || !targetRole.trim() || !subjectTag.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Mic2 size={16} />}
                Start interview
              </button>
            </form>
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                    Question {questionNumber}
                  </p>
                  <h2 className="mt-2 text-lg font-semibold leading-7 text-slate-900">
                    {session.question}
                  </h2>
                </div>
                <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-blue-50 text-blue-700">
                  <Mic2 size={20} />
                </div>
              </div>
              <form onSubmit={submitAnswer} className="space-y-3">
                <label htmlFor="interview-answer" className="text-xs font-semibold text-slate-700">
                  Your answer
                </label>
                <textarea
                  id="interview-answer"
                  required
                  maxLength={20_000}
                  rows={7}
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  placeholder="Structure your answer: explain the idea, support it with an example, and mention trade-offs…"
                  className="w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm leading-6 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                />
                {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
                <button
                  type="submit"
                  disabled={busy || !answer.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                  Evaluate answer
                </button>
              </form>
              {evaluation && (
                <section className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid size-11 place-items-center rounded-full bg-white text-lg font-bold text-emerald-700 shadow-sm">
                      {evaluation.score}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-emerald-900">Clarity · accuracy · depth</p>
                      <p className="text-xs text-emerald-700">Score out of 10</p>
                    </div>
                    <BadgeCheck size={19} className="ml-auto text-emerald-600" />
                  </div>
                  <p className="mt-4 text-sm leading-6 text-slate-700">{evaluation.feedback}</p>
                  <div className="mt-4 border-t border-emerald-100 pt-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                      Adaptive follow-up
                    </p>
                    <p className="mt-1 text-sm font-medium leading-6 text-slate-800">
                      {evaluation.next_question}
                    </p>
                  </div>
                </section>
              )}
              <button
                type="button"
                onClick={() => {
                  setSession(null);
                  setEvaluation(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                <RotateCcw size={13} />
                Start a different role
              </button>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">How scoring works</h2>
            <div className="mt-4 space-y-4">
              {[
                ["Clarity", "Organize the answer and explain the core idea plainly."],
                ["Accuracy", "Use syllabus-aligned concepts and precise terminology."],
                ["Depth", "Show reasoning, examples, and awareness of trade-offs."],
              ].map(([label, description], index) => (
                <div key={label} className="flex gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-bold text-slate-600">
                    0{index + 1}
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-slate-800">{label}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-900 p-5 text-white">
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-300">Practice tip</p>
            <p className="mt-2 text-sm leading-6 text-slate-200">
              Use a concrete example to make your reasoning easy to follow. The next question adapts to your answer.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
