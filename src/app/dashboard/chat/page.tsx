import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { EmptyState } from "@/components/ui/empty-state";

export default function AssistantPage() {
  return (
    <div className="space-y-8">
      <DashboardHeader
        title="AI Assistant"
        description="Ask natural-language questions and synthesize answers grounded in your personal library."
      />

      <EmptyState
        icon="chat"
        badge="Coming Soon"
        title="AI Assistant is not connected yet"
        description="Conversational search and Gemini-powered Q&A will be enabled once document indexing and API integration are implemented."
        actionHref="/dashboard"
        actionLabel="Back to Overview"
      />
    </div>
  );
}
