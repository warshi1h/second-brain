import "server-only";

import { extractText, getDocumentProxy, inspectPages } from "unpdf";
import {
  DEFAULT_MAX_EXTRACTED_TEXT_BYTES,
  DEFAULT_MAX_PDF_PAGES,
  LOW_TEXT_CHAR_THRESHOLD,
  MAX_INSPECT_PAGES,
  MAX_PDF_IMAGE_PIXELS,
  PDF_EXTRACTION_TIMEOUT_MS,
} from "@/lib/documents/constants";
import { hasPdfMagicBytes } from "@/lib/documents/validation";

export interface ExtractedPdfPage {
  readonly pageNumber: number;
  readonly content: string;
  readonly charCount: number;
}

export interface PdfExtractionResult {
  readonly pageCount: number;
  readonly totalCharCount: number;
  readonly totalBytes: number;
  readonly warning: string | null;
  readonly pages: readonly ExtractedPdfPage[];
}

export type PdfExtractionErrorCode =
  | "INVALID_PDF"
  | "PASSWORD_PROTECTED"
  | "TOO_MANY_PAGES"
  | "NO_TEXT"
  | "TEXT_TOO_LARGE"
  | "TIMEOUT"
  | "EXTRACTION_FAILED";

export class PdfExtractionError extends Error {
  readonly code: PdfExtractionErrorCode;

  constructor(code: PdfExtractionErrorCode, message: string) {
    super(message);
    this.name = "PdfExtractionError";
    this.code = code;
  }
}

export interface ExtractPdfPagesOptions {
  readonly maxPages?: number;
  readonly maxTotalBytes?: number;
  readonly maxImagePixels?: number;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

type PdfProxy = Awaited<ReturnType<typeof getDocumentProxy>>;

const NUL_BYTE_REGEX = /\u0000/g;
const WHITESPACE_REGEX = /\s+/g;

function normalizeExtractedPageText(raw: string): string {
  // PostgreSQL `text` rejects NUL (\u0000) characters.
  return raw.replace(NUL_BYTE_REGEX, "").trim();
}

function countNonWhitespaceChars(text: string): number {
  return text.replace(WHITESPACE_REGEX, "").length;
}

function parsePositiveIntEnv(
  value: string | undefined,
  fallback: number,
  maxAllowed: number,
): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.min(parsed, maxAllowed);
}

export function getConfiguredMaxPdfPages(): number {
  return parsePositiveIntEnv(
    process.env.PDF_MAX_PAGES,
    DEFAULT_MAX_PDF_PAGES,
    DEFAULT_MAX_PDF_PAGES,
  );
}

export function getConfiguredMaxExtractedTextBytes(): number {
  return parsePositiveIntEnv(
    process.env.PDF_MAX_EXTRACTED_TEXT_BYTES,
    DEFAULT_MAX_EXTRACTED_TEXT_BYTES,
    DEFAULT_MAX_EXTRACTED_TEXT_BYTES,
  );
}

async function releasePdfProxy(pdf: PdfProxy | null): Promise<void> {
  if (!pdf) {
    return;
  }

  try {
    await pdf.cleanup();
  } catch {
    // Best-effort cleanup after failure or timeout.
  }

  try {
    if (!pdf.loadingTask.destroyed) {
      await pdf.loadingTask.destroy();
    }
  } catch {
    // Best-effort worker/task teardown.
  }
}

function classifyPdfJsError(error: unknown): PdfExtractionError {
  if (error instanceof PdfExtractionError) {
    return error;
  }

  const name = error instanceof Error ? error.name : "";
  const message =
    error instanceof Error ? error.message : String(error ?? "");
  const normalized = `${name} ${message}`.toLowerCase();

  if (
    normalized.includes("passwordexception") ||
    normalized.includes("password") ||
    normalized.includes("encrypted")
  ) {
    return new PdfExtractionError(
      "PASSWORD_PROTECTED",
      "Password-protected or encrypted PDFs cannot be extracted.",
    );
  }

  if (
    normalized.includes("invalidpdfexception") ||
    normalized.includes("invalid pdf") ||
    normalized.includes("formaterror") ||
    normalized.includes("missing pdf")
  ) {
    return new PdfExtractionError(
      "INVALID_PDF",
      "The file is corrupted or not a valid PDF document.",
    );
  }

  return new PdfExtractionError(
    "EXTRACTION_FAILED",
    "Failed to extract text from this PDF document.",
  );
}

