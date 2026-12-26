const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(
  /\/+$/,
  "",
);

const TOKEN_KEY = "project-z-access-token";

export type ModuleType = "tutor" | "interview" | "exam";
export type MessageRole = "user" | "assistant" | "system";

export interface User {
  id: string;
  email: string;
  name: string;
  plan: string;
  full_name: string | null;
  target_exam: string | null;
  created_at: string;
}

export type ChatMode = "ai_tutor" | "mock_interview" | "exam_prep";
export type ChatGroup = "Today" | "Yesterday" | "Previous 7 Days" | "Older";

export interface SidebarChat {
  id: string;
  title: string;
  mode: ChatMode;
  updated_at: string;
  group: ChatGroup;
}

export interface InsightActivity {
  title: string;
  mode: ChatMode;
  score: number | null;
  timestamp: string;
}

export interface WeakTopic {
  topic: string;
  accuracy_pct: number;
  attempts: number;
}

export interface Insights {
  total_chats: number;
  total_messages: number;
  study_streak_days: number;
  mock_interviews_completed: number;
  avg_mock_score: number;
  exams_completed: number;
  avg_exam_accuracy: number;
  activity_by_mode: Record<ChatMode, number>;
  recent_activity: InsightActivity[];
  weak_topics: WeakTopic[];
  response_sentiment: ResponseSentiment;
}

export interface Conversation {
  id: string;
  user_id: string;
  module_type: ModuleType;
  title: string | null;
  created_at: string;
}

export interface ConversationUpdate {
  title: string;
}

export interface Citation {
  chunk_id?: string;
  document_id?: string;
  title: string;
  subject_tag?: string | null;
  chunk_index?: number;
  similarity?: number;
  source_type?: "past_chat" | "web";
  message_id?: string;
}

export type FeedbackSentiment = "sad" | "neutral" | "happy";

export interface ResponseSentimentCount {
  count: number;
  percentage: number;
}

export interface LowerRating {
  name: string;
  count: number;
  low_rating_percentage: number;
}

export interface ResponseSentiment {
  happy: ResponseSentimentCount;
  neutral: ResponseSentimentCount;
  sad: ResponseSentimentCount;
  lower_rated_modes: LowerRating[];
  lower_rated_topics: LowerRating[];
}

export interface ConversationMessage {
  id: string;
  conversation_id: string;
  parent_id: string | null;
  role: MessageRole;
  content: string;
  citations: Citation[];
  created_at: string;
  needs_fallback_permission: boolean;
  original_query: string | null;
  sources_used: string[];
  source_urls: { title: string; url: string }[];
  feedback_sentiment: FeedbackSentiment | null;
}

export interface SyllabusDocument {
  id: string;
  title: string;
  subject_tag: string | null;
  created_at: string;
  chunk_count: number;
}

export interface RAGSearchResult {
  chunk_id: string;
  document_id: string;
  title: string;
  subject_tag: string | null;
  chunk_index: number;
  chunk_text: string;
  similarity: number;
}

export interface TelemetryEvent {
  message_id: string;
  scroll_depth_pct: number | null;
  dwell_time_ms: number | null;
  followup_clicked: boolean;
}

export interface ConversationEngagement {
  conversation_id: string;
  title: string;
  total_messages_read: number;
  average_scroll_depth_pct: number | null;
  total_dwell_time_ms: number;
  followup_click_rate: number;
}

export interface TelemetrySummary {
  total_messages_read: number;
  average_scroll_depth_pct: number | null;
  total_dwell_time_ms: number;
  followup_click_rate: number;
  conversations: ConversationEngagement[];
}

export interface AdaptiveRecommendation {
  id: string;
  user_id: string;
  source_message_id: string;
  suggested_prompt: string;
  gap_reason: string;
  is_adopted: boolean;
  created_at: string;
}

export interface InterviewStartResponse {
  conversation_id: string;
  question: string;
}

export interface InterviewEvaluation {
  score: number;
  feedback: string;
  next_question: string;
}

export interface InterviewMCQQuestion {
  id: string;
  topic: string;
  prompt: string;
  options: [string, string, string, string];
  correct_option?: number | null;
  rationale?: string | null;
}

export interface InterviewMCQAnswerInput {
  question_id: string;
  selected_option: number;
  confidence: "low" | "medium" | "high";
}

export interface InterviewMCQAnswerReview extends InterviewMCQAnswerInput {
  is_correct: boolean;
  feedback: string;
}

export interface InterviewMCQGeneration {
  id: string;
  target_role: string;
  source_filename: string | null;
  question_count: number;
  questions: InterviewMCQQuestion[];
  created_at: string;
}

