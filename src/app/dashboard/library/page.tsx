import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { LibraryWorkspace } from "@/features/library/components/library-workspace";
import {
  getUserIndexedDocumentCount,
  listUserDocuments,
} from "@/services/documents/queries";

export default async function LibraryPage() {
  const [documents, indexedKnowledgeCount] = await Promise.all([
    listUserDocuments(),
    getUserIndexedDocumentCount(),
  ]);

  return (
    <div className="space-y-8">
      <DashboardHeader
        title="My Library"
        description="Upload, index, and search across your PDFs and indexed Markdown notes."
      />

      <LibraryWorkspace
        documents={documents}
        indexedKnowledgeCount={indexedKnowledgeCount}
      />
    </div>
  );
}
