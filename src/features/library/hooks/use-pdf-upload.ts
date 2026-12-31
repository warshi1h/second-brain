"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { runSerializedDocumentEmbedding } from "@/features/library/lib/embed-client";
import {
  INITIAL_UPLOAD_STATE,
  type UploadState,
} from "@/features/library/types";
import { MAX_PDF_SIZE_BYTES, PDF_MIME_TYPE } from "@/lib/documents/constants";
import {
  formatFileSize,
  hasPdfMagicBytes,
} from "@/lib/documents/validation";
import type { PreparedUpload } from "@/types/documents";

function uploadFileViaSignedUrl(
  signedUrl: string,
  file: File,
  onProgress: (percent: number) => void,
  onXhrCreated: (xhr: XMLHttpRequest) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onXhrCreated(xhr);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(
          100,
          Math.round((event.loaded * 100) / event.total),
        );
        onProgress(percent);
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
        return;
      }

      let message = `Storage upload failed (${xhr.status}).`;
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          message?: unknown;
          error?: unknown;
        };
        if (typeof parsed.message === "string" && parsed.message.length > 0) {
          message = parsed.message;
        } else if (
          typeof parsed.error === "string" &&
          parsed.error.length > 0
        ) {
          message = parsed.error;
        }
      } catch {
        // Keep generic message when Storage returns non-JSON response.
      }
      reject(new Error(message));
    });

    xhr.addEventListener("error", () => {
      reject(new Error("Network error while uploading PDF to storage."));
    });

    xhr.addEventListener("abort", () => {
      reject(new DOMException("Upload canceled.", "AbortError"));
    });

    // Supabase signed upload endpoint uses raw binary PUT with Content-Type.
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", PDF_MIME_TYPE);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.send(file);
  });
}

async function notifyUploadAbort(
  documentId: string,
  options: { reason?: string; removeRecord?: boolean },
) {
  try {
    await fetch(`/api/documents/${encodeURIComponent(documentId)}/abort`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options),
    });
  } catch {
    // Best-effort cleanup; user can also remove failed rows manually.
  }
}

