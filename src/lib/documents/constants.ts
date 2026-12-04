export const DOCUMENTS_BUCKET = "documents" as const;

export const PDF_MIME_TYPE = "application/pdf" as const;

/** 25 MiB (26,214,400 bytes) */
export const MAX_PDF_SIZE_BYTES = 26_214_400;

/** Short-lived private signed URL expiry for view/download (seconds) */
export const SIGNED_DOWNLOAD_TTL_SECONDS = 60;

/** `%PDF-` ASCII header bytes */
export const PDF_MAGIC_BYTES: readonly number[] = [0x25, 0x50, 0x44, 0x46, 0x2d];

/** Default maximum number of PDF pages accepted for text extraction */
export const DEFAULT_MAX_PDF_PAGES = 200;

/** Default maximum total UTF-8 extracted text size across all pages (5 MiB) */
export const DEFAULT_MAX_EXTRACTED_TEXT_BYTES = 5_242_880;

/**
 * Maximum image pixel area (`width * height`) allowed per embedded PDF image
 * in PDF.js `DocumentInitParameters.maxImageSize` (16 megapixels).
 */
export const MAX_PDF_IMAGE_PIXELS = 16_777_216;

/** Maximum time allowed to download the private PDF bytes from Storage (ms) */
export const PDF_DOWNLOAD_TIMEOUT_MS = 15_000;

/** Maximum time allowed for PDF parsing and text extraction (ms) */
export const PDF_EXTRACTION_TIMEOUT_MS = 30_000;

/** Stale processing lock recovery threshold (3 minutes, ms) */
export const STALE_PROCESSING_TIMEOUT_MS = 180_000;

/**
 * Non-whitespace character threshold below which a PDF triggers a non-blocking
 * low-text warning (and optional `inspectPages` diagnostic check).
 */
export const LOW_TEXT_CHAR_THRESHOLD = 40;

/** Maximum number of pages inspected via `inspectPages` when text is low */
export const MAX_INSPECT_PAGES = 25;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