export interface InterviewMCQPractice {
  id: string;
  source_filename: string | null;
  target_role: string | null;
  question_count: number;
  questions: InterviewMCQQuestion[];
  answers: InterviewMCQAnswerReview[];
  score_pct: number | null;
  grade: string | null;
  weak_points: string[];
  focus_areas: string[];
  created_at: string;
  completed_at: string | null;
}

export interface ExamQuestion {
  id: string;
  topic: string;
  skill_tag: string;
  question_type: "mcq" | "short_answer";
  prompt: string;
  options: string[] | null;
  source_origin:
    | "Uploaded Material (70%)"
    | "Current Market & Trends (30%)"
    | "Current Market & Trends (100%)";
}

export interface ExamSourceFile {
  id: string;
  filename: string;
  created_at: string;
}

export interface ExamAnswer {
  question_id: string;
  answer: string;
}

export interface ExamEvaluation {
  question_id: string;
  topic: string;
  score: number;
  feedback: string;
}

export interface ExamSet {
  conversation_id: string;
  target_exam: string;
  subject_tag: string;
  question_count: number;
  duration_seconds: number;
  uploaded_question_count: number;
  market_question_count: number;
  questions: ExamQuestion[];
  source_files: ExamSourceFile[];
  created_at: string;
}

export interface ExamResult {
  conversation_id: string;
  target_exam: string;
  subject_tag: string;
  question_count: number;
  duration_seconds: number;
  elapsed_seconds: number | null;
  timed_out: boolean;
  uploaded_question_count: number;
  market_question_count: number;
  source_files: ExamSourceFile[];
  questions: ExamQuestion[];
  answers: ExamAnswer[];
  score_pct: number | null;
  grade: string | null;
  topic_readiness_pct: Record<string, number>;
  evaluations: ExamEvaluation[];
  weak_points: string[];
  focus_areas: string[];
  created_at: string;
  completed_at: string | null;
}

export interface StreamComplete {
  user_message_id: string;
  assistant_message_id: string;
  citations: Citation[];
  needs_fallback_permission: boolean;
  original_query: string | null;
  sources_used: string[];
  source_urls: { title: string; url: string }[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

function setAccessToken(token: string): void {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearAccessToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event("project-z-auth-expired"));
}

function parseErrorMessage(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "detail" in payload
  ) {
    const detail = payload.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((item) =>
          typeof item === "object" && item !== null && "msg" in item
            ? String(item.msg)
            : String(item),
        )
        .join("; ");
    }
    return JSON.stringify(detail);
  }
  return typeof payload === "string" ? payload : "The request failed.";
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  options: { authenticated?: boolean } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const bodyIsFormData =
    typeof FormData !== "undefined" && init.body instanceof FormData;
  if (init.body && !bodyIsFormData && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (options.authenticated !== false) {
    const token = getAccessToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
    });
  } catch (cause) {
    if (cause instanceof TypeError) {
      throw new ApiError(
        `Could not connect to the API at ${API_BASE_URL}. Check that the backend is running and that NEXT_PUBLIC_API_BASE_URL matches its address.`,
        0,
      );
    }
    throw cause;
  }
  const contentType = response.headers.get("content-type") ?? "";
  const payload: unknown = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (response.status === 401) clearAccessToken();
  if (!response.ok) {
    throw new ApiError(parseErrorMessage(payload), response.status);
  }
  return payload as T;
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}

