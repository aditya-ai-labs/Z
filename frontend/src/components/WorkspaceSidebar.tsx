"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Check,
  ClipboardCheck,
  LogOut,
  MessageSquare,
  Mic,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Search,
  X,
} from "lucide-react";
import { api, type ChatGroup, type SidebarChat, type User } from "@/lib/api";

type WorkspaceView = "tutor" | "interview" | "exam" | "insights";

interface WorkspaceSidebarProps {
  user: User;
  activeView: WorkspaceView;
  activeChatId: string | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}

const CHAT_GROUPS: ChatGroup[] = [
  "Today",
  "Yesterday",
  "Previous 7 Days",
  "Older",
];

const WORKSPACE_LINKS = [
  { href: "/", label: "AI Tutor", view: "tutor", icon: MessageSquare },
  { href: "/interview", label: "Mock Interview", view: "interview", icon: Mic },
  { href: "/exam", label: "Exam Prep", view: "exam", icon: ClipboardCheck },
  { href: "/insights", label: "Insights", view: "insights", icon: BarChart3 },
] as const;

function userInitials(user: User): string {
  const name = user.name?.trim() || user.full_name?.trim() || user.email;
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function WorkspaceSidebar({
  user,
  activeView,
  activeChatId,
  mobileOpen,
  onCloseMobile,
  onLogout,
}: WorkspaceSidebarProps) {
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const chatRequestId = useRef(0);
  const [collapsed, setCollapsed] = useState(false);
  const [chats, setChats] = useState<SidebarChat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [creatingChat, setCreatingChat] = useState(false);
  const [savingChatId, setSavingChatId] = useState<string | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setCollapsed(window.localStorage.getItem("project-z-sidebar-collapsed") === "true");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadChats = useCallback(async (searchTerm = debouncedSearch) => {
    const requestId = ++chatRequestId.current;
    try {
      const result = await api.chats.list(searchTerm);
      if (requestId === chatRequestId.current) {
        setChats(result);
        setError(null);
      }
    } catch (cause) {
      if (requestId === chatRequestId.current) {
        setError(cause instanceof Error ? cause.message : "Could not load chat history.");
      }
    } finally {
      if (requestId === chatRequestId.current) setLoading(false);
    }
  }, [debouncedSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadChats(), 0);
    const handleChatUpdate = () => void loadChats();
    window.addEventListener("project-z-chats-updated", handleChatUpdate);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("project-z-chats-updated", handleChatUpdate);
    };
  }, [loadChats]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      window.localStorage.setItem("project-z-sidebar-collapsed", String(next));
      return next;
    });
    setSearchOpen(false);
  };

  const openChat = () => {
    setSearch("");
    setDebouncedSearch("");
    setSearchOpen(false);
    setMenuChatId(null);
    onCloseMobile();
    void loadChats("");
  };

  const createChat = async () => {
    setCreatingChat(true);
    setError(null);
    try {
      const chat = await api.chats.create({ mode: "ai_tutor" });
      setChats((current) => [chat, ...current.filter((item) => item.id !== chat.id)]);
      onCloseMobile();
      router.push(`/chat/${encodeURIComponent(chat.id)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a new chat.");
    } finally {
      setCreatingChat(false);
    }
  };

  const startRename = (chat: SidebarChat) => {
    setMenuChatId(null);
    setEditingChatId(chat.id);
    setRenameValue(chat.title);
  };

  const cancelRename = () => {
    setEditingChatId(null);
    setRenameValue("");
  };

  const saveRename = async (chat: SidebarChat) => {
    if (savingChatId) return;
    setSavingChatId(chat.id);
    setError(null);
    try {
      const updated = await api.chats.rename(chat.id, renameValue);
      setChats((current) =>
        current.map((item) => (item.id === chat.id ? updated : item)),
      );
      cancelRename();
      window.dispatchEvent(new Event("project-z-chats-updated"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rename this chat.");
    } finally {
      setSavingChatId(null);
    }
  };

  const deleteChat = async (chat: SidebarChat) => {
    setMenuChatId(null);
    if (!window.confirm(`Delete "${chat.title}" and its messages?`)) return;
    setError(null);
    try {
      await api.chats.remove(chat.id);
      setChats((current) => current.filter((item) => item.id !== chat.id));
      if (activeChatId === chat.id) router.push("/new-chat");
      window.dispatchEvent(new Event("project-z-chats-updated"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this chat.");
    }
  };

  const expanded = !collapsed || mobileOpen;

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[260px] shrink-0 flex-col border-r border-[#26262B] bg-[#161618] text-[#F4F4F5] transition-[transform,width] duration-200 md:relative md:z-auto md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "md:w-[68px]" : "md:w-[260px]"}`}
      >
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[#27272A] ${
            expanded ? "justify-between px-4" : "justify-center px-2"
          }`}
        >
          {expanded ? (
            <>
              <Link
                href="/"
                onClick={onCloseMobile}
                className="flex min-w-0 items-center gap-2.5"
                aria-label="Z home"
              >
                <span className="select-none bg-gradient-to-r from-[#6366F1] to-[#A855F7] bg-clip-text text-2xl font-black tracking-[-0.12em] text-transparent drop-shadow-[0_0_12px_rgba(124,131,255,0.35)]">
                  Z
                </span>
                <span className="text-sm font-semibold tracking-tight text-[#F4F4F5]">
                  Study space
                </span>
              </Link>
              <button
                type="button"
                onClick={() => (mobileOpen ? onCloseMobile() : toggleCollapsed())}
                className="grid size-9 shrink-0 place-items-center rounded-lg text-[#9CA3AF] transition hover:bg-[#23232A] hover:text-[#F4F4F5]"
                title={mobileOpen ? "Close sidebar" : "Collapse sidebar"}
                aria-label={mobileOpen ? "Close sidebar" : "Collapse sidebar"}
              >
                <PanelLeft size={17} />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="hidden size-10 place-items-center rounded-lg bg-gradient-to-r from-[#6366F1] to-[#A855F7] bg-clip-text text-2xl font-black tracking-[-0.12em] text-transparent hover:bg-[#23232A] md:grid"
            >
              Z
            </button>
          )}
        </div>

        <div className={`px-3 pt-4 ${expanded ? "" : "md:px-2"}`}>
          <div
            className={`rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] p-px ${
              expanded ? "" : "md:mx-auto md:size-10"
            }`}
          >
            <button
              type="button"
              onClick={() => void createChat()}
              disabled={creatingChat}
              title="New Chat"
              aria-label="New Chat"
              className={`flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#1C1C21] text-sm font-semibold text-[#F4F4F5] transition hover:bg-[#23232A] disabled:cursor-wait disabled:opacity-60 ${
                expanded ? "px-4" : "md:size-full md:px-0"
              }`}
            >
              <Plus size={17} className="shrink-0 text-[#A5A8FF]" />
              <span className={expanded ? "" : "md:hidden"}>New Chat</span>
            </button>
          </div>
        </div>

        <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <section aria-label="Workspace navigation">
            {expanded && (
              <h2 className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#73737D]">
                Workspace
              </h2>
            )}
            <nav className="space-y-1">
              {WORKSPACE_LINKS.map(({ href, label, view, icon: Icon }) => {
                const selected = activeView === view;
                return (
                  <Link
                    key={view}
                    href={href}
                    onClick={onCloseMobile}
                    title={expanded ? undefined : label}
                    aria-current={selected ? "page" : undefined}
                    className={`group flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition ${
                      selected
                        ? "bg-[#222338] text-[#F4F4F5]"
                        : "text-[#9CA3AF] hover:bg-[#1C1C21] hover:text-[#F4F4F5]"
                    } ${expanded ? "" : "md:justify-center md:px-0"}`}
                  >
                    <Icon
                      size={17}
                      className={`shrink-0 ${
                        selected ? "text-[#8B5CF6]" : "text-[#9CA3AF] group-hover:text-[#D4D4D8]"
                      }`}
                    />
                    <span className={expanded ? "min-w-0 flex-1 truncate" : "md:hidden"}>
                      {label}
                    </span>
                    {selected && (
                      <span
                        className={`size-1.5 shrink-0 rounded-full bg-gradient-to-r from-[#7C83FF] to-[#8B5CF6] shadow-[0_0_9px_rgba(124,131,255,0.7)] ${
                          expanded ? "" : "md:hidden"
                        }`}
                      />
                    )}
                  </Link>
                );
              })}
            </nav>
          </section>

          {expanded ? (
            <section className="mt-7" aria-label="Recent chats">
              <div className="mb-2 flex h-6 items-center justify-between px-3">
                <h2 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#73737D]">
                  Recent chats
                </h2>
                <button
                  type="button"
                  aria-label={searchOpen ? "Close chat search" : "Search chats"}
                  title="Search chats"
                  onClick={() => setSearchOpen((open) => !open)}
                  className="grid size-7 place-items-center rounded-lg text-[#85858F] transition hover:bg-[#23232A] hover:text-[#F4F4F5]"
                >
                  <Search size={15} />
                </button>
              </div>
              {searchOpen && (
                <div className="mb-3 flex h-9 items-center gap-2 rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 focus-within:border-[#6366F1]/60">
                  <Search size={14} className="shrink-0 text-[#73737D]" />
                  <input
                    ref={searchInputRef}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setSearch("");
                        setSearchOpen(false);
                      }
                    }}
                    placeholder="Search chats"
                    aria-label="Search chats"
                    className="min-w-0 flex-1 bg-transparent text-xs text-[#F4F4F5] outline-none placeholder:text-[#73737D]"
                  />
                  <button
                    type="button"
                    aria-label="Close chat search"
                    onClick={() => {
                      setSearch("");
                      setSearchOpen(false);
                    }}
                    className="text-[#73737D] hover:text-[#F4F4F5]"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {loading ? (
                <div className="space-y-2 px-1" aria-label="Loading chat history">
                  {[0, 1, 2, 3].map((item) => (
                    <div key={item} className="h-8 animate-pulse rounded-lg bg-[#1C1C21]">
                      <span className="sr-only">Loading chat</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-4">
                  {CHAT_GROUPS.map((group) => {
                    const groupChats = chats.filter((chat) => chat.group === group);
                    if (groupChats.length === 0) return null;
                    return (
                      <div key={group}>
                        <h3 className="mb-1 px-3 text-[10px] font-medium text-[#73737D]">
                          {group}
                        </h3>
                        <ul className="space-y-0.5">
                          {groupChats.map((chat) => {
                            const active = activeChatId === chat.id;
                            const editing = editingChatId === chat.id;
                            return (
                              <li
                                key={chat.id}
                                className={`group relative flex h-9 items-center rounded-lg px-2 transition ${
                                  active
                                    ? "bg-[#222338] text-[#F4F4F5]"
                                    : "text-[#9CA3AF] hover:bg-[#1C1C21] hover:text-[#E4E4E7]"
                                }`}
                              >
                                {editing ? (
                                  <form
                                    className="flex min-w-0 flex-1 items-center gap-1"
                                    onSubmit={(event) => {
                                      event.preventDefault();
                                      void saveRename(chat);
                                    }}
                                  >
                                    <input
                                      autoFocus
                                      value={renameValue}
                                      maxLength={120}
                                      aria-label={`Rename ${chat.title}`}
                                      onChange={(event) => setRenameValue(event.target.value)}
                                      onKeyDown={(event) => {
                                        if (event.key === "Escape") {
                                          event.preventDefault();
                                          cancelRename();
                                        }
                                      }}
                                      className="min-w-0 flex-1 rounded-md border border-[#6366F1]/60 bg-[#1C1C21] px-2 py-1 text-xs text-[#F4F4F5] outline-none"
                                    />
                                    <button
                                      type="submit"
                                      disabled={savingChatId === chat.id}
                                      aria-label="Save chat title"
                                      className="grid size-6 shrink-0 place-items-center rounded-md text-[#A5A8FF] hover:bg-[#23232A]"
                                    >
                                      <Check size={14} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={cancelRename}
                                      aria-label="Cancel rename"
                                      className="grid size-6 shrink-0 place-items-center rounded-md text-[#85858F] hover:bg-[#23232A] hover:text-[#F4F4F5]"
                                    >
                                      <X size={14} />
                                    </button>
                                  </form>
                                ) : (
                                  <>
                                    <Link
                                      href={`/chat/${encodeURIComponent(chat.id)}`}
                                      onClick={openChat}
                                      title={chat.title}
                                      className="min-w-0 flex-1 truncate pr-1 text-xs"
                                    >
                                      {chat.title}
                                    </Link>
                                    <button
                                      type="button"
                                      aria-label={`More actions for ${chat.title}`}
                                      aria-expanded={menuChatId === chat.id}
                                      onClick={() =>
                                        setMenuChatId((current) =>
                                          current === chat.id ? null : chat.id,
                                        )
                                      }
                                      className={`grid size-7 shrink-0 place-items-center rounded-md text-[#85858F] transition hover:bg-[#2B2B33] hover:text-[#F4F4F5] ${
                                        active
                                          ? "opacity-100"
                                          : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                                      }`}
                                    >
                                      <MoreHorizontal size={16} />
                                    </button>
                                    {menuChatId === chat.id && (
                                      <div className="absolute right-1 top-8 z-20 w-36 rounded-xl border border-[#2B2B33] bg-[#1C1C21] p-1.5 shadow-xl shadow-black/30">
                                        <button
                                          type="button"
                                          onClick={() => startRename(chat)}
                                          className="w-full rounded-lg px-2.5 py-2 text-left text-xs text-[#E4E4E7] hover:bg-[#23232A]"
                                        >
                                          Rename
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void deleteChat(chat)}
                                          className="w-full rounded-lg px-2.5 py-2 text-left text-xs text-[#FCA5A5] hover:bg-red-500/15 hover:text-red-400"
                                        >
                                          Delete
                                        </button>
                                      </div>
                                    )}
                                  </>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                  {chats.length === 0 && (
                    <p className="px-3 py-2 text-xs leading-5 text-[#73737D]">
                      {debouncedSearch
                        ? "No matching chats."
                        : "Your recent chats will appear here."}
                    </p>
                  )}
                </div>
              )}
              {error && (
                <div role="alert" className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-[11px] leading-4 text-red-300">
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => void loadChats()}
                    className="mt-1 font-semibold text-red-200 underline underline-offset-2"
                  >
                    Retry
                  </button>
                </div>
              )}
            </section>
          ) : (
            <div className="mt-4 hidden justify-center md:flex">
              <button
                type="button"
                aria-label="Search chats"
                title="Search chats"
                onClick={() => {
                  setCollapsed(false);
                  window.localStorage.setItem("project-z-sidebar-collapsed", "false");
                  setSearchOpen(true);
                }}
                className="grid size-7 place-items-center rounded-lg text-[#85858F] transition hover:bg-[#23232A] hover:text-[#F4F4F5]"
              >
                <Search size={15} />
              </button>
            </div>
          )}
        </div>

        <div
          className={`mt-auto shrink-0 ${
            expanded
              ? "border-t border-[#27272A] p-3"
              : "px-2 pb-8 pt-4 md:border-t-0 md:pb-10"
          }`}
        >
          <div
            className={`flex min-w-0 items-center gap-3 rounded-xl p-2 ${
              expanded
                ? "bg-[#1C1C21]"
                : "md:flex-col md:items-center md:gap-3 md:bg-transparent md:p-0 md:pb-4"
            }`}
          >
            <button
              type="button"
              onClick={onLogout}
              title="Log out"
              aria-label="Log out"
              className="order-3 grid size-8 shrink-0 place-items-center rounded-lg text-[#85858F] transition hover:bg-red-500/15 hover:text-red-400 md:order-1"
            >
              <LogOut size={15} />
            </button>
            <span
              title={user.name || user.full_name || user.email}
              aria-label={user.name || user.full_name || user.email}
              className="order-1 grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#6366F1] to-[#A855F7] text-[11px] font-bold text-white shadow-[0_0_14px_rgba(99,102,241,0.2)] md:order-2"
            >
              {userInitials(user)}
            </span>
            <div className={`min-w-0 flex-1 ${expanded ? "order-2" : "md:hidden"}`}>
              <p className="truncate text-xs font-semibold uppercase text-[#F4F4F5]">
                {user.name || user.full_name || user.email}
              </p>
              <p className="truncate text-[10px] text-[#9CA3AF]">
                {user.plan || "Free Plan"}
              </p>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
