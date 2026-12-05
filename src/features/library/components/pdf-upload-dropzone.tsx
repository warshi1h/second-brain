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
      <div className="flex items-center justify-between">
        <h2
          id="pdf-upload-heading"
          className="text-sm font-semibold tracking-tight text-zinc-200"
        >
          Upload PDF
        </h2>
        <span className="text-xs text-zinc-500">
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
        className={`rounded-xl border border-dashed p-6 transition-colors sm:p-8 ${
          isDragging
            ? "border-indigo-400 bg-indigo-500/10"
            : "border-zinc-800 bg-zinc-900/50"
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

        <div className="flex flex-col items-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400">
            <UploadIcon className="h-5 w-5" />
          </div>

          <p className="mt-3 text-sm font-medium text-zinc-100">
            {isUploading
              ? (uploadState.fileName ?? "Uploading PDF...")
              : "Drag and drop a PDF here, or choose a file"}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Stored privately in your encrypted workspace bucket.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={isUploading}
              onClick={openFilePicker}
              className="inline-flex items-center rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
                className="inline-flex items-center rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
              >
                Cancel
              </button>
            ) : null}
          </div>

          {isUploading ? (
            <div className="mt-5 w-full max-w-md space-y-2">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>{uploadState.message ?? "Processing..."}</span>
                <span className="tabular-nums text-zinc-300">
                  {uploadState.progress}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="PDF upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadState.progress}
                className="h-2 w-full overflow-hidden rounded-full bg-zinc-800"
              >
                <div
                  className="h-full rounded-full bg-indigo-500 transition-[width] duration-150"
                  style={{ width: `${uploadState.progress}%` }}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {uploadState.phase === "error" && uploadState.message ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          <span>{uploadState.message}</span>
          <button
            type="button"
            onClick={onDismissMessage}
            aria-label="Dismiss error message"
            className="shrink-0 text-xs font-medium text-rose-300 hover:text-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {uploadState.phase === "success" && uploadState.message ? (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
        >
          <span>{uploadState.message}</span>
          <button
            type="button"
            onClick={onDismissMessage}
            aria-label="Dismiss success message"
            className="shrink-0 text-xs font-medium text-emerald-300 hover:text-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            Dismiss
          </button>
        </div>
      ) : null}
    </section>
  );
}
