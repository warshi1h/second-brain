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
    <section aria-labelledby="recent-documents-heading" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2
          id="recent-documents-heading"
          className="text-sm font-semibold tracking-tight text-zinc-200"
        >
          Recent Documents
        </h2>
        <Link
          href="/dashboard/library"
          className="rounded-md px-2 py-1 text-xs font-medium text-indigo-400 transition-colors hover:text-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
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
        <ul className="divide-y divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/50">
          {documents.map((doc) => (
            <li
              key={doc.id}
              className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-indigo-400">
                  <DocumentIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-100">
                    {doc.title}
                  </p>
                  <p className="truncate text-xs text-zinc-400">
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

              <span className="shrink-0 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-0.5 text-[11px] font-medium capitalize text-zinc-300">
                {doc.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
