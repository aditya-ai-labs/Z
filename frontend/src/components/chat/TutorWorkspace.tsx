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
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  ChevronDown,
  CornerUpRight,
  GitBranch,
  LoaderCircle,
  MessageSquarePlus,
  Paperclip,
  Sparkles,
} from "lucide-react";
import { AnalyticsPanel } from "@/components/observability/AnalyticsPanel";
import { ReadingResponse, type ReadingMetrics } from "@/components/chat/ReadingResponse";
import { RecommendationsPanel } from "@/components/chat/RecommendationsPanel";
import { SyllabusPanel } from "@/components/chat/SyllabusPanel";
import {
  api,
  streamChat,
  type Conversation,
  type ConversationMessage,
  type TelemetrySummary,
} from "@/lib/api";

interface TutorWorkspaceProps {
  learnerName: string;
}

const STARTER_PROMPTS = [
  "Explain a difficult concept step by step",
  "Give me a worked example",
  "Quiz me on my syllabus",
];

const DEFAULT_CONVERSATION_TITLES = new Set([
  "",
  "study dialogue",
  "new chat",
  "untitled",
]);
const ACTIVE_TUTOR_CONVERSATION_KEY = "project-z-active-tutor-conversation";

function getStoredConversationId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACTIVE_TUTOR_CONVERSATION_KEY);
}

function getConversationLabel(conversation: Conversation): string {
  const title = conversation.title?.trim();
  if (title && !DEFAULT_CONVERSATION_TITLES.has(title.toLowerCase())) {
    return title;
  }
  const date = new Date(conversation.created_at);
  const dateLabel = Number.isNaN(date.getTime())
    ? conversation.id.slice(0, 8)
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `Chat · ${dateLabel} · ${conversation.id.slice(0, 4)}`;
}

