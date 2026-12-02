"use client";

import { DocumentList } from "@/features/library/components/document-list";
import { PdfUploadDropzone } from "@/features/library/components/pdf-upload-dropzone";
import { usePdfUpload } from "@/features/library/hooks/use-pdf-upload";
import type { DocumentRecord } from "@/types/documents";

interface LibraryWorkspaceProps {
  readonly documents: readonly DocumentRecord[];
}

export function LibraryWorkspace({ documents }: LibraryWorkspaceProps) {
  const { uploadState, isUploading, uploadPdf, cancelUpload, resetFeedback } =
    usePdfUpload();

  return (
    <div className="space-y-8">
      <PdfUploadDropzone
        uploadState={uploadState}
        isUploading={isUploading}
        onFileSelected={uploadPdf}
        onCancelUpload={cancelUpload}
        onDismissMessage={resetFeedback}
      />

      <DocumentList documents={documents} />
    </div>
  );
}
