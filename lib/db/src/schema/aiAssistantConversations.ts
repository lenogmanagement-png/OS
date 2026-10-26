import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export type AssistantAction = {
  tool: string;
  input?: unknown;
  ok: boolean;
  detail?: string;
};
export type AssistantChatMessage = {
  id: string;
  requestId: string;
  role: "user" | "assistant";
  content: string;
  actions?: AssistantAction[];
  createdAt: string;
};

export const aiAssistantConversations = pgTable(
  "ai_assistant_conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: integer("owner_id").notNull(),
    title: text("title").notNull().default("New conversation"),
    messages: jsonb("messages")
      .$type<AssistantChatMessage[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    activeRequestId: uuid("active_request_id"),
    activeSince: timestamp("active_since", { withTimezone: true }),
    pendingActions: jsonb("pending_actions")
      .$type<AssistantAction[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("ai_assistant_conversations_owner_updated_idx").on(
      table.ownerId,
      table.updatedAt,
    ),
  ],
);