export function TutorWorkspace({ learnerName }: TutorWorkspaceProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [subjectTag, setSubjectTag] = useState("");
  const [branchParentId, setBranchParentId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<Record<string, ReadingMetrics>>({});
  const [followupMessages, setFollowupMessages] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<TelemetrySummary | null>(null);
  const [streamText, setStreamText] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  const tutorConversations = useMemo(
    () => conversations.filter((conversation) => conversation.module_type === "tutor"),
    [conversations],
  );
  const branchParent = messages.find((message) => message.id === branchParentId);

  const refreshConversations = useCallback(async () => {
    const result = await api.conversations.list();
    setConversations(result);
  }, []);

  const refreshSummary = useCallback(async () => {
    try {
      setSummary(await api.telemetry.summary());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load reading analytics.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.conversations
      .list()
      .then((result) => {
        if (!active) return;
        setConversations(result);
        setConversationId((current) => {
          const validTutors = result.filter(
            (conversation) => conversation.module_type === "tutor",
          );
          if (current && validTutors.some((conversation) => conversation.id === current)) {
            return current;
          }
          const storedId = getStoredConversationId();
          return (
            validTutors.find((conversation) => conversation.id === storedId)?.id ??
            validTutors[0]?.id ??
            null
          );
        });
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load chats.");
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    api.telemetry
      .summary()
      .then((result) => {
        if (active) setSummary(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load reading analytics.");
      });
    return () => {
      active = false;
    };
  }, [refreshSummary]);

  useEffect(() => {
    if (conversationId) {
      window.localStorage.setItem(ACTIVE_TUTOR_CONVERSATION_KEY, conversationId);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    api.conversations
      .tree(conversationId)
      .then((result) => {
        if (!active) return;
        setMessages(result);
        setSelectedMessageId((current) =>
          current && result.some((message) => message.id === current)
            ? current
            : result.slice().reverse().find((message) => message.role === "assistant")?.id ?? null,
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load this chat.");
      });
    return () => {
      active = false;
    };
  }, [conversationId]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streamText]);

  const createConversation = async (): Promise<Conversation> => {
    const conversation = await api.conversations.create({
      module_type: "tutor",
      title: "New chat",
    });
    setConversations((current) => [conversation, ...current]);
    setConversationId(conversation.id);
    setMessages([]);
    setBranchParentId(null);
    setSelectedMessageId(null);
    setLiveMetrics({});
    setFollowupMessages(new Set());
    return conversation;
  };

  const sendMessage = useCallback(
    async (rawText: string, parentOverride?: string | null) => {
      const content = rawText.trim();
      if (!content || streaming) return;
      if (!conversationId) {
        setError("Click New chat to start a conversation before sending a message.");
        return;
      }
      setStreaming(true);
      setStreamText("");
      setError(null);
      try {
        await streamChat(
          conversationId,
          {
            content,
            parent_id: parentOverride ?? branchParentId,
            subject_tag: subjectTag.trim() || undefined,
          },
          (token) => setStreamText((current) => current + token),
        );
        setMessageText("");
        setBranchParentId(null);
        const updatedMessages = await api.conversations.tree(conversationId);
        setMessages(updatedMessages);
        const latestAssistant = [...updatedMessages]
          .reverse()
          .find((message) => message.role === "assistant");
        if (latestAssistant) setSelectedMessageId(latestAssistant.id);
        void refreshSummary();
        await refreshConversations();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The tutor response failed.");
      } finally {
        setStreaming(false);
        setStreamText("");
      }
    },
    [
      branchParentId,
      refreshConversations,
      conversationId,
      refreshSummary,
      streaming,
      subjectTag,
    ],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(messageText);
  };

  const markFollowupClicked = (messageId: string) => {
    setFollowupMessages((current) => new Set(current).add(messageId));
  };

  const recordMetrics = useCallback((messageId: string, metrics: ReadingMetrics) => {
    setLiveMetrics((current) => ({ ...current, [messageId]: metrics }));
  }, []);

  const beginBranch = useCallback((messageId: string) => {
    setSelectedMessageId(messageId);
    setBranchParentId(messageId);
    window.requestAnimationFrame(() => {
      messageInputRef.current?.focus();
      messageInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, []);

  const adoptPrompt = (prompt: string, sourceMessageId: string) => {
    setBranchParentId(sourceMessageId);
    void sendMessage(prompt, sourceMessageId);
  };

  const selectConversation = (event: ChangeEvent<HTMLSelectElement>) => {
    setConversationId(event.target.value || null);
    setMessages([]);
    setSelectedMessageId(null);
    setBranchParentId(null);
    setLiveMetrics({});
    setFollowupMessages(new Set());
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">
            Learner workspace
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
            Good to see you, {learnerName}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Ask, explore, and follow your understanding as it develops.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <select
              value={conversationId ?? ""}
              onChange={selectConversation}
              disabled={loadingList || streaming || tutorConversations.length === 0}
              className="max-w-56 appearance-none rounded-xl border border-slate-200 bg-white py-2.5 pl-3 pr-9 text-xs font-medium text-slate-700 outline-none focus:border-blue-400"
              aria-label="Select chat"
            >
              {tutorConversations.length === 0 && <option value="">No chats yet</option>}
              {tutorConversations.map((conversation) => (
                <option key={conversation.id} value={conversation.id}>
                  {getConversationLabel(conversation)}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
          <button
            type="button"
            aria-label="New chat"
            title="New chat"
            disabled={streaming}
            onClick={() => void createConversation().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not start a chat."))}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <MessageSquarePlus size={15} />
            New chat
          </button>
        </div>
      </header>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(290px,0.8fr)]">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-xl bg-blue-50 text-blue-700">
                <Sparkles size={16} />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">RAG tutor</h2>
                <p className="text-[11px] text-slate-500">Syllabus-grounded · dialogue branching on</p>
              </div>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">
              READY
            </span>
          </div>

          <div className="max-h-[560px] min-h-[310px] space-y-4 overflow-y-auto bg-slate-50/50 p-4 sm:p-5">
            {messages.length === 0 && !streaming && (
              <div className="grid min-h-[290px] place-items-center">
                <div className="max-w-md text-center">
                  <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-700">
                    <Sparkles size={20} />
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-slate-900">
                    {conversationId
                      ? "What are you learning today?"
                      : loadingList
                        ? "Loading your chats…"
                        : "Choose a chat or start a new one"}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-slate-500">
                    {conversationId
                      ? "Ask a question and Z will ground its explanation in your uploaded syllabus."
                      : "Your tutor conversations and syllabus files stay available when you switch workspace tabs."}
                  </p>
                  {conversationId && (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendMessage(prompt)}
                          className="rounded-full border border-slate-200 bg-white px-3 py-2 text-[11px] font-medium text-slate-600 hover:border-blue-200 hover:text-blue-700"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
            {messages.map((message) =>
              message.role === "assistant" ? (
                <ReadingResponse
                  key={message.id}
                  message={message}
                  selected={selectedMessageId === message.id}
                  followupClicked={followupMessages.has(message.id)}
                  onSelect={setSelectedMessageId}
                  onBranch={beginBranch}
                  onFollowupClick={markFollowupClicked}
                  onMetrics={recordMetrics}
                />
              ) : (
                <div key={message.id} className="flex flex-col items-end">
                  <article
                    onClick={() => setSelectedMessageId(message.id)}
                    className={`max-w-[88%] cursor-pointer rounded-2xl rounded-br-md px-4 py-3 text-sm leading-6 ${
                      selectedMessageId === message.id
                        ? "bg-blue-700 text-white ring-2 ring-blue-200"
                        : "bg-slate-900 text-white"
                    }`}
                  >
                    {message.content}
                  </article>
                  <button
                    type="button"
                    onClick={() => {
                      beginBranch(message.id);
                    }}
                    className="mt-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold text-slate-400 transition hover:bg-blue-50 hover:text-blue-700"
                  >
                    <CornerUpRight size={12} />
                    Branch from here
                  </button>
                </div>
              ),
            )}
            {streaming && (
              <article className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-blue-700">
                  <LoaderCircle size={14} className="animate-spin" />
                  Z is thinking
                </div>
                <div className="prose prose-slate max-w-none text-sm leading-7">
                  {streamText ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamText}</ReactMarkdown>
                  ) : (
                    <div className="h-5 w-2/3 animate-pulse rounded bg-slate-100" />
                  )}
                </div>
              </article>
            )}
            <div ref={transcriptEndRef} />
          </div>

          {error && (
            <div role="alert" className="border-t border-rose-100 bg-rose-50 px-5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}
          {branchParent && (
            <div className="flex items-center justify-between gap-3 border-t border-blue-100 bg-blue-50 px-5 py-2.5">
              <span className="inline-flex min-w-0 items-center gap-2 text-xs text-blue-800">
                <GitBranch size={14} />
                <span className="truncate">
                  New messages will branch from: {branchParent.content.slice(0, 90)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setBranchParentId(null)}
                className="shrink-0 text-[11px] font-semibold text-blue-700 hover:text-blue-900"
              >
                Clear
              </button>
            </div>
          )}
          <form onSubmit={handleSubmit} className="border-t border-slate-100 bg-white p-4">
            <div className="mb-2 flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                <Paperclip size={12} />
                Subject filter
              </label>
              <input
                value={subjectTag}
                onChange={(event) => setSubjectTag(event.target.value)}
                placeholder="optional subject tag"
                className="w-40 border-0 bg-transparent text-xs text-slate-600 outline-none placeholder:text-slate-300"
                maxLength={100}
              />
            </div>
            <div className="flex items-end gap-3 rounded-xl border border-slate-200 bg-white p-2 pl-3 shadow-sm focus-within:border-blue-300 focus-within:ring-2 focus-within:ring-blue-50">
              <textarea
                ref={messageInputRef}
                value={messageText}
                onChange={(event) => setMessageText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage(messageText);
                  }
                }}
                placeholder={
                  branchParent
                    ? "Write a follow-up to start this branch…"
                    : "Ask a question about your syllabus…"
                }
                rows={2}
                disabled={streaming || !conversationId}
                className="max-h-32 min-h-12 flex-1 resize-y border-0 bg-transparent py-2 text-sm leading-6 text-slate-800 outline-none placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={streaming || !conversationId || !messageText.trim()}
                aria-label="Send message"
                className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {streaming ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUp size={17} />}
              </button>
            </div>
            <p className="mt-2 text-center text-[10px] text-slate-400">
              {branchParent
                ? "Your next message starts a branch from this point · Enter to send"
                : "Enter to send · Shift + Enter for a new line"}
            </p>
          </form>
        </section>

        <div className="space-y-5">
          <RecommendationsPanel
            conversationId={conversationId}
            messages={messages}
            actionsDisabled={streaming}
            onAdoptPrompt={adoptPrompt}
            onFollowupClick={markFollowupClicked}
          />
          <SyllabusPanel key={conversationId ?? "no-chat"} conversationId={conversationId} />
        </div>
      </div>

      <AnalyticsPanel
        conversationId={conversationId}
        messages={messages}
        summary={summary}
        liveMetrics={liveMetrics}
        selectedMessageId={selectedMessageId}
        onSelectMessage={setSelectedMessageId}
      />
    </div>
  );
}
