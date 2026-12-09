import { ChatWorkspace } from "@/features/chat/components/chat-workspace";
import { DashboardHeader } from "@/features/dashboard/components/dashboard-header";
import { isValidUuid } from "@/lib/documents/validation";
import {
  getConversationWithMessages,
  listUserConversations,
} from "@/services/ai/conversations";
import {
  getAuthenticatedContext,
  getUserIndexedDocumentCount,
} from "@/services/documents/queries";
import type { ConversationDetail } from "@/types/chat";

interface AssistantPageProps {
  readonly searchParams: Promise<{ readonly c?: string | string[] }>;
}

export default async function AssistantPage({
  searchParams,
}: AssistantPageProps) {
  const [resolvedParams, context] = await Promise.all([
    searchParams,
    getAuthenticatedContext(),
  ]);

  const rawParam = Array.isArray(resolvedParams.c)
    ? resolvedParams.c[0]
    : resolvedParams.c;
  const requestedId =
    typeof rawParam === "string" && rawParam.trim().length > 0
      ? rawParam.trim().toLowerCase()
      : null;

  const [conversationsResult, indexedDocumentCount] = await Promise.all([
    listUserConversations({ context }),
    getUserIndexedDocumentCount({ context }),
  ]);

  let initialConversationDetail: ConversationDetail | null = null;
  let initialError: string | null = conversationsResult.ok
    ? null
    : conversationsResult.error;

  if (requestedId !== null) {
    if (!isValidUuid(requestedId)) {
      initialError = "Invalid conversation identifier.";
    } else {
      const detailResult = await getConversationWithMessages(requestedId, {
        context,
      });
      if (detailResult.ok) {
        initialConversationDetail = detailResult.data;
      } else {
        initialError = detailResult.error;
      }
    }
  }

  return (
    <div className="space-y-6">
      <DashboardHeader
        title="AI Assistant"
        description="Ask natural-language questions and synthesize answers grounded in your personal library."
      />

      <ChatWorkspace
        initialConversations={
          conversationsResult.ok ? conversationsResult.data : []
        }
        initialConversationDetail={initialConversationDetail}
        initialRequestedConversationId={requestedId}
        initialError={initialError}
        indexedDocumentCount={indexedDocumentCount}
      />
    </div>
  );
}
