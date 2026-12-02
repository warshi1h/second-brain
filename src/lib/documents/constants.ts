export const DOCUMENTS_BUCKET = "documents" as const;

export const PDF_MIME_TYPE = "application/pdf" as const;

/** 25 MiB (26,214,400 bytes) */
export const MAX_PDF_SIZE_BYTES = 26_214_400;

/** Short-lived private signed URL expiry for view/download (seconds) */
export const SIGNED_DOWNLOAD_TTL_SECONDS = 60;

/** `%PDF-` ASCII header bytes */
export const PDF_MAGIC_BYTES: readonly number[] = [0x25, 0x50, 0x44, 0x46, 0x2d];

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