export const api = {
  auth: {
    register: (input: {
      email: string;
      password: string;
      full_name?: string;
      target_exam?: string;
    }) =>
      request<User>(
        "/api/v1/auth/register",
        { method: "POST", body: jsonBody(input) },
        { authenticated: false },
      ),
    login: async (input: { email: string; password: string }) => {
      const response = await request<{ access_token: string; token_type: string }>(
        "/api/v1/auth/login",
        { method: "POST", body: jsonBody(input) },
        { authenticated: false },
      );
      setAccessToken(response.access_token);
      return response;
    },
    me: () => request<User>("/api/v1/auth/me"),
  },
  conversations: {
    list: () => request<Conversation[]>("/api/v1/chat/conversations"),
    create: (input: { module_type: ModuleType; title?: string }) =>
      request<Conversation>("/api/v1/chat/conversations", {
        method: "POST",
        body: jsonBody(input),
      }),
    update: (conversationId: string, input: ConversationUpdate) =>
      request<Conversation>(
        `/api/v1/chat/conversations/${encodeURIComponent(conversationId)}`,
        { method: "PATCH", body: jsonBody(input) },
      ),
    tree: (conversationId: string) =>
      request<ConversationMessage[]>(
        `/api/v1/chat/conversations/${encodeURIComponent(conversationId)}/tree`,
      ),
  },
  chats: {
    list: (search = "") => {
      const query = search ? `?search=${encodeURIComponent(search)}` : "";
      return request<SidebarChat[]>(`/api/v1/chats${query}`);
    },
    create: (input: { mode: ChatMode; title?: string }) =>
      request<SidebarChat>("/api/v1/chats", {
        method: "POST",
        body: jsonBody(input),
      }),
    rename: (chatId: string, title: string) =>
      request<SidebarChat>(
        `/api/v1/chats/${encodeURIComponent(chatId)}`,
        { method: "PATCH", body: jsonBody({ title }) },
      ),
    remove: (chatId: string) =>
      request<void>(`/api/v1/chats/${encodeURIComponent(chatId)}`, {
        method: "DELETE",
      }),
  },
  insights: {
    get: () => request<Insights>("/api/v1/insights"),
  },
  messages: {
    feedback: (messageId: string, sentiment: FeedbackSentiment) =>
      request<{
        message_id: string;
        conversation_id: string;
        sentiment: FeedbackSentiment;
        mode: ChatMode;
        topic: string | null;
        created_at: string;
      }>(`/api/v1/messages/${encodeURIComponent(messageId)}/feedback`, {
        method: "POST",
        body: jsonBody({ sentiment }),
      }),
  },
  rag: {
    upload: (file: File, subjectTag: string, conversationId: string) => {
      const form = new FormData();
      form.append("file", file);
      form.append("conversation_id", conversationId);
      if (subjectTag) form.append("subject_tag", subjectTag);
      return request<SyllabusDocument>(
        "/api/v1/rag/upload",
        { method: "POST", body: form },
      );
    },
    documents: (conversationId: string) =>
      request<SyllabusDocument[]>(
        `/api/v1/rag/documents?conversation_id=${encodeURIComponent(conversationId)}`,
      ),
    removeDocument: (documentId: string) =>
      request<void>(`/api/v1/rag/documents/${encodeURIComponent(documentId)}`, {
        method: "DELETE",
      }),
    search: (input: {
      conversation_id: string;
      query: string;
      subject_tag?: string;
      top_k?: number;
    }) =>
      request<RAGSearchResult[]>("/api/v1/rag/search", {
        method: "POST",
        body: jsonBody(input),
      }),
  },
  telemetry: {
    events: (
      events: TelemetryEvent[],
      options: { keepalive?: boolean } = {},
    ) =>
      request<{ accepted: number; flushed: number; queue_size: number }>(
        "/api/v1/telemetry/events",
        {
          method: "POST",
          body: jsonBody({ events }),
          keepalive: options.keepalive,
        },
      ),
    flush: (options: { keepalive?: boolean } = {}) =>
      request<{ flushed: number }>("/api/v1/telemetry/flush", {
        method: "POST",
        keepalive: options.keepalive,
      }),
    summary: () =>
      request<TelemetrySummary>("/api/v1/telemetry/summary"),
  },
  recommendations: {
    generate: (conversationId: string, explicitRequest = false) =>
      request<AdaptiveRecommendation[]>(
        `/api/v1/recommendations/generate/${encodeURIComponent(conversationId)}`,
        {
          method: "POST",
          body: jsonBody({ explicit_request: explicitRequest }),
        },
      ),
    list: () =>
      request<AdaptiveRecommendation[]>("/api/v1/recommendations"),
    adopt: (recommendationId: string) =>
      request<AdaptiveRecommendation>(
        `/api/v1/recommendations/${encodeURIComponent(recommendationId)}/adopt`,
        { method: "PATCH" },
      ),
  },
  prep: {
    startInterview: (input: { target_role: string; subject_tag: string }) =>
      request<InterviewStartResponse>("/api/v1/prep/interview/start", {
        method: "POST",
        body: jsonBody(input),
      }),
    answerInterview: (conversationId: string, answer: string) =>
      request<InterviewEvaluation>(
        `/api/v1/prep/interview/${encodeURIComponent(conversationId)}/answer`,
        { method: "POST", body: jsonBody({ answer }) },
      ),
    uploadInterviewSource: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return request<{ id: string; source_filename: string }>(
        "/api/v1/prep/interview/mcq/source",
        { method: "POST", body: form },
      );
    },
    removeInterviewSource: (sourceId: string) =>
      request<void>(
        `/api/v1/prep/interview/mcq/source/${encodeURIComponent(sourceId)}`,
        { method: "DELETE" },
      ),
    generateInterviewMCQ: (input: {
      target_role: string;
      question_count: number;
      source_session_id?: string;
    }) =>
      request<InterviewMCQGeneration>(
        "/api/v1/prep/interview/mcq/generate",
        { method: "POST", body: jsonBody(input) },
      ),
    submitInterviewMCQ: (
      practiceId: string,
      answers: InterviewMCQAnswerInput[],
    ) =>
      request<InterviewMCQPractice>(
        `/api/v1/prep/interview/mcq/${encodeURIComponent(practiceId)}/submit`,
        { method: "POST", body: jsonBody({ answers }) },
      ),
    interviewMCQHistory: () =>
      request<InterviewMCQPractice[]>("/api/v1/prep/interview/mcq/history"),
    interviewMCQPractice: (practiceId: string) =>
      request<InterviewMCQPractice>(
        `/api/v1/prep/interview/mcq/${encodeURIComponent(practiceId)}`,
      ),
    deleteInterviewMCQPractice: (practiceId: string) =>
      request<void>(
        `/api/v1/prep/interview/mcq/${encodeURIComponent(practiceId)}`,
        { method: "DELETE" },
      ),
    examFiles: () => request<ExamSourceFile[]>("/api/v1/prep/exam/files"),
    uploadExamFiles: (files: File[]) => {
      const form = new FormData();
      files.forEach((file) => form.append("files", file));
      return request<ExamSourceFile[]>("/api/v1/prep/exam/files", {
        method: "POST",
        body: form,
      });
    },
    removeExamFile: (fileId: string) =>
      request<void>(`/api/v1/prep/exam/files/${encodeURIComponent(fileId)}`, {
        method: "DELETE",
      }),
    examHistory: () =>
      request<ExamResult[]>("/api/v1/prep/exam/history"),
    examAttempt: (attemptId: string) =>
      request<ExamResult>(
        `/api/v1/prep/exam/attempts/${encodeURIComponent(attemptId)}`,
      ),
    deleteExamAttempt: (attemptId: string) =>
      request<void>(
        `/api/v1/prep/exam/history/${encodeURIComponent(attemptId)}`,
        { method: "DELETE" },
      ),
    generateExam: (input: {
      subject_tag: string;
      target_exam: string;
      question_count?: number;
      source_file_ids?: string[];
    }) =>
      request<ExamSet>("/api/v1/prep/exam/generate", {
        method: "POST",
        body: jsonBody(input),
      }),
    submitExam: (input: {
      conversation_id: string;
      answers: { question_id: string; answer: string }[];
      elapsed_seconds: number;
      timed_out: boolean;
    }) =>
      request<ExamResult>("/api/v1/prep/exam/submit", {
        method: "POST",
        body: jsonBody(input),
      }),
  },
};

