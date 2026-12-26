"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { BookOpen, FileUp, LoaderCircle, Search, X } from "lucide-react";
import { api, type RAGSearchResult, type SyllabusDocument } from "@/lib/api";

interface SyllabusPanelProps {
  conversationId: string | null;
}

export function SyllabusPanel({ conversationId }: SyllabusPanelProps) {
  const [documents, setDocuments] = useState<SyllabusDocument[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [subjectTag, setSubjectTag] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RAGSearchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [removingDocumentId, setRemovingDocumentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!conversationId) return;

    let active = true;
    api.rag.documents(conversationId)
      .then((result) => {
        if (active) setDocuments(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load syllabi.");
      });
    return () => {
      active = false;
    };
  }, [conversationId]);

  const clearSelectedFile = () => {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || !conversationId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const document = await api.rag.upload(file, subjectTag.trim(), conversationId);
      setDocuments((current) => [document, ...current]);
      clearSelectedFile();
      setNotice(`${document.title} added · ${document.chunk_count} searchable sections`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Syllabus upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const search = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!query.trim() || !conversationId) return;
    setBusy(true);
    setError(null);
    try {
      setResults(
        await api.rag.search({
          conversation_id: conversationId,
          query: query.trim(),
          subject_tag: subjectTag.trim() || undefined,
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Syllabus search failed.");
    } finally {
      setBusy(false);
    }
  };

  const removeDocument = async (document: SyllabusDocument) => {
    setRemovingDocumentId(document.id);
    setError(null);
    setNotice(null);
    try {
      await api.rag.removeDocument(document.id);
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      setResults((current) => current.filter((item) => item.document_id !== document.id));
      setNotice(`${document.title} removed from this chat.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove this syllabus.");
    } finally {
      setRemovingDocumentId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-[#27272A] bg-[#161618] p-5 text-[#F4F4F5]">
      <div className="flex items-center gap-2">
        <BookOpen size={16} className="text-[#A5A8FF]" />
        <h2 className="text-sm font-semibold text-[#F4F4F5]">Syllabus library</h2>
      </div>
      {!conversationId && (
        <p className="mt-3 text-xs leading-5 text-[#9CA3AF]">
          Start a chat to add a syllabus. Files are kept separate for each chat.
        </p>
      )}
      <form onSubmit={upload} className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
            PDF syllabus
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            disabled={!conversationId || busy}
            className="block w-full rounded-lg border border-dashed border-[#2C2C34] bg-[#1C1C21] px-3 py-2 text-xs text-[#9CA3AF] file:mr-3 file:rounded-lg file:border-0 file:bg-[#23232A] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#C4B5FD] hover:file:bg-[#2C2C34]"
          />
        </label>
        {file && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#6366F1]/25 bg-[#222338] px-3 py-2">
            <span className="truncate text-xs font-medium text-[#E4E4E7]">{file.name}</span>
            <button
              type="button"
              onClick={clearSelectedFile}
              aria-label={`Clear selected file ${file.name}`}
              title="Clear selected file"
              className="grid size-6 shrink-0 place-items-center rounded-md text-[#A5A8FF] hover:bg-[#2C2C34]"
            >
              <X size={14} />
            </button>
          </div>
        )}
        <input
          value={subjectTag}
          onChange={(event) => setSubjectTag(event.target.value)}
          placeholder="Subject tag (e.g. mathematics)"
          maxLength={100}
          disabled={!conversationId || busy}
          className="w-full rounded-lg border border-[#2C2C34] bg-[#1C1C21] px-3 py-2 text-xs text-[#F4F4F5] outline-none placeholder:text-[#71717A] transition focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/40"
        />
        <button
          type="submit"
          disabled={!conversationId || !file || busy}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] px-3 py-2.5 text-xs font-semibold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <LoaderCircle size={14} className="animate-spin" /> : <FileUp size={14} />}
          Upload and index
        </button>
      </form>

      <form onSubmit={search} className="mt-5 border-t border-[#27272A] pt-4">
        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
          Search syllabus
        </label>
        <div className="flex gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ask about a topic…"
            disabled={!conversationId || busy}
            className="min-w-0 flex-1 rounded-lg border border-[#2C2C34] bg-[#1C1C21] px-3 py-2 text-xs text-[#F4F4F5] outline-none placeholder:text-[#71717A] focus:border-[#6366F1] focus:ring-1 focus:ring-[#6366F1]/40"
          />
          <button
            type="submit"
            disabled={!conversationId || busy || !query.trim()}
            aria-label="Search syllabus"
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-r from-[#6366F1] to-[#8B5CF6] text-white hover:brightness-110 disabled:opacity-50"
          >
            {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Search size={15} />}
          </button>
        </div>
      </form>
      {error && <p role="alert" className="mt-3 text-xs text-red-300">{error}</p>}
      {notice && <p role="status" className="mt-3 text-xs text-emerald-400">{notice}</p>}

      {results.length > 0 && (
        <div className="mt-4 space-y-2">
          {results.map((result) => (
            <article key={result.chunk_id} className="rounded-lg bg-[#1C1C21] p-3">
              <p className="text-[11px] font-semibold text-[#E4E4E7]">{result.title}</p>
              <p className="mt-1 line-clamp-3 text-xs leading-5 text-[#9CA3AF]">
                {result.chunk_text}
              </p>
            </article>
          ))}
        </div>
      )}
      <div className="mt-5 border-t border-[#27272A] pt-4">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
          Indexed documents · {documents.length}
        </p>
        <ul className="space-y-2">
          {documents.map((document) => (
            <li
              key={document.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-[#27272A] bg-[#1C1C21] px-2.5 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-xs text-[#E4E4E7]" title={document.title}>
                  {document.title}
                </p>
                <p className="mt-0.5 text-[10px] text-[#9CA3AF]">
                  {document.subject_tag ?? "general"} · {document.chunk_count} sections
                </p>
              </div>
              <button
                type="button"
                onClick={() => void removeDocument(document)}
                disabled={removingDocumentId === document.id}
                aria-label={`Remove ${document.title}`}
                title="Remove syllabus from this chat"
                className="grid size-7 shrink-0 place-items-center rounded-md text-[#9CA3AF] hover:bg-red-500/15 hover:text-red-400 disabled:opacity-40"
              >
                {removingDocumentId === document.id
                  ? <LoaderCircle size={14} className="animate-spin" />
                  : <X size={14} />}
              </button>
            </li>
          ))}
          {documents.length === 0 && (
            <li className="text-xs text-[#9CA3AF]">
              {conversationId
                ? "No syllabus files in this chat yet."
                : "Start a chat to add a syllabus."}
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}
