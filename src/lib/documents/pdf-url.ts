/**
 * Appends a browser PDF `#page=<n>` fragment to a signed document URL when a
 * positive integer page number is available.
 */
export function buildPdfPageUrl(
  signedUrl: string,
  pageNumber: number | null,
): string {
  if (
    typeof pageNumber !== "number" ||
    !Number.isInteger(pageNumber) ||
    pageNumber < 1
  ) {
    return signedUrl;
  }

  try {
    const parsed = new URL(signedUrl);
    parsed.hash = `page=${pageNumber}`;
    return parsed.toString();
  } catch {
    const base = signedUrl.split("#")[0] ?? signedUrl;
    return `${base}#page=${pageNumber}`;
  }
}
