"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PanelLeft } from "lucide-react";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { ExamPrepWorkspace } from "@/components/prep/ExamPrepWorkspace";
import { InsightsWorkspace } from "@/components/InsightsWorkspace";
import { InterviewWorkspace } from "@/components/prep/InterviewWorkspace";
import { TutorWorkspace } from "@/components/chat/TutorWorkspace";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";
import { ApiError, clearAccessToken, getAccessToken, api, type User } from "@/lib/api";

export type WorkspaceView = "tutor" | "interview" | "exam" | "insights";

interface ProjectWorkspaceProps {
  initialView: WorkspaceView;
  initialChatId?: string | null;
  startEmpty?: boolean;
}

const VIEW_TITLES: Record<WorkspaceView, string> = {
  tutor: "AI Tutor",
  interview: "Mock Interview",
  exam: "Exam Prep",
  insights: "Insights",
};

export function ProjectWorkspace({
  initialView,
  initialChatId = null,
  startEmpty = false,
}: ProjectWorkspaceProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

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
          setAuthError(
            cause instanceof Error ? cause.message : "Could not verify your session.",
          );
        }
      });
    return () => window.removeEventListener("project-z-auth-expired", handleExpired);
  }, []);

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0E0E10] text-[#F4F4F5]">
        {authError && (
          <p
            role="alert"
            className="fixed left-1/2 top-3 z-50 -translate-x-1/2 rounded-lg border border-amber-400/20 bg-[#1C1C21] px-4 py-2 text-xs text-amber-200 shadow-xl"
          >
            {authError}
          </p>
        )}
        <AuthPanel onAuthenticated={setUser} />
      </div>
    );
  }

  const activeView: WorkspaceView = pathname.startsWith("/interview")
    ? "interview"
    : pathname.startsWith("/exam")
      ? "exam"
      : pathname.startsWith("/insights")
        ? "insights"
        : initialView;
  const chatId = pathname.startsWith("/chat/")
    ? decodeURIComponent(pathname.slice("/chat/".length))
    : initialChatId;
  const emptyTutor = pathname === "/new-chat";
  const learnerName =
    user.name?.trim().split(/\s+/)[0] ||
    user.full_name?.trim().split(/\s+/)[0] ||
    user.email.split("@")[0];

  const logout = () => {
    clearAccessToken();
    setUser(null);
    setAuthError(null);
    router.push("/login");
  };

  return (
    <div className="flex h-dvh min-h-screen overflow-hidden bg-[#0E0E10] text-[#F4F4F5]">
      <WorkspaceSidebar
        user={user}
        activeView={activeView}
        activeChatId={chatId}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onLogout={logout}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-[#27272A] px-4 md:hidden">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open sidebar"
            className="grid size-9 place-items-center rounded-lg text-[#9CA3AF] hover:bg-[#1C1C21] hover:text-[#F4F4F5]"
          >
            <PanelLeft size={18} />
          </button>
          <span className="truncate text-sm font-semibold">{VIEW_TITLES[activeView]}</span>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto bg-[#0E0E10]">
          <div className="mx-auto w-full max-w-[1600px] p-4 sm:p-6 lg:p-8">
            {activeView === "tutor" && (
              <TutorWorkspace
                key={
                  chatId ??
                  (emptyTutor || startEmpty ? "empty-tutor" : "tutor-home")
                }
                learnerName={learnerName}
                initialConversationId={chatId}
                startEmpty={emptyTutor || startEmpty}
              />
            )}
            {activeView === "interview" && <InterviewWorkspace />}
            {activeView === "exam" && <ExamPrepWorkspace />}
            {activeView === "insights" && <InsightsWorkspace />}
          </div>
        </main>
      </div>
    </div>
  );
}
