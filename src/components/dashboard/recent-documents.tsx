import Link from "next/link";
import { EmptyState } from "@/components/dashboard/empty-state";

export function RecentDocuments() {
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

      <EmptyState
        icon="document"
        badge="Empty State"
        title="No documents yet"
        description="Your recently captured notes and uploaded documents will appear here once storage and ingestion are connected."
      />
    </section>
  );
}