export async function streamChat(
  conversationId: string,
  input: {
    content: string;
    parent_id?: string | null;
    subject_tag?: string;
    allow_smart_search?: boolean;
  },
  onToken: (token: string) => void,
): Promise<StreamComplete> {
  const headers = new Headers({ "Content-Type": "application/json" });
  const token = getAccessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(
    `${API_BASE_URL}/api/v1/chat/conversations/${encodeURIComponent(conversationId)}/stream`,
    {
      method: "POST",
      headers,
      body: jsonBody(input),
    },
  );
  if (response.status === 401) clearAccessToken();
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => response.statusText);
    throw new ApiError(parseErrorMessage(payload), response.status);
  }
  if (!response.body) {
    throw new ApiError("The chat stream did not provide a response body.", response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let complete: StreamComplete | null = null;
  const handleEvent = (block: string) => {
    let eventName = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return;
    const payload: unknown = JSON.parse(data.join("\n"));
    if (eventName === "token") {
      if (
        typeof payload === "object" &&
        payload !== null &&
        "text" in payload &&
        typeof payload.text === "string"
      ) {
        onToken(payload.text);
      }
    } else if (eventName === "done") {
      complete = payload as StreamComplete;
    } else if (eventName === "error") {
      throw new ApiError(parseErrorMessage(payload), response.status);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      buffer = buffer.replace(/\r\n/g, "\n");
      let separator = buffer.indexOf("\n\n");
      while (separator !== -1) {
        handleEvent(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        separator = buffer.indexOf("\n\n");
      }
      if (done) break;
    }
    if (buffer.trim()) handleEvent(buffer);
  } finally {
    reader.releaseLock();
  }

  if (!complete) {
    throw new ApiError("The chat stream ended without a completion event.", response.status);
  }
  return complete;
}
