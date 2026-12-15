"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, BookOpen, LoaderCircle, ShieldCheck } from "lucide-react";
import { api, type User } from "@/lib/api";

interface AuthPanelProps {
  onAuthenticated: (user: User) => void;
}

export function AuthPanel({ onAuthenticated }: AuthPanelProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [targetExam, setTargetExam] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "register") {
        await api.auth.register({
          email: email.trim(),
          password,
          full_name: fullName.trim() || undefined,
          target_exam: targetExam.trim() || undefined,
        });
      }
      await api.auth.login({ email: email.trim(), password });
      onAuthenticated(await api.auth.me());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-screen bg-[#f6f8fc] lg:grid-cols-[minmax(0,1.1fr)_minmax(430px,0.9fr)]">
      <section className="relative hidden overflow-hidden bg-[#101b36] p-12 text-white lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div className="absolute -right-36 -top-32 size-[520px] rounded-full border border-white/10" />
        <div className="absolute -right-16 -top-12 size-[360px] rounded-full border border-white/10" />
        <div className="relative z-10 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-blue-500">
            <BookOpen size={20} />
          </span>
          <span className="text-lg font-semibold tracking-tight">Z</span>
        </div>
        <div className="relative z-10 max-w-xl">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-blue-300">
            Learning, made observable
          </p>
          <h1 className="text-5xl font-semibold leading-[1.08] tracking-tight xl:text-6xl">
            Build understanding that lasts.
          </h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-slate-300">
            Study from your syllabus, explore every dialogue branch, and see how your learning is progressing.
          </p>
          <div className="mt-10 flex items-center gap-3 text-xs text-slate-300">
            <ShieldCheck size={16} className="text-emerald-300" />
            Private learner workspace · Your account data stays yours
          </div>
        </div>
        <p className="relative z-10 text-xs text-slate-500">Z · Study intelligence</p>
      </section>

      <section className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-blue-600 text-white">
              <BookOpen size={20} />
            </span>
            <span className="text-lg font-semibold text-slate-900">Z</span>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">
            {mode === "login" ? "Welcome back" : "Start learning"}
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            {mode === "login" ? "Sign in to your workspace" : "Create your learner profile"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Continue your syllabus-grounded study sessions.
          </p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === "register" && (
              <>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">Full name</span>
                  <input
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    maxLength={200}
                    autoComplete="name"
                    placeholder="Your name"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700">Target exam (optional)</span>
                  <input
                    value={targetExam}
                    onChange={(event) => setTargetExam(event.target.value)}
                    maxLength={100}
                    placeholder="e.g. GATE, UPSC, or personal goal"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                  />
                </label>
              </>
            )}
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Password</span>
              <input
                type="password"
                required
                minLength={mode === "register" ? 8 : undefined}
                maxLength={128}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
              />
            </label>
            {error && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2.5 text-xs leading-5 text-rose-700">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || !email.trim() || !password}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRight size={16} />}
              {mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            {mode === "login" ? "New to Z?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={() => {
                setMode((current) => (current === "login" ? "register" : "login"));
                setError(null);
              }}
              className="font-semibold text-blue-700 hover:text-blue-900"
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
