"use client";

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
  const { uploadState, isUploading, uploadPdf, cancelUpload, resetFeedback } =
    usePdfUpload();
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
      />

      <DocumentList
        documents={documents}
        highlightedDocumentId={highlightedDocumentId}
      />
    </div>
  );
}
