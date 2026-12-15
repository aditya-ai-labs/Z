"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  BrainCircuit,
  ChartNoAxesCombined,
  LogOut,
  Mic2,
  PanelTop,
} from "lucide-react";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { ExamPrepWorkspace } from "@/components/prep/ExamPrepWorkspace";
import { InterviewWorkspace } from "@/components/prep/InterviewWorkspace";
import { TutorWorkspace } from "@/components/chat/TutorWorkspace";
import { ApiError, clearAccessToken, getAccessToken, api, type User } from "@/lib/api";

type WorkspaceView = "tutor" | "interview" | "exam";

interface ProjectWorkspaceProps {
  initialView: WorkspaceView;
}

const navigation: { href: string; label: string; view: WorkspaceView; icon: typeof BookOpen }[] = [
  { href: "/", label: "Tutor & insights", view: "tutor", icon: PanelTop },
  { href: "/interview", label: "Mock interview", view: "interview", icon: Mic2 },
  { href: "/exam", label: "Exam prep", view: "exam", icon: BrainCircuit },
];

export function ProjectWorkspace({ initialView }: ProjectWorkspaceProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const handleExpired = () => {
      setUser(null);
      setAuthError("Your session expired. Sign in again to continue.");
    };
    window.addEventListener("project-z-auth-expired", handleExpired);
    if (!getAccessToken()) {
      return () => window.removeEventListener("project-z-auth-expired", handleExpired);
    }
    api.auth
      .me()
      .then(setUser)
      .catch((cause: unknown) => {
        if (!(cause instanceof ApiError) || cause.status !== 401) {
          setAuthError(cause instanceof Error ? cause.message : "Could not verify your session.");
        }
      })
    return () => window.removeEventListener("project-z-auth-expired", handleExpired);
  }, []);

  if (!user) {
    return (
      <div>
        {authError && (
          <p className="fixed left-1/2 top-3 z-50 -translate-x-1/2 rounded-lg bg-amber-50 px-4 py-2 text-xs text-amber-800 shadow">
            {authError}
          </p>
        )}
        <AuthPanel onAuthenticated={setUser} />
      </div>
    );
  }

  const activeView =
    pathname === "/interview" ? "interview" : pathname === "/exam" ? "exam" : initialView;
  const learnerName = user.full_name?.trim().split(/\s+/)[0] || user.email.split("@")[0];
  const ActiveIcon = navigation.find((item) => item.view === activeView)?.icon ?? PanelTop;

  return (
    <main className="min-h-screen bg-[#f6f8fc]">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-5 px-4 py-3.5 sm:px-7">
          <Link href="/" className="flex shrink-0 items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-blue-600 text-white shadow-sm">
              <BookOpen size={18} />
            </span>
            <span className="text-sm font-bold tracking-tight text-slate-900">Z</span>
          </Link>
          <nav className="flex items-center gap-1 rounded-xl bg-slate-100 p-1" aria-label="Workspace">
            {navigation.map(({ href, label, view, icon: Icon }) => (
              <Link
                key={view}
                href={href}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  activeView === view
                    ? "bg-white text-blue-700 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon size={14} />
                <span className="hidden sm:inline">{label}</span>
              </Link>
            ))}
          </nav>
          <div className="flex min-w-0 items-center gap-3">
            <div className="hidden min-w-0 text-right sm:block">
              <p className="truncate text-xs font-semibold text-slate-800">
                {user.full_name || user.email}
              </p>
              <p className="truncate text-[10px] text-slate-400">
                {user.target_exam || "Learner profile"}
              </p>
            </div>
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-50 text-xs font-bold uppercase text-blue-700">
              {(user.full_name || user.email).slice(0, 1)}
            </span>
            <button
              type="button"
              title="Sign out"
              onClick={() => {
                clearAccessToken();
                setUser(null);
                setAuthError(null);
              }}
              className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-7 sm:py-8">
        {activeView === "tutor" && <TutorWorkspace learnerName={learnerName} />}
        {activeView === "interview" && <InterviewWorkspace />}
        {activeView === "exam" && <ExamPrepWorkspace />}
      </div>
      <footer className="mx-auto flex max-w-[1500px] items-center justify-between px-4 pb-6 text-[10px] text-slate-400 sm:px-7">
        <span className="inline-flex items-center gap-1.5">
          <ChartNoAxesCombined size={12} />
          Study intelligence · learning is a process
        </span>
        <span>{user.target_exam ? `Focused on ${user.target_exam}` : "Personal learning space"}</span>
        <ActiveIcon size={13} className="hidden sm:block" />
      </footer>
    </main>
  );
}
