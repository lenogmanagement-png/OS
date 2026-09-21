import { Router, type IRouter } from "express";
import { requireAuth, requireSuperAdmin } from "../middlewares/auth";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// Every route below requires an approved, authenticated super admin — this
// assistant can change payment status and other record fields, so it is
// deliberately not exposed to any other role.
router.use("/ai-assistant", requireAuth, requireSuperAdmin);

// Replit AI Integrations proxy (OpenAI-compatible). Keys are provisioned by
// the platform — no user-supplied API key required.
const MODEL = "gpt-5.6-terra";
const MAX_TOOL_ITERATIONS = 6;

function aiConfig(): { baseUrl: string; apiKey: string } | null {
  const baseUrl = process.env["AI_INTEGRATIONS_OPENAI_BASE_URL"];
  const apiKey = process.env["AI_INTEGRATIONS_OPENAI_API_KEY"];
  if (!baseUrl || !apiKey) return null;
  return { baseUrl: baseUrl.replace(/\/$/, ""), apiKey };
}

// ─── Internal API base ──────────────────────────────────────────────────
// Tool calls hit this server's own existing endpoints rather than touching
// the database directly. That means every validation rule, lock, and
// business rule already enforced in routes/contracts.ts (locked quotation
// fields, record-in-use locking, etc.) applies to the assistant exactly the
// same as it applies to a human editing the form — nothing is duplicated
// or bypassed here, and if those rules change later, the assistant's
// behavior updates automatically with them.
function internalBaseUrl(): string {
  const port = process.env["PORT"];
  return `http://localhost:${port}/api`;
}

