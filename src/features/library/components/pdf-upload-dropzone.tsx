"use client";

import { useRef, useState } from "react";
import { UploadIcon } from "@/components/ui/icons";
import type { UploadState } from "@/features/library/types";
import { MAX_PDF_SIZE_BYTES } from "@/lib/documents/constants";
import { formatFileSize } from "@/lib/documents/validation";

interface PdfUploadDropzoneProps {
  readonly uploadState: UploadState;
  readonly isUploading: boolean;
  readonly onFileSelected: (file: File) => void;
  readonly onCancelUpload: () => void;
  readonly onDismissMessage: () => void;
}

export function PdfUploadDropzone({
  uploadState,
  isUploading,
  onFileSelected,
  onCancelUpload,
  onDismissMessage,
}: PdfUploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const openFilePicker = () => {
    if (!isUploading) {
      inputRef.current?.click();
    }
  };

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file && !isUploading) {
      onFileSelected(file);
    }
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  return (
    <section aria-labelledby="pdf-upload-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="pdf-upload-heading"
          className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]"
        >
          Upload PDF
        </h2>
        <span className="font-mono text-[11px] text-[var(--text-subtle)]">
          Max size {formatFileSize(MAX_PDF_SIZE_BYTES)} · PDF only
        </span>
      </div>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!isUploading) {
            setIsDragging(true);
          }
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (!isUploading) {
            handleFiles(event.dataTransfer.files);
          }
        }}
        className={`rounded-lg border border-dashed p-5 transition-colors sm:p-6 ${
          isDragging
            ? "border-[var(--accent-cobalt)] bg-[var(--bg-periwinkle)]"
            : "border-[var(--border-strong)] bg-[var(--bg-surface)]"
        } ${isUploading ? "opacity-90" : ""}`}
      >
        <input
          ref={inputRef}
          id="library-pdf-input"
          type="file"
          accept=".pdf,application/pdf"
          disabled={isUploading}
          aria-label="Choose a PDF file to upload"
          onChange={(event) => handleFiles(event.target.files)}
          className="sr-only"
        />

        <div className="flex flex-col items-center text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
          <div className="flex flex-col items-center gap-3.5 sm:flex-row sm:items-center">
            <UploadIcon className="h-5 w-5 shrink-0 text-[var(--accent-cobalt)]" />

            <div>
              <p className="font-serif text-base font-medium text-[var(--text-ink)]">
                {isUploading
                  ? (uploadState.fileName ?? "Uploading PDF...")
                  : "Drag and drop a PDF here, or choose a file"}
              </p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Stored privately in your encrypted archive bucket, extracted page by page, and indexed for retrieval.
              </p>
            </div>
          </div>

          <div className="mt-4 flex shrink-0 flex-wrap items-center justify-center gap-2.5 sm:mt-0">
            <button
              type="button"
              disabled={isUploading}
              onClick={openFilePicker}
              className="inline-flex items-center rounded-md bg-[var(--accent-cobalt)] px-4 py-2 text-xs font-medium text-[#FDFBF7] transition-colors hover:bg-[var(--accent-cobalt-hover)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
            >
              {isUploading
                ? uploadState.phase === "processing"
                  ? "Extracting text..."
                  : uploadState.phase === "embedding"
                    ? "Indexing chunks..."
                    : "Upload in progress..."
                : "Choose PDF file"}
            </button>

            {uploadState.phase === "uploading" ? (
              <button
                type="button"
                onClick={onCancelUpload}
                className="inline-flex items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] hover:bg-[var(--bg-periwinkle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
              >
                Cancel
              </button>
            ) : null}
          </div>
        </div>

        {isUploading ? (
          <div className="mt-4 w-full space-y-2 border-t border-[var(--border-hairline)] pt-4">
            <div className="flex items-center justify-between font-mono text-xs text-[var(--text-muted)]">
              <span>{uploadState.message ?? "Processing..."}</span>
              <span className="tabular-nums text-[var(--text-ink)]">
                {uploadState.progress}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="PDF upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={uploadState.progress}
              className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]"
            >
              <div
                className="h-full rounded-full bg-[var(--accent-cobalt)] transition-[width] duration-150"
                style={{ width: `${uploadState.progress}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {uploadState.phase === "error" && uploadState.message ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-sm text-[var(--status-error-text)]"
        >
          <span>{uploadState.message}</span>
          <button
            type="button"
            onClick={onDismissMessage}
            aria-label="Dismiss error message"
            className="shrink-0 text-xs font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {uploadState.phase === "success" && uploadState.message ? (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-md border border-[var(--status-ready-border)] bg-[var(--status-ready-bg)] px-4 py-3 text-sm text-[var(--status-ready-text)]"
        >
          <span>{uploadState.message}</span>
          <button
            type="button"
            onClick={onDismissMessage}
            aria-label="Dismiss success message"
            className="shrink-0 text-xs font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </section>
  );
}
