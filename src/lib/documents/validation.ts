import {
  MAX_PDF_SIZE_BYTES,
  PDF_MAGIC_BYTES,
  PDF_MIME_TYPE,
  UUID_REGEX,
} from "@/lib/documents/constants";

export interface ValidatedPdfMetadata {
  readonly safeFileName: string;
  readonly title: string;
  readonly fileSize: number;
  readonly mimeType: typeof PDF_MIME_TYPE;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: string };

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_MAGIC_BYTES.length) {
    return false;
  }

  return PDF_MAGIC_BYTES.every((expected, index) => bytes[index] === expected);
}

export function sanitizePdfFileName(rawName: string): string {
  const baseName = rawName.split(/[/\\]/).pop()?.trim() ?? "";
  const withoutExtension = baseName.replace(/\.pdf$/i, "");
  const normalizedStem = withoutExtension
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 96);

  const safeStem = normalizedStem.length > 0 ? normalizedStem : "document";
  return `${safeStem}.pdf`;
}

export function deriveDocumentTitle(
  rawFileName: string,
  requestedTitle?: string,
): string {
  const candidate =
    typeof requestedTitle === "string" && requestedTitle.trim().length > 0
      ? requestedTitle.trim()
      : (rawFileName.split(/[/\\]/).pop() ?? "").replace(/\.pdf$/i, "").trim();

  const cleaned = candidate.replace(/\s+/g, " ").slice(0, 160).trim();
  return cleaned.length > 0 ? cleaned : "Untitled PDF";
}

export function buildDocumentStoragePath(
  userId: string,
  documentId: string,
  safeFileName: string,
): string {
  return `${userId}/${documentId}/${safeFileName}`;
}

export function validatePdfMetadata(input: {
  fileName: unknown;
  fileSize: unknown;
  mimeType: unknown;
  title?: unknown;
}): ValidationResult<ValidatedPdfMetadata> {
  if (typeof input.fileName !== "string" || input.fileName.trim().length === 0) {
    return { ok: false, error: "File name is required." };
  }

  const trimmedName = input.fileName.trim();
  if (!/\.pdf$/i.test(trimmedName)) {
    return { ok: false, error: "Only PDF files (.pdf) are supported." };
  }

  if (input.mimeType !== PDF_MIME_TYPE) {
    return {
      ok: false,
      error: "Invalid file type. Only application/pdf files are allowed.",
    };
  }

  if (
    typeof input.fileSize !== "number" ||
    !Number.isFinite(input.fileSize) ||
    !Number.isInteger(input.fileSize) ||
    input.fileSize <= 0
  ) {
    return { ok: false, error: "File must not be empty." };
  }

  if (input.fileSize > MAX_PDF_SIZE_BYTES) {
    return {
      ok: false,
      error: `File exceeds the maximum allowed size of ${formatFileSize(MAX_PDF_SIZE_BYTES)}.`,
    };
  }

  const safeFileName = sanitizePdfFileName(trimmedName);
  const title = deriveDocumentTitle(
    trimmedName,
    typeof input.title === "string" ? input.title : undefined,
  );

  return {
    ok: true,
    data: {
      safeFileName,
      title,
      fileSize: input.fileSize,
      mimeType: PDF_MIME_TYPE,
    },
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"] as const;
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  const unit = units[exponent] ?? "B";
  const formatted = exponent === 0 ? `${Math.round(value)}` : value.toFixed(1);
  return `${formatted} ${unit}`;
}