async function callInternal(
  path: string,
  cookie: string | undefined,
  init?: RequestInit,
) {
  const res = await fetch(`${internalBaseUrl()}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(
      (body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : null) || `Request failed (${res.status})`,
    );
  }
  return body;
}

// ─── Tool definitions (OpenAI function-calling format) ──────────────────
const TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "find_records",
      description:
        "Search for contracts and SRFs by contract number, quotation number, SRF reference, PO number, requester, client, description, or section. Returns a short list of matches with their id — use the id from here with get_record or update_record.",
      parameters: {
        type: "object" as const,
        properties: {
          query: {
            type: "string" as const,
            description:
              "Free text to search for, e.g. an SRF reference, running number, or contractor name.",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_record",
      description:
        "Fetch the full current details of one contract or SRF record by its numeric id. Use this before updating a record to confirm you have the right one and to see its current field values.",
      parameters: {
        type: "object" as const,
        properties: {
          id: { type: "number" as const, description: "The record's id." },
        },
        required: ["id"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "update_record",
      description:
        "Update one or more fields on an existing contract or SRF record, by id. Common fields: paymentStatus ('Processing' | 'Sent for Payment' | 'Received Payment'), scStatus, srfSubmission, mcsDocStatus, cwcApproval, jobCompleted ('Yes'|'No'), invoiceStatus, quotationStatus, mcsApproved, invoiceApproved, remark, remarkPriority, cancelled, and date fields like scSubmissionDate/erpDate/poDate/invoiceDate/srfDate (as YYYY-MM-DD strings). Only pass the fields you actually want to change. Some fields are locked once a quotation/invoice is submitted or approved — if that happens, the record's current status will explain why.",
      parameters: {
        type: "object" as const,
        properties: {
          id: { type: "number" as const, description: "The record's id." },
          patch: {
            type: "object" as const,
            description:
              'An object of only the fields to change, e.g. { "paymentStatus": "Received Payment" }.',
          },
        },
        required: ["id", "patch"],
      },
    },
  },
];

const SYSTEM_PROMPT = `You are the internal admin assistant for Lenog's Operation Department Operating System, a contract and SRF (Service Request Form) tracking tool. You are only ever used by the super admin, directly, inside the app.

You can search for records, read their full details, and update fields on them — including payment status, submission status, and approval flags — using the tools provided. Always use find_records or get_record first when you are not already certain which record and id you are acting on; never guess an id.

When you update a record, briefly confirm in plain language what you changed and on which record (by its SRF reference or contract number, not just its id) so the person can see what happened. If a tool call fails (for example, a field is locked), explain why in plain language rather than retrying blindly.

Keep replies short and direct. This is an internal operations tool, not a customer-facing chat.`;

type ChatMessage = { role: "user" | "assistant"; content: string };

type OpenAIToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type OpenAIMessage = {
  role: string;
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
};

router.post("/ai-assistant/chat", async (req, res): Promise<void> => {
  const config = aiConfig();
  if (!config) {
    res.status(500).json({
      error:
        "The AI integration is not configured on this server. Restart the server and try again.",
    });
    return;
  }

  const incoming = req.body?.messages as ChatMessage[] | undefined;
  if (!Array.isArray(incoming) || incoming.length === 0) {
    res.status(400).json({ error: "messages must be a non-empty array." });
    return;
  }

  const cookie = req.headers.cookie;
  const conversation: OpenAIMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...incoming.map((m) => ({ role: m.role, content: m.content })),
  ];

  const actions: { tool: string; input: unknown; ok: boolean }[] = [];

  try {
    for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
      const apiRes = await fetch(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: MODEL,
          reasoning_effort: "none",
          max_completion_tokens: 8192,
          tools: TOOLS,
          messages: conversation,
        }),
      });

      if (!apiRes.ok) {
        const errBody = await apiRes.text();
        logger.error({ status: apiRes.status, errBody }, "AI proxy error");
        res
          .status(502)
          .json({ error: "The assistant is temporarily unavailable." });
        return;
      }

      const data = (await apiRes.json()) as {
        choices?: { message?: OpenAIMessage }[];
      };
      const message = data.choices?.[0]?.message as OpenAIMessage | undefined;
      if (!message) {
        logger.error({ data }, "AI proxy returned no message");
        res
          .status(502)
          .json({ error: "The assistant is temporarily unavailable." });
        return;
      }

      const toolCalls = message.tool_calls ?? [];
      if (toolCalls.length === 0) {
        res.json({ reply: (message.content ?? "").trim() || "Done.", actions });
        return;
      }

      // Assistant's tool-call turn goes back into the conversation verbatim.
      conversation.push(message);

      for (const call of toolCalls) {
        let input: Record<string, unknown> = {};
        try {
          input = JSON.parse(call.function.arguments || "{}");
        } catch {
          // fall through with empty input; the tool will report the failure
        }
        let resultPayload: unknown;
        let ok = true;
        try {
          if (call.function.name === "find_records") {
            const q = encodeURIComponent(String(input["query"] ?? ""));
            resultPayload = await callInternal(`/search?q=${q}`, cookie);
          } else if (call.function.name === "get_record") {
            resultPayload = await callInternal(
              `/contracts/${input["id"]}`,
              cookie,
            );
          } else if (call.function.name === "update_record") {
            resultPayload = await callInternal(
              `/contracts/${input["id"]}`,
              cookie,
              {
                method: "PATCH",
                body: JSON.stringify(input["patch"] ?? {}),
              },
            );
          } else {
            throw new Error(`Unknown tool: ${call.function.name}`);
          }
        } catch (err) {
          ok = false;
          resultPayload = {
            error: err instanceof Error ? err.message : "Tool call failed",
          };
        }
        actions.push({ tool: call.function.name, input, ok });
        conversation.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(resultPayload),
        });
      }
    }

    res.json({
      reply:
        "That took more steps than expected, so I stopped to avoid looping. Try asking again, more specifically.",
      actions,
    });
  } catch (err) {
    logger.error({ err }, "AI assistant chat failed");
    res.status(500).json({ error: "Something went wrong. Try again." });
  }
});

export default router;
