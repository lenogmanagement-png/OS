import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import express from "express";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { aiAssistantConversations as chats } from "@workspace/db";
import assistantRouter from "./aiAssistant";
import {
  beginConversationTurn,
  ChatHistoryError,
  conversationContext,
  createConversation,
  finishConversationTurn,
  getConversation,
  listConversations,
  saveTurnProgress,
} from "../lib/assistantHistory";

// Real PostgreSQL persistence and locking, in a fresh schema. App records and
// user sessions are never read or written by this suite.
const connectionString =
  process.env.APP_DATABASE_URL || process.env.DATABASE_URL;
const skip = !connectionString;
const schema = `assistant_history_test_${randomUUID().replace(/-/g, "")}`;
const { Pool } = createRequire(path.join(process.cwd(), "lib/db/package.json"))(
  "pg",
);
const adminPool = new Pool({ connectionString });
const testPool = new Pool({
  connectionString,
  options: `-c search_path=${schema}`,
});
const database = drizzle(testPool);

before(async () => {
  if (skip) return;
  await adminPool.query(`CREATE SCHEMA "${schema}"`);
  await testPool.query(`CREATE TABLE ai_assistant_conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id integer NOT NULL,
    title text NOT NULL DEFAULT 'New conversation', messages jsonb NOT NULL DEFAULT '[]'::jsonb,
    active_request_id uuid, active_since timestamptz, pending_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  (globalThis as any).__assistantHistoryDb = database;
});
beforeEach(async () => {
  if (!skip) await testPool.query("TRUNCATE ai_assistant_conversations");
});
after(async () => {
  delete (globalThis as any).__assistantHistoryDb;
  await testPool.end();
  if (!skip) await adminPool.query(`DROP SCHEMA "${schema}" CASCADE`);
  await adminPool.end();
});

test(
  "conversations persist messages, actions, title, ordering and owner isolation",
  { skip },
  async () => {
    const chat = await createConversation(11);
    const requestId = randomUUID();
    const started = await beginConversationTurn(
      chat.id,
      11,
      requestId,
      "Summarise maintenance contracts",
    );
    assert.ok(started.turn);
    const actions = [
      { tool: "get_contract_report", ok: true, detail: "Analysed all SRFs" },
    ];
    await finishConversationTurn(
      started.turn!,
      "There are two current contracts.",
      actions,
    );
    const reopened = await getConversation(chat.id, 11);
    assert.equal(reopened.messages.length, 2);
    assert.equal(
      reopened.conversation.title,
      "Summarise maintenance contracts",
    );
    assert.equal(reopened.messages[1].actions?.[0].tool, "get_contract_report");
    assert.equal(reopened.conversation.isProcessing, false);
    assert.equal(
      (await listConversations(11, 0, 50)).conversations[0].messageCount,
      2,
    );
    assert.equal((await listConversations(22, 0, 50)).conversations.length, 0);
    await assert.rejects(
      getConversation(chat.id, 22),
      (error) => error instanceof ChatHistoryError && error.status === 404,
    );
    await assert.rejects(
      beginConversationTurn(
        chat.id,
        22,
        randomUUID(),
        "Read another person's chat",
      ),
      (error) => error instanceof ChatHistoryError && error.status === 404,
    );
  },
);

test(
  "continuing a saved conversation supplies its stored messages and action evidence",
  { skip },
  async () => {
    const chat = await createConversation(11);
    const first = await beginConversationTurn(
      chat.id,
      11,
      randomUUID(),
      "Mark SRF-14 paid",
    );
    await finishConversationTurn(first.turn!, "Updated SRF-14.", [
      {
        tool: "update_record",
        ok: true,
        detail: "SRF-14 (ID 14): verified paymentStatus.",
      },
    ]);
    const next = await beginConversationTurn(
      chat.id,
      11,
      randomUUID(),
      "What was changed?",
    );
    const context = conversationContext(next.turn!.messages);
    assert.equal(context.length, 3);
    assert.match(context[1].content, /verified paymentStatus/);
    assert.equal(context.at(-1)?.content, "What was changed?");
  },
);

test(
  "duplicate request IDs return saved replies and cannot replay a record change",
  { skip },
  async () => {
    const chat = await createConversation(11);
    const requestId = randomUUID();
    const first = await beginConversationTurn(
      chat.id,
      11,
      requestId,
      "Mark the payment received",
    );
    await finishConversationTurn(first.turn!, "Verified paymentStatus", [
      { tool: "update_record", ok: true },
    ]);
    const again = await beginConversationTurn(
      chat.id,
      11,
      requestId,
      "Mark the payment received",
    );
    assert.equal(again.replayed?.reply, "Verified paymentStatus");
    assert.equal((await getConversation(chat.id, 11)).messages.length, 2);
    await assert.rejects(
      beginConversationTurn(chat.id, 11, requestId, "A different command"),
      (error) => error instanceof ChatHistoryError && error.status === 409,
    );
  },
);

test(
  "concurrent requests lock the conversation and accept only one pending turn",
  { skip },
  async () => {
    const chat = await createConversation(11);
    const results = await Promise.allSettled([
      beginConversationTurn(chat.id, 11, randomUUID(), "First message"),
      beginConversationTurn(chat.id, 11, randomUUID(), "Second message"),
    ]);
    assert.equal(
      results.filter((result) => result.status === "fulfilled").length,
      1,
    );
    const failure = results.find(
      (result) => result.status === "rejected",
    ) as PromiseRejectedResult;
    assert.equal(failure.reason.status, 409);
    assert.equal(
      (await getConversation(chat.id, 11)).conversation.isProcessing,
      true,
    );
  },
);

test(
  "interrupted chats retain action evidence and can continue without repeating the old request",
  { skip },
  async () => {
    const chat = await createConversation(11);
    const first = await beginConversationTurn(
      chat.id,
      11,
      randomUUID(),
      "Update payment",
    );
    await saveTurnProgress(first.turn!, [
      { tool: "update_record", ok: true, detail: "Verified paymentStatus" },
    ]);
    await database
      .update(chats)
      .set({ activeSince: new Date(Date.now() - 6 * 60 * 1000) })
      .where(eq(chats.id, chat.id));
    const reopened = await getConversation(chat.id, 11);
    assert.equal(reopened.conversation.isProcessing, false);
    assert.match(reopened.messages[1].content, /interrupted/);
    assert.equal(reopened.messages[1].actions?.[0].ok, true);
    const next = await beginConversationTurn(
      chat.id,
      11,
      randomUUID(),
      "Show its current status",
    );
    await finishConversationTurn(next.turn!, "Payment received", []);
    const finished = await getConversation(chat.id, 11);
    assert.equal(finished.messages.length, 4);
    assert.match(finished.messages[1].content, /interrupted/);
    await assert.rejects(
      finishConversationTurn(first.turn!, "Late old response", []),
      (error) => error instanceof ChatHistoryError && error.status === 409,
    );
  },
);

test(
  "conversation context stays bounded while the complete saved transcript remains intact",
  { skip },
  async () => {
    const messages = Array.from({ length: 100 }, (_, index) => ({
      id: randomUUID(),
      requestId: randomUUID(),
      role: index % 2 ? ("assistant" as const) : ("user" as const),
      content: "Long report ".repeat(1000),
      createdAt: new Date().toISOString(),
    }));
    const context = conversationContext(messages);
    assert.ok(context.length <= 40);
    assert.ok(
      context.reduce((sum, message) => sum + message.content.length, 0) <=
        60000,
    );
    assert.equal(messages.length, 100);
  },
);

const realFetch = globalThis.fetch;
async function withApi(
  run: (
    request: (
      pathname: string,
      method?: string,
      body?: unknown,
      ownerId?: number,
    ) => Promise<{ status: number; body: any }>,
    calls: any[],
  ) => Promise<void>,
  responses: any[],
) {
  const previous = {
    base: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    key: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
    port: process.env.PORT,
  };
  process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "https://history-model.invalid";
  process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "synthetic-key";
  process.env.PORT = "9999";
  const calls: any[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    if (url.startsWith("https://history-model.invalid/")) {
      calls.push(JSON.parse(String(init.body)));
      const response = responses.shift();
      assert.ok(response, "Unexpected model request");
      return response instanceof Response ? response : Response.json(response);
    }
    assert.equal(url, "http://localhost:9999/api/contracts/14");
    const record = {
      id: 14,
      parentContractId: 1,
      srfReference: "SRF-14",
      paymentStatus: "Processing",
    };
    return Response.json(
      init.method === "PATCH"
        ? { ...record, ...JSON.parse(String(init.body)) }
        : record,
    );
  }) as typeof fetch;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = {
      id: Number(req.headers["x-test-owner"] ?? 11),
      role: "super_admin",
      status: "approved",
    } as any;
    next();
  });
  app.use("/api", assistantRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    await run(async (pathname, method = "GET", body, ownerId = 11) => {
      const response = await realFetch(
        `http://127.0.0.1:${(server.address() as { port: number }).port}/api/ai-assistant${pathname}`,
        {
          method,
          headers: {
            "content-type": "application/json",
            "x-test-owner": String(ownerId),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
      );
      return { status: response.status, body: await response.json() };
    }, calls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [key, value] of [
      ["AI_INTEGRATIONS_OPENAI_BASE_URL", previous.base],
      ["AI_INTEGRATIONS_OPENAI_API_KEY", previous.key],
      ["PORT", previous.port],
    ]) {
      if (value === undefined) delete process.env[key!];
      else process.env[key!] = value;
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
const modelReply = (content: string) => ({
  choices: [{ message: { role: "assistant", content } }],
});
const modelTool = (name: string, input: unknown) => ({
  choices: [
    {
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: randomUUID(),
            type: "function",
            function: { name, arguments: JSON.stringify(input) },
          },
        ],
      },
    },
  ],
});

