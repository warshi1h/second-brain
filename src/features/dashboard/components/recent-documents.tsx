import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { DocumentIcon } from "@/components/ui/icons";
import { formatFileSize } from "@/lib/documents/validation";
import type { DocumentRecord } from "@/types/documents";

interface RecentDocumentsProps {
  readonly documents: readonly DocumentRecord[];
}

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function RecentDocuments({ documents }: RecentDocumentsProps) {
  return (
    <section
      aria-labelledby="recent-documents-heading"
      className="min-w-0 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="recent-documents-heading"
          className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]"
        >
          Recent Documents
        </h2>
        <Link
          href="/dashboard/library"
          className="rounded px-1.5 py-0.5 text-xs font-medium text-[var(--accent-cobalt-ink)] transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
        >
          Go to My Library →
        </Link>
      </div>

      {documents.length === 0 ? (
        <EmptyState
          icon="document"
          title="No documents yet"
          description="Upload your first PDF in My Library to see your recent files here."
          actionHref="/dashboard/library"
          actionLabel="Upload a PDF"
        />
      ) : (
        <ul className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          {documents.map((doc) => (
            <li
              key={doc.id}
              className="flex min-w-0 items-center justify-between gap-4 px-4 py-4 transition-colors hover:bg-[var(--bg-surface-muted)]/40 sm:px-5"
            >
              <div className="flex min-w-0 items-start gap-3">
                <DocumentIcon className="mt-1 h-4 w-4 shrink-0 text-[var(--accent-cobalt)]" />
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate font-serif text-base font-medium text-[var(--text-ink)]">
                    {doc.title}
                  </p>
                  <p className="truncate font-mono text-[11px] text-[var(--text-subtle)]">
                    {doc.fileName} · {formatFileSize(doc.fileSize)}
                    {doc.pageCount !== null
                      ? ` · ${doc.pageCount} ${doc.pageCount === 1 ? "page" : "pages"}`
                      : ""}
                    {doc.chunkCount !== null
                      ? ` · ${doc.chunkCount} ${doc.chunkCount === 1 ? "chunk" : "chunks"}`
                      : ""}{" "}
                    · {DATE_FORMATTER.format(new Date(doc.createdAt))}
                  </p>
                </div>
              </div>

              <span className="shrink-0 rounded bg-[var(--status-ready-bg)] px-2 py-0.5 font-mono text-[10px] font-medium capitalize text-[var(--status-ready-text)]">
                {doc.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