export function usePdfUpload(options?: {
  readonly onAuthExpired?: () => void;
}) {
  const router = useRouter();
  const [uploadState, setUploadState] = useState<UploadState>(
    INITIAL_UPLOAD_STATE,
  );
  const activeXhrRef = useRef<XMLHttpRequest | null>(null);
  const pipelineAbortRef = useRef<AbortController | null>(null);
  const onAuthExpiredRef = useRef(options?.onAuthExpired);
  const isBusyRef = useRef(false);

  useEffect(() => {
    onAuthExpiredRef.current = options?.onAuthExpired;
  }, [options?.onAuthExpired]);

  const isUploading =
    uploadState.phase === "validating" ||
    uploadState.phase === "preparing" ||
    uploadState.phase === "uploading" ||
    uploadState.phase === "finalizing" ||
    uploadState.phase === "processing" ||
    uploadState.phase === "embedding";

  useEffect(() => {
    return () => {
      activeXhrRef.current?.abort();
      pipelineAbortRef.current?.abort();
    };
  }, []);

  const cancelUpload = useCallback(() => {
    activeXhrRef.current?.abort();
    pipelineAbortRef.current?.abort();
  }, []);

  const resetFeedback = useCallback(() => {
    if (!isBusyRef.current) {
      setUploadState(INITIAL_UPLOAD_STATE);
    }
  }, []);

  const uploadPdf = useCallback(
    async (file: File) => {
      if (isBusyRef.current) {
        return;
      }

      isBusyRef.current = true;
      setUploadState({
        phase: "validating",
        progress: 0,
        fileName: file.name,
        message: null,
      });

      let preparedDocumentId: string | null = null;
      let isFinalized = false;
      const pipelineController = new AbortController();
      pipelineAbortRef.current = pipelineController;

      try {
        if (!/\.pdf$/i.test(file.name)) {
          throw new Error("Only PDF files (.pdf) are supported.");
        }

        if (file.type && file.type !== PDF_MIME_TYPE) {
          throw new Error(
            "Invalid file type. Only application/pdf files are supported.",
          );
        }

        if (file.size <= 0) {
          throw new Error("Selected PDF file is empty.");
        }

        if (file.size > MAX_PDF_SIZE_BYTES) {
          throw new Error(
            `File exceeds the maximum allowed size of ${formatFileSize(MAX_PDF_SIZE_BYTES)}.`,
          );
        }

        const headerBytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
        if (!hasPdfMagicBytes(headerBytes)) {
          throw new Error(
            "Selected file is not a valid PDF (missing %PDF- header).",
          );
        }

        setUploadState({
          phase: "preparing",
          progress: 0,
          fileName: file.name,
          message: "Preparing secure upload...",
        });

        const prepareResponse = await fetch("/api/documents/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            fileSize: file.size,
            mimeType: PDF_MIME_TYPE,
          }),
          signal: pipelineController.signal,
        });

        const preparePayload = (await prepareResponse.json().catch(() => null)) as
          | PreparedUpload
          | { error?: string }
          | null;

        if (prepareResponse.status === 401) {
          onAuthExpiredRef.current?.();
          throw new Error("Your session has expired. Please sign in again.");
        }

        if (
          !prepareResponse.ok ||
          !preparePayload ||
          !("signedUrl" in preparePayload)
        ) {
          throw new Error(
            preparePayload && "error" in preparePayload && preparePayload.error
              ? preparePayload.error
              : "Failed to prepare document upload.",
          );
        }

        preparedDocumentId = preparePayload.documentId;

        setUploadState({
          phase: "uploading",
          progress: 0,
          fileName: file.name,
          message: "Uploading PDF to private storage...",
        });

        await uploadFileViaSignedUrl(
          preparePayload.signedUrl,
          file,
          (percent) => {
            setUploadState((prev) =>
              prev.phase === "uploading"
                ? { ...prev, progress: percent }
                : prev,
            );
          },
          (xhr) => {
            activeXhrRef.current = xhr;
          },
        );
        activeXhrRef.current = null;

        setUploadState({
          phase: "finalizing",
          progress: 100,
          fileName: file.name,
          message: "Verifying uploaded PDF...",
        });

        const finalizeResponse = await fetch(
          `/api/documents/${encodeURIComponent(preparedDocumentId)}/finalize`,
          {
            method: "POST",
            signal: pipelineController.signal,
          },
        );

        const finalizePayload = (await finalizeResponse
          .json()
          .catch(() => null)) as {
          error?: string;
        } | null;

        if (finalizeResponse.status === 401) {
          onAuthExpiredRef.current?.();
          throw new Error("Your session has expired. Please sign in again.");
        }

        if (!finalizeResponse.ok) {
          throw new Error(
            finalizePayload?.error ?? "Failed to finalize uploaded document.",
          );
        }

        isFinalized = true;

        setUploadState({
          phase: "processing",
          progress: 100,
          fileName: file.name,
          message: "Extracting text from PDF...",
        });
        router.refresh();

        try {
          const processResponse = await fetch(
            `/api/documents/${encodeURIComponent(preparedDocumentId)}/process`,
            {
              method: "POST",
              signal: pipelineController.signal,
            },
          );

          const processPayload = (await processResponse
            .json()
            .catch(() => null)) as {
            error?: string;
            extraction?: {
              pageCount?: number;
              warning?: string | null;
            };
          } | null;

          if (processResponse.status === 401) {
            onAuthExpiredRef.current?.();
            setUploadState({
              phase: "error",
              progress: 0,
              fileName: file.name,
              message: "Your session has expired. Please sign in again.",
            });
            return;
          }

          if (!processResponse.ok) {
            setUploadState({
              phase: "error",
              progress: 0,
              fileName: file.name,
              message:
                processPayload?.error ??
                "PDF uploaded, but text extraction failed. You can retry from your library.",
            });
            router.refresh();
            return;
          }

          const pageCount = processPayload?.extraction?.pageCount;
          const pageLabel =
            typeof pageCount === "number"
              ? ` (${pageCount} ${pageCount === 1 ? "page" : "pages"})`
              : "";
          const warning = processPayload?.extraction?.warning;

          setUploadState({
            phase: "embedding",
            progress: 100,
            fileName: file.name,
            message: "Chunking text and generating embeddings...",
          });
          router.refresh();

          const embedResult = await runSerializedDocumentEmbedding(
            preparedDocumentId,
            {
              signal: pipelineController.signal,
              onProgress: ({ processedChunks, totalChunks }) => {
                setUploadState((prev) =>
                  prev.phase === "embedding"
                    ? {
                        ...prev,
                        message: `Generating embeddings (${processedChunks}/${totalChunks} chunks)...`,
                      }
                    : prev,
                );
              },
              onSliceComplete: () => {
                router.refresh();
              },
            },
          );

          if (!embedResult.ok) {
            if (embedResult.aborted) {
              setUploadState(INITIAL_UPLOAD_STATE);
              return;
            }
            if (embedResult.status === 401) {
              onAuthExpiredRef.current?.();
            }
            setUploadState({
              phase: "error",
              progress: 0,
              fileName: file.name,
              message:
                embedResult.status === 401
                  ? embedResult.error
                  : `PDF uploaded and extracted${pageLabel}, but indexing failed: ${embedResult.error}`,
            });
            router.refresh();
            return;
          }

          const chunkLabel = `${embedResult.totalChunks} ${embedResult.totalChunks === 1 ? "chunk" : "chunks"}`;
          const summaryParts = [
            pageLabel ? pageLabel.slice(2, -1) : null,
            chunkLabel,
          ]
            .filter(Boolean)
            .join(", ");

          setUploadState({
            phase: "success",
            progress: 100,
            fileName: file.name,
            message: warning
              ? `"${file.name}" uploaded and indexed (${summaryParts}). Note: ${warning}`
              : `"${file.name}" uploaded and indexed (${summaryParts}).`,
          });
          router.refresh();
        } catch (processError) {
          if (
            pipelineController.signal.aborted ||
            (processError instanceof DOMException &&
              processError.name === "AbortError")
          ) {
            setUploadState(INITIAL_UPLOAD_STATE);
            return;
          }
          setUploadState({
            phase: "error",
            progress: 0,
            fileName: file.name,
            message:
              "PDF uploaded, but text extraction failed. You can retry from your library.",
          });
          router.refresh();
        }
      } catch (error) {
        activeXhrRef.current = null;
        const isAbort =
          pipelineController.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError");

        if (preparedDocumentId && !isFinalized) {
          await notifyUploadAbort(preparedDocumentId, {
            removeRecord: isAbort,
            reason:
              error instanceof Error ? error.message : "Upload interrupted.",
          });
          router.refresh();
        }

        if (isAbort) {
          setUploadState({
            phase: "idle",
            progress: 0,
            fileName: null,
            message: null,
          });
        } else {
          setUploadState({
            phase: "error",
            progress: 0,
            fileName: file.name,
            message:
              error instanceof Error
                ? error.message
                : "Upload failed. Please try again.",
          });
        }
      } finally {
        if (pipelineAbortRef.current === pipelineController) {
          pipelineAbortRef.current = null;
        }
        isBusyRef.current = false;
      }
    },
    [router],
  );

  return {
    uploadState,
    isUploading,
    uploadPdf,
    cancelUpload,
    resetFeedback,
  };
}
