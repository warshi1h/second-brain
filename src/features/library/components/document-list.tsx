"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DocumentIcon,
  DownloadIcon,
  ExternalLinkIcon,
  RefreshIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { LocalTimestamp } from "@/components/ui/local-timestamp";
import { DeleteDocumentDialog } from "@/features/library/components/delete-document-dialog";
import {
  runSerializedDocumentEmbedding,
  type EmbeddingProgressUpdate,
} from "@/features/library/lib/embed-client";
import { formatFileSize } from "@/lib/documents/validation";
import type {
  DocumentRecord,
  DocumentStatus,
  EmbeddingStatus,
} from "@/types/documents";

interface DocumentListProps {
  readonly documents: readonly DocumentRecord[];
  readonly highlightedDocumentId?: string | null;
  readonly onAuthExpired?: () => void;
}

const STATUS_BADGE_CLASSES: Record<DocumentStatus, string> = {
  ready:
    "border-[var(--status-ready-border)] bg-[var(--status-ready-bg)] text-[var(--status-ready-text)]",
  uploading:
    "border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] text-[var(--accent-cobalt-ink)]",
  processing:
    "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  failed:
    "border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]",
};

const EMBEDDING_BADGE_CLASSES: Record<EmbeddingStatus, string> = {
  ready:
    "border-[var(--accent-citrus-border)] bg-[var(--accent-citrus)] text-[#17243A]",
  pending:
    "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  processing:
    "border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] text-[var(--accent-cobalt-ink)]",
  failed:
    "border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]",
};

const EMBEDDING_STATUS_LABELS: Record<EmbeddingStatus, string> = {
  ready: "Indexed",
  pending: "Not indexed",
  processing: "Indexing...",
  failed: "Embedding failed",
};