async function runExtractionWork(
  pdfBytes: Uint8Array,
  options: {
    readonly maxPages: number;
    readonly maxTotalBytes: number;
    readonly maxImagePixels: number;
    readonly shouldAbort: () => boolean;
  },
): Promise<PdfExtractionResult> {
  let pdf: PdfProxy | null = null;

  try {
    pdf = await getDocumentProxy(pdfBytes, {
      // `maxImageSize` is measured in total pixels (width * height) per PDF.js.
      maxImageSize: options.maxImagePixels,
      disableFontFace: true,
      useSystemFonts: false,
    });

    if (options.shouldAbort()) {
      throw new PdfExtractionError(
        "TIMEOUT",
        "PDF text extraction timed out. Try a smaller or simpler PDF.",
      );
    }

    if (pdf.numPages < 1) {
      throw new PdfExtractionError(
        "INVALID_PDF",
        "The PDF document contains no pages.",
      );
    }

    if (pdf.numPages > options.maxPages) {
      throw new PdfExtractionError(
        "TOO_MANY_PAGES",
        `This PDF has ${pdf.numPages} pages, which exceeds the ${options.maxPages}-page processing limit.`,
      );
    }

    const extracted = await extractText(pdf, { mergePages: false });

    if (options.shouldAbort()) {
      throw new PdfExtractionError(
        "TIMEOUT",
        "PDF text extraction timed out. Try a smaller or simpler PDF.",
      );
    }

    const pageTexts = Array.isArray(extracted.text) ? extracted.text : [];
    const pageCount = Math.max(pdf.numPages, extracted.totalPages, pageTexts.length);

    if (pageCount < 1) {
      throw new PdfExtractionError(
        "INVALID_PDF",
        "The PDF document contains no pages.",
      );
    }

    if (pageCount > options.maxPages) {
      throw new PdfExtractionError(
        "TOO_MANY_PAGES",
        `This PDF has ${pageCount} pages, which exceeds the ${options.maxPages}-page processing limit.`,
      );
    }

    const encoder = new TextEncoder();
    const pages: ExtractedPdfPage[] = [];
    let totalCharCount = 0;
    let totalNonWhitespace = 0;
    let totalBytes = 0;

    for (let index = 0; index < pageCount; index += 1) {
      const content = normalizeExtractedPageText(pageTexts[index] ?? "");
      const charCount = content.length;
      const pageBytes = encoder.encode(content).byteLength;

      totalBytes += pageBytes;
      if (totalBytes > options.maxTotalBytes) {
        throw new PdfExtractionError(
          "TEXT_TOO_LARGE",
          "Extracted text exceeds the maximum supported size for a single document.",
        );
      }

      totalCharCount += charCount;
      totalNonWhitespace += countNonWhitespaceChars(content);

      pages.push({
        pageNumber: index + 1,
        content,
        charCount,
      });
    }

    if (totalNonWhitespace === 0) {
      throw new PdfExtractionError(
        "NO_TEXT",
        "No extractable text was found in this PDF. It may be scanned, image-only, or encrypted.",
      );
    }

    let warning: string | null = null;
    if (totalNonWhitespace < LOW_TEXT_CHAR_THRESHOLD) {
      warning =
        "Very little extractable text was found. Some pages may be scanned or image-based.";

      if (pageCount <= MAX_INSPECT_PAGES && !options.shouldAbort()) {
        try {
          const inspection = await inspectPages(pdf);
          const hasHighImageCoverage = inspection.pages.some(
            (page) => page.imageCount > 0 && page.imageCoverage >= 0.5,
          );
          if (hasHighImageCoverage) {
            warning =
              "Very little extractable text was found and high image coverage was detected; some pages may be scanned.";
          }
        } catch {
          // `inspectPages` is best-effort diagnostics; keep the generic low-text warning.
        }
      }
    }

    return {
      pageCount,
      totalCharCount,
      totalBytes,
      warning,
      pages,
    };
  } catch (error) {
    throw classifyPdfJsError(error);
  } finally {
    await releasePdfProxy(pdf);
  }
}

/**
 * Extracts per-page text from an in-memory PDF byte array using `unpdf`.
 *
 * Note on timeouts: PDF.js CPU parsing cannot be forcibly interrupted by an
 * `AbortController`, so `Promise.race` bounds caller latency and a cancellation
 * flag prevents stale post-timeout continuation while cleaning up the proxy.
 */
export async function extractPdfPages(
  bytes: Uint8Array,
  options: ExtractPdfPagesOptions = {},
): Promise<PdfExtractionResult> {
  if (!hasPdfMagicBytes(bytes)) {
    throw new PdfExtractionError(
      "INVALID_PDF",
      "The file does not have a valid PDF signature.",
    );
  }

  const maxPages = options.maxPages ?? getConfiguredMaxPdfPages();
  const maxTotalBytes =
    options.maxTotalBytes ?? getConfiguredMaxExtractedTextBytes();
  const maxImagePixels = options.maxImagePixels ?? MAX_PDF_IMAGE_PIXELS;
  const timeoutMs = options.timeoutMs ?? PDF_EXTRACTION_TIMEOUT_MS;

  if (options.signal?.aborted) {
    throw new PdfExtractionError(
      "TIMEOUT",
      "PDF text extraction was aborted before starting.",
    );
  }

  let aborted = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let onAbortHandler: (() => void) | null = null;

  const extractionPromise = runExtractionWork(bytes, {
    maxPages,
    maxTotalBytes,
    maxImagePixels,
    shouldAbort: () => aborted,
  });

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    onAbortHandler = () => {
      aborted = true;
      reject(
        new PdfExtractionError(
          "TIMEOUT",
          "PDF text extraction timed out. Try a smaller or simpler PDF.",
        ),
      );
    };

    if (options.signal) {
      options.signal.addEventListener("abort", onAbortHandler, { once: true });
    }

    timerId = setTimeout(onAbortHandler, timeoutMs);
  });

  try {
    return await Promise.race([extractionPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    if (options.signal && onAbortHandler) {
      options.signal.removeEventListener("abort", onAbortHandler);
    }
    // Prevent unhandled rejection if `runExtractionWork` settles after a timeout.
    void extractionPromise.catch(() => {});
  }
}
