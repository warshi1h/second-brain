"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { DocumentList } from "@/features/library/components/document-list";
import { PdfUploadDropzone } from "@/features/library/components/pdf-upload-dropzone";
import { SemanticSearchPanel } from "@/features/library/components/semantic-search-panel";
import { usePdfUpload } from "@/features/library/hooks/use-pdf-upload";
import type { DocumentRecord } from "@/types/documents";

interface LibraryWorkspaceProps {
  readonly documents: readonly DocumentRecord[];
  readonly indexedKnowledgeCount?: number;
}

export function LibraryWorkspace({
  documents,
  indexedKnowledgeCount,
}: LibraryWorkspaceProps) {
  const [isAuthExpired, setIsAuthExpired] = useState(false);
  const handleAuthExpired = useCallback(() => {
    setIsAuthExpired(true);
  }, []);

  const { uploadState, isUploading, uploadPdf, cancelUpload, resetFeedback } =
    usePdfUpload({ onAuthExpired: handleAuthExpired });
  const [highlightedDocumentId, setHighlightedDocumentId] = useState<
    string | null
  >(null);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current !== null) {
        clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  const handleLocateDocument = useCallback((documentId: string) => {
    setHighlightedDocumentId(documentId);

    if (highlightTimeoutRef.current !== null) {
      clearTimeout(highlightTimeoutRef.current);
    }
    highlightTimeoutRef.current = setTimeout(() => {
      setHighlightedDocumentId((current) =>
        current === documentId ? null : current,
      );
      highlightTimeoutRef.current = null;
    }, 3_500);

    const target = document.getElementById(`document-card-${documentId}`);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.focus({ preventScroll: true });
    }
  }, []);

  return (
    <div className="space-y-8">
      {isAuthExpired ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-xs text-[var(--status-error-text)] sm:text-sm"
        >
          <span>
            Your session has expired. Sign in again to upload, search, or manage your PDFs.
          </span>
          <Link
            href="/login"
            className="rounded border border-[var(--status-error-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--status-error-text)] hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-vermilion)]"
          >
            Sign in
          </Link>
        </div>
      ) : null}

      <PdfUploadDropzone
        uploadState={uploadState}
        isUploading={isUploading}
        onFileSelected={uploadPdf}
        onCancelUpload={cancelUpload}
        onDismissMessage={resetFeedback}
      />

      <SemanticSearchPanel
        documents={documents}
        indexedKnowledgeCount={indexedKnowledgeCount}
        onLocateDocument={handleLocateDocument}
        onAuthExpired={handleAuthExpired}
      />

      <DocumentList
        documents={documents}
        highlightedDocumentId={highlightedDocumentId}
        onAuthExpired={handleAuthExpired}
      />
    </div>
  );
}
