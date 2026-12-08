"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DocumentIcon,
  DownloadIcon,
  ExternalLinkIcon,
  RefreshIcon,
  TrashIcon,
} from "@/components/ui/icons";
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
}

const STATUS_BADGE_CLASSES: Record<DocumentStatus, string> = {
  ready: "border-emerald-500/25 bg-emerald-500/10 text-emerald-300",
  uploading: "border-indigo-500/25 bg-indigo-500/10 text-indigo-300",
  processing: "border-amber-500/25 bg-amber-500/10 text-amber-300",
  failed: "border-rose-500/25 bg-rose-500/10 text-rose-300",
};

const EMBEDDING_BADGE_CLASSES: Record<EmbeddingStatus, string> = {
  ready: "border-sky-500/25 bg-sky-500/10 text-sky-300",
  pending: "border-amber-500/25 bg-amber-500/10 text-amber-300",
  processing: "border-indigo-500/25 bg-indigo-500/10 text-indigo-300",
  failed: "border-rose-500/25 bg-rose-500/10 text-rose-300",
};

const EMBEDDING_STATUS_LABELS: Record<EmbeddingStatus, string> = {
  ready: "Indexed",
  pending: "Not indexed",
  processing: "Indexing...",
  failed: "Embedding failed",
};

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function DocumentList({
  documents,
  highlightedDocumentId = null,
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
      const payload = (await response.json()) as {
        url?: string;
        error?: string;
      };

      if (!response.ok || !payload.url) {
        throw new Error(payload.error ?? "Failed to open document.");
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
      const payload = (await response.json()) as {
        error?: string;
        extraction?: {
          warning?: string | null;
        };
      };

      if (!response.ok) {
        setActionError(
          payload.error ?? "Failed to extract text from document.",
        );
        router.refresh();
        return;
      }

      if (payload.extraction?.warning) {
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
    setEmbeddingDocIds((prev) =>
      prev.includes(doc.id) ? prev : [...prev, doc.id],
    );

    try {
      const result = await runSerializedDocumentEmbedding(doc.id, {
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
        setActionError(result.error);
      }

      router.refresh();
    } finally {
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
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Failed to delete document.");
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
          className="text-sm font-semibold tracking-tight text-zinc-200"
        >
          Your Documents ({documents.length})
        </h2>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200"
        >
          {actionError}
        </div>
      ) : null}

      {actionWarning ? (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
        >
          <span>{actionWarning}</span>
          <button
            type="button"
            onClick={() => setActionWarning(null)}
            className="shrink-0 font-medium text-amber-300 hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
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
        <ul className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/50">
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
                    ? "bg-indigo-500/10 ring-1 ring-inset ring-indigo-400/50"
                    : ""
                }`}
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-indigo-400">
                    <DocumentIcon className="h-4 w-4" />
                  </span>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-zinc-100">
                        {doc.title}
                      </p>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${STATUS_BADGE_CLASSES[effectiveStatus]}`}
                      >
                        {effectiveStatus}
                      </span>
                      {needsInitialExtraction ? (
                        <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                          Text not extracted
                        </span>
                      ) : isReady && doc.pageCount !== null ? (
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${EMBEDDING_BADGE_CLASSES[effectiveEmbeddingStatus]}`}
                        >
                          {effectiveEmbeddingStatus === "processing" &&
                          activeProgress
                            ? `Indexing ${activeProgress.processedChunks}/${activeProgress.totalChunks}`
                            : EMBEDDING_STATUS_LABELS[effectiveEmbeddingStatus]}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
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
                      <span>
                        {DATE_FORMATTER.format(new Date(doc.createdAt))}
                      </span>
                    </div>

                    {effectiveStatus === "failed" && doc.errorMessage ? (
                      <p className="text-xs text-rose-400">
                        {doc.errorMessage}
                      </p>
                    ) : null}

                    {isReady &&
                    effectiveEmbeddingStatus === "failed" &&
                    doc.embeddingError ? (
                      <p className="text-xs text-rose-400">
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-300 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 transition-colors hover:border-sky-400/50 hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
                  >
                    <ExternalLinkIcon className="h-3.5 w-3.5" />
                    <span>View</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isReady || loadingDocId === doc.id || isExtracting}
                    onClick={() => handleOpenSignedUrl(doc, true)}
                    aria-label={`Download ${doc.title}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:border-rose-400/50 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
