"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  CornerUpRight,
  GitBranch,
  LoaderCircle,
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
  type ConversationMessage,
  type FeedbackSentiment,
  type TelemetrySummary,
} from "@/lib/api";

interface TutorWorkspaceProps {
  learnerName: string;
  initialConversationId: string | null;
  startEmpty?: boolean;
}

const STARTER_PROMPTS = [
  "Explain a difficult concept step by step",
  "Give me a worked example",
  "Quiz me on my syllabus",
];

const ACTIVE_TUTOR_CONVERSATION_KEY = "project-z-active-tutor-conversation";

function getStoredConversationId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACTIVE_TUTOR_CONVERSATION_KEY);
}

export function TutorWorkspace({
  learnerName,
  initialConversationId,
  startEmpty = false,
}: TutorWorkspaceProps) {
  const [conversationId, setConversationId] = useState<string | null>(
    initialConversationId,
  );
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [subjectTag, setSubjectTag] = useState("");
  const [branchParentId, setBranchParentId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<Record<string, ReadingMetrics>>({});
  const [followupMessages, setFollowupMessages] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<TelemetrySummary | null>(null);
  const [streamText, setStreamText] = useState("");
  const [loadingList, setLoadingList] = useState(
    !initialConversationId && !startEmpty,
  );
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  const branchParent = messages.find((message) => message.id === branchParentId);

  const refreshSummary = useCallback(async () => {
    try {
      setSummary(await api.telemetry.summary());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load reading analytics.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (!startEmpty && !initialConversationId) {
      api.conversations
        .list()
        .then((result) => {
          if (!active) return;
          const validTutors = result.filter(
            (conversation) => conversation.module_type === "tutor",
          );
          const storedId = getStoredConversationId();
          setConversationId(
            validTutors.find((conversation) => conversation.id === storedId)?.id ??
              validTutors[0]?.id ??
              null,
          );
        })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : "Could not load chats.");
        })
        .finally(() => {
          if (active) setLoadingList(false);
        });
    }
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
  }, [initialConversationId, refreshSummary, startEmpty]);

  useEffect(() => {
    if (conversationId) {
      window.localStorage.setItem(ACTIVE_TUTOR_CONVERSATION_KEY, conversationId);
    }
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId || conversationId !== initialConversationId) return;
    window.requestAnimationFrame(() => messageInputRef.current?.focus());
  }, [conversationId, initialConversationId]);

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

  const sendMessage = useCallback(
    async (
      rawText: string,
      parentOverride?: string | null,
      allowSmartSearch = false,
    ) => {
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
        const latestMessage = messages[messages.length - 1];
        const normalizedConfirmation = content
          .toLowerCase()
          .replace(/[^a-z0-9 ]/g, "")
          .trim();
        const naturalSearchConfirmation =
          latestMessage?.role === "assistant" &&
          latestMessage.needs_fallback_permission &&
          ["yes", "yes please", "please do", "search everywhere", "go ahead", "do that"].includes(
            normalizedConfirmation,
          );
        await streamChat(
          conversationId,
          {
            content,
            parent_id: parentOverride ?? branchParentId,
            subject_tag: subjectTag.trim() || undefined,
            allow_smart_search: allowSmartSearch || naturalSearchConfirmation,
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
        window.dispatchEvent(new Event("project-z-chats-updated"));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The tutor response failed.");
      } finally {
        setStreaming(false);
        setStreamText("");
      }
    },
    [
      branchParentId,
      conversationId,
      messages,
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

  const saveFeedback = useCallback(
    async (messageId: string, sentiment: FeedbackSentiment) => {
      try {
        await api.messages.feedback(messageId, sentiment);
        setMessages((current) =>
          current.map((message) =>
            message.id === messageId
              ? { ...message, feedback_sentiment: sentiment }
              : message,
          ),
        );
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not save your response feedback.",
        );
      }
    },
    [],
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#A5A8FF]">
            Learner workspace
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F4F4F5]">
            Good to see you, {learnerName}
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Ask, explore, and follow your understanding as it develops.
          </p>
        </div>
      </header>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(290px,0.8fr)]">
        <section className="overflow-hidden rounded-2xl border border-[#27272A] bg-[#161618] text-[#F4F4F5]">
          <div className="flex items-center justify-between border-b border-[#27272A] px-5 py-4">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-xl bg-[#222338] text-[#A5A8FF]">
                <Sparkles size={16} />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-[#F4F4F5]">RAG tutor</h2>
                <p className="text-[11px] text-[#9CA3AF]">Syllabus-grounded · dialogue branching on</p>
              </div>
            </div>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-400">
              READY
            </span>
          </div>

          <div className="max-h-[560px] min-h-[310px] space-y-4 overflow-y-auto bg-[#0E0E10] p-4 sm:p-5">
            {messages.length === 0 && !streaming && (
              <div className="grid min-h-[290px] place-items-center">
                <div className="max-w-md text-center">
                  <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[#222338] text-[#A5A8FF]">
                    <Sparkles size={20} />
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-[#F4F4F5]">
                    {conversationId
                      ? "What are you learning today?"
                      : loadingList
                        ? "Loading your chats…"
                        : "Choose a chat or start a new one"}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-[#9CA3AF]">
                    {conversationId
                      ? "Ask a question and Z will ground its explanation in your uploaded syllabus."
                      : "Choose + New Chat in the sidebar to start a conversation. Your tutor conversations and syllabus files stay available when you switch workspace tabs."}
                  </p>
                  {conversationId && (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendMessage(prompt)}
                          className="rounded-full border border-[#2C2C34] bg-[#1C1C21] px-3 py-2 text-[11px] font-medium text-[#E4E4E7] hover:bg-[#23232A] hover:text-[#C4B5FD]"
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
                  onAllowSmartSearch={(query) =>
                    void sendMessage(query, undefined, true)
                  }
                  onFeedback={saveFeedback}
                />
              ) : (
                <div key={message.id} className="flex flex-col items-end">
                  <article
                    onClick={() => setSelectedMessageId(message.id)}
                    className={`max-w-[88%] cursor-pointer rounded-2xl rounded-br-md px-4 py-3 text-sm leading-6 ${
                      selectedMessageId === message.id
                        ? "bg-[#38386B] text-white ring-2 ring-[#6366F1]/40"
                        : "bg-[#23232A] text-[#F4F4F5]"
                    }`}
                  >
                    {message.content}
                  </article>
                  <button
                    type="button"
                    onClick={() => {
                      beginBranch(message.id);
                    }}
                    className="mt-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold text-[#9CA3AF] transition hover:bg-[#23232A] hover:text-[#A5A8FF]"
                  >
                    <CornerUpRight size={12} />
                    Branch from here
                  </button>
                </div>
              ),
            )}
            {streaming && (
              <article className="rounded-2xl border border-[#27272A] bg-[#161618] p-5">
                <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[#A5A8FF]">
                  <LoaderCircle size={14} className="animate-spin" />
                  Z is thinking
                </div>
                <div className="prose prose-invert max-w-none text-sm leading-7">
                  {streamText ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamText}</ReactMarkdown>
                  ) : (
                    <div className="h-5 w-2/3 animate-pulse rounded bg-[#27272A]" />
                  )}
                </div>
              </article>
            )}
            <div ref={transcriptEndRef} />
          </div>

          {error && (
            <div role="alert" className="border-t border-red-500/20 bg-red-500/10 px-5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}
          {branchParent && (
            <div className="flex items-center justify-between gap-3 border-t border-[#6366F1]/20 bg-[#222338] px-5 py-2.5">
              <span className="inline-flex min-w-0 items-center gap-2 text-xs text-[#C4B5FD]">
                <GitBranch size={14} />
                <span className="truncate">
                  New messages will branch from: {branchParent.content.slice(0, 90)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setBranchParentId(null)}
                className="shrink-0 text-[11px] font-semibold text-[#A5A8FF] hover:text-[#C4B5FD]"
              >
                Clear
              </button>
            </div>
          )}
          <form onSubmit={handleSubmit} className="border-t border-[#27272A] bg-[#161618] p-4">
            <div className="mb-2 flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
                <Paperclip size={12} />
                Subject filter
              </label>
              <input
                value={subjectTag}
                onChange={(event) => setSubjectTag(event.target.value)}
                placeholder="optional subject tag"
                className="w-40 border-0 bg-transparent text-xs text-[#E4E4E7] outline-none placeholder:text-[#71717A]"
                maxLength={100}
              />
            </div>
            <div className="flex items-end gap-3 rounded-xl border border-[#2C2C34] bg-[#1C1C21] p-2 pl-3 focus-within:border-[#6366F1] focus-within:ring-1 focus-within:ring-[#6366F1]/40">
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
                className="max-h-32 min-h-12 flex-1 resize-y border-0 bg-transparent py-2 text-sm leading-6 text-[#F4F4F5] outline-none placeholder:text-[#71717A]"
              />
              <button
                type="submit"
                disabled={streaming || !conversationId || !messageText.trim()}
                aria-label="Send message"
                className="grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {streaming ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUp size={17} />}
              </button>
            </div>
            <p className="mt-2 text-center text-[10px] text-[#9CA3AF]">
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