export function DocumentList({
  documents,
  highlightedDocumentId = null,
  onAuthExpired,
}: DocumentListProps) {
  const router = useRouter();
  const [pendingDelete, setPendingDelete] = useState<DocumentRecord | null>(
    null,
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionWarning, setActionWarning] = useState<string | null>(null);
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null);
  const [processingDocId, setProcessingDocId] = useState<string | null>(null);
  const [embeddingProgressByDoc, setEmbeddingProgressByDoc] = useState<
    Record<string, EmbeddingProgressUpdate>
  >({});
  const [embeddingDocIds, setEmbeddingDocIds] = useState<readonly string[]>([]);
  const embeddingAbortMapRef = useRef<Map<string, AbortController>>(new Map());

  useEffect(() => {
    const controllers = embeddingAbortMapRef.current;
    return () => {
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
    };
  }, []);

  const handleOpenSignedUrl = async (
    doc: DocumentRecord,
    download: boolean,
  ) => {
    setActionError(null);
    setLoadingDocId(doc.id);

    try {
      const query = download ? "?download=1" : "";
      const response = await fetch(
        `/api/documents/${encodeURIComponent(doc.id)}/download${query}`,
        { cache: "no-store" },
      );
      const payload = (await response.json().catch(() => null)) as {
        url?: string;
        error?: string;
      } | null;

      if (response.status === 401) {
        onAuthExpired?.();
        throw new Error("Your session has expired. Please sign in again.");
      }

      if (!response.ok || !payload?.url) {
        throw new Error(payload?.error ?? "Failed to open document.");
      }

      if (download) {
        const link = document.createElement("a");
        link.href = payload.url;
        link.download = doc.fileName;
        link.rel = "noopener noreferrer";
        document.body.appendChild(link);
        link.click();
        link.remove();
      } else {
        window.open(payload.url, "_blank", "noopener,noreferrer");
      }
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to access this document right now.",
      );
    } finally {
      setLoadingDocId(null);
    }
  };

  const handleProcessDocument = async (doc: DocumentRecord) => {
    setActionError(null);
    setActionWarning(null);
    setProcessingDocId(doc.id);

    try {
      const response = await fetch(
        `/api/documents/${encodeURIComponent(doc.id)}/process`,
        {
          method: "POST",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        extraction?: {
          warning?: string | null;
        };
      } | null;

      if (response.status === 401) {
        onAuthExpired?.();
        setActionError("Your session has expired. Please sign in again.");
        return;
      }

      if (!response.ok) {
        setActionError(
          payload?.error ?? "Failed to extract text from document.",
        );
        router.refresh();
        return;
      }

      if (payload?.extraction?.warning) {
        setActionWarning(`${doc.title}: ${payload.extraction.warning}`);
      }

      router.refresh();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to process this document right now.",
      );
      router.refresh();
    } finally {
      setProcessingDocId(null);
    }
  };

  const handleEmbedDocument = async (doc: DocumentRecord) => {
    setActionError(null);
    setActionWarning(null);
    const controller = new AbortController();
    embeddingAbortMapRef.current.get(doc.id)?.abort();
    embeddingAbortMapRef.current.set(doc.id, controller);
    setEmbeddingDocIds((prev) =>
      prev.includes(doc.id) ? prev : [...prev, doc.id],
    );

    try {
      const result = await runSerializedDocumentEmbedding(doc.id, {
        signal: controller.signal,
        onProgress: (progress) => {
          setEmbeddingProgressByDoc((prev) => ({
            ...prev,
            [doc.id]: progress,
          }));
        },
        onSliceComplete: () => {
          router.refresh();
        },
      });

      if (!result.ok) {
        if (result.aborted) {
          return;
        }
        if (result.status === 401) {
          onAuthExpired?.();
        }
        setActionError(result.error);
      }

      router.refresh();
    } finally {
      if (embeddingAbortMapRef.current.get(doc.id) === controller) {
        embeddingAbortMapRef.current.delete(doc.id);
      }
      setEmbeddingDocIds((prev) => prev.filter((id) => id !== doc.id));
      setEmbeddingProgressByDoc((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) {
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    try {
      const response = await fetch(
        `/api/documents/${encodeURIComponent(pendingDelete.id)}`,
        {
          method: "DELETE",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (response.status === 401) {
        onAuthExpired?.();
        throw new Error("Your session has expired. Please sign in again.");
      }

      if (!response.ok) {
        throw new Error(payload?.error ?? "Failed to delete document.");
      }

      setPendingDelete(null);
      router.refresh();
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Failed to delete document. Please retry.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <section aria-labelledby="library-documents-heading" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2
          id="library-documents-heading"
          className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]"
        >
          Your Documents ({documents.length})
        </h2>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-2.5 text-xs text-[var(--status-error-text)]"
        >
          {actionError}
        </div>
      ) : null}

      {actionWarning ? (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-2.5 text-xs text-[var(--status-warn-text)]"
        >
          <span>{actionWarning}</span>
          <button
            type="button"
            onClick={() => setActionWarning(null)}
            className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {documents.length === 0 ? (
        <EmptyState
          icon="library"
          title="No PDFs uploaded yet"
          description="Upload your first PDF above to store it privately in your Second Brain library."
        />
      ) : (
        <ul className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          {documents.map((doc) => {
            const isExtracting =
              doc.status === "processing" || processingDocId === doc.id;
            const isEmbedding =
              doc.embeddingStatus === "processing" ||
              embeddingDocIds.includes(doc.id);
            const effectiveStatus: DocumentStatus = isExtracting
              ? "processing"
              : doc.status;
            const effectiveEmbeddingStatus: EmbeddingStatus = isEmbedding
              ? "processing"
              : doc.embeddingStatus;
            const isReady = effectiveStatus === "ready";
            const isMutating =
              loadingDocId === doc.id || isExtracting || isEmbedding;
            const needsInitialExtraction =
              effectiveStatus === "ready" && doc.pageCount === null;
            const canProcess =
              (needsInitialExtraction || effectiveStatus === "failed") &&
              !isEmbedding;
            const canEmbed =
              effectiveStatus === "ready" &&
              doc.pageCount !== null &&
              (effectiveEmbeddingStatus === "pending" ||
                effectiveEmbeddingStatus === "failed") &&
              !isExtracting;
            const activeProgress = embeddingProgressByDoc[doc.id];
            const isHighlighted = highlightedDocumentId === doc.id;

            return (
              <li
                key={doc.id}
                id={`document-card-${doc.id}`}
                tabIndex={-1}
                className={`flex flex-col gap-4 p-4 transition-colors focus:outline-none sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                  isHighlighted
                    ? "bg-[var(--bg-periwinkle)] ring-1 ring-inset ring-[var(--accent-cobalt)]/50"
                    : "hover:bg-[var(--bg-surface-muted)]/35"
                }`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <DocumentIcon className="mt-1 h-4 w-4 shrink-0 text-[var(--accent-cobalt)]" />

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-serif text-base font-medium text-[var(--text-ink)]">
                        {doc.title}
                      </p>
                      <span
                        className={`inline-flex items-center rounded px-2 py-0.5 font-mono text-[10px] font-medium capitalize ${STATUS_BADGE_CLASSES[effectiveStatus]}`}
                      >
                        {effectiveStatus}
                      </span>
                      {needsInitialExtraction ? (
                        <span className="inline-flex items-center rounded bg-[var(--status-warn-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--status-warn-text)]">
                          Text not extracted
                        </span>
                      ) : isReady && doc.pageCount !== null ? (
                        <span
                          className={`inline-flex items-center rounded px-2 py-0.5 font-mono text-[10px] font-medium ${EMBEDDING_BADGE_CLASSES[effectiveEmbeddingStatus]}`}
                        >
                          {effectiveEmbeddingStatus === "processing" &&
                          activeProgress
                            ? `Indexing ${activeProgress.processedChunks}/${activeProgress.totalChunks}`
                            : EMBEDDING_STATUS_LABELS[effectiveEmbeddingStatus]}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-[var(--text-subtle)]">
                      <span className="truncate">{doc.fileName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatFileSize(doc.fileSize)}</span>
                      {doc.pageCount !== null ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {doc.pageCount}{" "}
                            {doc.pageCount === 1 ? "page" : "pages"}
                          </span>
                        </>
                      ) : null}
                      {doc.chunkCount !== null ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {doc.chunkCount}{" "}
                            {doc.chunkCount === 1 ? "chunk" : "chunks"}
                          </span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <LocalTimestamp value={doc.createdAt} preset="date" />
                    </div>

                    {effectiveStatus === "failed" && doc.errorMessage ? (
                      <p className="text-xs font-medium text-[var(--status-error-text)]">
                        {doc.errorMessage}
                      </p>
                    ) : null}

                    {isReady &&
                    effectiveEmbeddingStatus === "failed" &&
                    doc.embeddingError ? (
                      <p className="text-xs font-medium text-[var(--status-error-text)]">
                        {doc.embeddingError}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {canProcess ? (
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => handleProcessDocument(doc)}
                      aria-label={
                        effectiveStatus === "failed"
                          ? `Retry extraction for ${doc.title}`
                          : `Extract text for ${doc.title}`
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--status-info-border)] bg-[var(--bg-periwinkle)] px-3 py-1.5 text-xs font-medium text-[var(--accent-cobalt-ink)] transition-colors hover:bg-[var(--bg-periwinkle-strong)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                    >
                      <RefreshIcon className="h-3.5 w-3.5" />
                      <span>
                        {effectiveStatus === "failed"
                          ? "Retry extraction"
                          : "Extract text"}
                      </span>
                    </button>
                  ) : null}

                  {canEmbed ? (
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => handleEmbedDocument(doc)}
                      aria-label={
                        effectiveEmbeddingStatus === "failed"
                          ? `Retry embeddings for ${doc.title}`
                          : `Generate embeddings for ${doc.title}`
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-citrus-border)] bg-[var(--accent-citrus)] px-3 py-1.5 text-xs font-semibold text-[#17243A] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                    >
                      <RefreshIcon className="h-3.5 w-3.5" />
                      <span>
                        {effectiveEmbeddingStatus === "failed"
                          ? "Retry embeddings"
                          : "Generate embeddings"}
                      </span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={!isReady || loadingDocId === doc.id || isExtracting}
                    onClick={() => handleOpenSignedUrl(doc, false)}
                    aria-label={`View ${doc.title}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                  >
                    <ExternalLinkIcon className="h-3.5 w-3.5" />
                    <span>View</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isReady || loadingDocId === doc.id || isExtracting}
                    onClick={() => handleOpenSignedUrl(doc, true)}
                    aria-label={`Download ${doc.title}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                  >
                    <DownloadIcon className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </button>

                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => {
                      setDeleteError(null);
                      setPendingDelete(doc);
                    }}
                    aria-label={`Delete ${doc.title}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-1.5 text-xs font-medium text-[var(--status-error-text)] transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pendingDelete ? (
        <DeleteDocumentDialog
          documentTitle={pendingDelete.title}
          isDeleting={isDeleting}
          errorMessage={deleteError}
          onConfirm={handleConfirmDelete}
          onCancel={() => {
            if (!isDeleting) {
              setPendingDelete(null);
              setDeleteError(null);
            }
          }}
        />
      ) : null}
    </section>
  );
}
