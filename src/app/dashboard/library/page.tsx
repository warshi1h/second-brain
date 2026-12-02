import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { LibraryWorkspace } from "@/features/library/components/library-workspace";
import { listUserDocuments } from "@/services/documents/queries";

export default async function LibraryPage() {
  const documents = await listUserDocuments();

  return (
    <div className="space-y-8">
      <DashboardHeader
        title="My Library"
        description="Upload, view, download, and manage your private PDF knowledge library."
      />

      <LibraryWorkspace documents={documents} />
    </div>
  );
}
