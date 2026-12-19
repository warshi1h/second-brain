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
        description="Upload, view, download, and manage your private PDF knowledge library."
      />

      <LibraryWorkspace
        documents={documents}
        indexedKnowledgeCount={indexedKnowledgeCount}
      />
    </div>
  );
}