test(
  "history API reopens a chat, continues from server history and rejects cross-owner access",
  { skip },
  async () => {
    await withApi(
      async (request, calls) => {
        const created = await request("/conversations", "POST", {});
        assert.equal(created.status, 201);
        const conversationId = created.body.conversation.id;
        const first = {
          conversationId,
          requestId: randomUUID(),
          message: "Summarise the contract",
        };
        assert.equal((await request("/chat", "POST", first)).status, 200);
        assert.equal(
          (await request(`/conversations/${conversationId}`)).body.messages
            .length,
          2,
        );
        assert.equal(
          (
            await request("/chat", "POST", {
              ...first,
              requestId: randomUUID(),
              message: "Explain the next step",
            })
          ).status,
          200,
        );
        assert.equal(
          calls[1].messages.filter((message: any) => message.role !== "system")
            .length,
          3,
        );
        assert.equal(calls[1].messages.at(-2).content, "Prior saved report");
        assert.equal(
          (
            await request(
              `/conversations/${conversationId}`,
              "GET",
              undefined,
              22,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await request(
              "/chat",
              "POST",
              { ...first, requestId: randomUUID() },
              22,
            )
          ).status,
          404,
        );
        assert.equal(
          (await request("/conversations", "GET", undefined, 22)).body
            .conversations.length,
          0,
        );
        assert.equal(
          (await request("/chat", "POST", first)).body.reply,
          "Prior saved report",
        );
        assert.equal(calls.length, 2);
      },
      [
        modelReply("Prior saved report"),
        modelReply("Next step based on the prior report"),
      ],
    );
  },
);

test(
  "a model failure after a verified update is saved with its action evidence",
  { skip },
  async () => {
    await withApi(
      async (request) => {
        const created = await request("/conversations", "POST", {});
        const conversationId = created.body.conversation.id;
        const result = await request("/chat", "POST", {
          conversationId,
          requestId: randomUUID(),
          message: "Mark SRF-14 paid",
          allowUpdates: true,
        });
        assert.equal(result.status, 502);
        const reopened = await request(`/conversations/${conversationId}`);
        assert.equal(reopened.body.messages.length, 2);
        assert.match(
          reopened.body.messages[1].content,
          /temporarily unavailable/,
        );
        assert.equal(reopened.body.messages[1].actions[1].ok, true);
        assert.match(
          reopened.body.messages[1].actions[1].detail,
          /verified paymentStatus/,
        );
      },
      [
        modelTool("get_record", { id: 14 }),
        modelTool("update_record", {
          id: 14,
          patch: { paymentStatus: "Received Payment" },
        }),
        new Response("unavailable", { status: 503 }),
      ],
    );
  },
);

test(
  "the assistant can retrieve earlier discussion inside its own saved conversation",
  { skip },
  async () => {
    await withApi(
      async (request, calls) => {
        const created = await request("/conversations", "POST", {});
        const conversationId = created.body.conversation.id;
        await request("/chat", "POST", {
          conversationId,
          requestId: randomUUID(),
          message: "Remember that the first issue is pending SC.",
        });
        const result = await request("/chat", "POST", {
          conversationId,
          requestId: randomUUID(),
          message: "What was the first issue?",
        });
        assert.equal(result.status, 200);
        assert.equal(result.body.actions[0].tool, "get_conversation_history");
        const toolMessage = calls[2].messages.find(
          (message: any) => message.role === "tool",
        );
        const history = JSON.parse(toolMessage.content);
        assert.equal(history.total, 2);
        assert.ok(
          history.messages.some((message: any) =>
            message.content.includes("pending SC"),
          ),
        );
        assert.match(history.note, /historical/);
      },
      [
        modelReply("The first issue is pending SC."),
        modelTool("get_conversation_history", { query: "pending SC" }),
        modelReply("We discussed pending service confirmation."),
      ],
    );
  },
);
