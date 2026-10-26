import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  aiAssistantConversations as chats,
  type AssistantAction,
  type AssistantChatMessage,
} from "@workspace/db";

export class ChatHistoryError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const staleAfterMs = 5 * 60 * 1000;
const owned = (id: string, ownerId: number) =>
  and(eq(chats.id, id), eq(chats.ownerId, ownerId));
const interrupted =
  "The previous request was interrupted. Review its recorded actions before asking for another change.";
const busy = (row: typeof chats.$inferSelect) =>
  Boolean(
    row.activeRequestId &&
    row.activeSince &&
    Date.now() - row.activeSince.getTime() < staleAfterMs,
  );

export function conversationContext(messages: AssistantChatMessage[]) {
  const context: { role: "user" | "assistant"; content: string }[] = [];
  let characters = 0;
  for (const message of [...messages].reverse()) {
    const details = message.actions
      ?.filter((action) => action.detail)
      .map((action) => action.detail)
      .join("\n");
    const content = `${message.content}${details ? `\nRecorded action results:\n${details}` : ""}`;
    if (
      context.length >= 40 ||
      (context.length > 0 && characters + content.length > 60000)
    )
      break;
    context.unshift({ role: message.role, content });
    characters += content.length;
  }
  return context;
}

export function searchConversationHistory(
  messages: AssistantChatMessage[],
  query: string,
  offset: number,
  limit: number,
) {
  const matches = messages.filter((message) =>
    `${message.content}\n${message.actions?.map((action) => action.detail ?? "").join("\n") ?? ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return {
    total: matches.length,
    offset,
    limit,
    hasMore: offset + limit < matches.length,
    messages: matches
      .slice(offset, offset + limit)
      .map((message) => ({
        role: message.role,
        createdAt: message.createdAt,
        content: message.content.slice(0, 12000),
        truncated: message.content.length > 12000,
        actions: message.actions?.map((action) => ({
          tool: action.tool,
          ok: action.ok,
          detail: action.detail,
        })),
      })),
    note: "These are historical messages from this conversation. Re-read contract records for current facts.",
  };
}

export async function listConversations(
  ownerId: number,
  offset: number,
  limit: number,
) {
  const rows = await db
    .select({
      id: chats.id,
      title: chats.title,
      createdAt: chats.createdAt,
      updatedAt: chats.updatedAt,
      messageCount: sql<number>`jsonb_array_length(${chats.messages})`,
    })
    .from(chats)
    .where(eq(chats.ownerId, ownerId))
    .orderBy(desc(chats.updatedAt), desc(chats.id))
    .offset(offset)
    .limit(limit + 1);
  return {
    conversations: rows.slice(0, limit),
    offset,
    limit,
    hasMore: rows.length > limit,
  };
}

export async function createConversation(ownerId: number) {
  const [conversation] = await db.insert(chats).values({ ownerId }).returning({
    id: chats.id,
    title: chats.title,
    createdAt: chats.createdAt,
    updatedAt: chats.updatedAt,
  });
  return conversation;
}

export async function getConversation(id: string, ownerId: number) {
  const [row] = await db.select().from(chats).where(owned(id, ownerId));
  if (!row) throw new ChatHistoryError(404, "Conversation not found.");
  const messages = [...row.messages];
  if (row.activeRequestId && !busy(row))
    messages.push({
      id: `interrupted-${row.activeRequestId}`,
      requestId: row.activeRequestId,
      role: "assistant",
      content: interrupted,
      actions: row.pendingActions,
      createdAt: (row.activeSince ?? row.updatedAt).toISOString(),
    });
  return {
    conversation: {
      id: row.id,
      title: row.title,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      isProcessing: busy(row),
    },
    messages,
  };
}

export type ActiveTurn = {
  conversationId: string;
  ownerId: number;
  requestId: string;
  messages: AssistantChatMessage[];
};
export async function beginConversationTurn(
  conversationId: string,
  ownerId: number,
  requestId: string,
  message: string,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(chats)
      .where(owned(conversationId, ownerId))
      .for("update");
    if (!row) throw new ChatHistoryError(404, "Conversation not found.");
    const priorUser = row.messages.find(
      (m) => m.requestId === requestId && m.role === "user",
    );
    const priorReply = row.messages.find(
      (m) => m.requestId === requestId && m.role === "assistant",
    );
    if (priorUser && priorUser.content !== message)
      throw new ChatHistoryError(
        409,
        "This request ID was already used for a different message.",
      );
    if (priorReply)
      return {
        replayed: {
          reply: priorReply.content,
          actions: priorReply.actions ?? [],
          conversationId,
        },
      };
    if (busy(row))
      throw new ChatHistoryError(
        409,
        "This conversation is still processing a message. Wait for its reply or reopen it to check progress.",
      );
    const messages = [...row.messages];
    if (row.activeRequestId)
      messages.push({
        id: randomUUID(),
        requestId: row.activeRequestId,
        role: "assistant",
        content: interrupted,
        actions: row.pendingActions,
        createdAt: new Date().toISOString(),
      });
    if (priorUser)
      throw new ChatHistoryError(
        409,
        "This request was interrupted and will not be repeated. Reopen the conversation to review recorded actions.",
      );
    messages.push({
      id: randomUUID(),
      requestId,
      role: "user",
      content: message,
      createdAt: new Date().toISOString(),
    });
    const title =
      row.messages.length === 0
        ? message.replace(/\s+/g, " ").slice(0, 90)
        : row.title;
    await tx
      .update(chats)
      .set({
        messages,
        title,
        activeRequestId: requestId,
        activeSince: new Date(),
        pendingActions: [],
        updatedAt: new Date(),
      })
      .where(owned(conversationId, ownerId));
    return {
      turn: {
        conversationId,
        ownerId,
        requestId,
        messages,
      } satisfies ActiveTurn,
    };
  });
}

export async function saveTurnProgress(
  turn: ActiveTurn,
  actions: AssistantAction[],
) {
  const result = await db
    .update(chats)
    .set({ pendingActions: [...actions], activeSince: new Date() })
    .where(
      and(
        owned(turn.conversationId, turn.ownerId),
        eq(chats.activeRequestId, turn.requestId),
      ),
    )
    .returning({ id: chats.id });
  if (!result.length)
    throw new ChatHistoryError(
      409,
      "This conversation is no longer processing this request.",
    );
}

export async function finishConversationTurn(
  turn: ActiveTurn,
  content: string,
  actions: AssistantAction[],
) {
  const messages: AssistantChatMessage[] = [
    ...turn.messages,
    {
      id: randomUUID(),
      requestId: turn.requestId,
      role: "assistant",
      content,
      actions: [...actions],
      createdAt: new Date().toISOString(),
    },
  ];
  const result = await db
    .update(chats)
    .set({
      messages,
      activeRequestId: null,
      activeSince: null,
      pendingActions: [],
      updatedAt: new Date(),
    })
    .where(
      and(
        owned(turn.conversationId, turn.ownerId),
        eq(chats.activeRequestId, turn.requestId),
      ),
    )
    .returning({ id: chats.id });
  if (!result.length)
    throw new ChatHistoryError(
      409,
      "This conversation could not be saved because its active request changed.",
    );
}
