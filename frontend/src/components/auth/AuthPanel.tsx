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
    <main className="grid min-h-screen bg-[#0E0E10] lg:grid-cols-[minmax(0,1.1fr)_minmax(430px,0.9fr)]">
      <section className="relative hidden overflow-hidden border-r border-[#26262B] bg-[#161618] p-12 text-[#F4F4F5] lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div className="absolute -right-36 -top-32 size-[520px] rounded-full border border-[#27272A]" />
        <div className="absolute -right-16 -top-12 size-[360px] rounded-full border border-[#27272A]" />
        <div className="relative z-10 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-[#6366F1] to-[#A855F7]">
            <BookOpen size={20} />
          </span>
          <span className="bg-gradient-to-r from-[#6366F1] to-[#A855F7] bg-clip-text text-lg font-semibold tracking-tight text-transparent">Z</span>
        </div>
        <div className="relative z-10 max-w-xl">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-[#A5A8FF]">
            Learning, made observable
          </p>
          <h1 className="text-5xl font-semibold leading-[1.08] tracking-tight xl:text-6xl">
            Build understanding that lasts.
          </h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-[#9CA3AF]">
            Study from your syllabus, explore every dialogue branch, and see how your learning is progressing.
          </p>
          <div className="mt-10 flex items-center gap-3 text-xs text-[#9CA3AF]">
            <ShieldCheck size={16} className="text-emerald-300" />
            Private learner workspace · Your account data stays yours
          </div>
        </div>
        <p className="relative z-10 text-xs text-[#73737D]">Z · Study intelligence</p>
      </section>

      <section className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-[#6366F1] to-[#A855F7] text-white">
              <BookOpen size={20} />
            </span>
            <span className="bg-gradient-to-r from-[#6366F1] to-[#A855F7] bg-clip-text text-lg font-semibold text-transparent">Z</span>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#A5A8FF]">
            {mode === "login" ? "Welcome back" : "Start learning"}
          </p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#F4F4F5]">
            {mode === "login" ? "Sign in to your workspace" : "Create your learner profile"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#9CA3AF]">
            Continue your syllabus-grounded study sessions.
          </p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === "register" && (
              <>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-[#D4D4D8]">Full name</span>
                  <input
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    maxLength={200}
                    autoComplete="name"
                    placeholder="Your name"
                    className="w-full rounded-xl border border-[#27272A] bg-[#1C1C21] px-3.5 py-3 text-sm text-[#F4F4F5] outline-none transition placeholder:text-[#73737D] focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/15"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-[#D4D4D8]">Target exam (optional)</span>
                  <input
                    value={targetExam}
                    onChange={(event) => setTargetExam(event.target.value)}
                    maxLength={100}
                    placeholder="e.g. GATE, UPSC, or personal goal"
                    className="w-full rounded-xl border border-[#27272A] bg-[#1C1C21] px-3.5 py-3 text-sm text-[#F4F4F5] outline-none transition placeholder:text-[#73737D] focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/15"
                  />
                </label>
              </>
            )}
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[#D4D4D8]">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#27272A] bg-[#1C1C21] px-3.5 py-3 text-sm text-[#F4F4F5] outline-none transition placeholder:text-[#73737D] focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/15"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-[#D4D4D8]">Password</span>
              <input
                type="password"
                required
                minLength={mode === "register" ? 8 : undefined}
                maxLength={128}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
                className="w-full rounded-xl border border-[#27272A] bg-[#1C1C21] px-3.5 py-3 text-sm text-[#F4F4F5] outline-none transition placeholder:text-[#73737D] focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/15"
              />
            </label>
            {error && (
              <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2.5 text-xs leading-5 text-red-300">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || !email.trim() || !password}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#6366F1] to-[#A855F7] px-4 py-3.5 text-sm font-semibold text-white shadow-[0_8px_32px_rgba(99,102,241,0.18)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRight size={16} />}
              {mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-[#9CA3AF]">
            {mode === "login" ? "New to Z?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={() => {
                setMode((current) => (current === "login" ? "register" : "login"));
                setError(null);
              }}
              className="font-semibold text-[#A5A8FF] hover:text-[#C4B5FD]"
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
