import { Router, type IRouter } from "express";
import { requireAuth, requireSuperAdmin } from "../middlewares/auth";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// Every route below requires an approved, authenticated super admin — this
// assistant can change payment status and other record fields, so it is
// deliberately not exposed to any other role.
router.use("/ai-assistant", requireAuth, requireSuperAdmin);

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-sonnet-5";
const MAX_TOOL_ITERATIONS = 6;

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

// ─── Tool definitions ───────────────────────────────────────────────────
const TOOLS = [
  {
    name: "find_records",
    description:
      "Search for contracts and SRFs by contract number, quotation number, SRF reference, PO number, requester, client, description, or section. Returns a short list of matches with their id — use the id from here with get_record or update_record.",
    input_schema: {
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
  {
    name: "get_record",
    description:
      "Fetch the full current details of one contract or SRF record by its numeric id. Use this before updating a record to confirm you have the right one and to see its current field values.",
    input_schema: {
      type: "object" as const,
      properties: {
        id: { type: "number" as const, description: "The record's id." },
      },
      required: ["id"],
    },
  },
  {
    name: "update_record",
    description:
      "Update one or more fields on an existing contract or SRF record, by id. Common fields: paymentStatus ('Sent for Payment' | 'Received Payment'), scStatus, srfSubmission, mcsDocStatus, cwcApproval, jobCompleted ('Yes'|'No'), invoiceStatus, quotationStatus, mcsApproved, invoiceApproved, remark, remarkPriority, cancelled, and date fields like scSubmissionDate/erpDate/poDate/invoiceDate/srfDate (as YYYY-MM-DD strings). Only pass the fields you actually want to change. Some fields are locked once a quotation/invoice is submitted or approved — if that happens, the record's current status will explain why.",
    input_schema: {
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
];

const SYSTEM_PROMPT = `You are the internal admin assistant for Lenog's Operation Department Operating System, a contract and SRF (Service Request Form) tracking tool. You are only ever used by the super admin, directly, inside the app.

You can search for records, read their full details, and update fields on them — including payment status, submission status, and approval flags — using the tools provided. Always use find_records or get_record first when you are not already certain which record and id you are acting on; never guess an id.

When you update a record, briefly confirm in plain language what you changed and on which record (by its SRF reference or contract number, not just its id) so the person can see what happened. If a tool call fails (for example, a field is locked), explain why in plain language rather than retrying blindly.

Keep replies short and direct. This is an internal operations tool, not a customer-facing chat.`;

type ChatMessage = { role: "user" | "assistant"; content: string };

router.post("/ai-assistant/chat", async (req, res): Promise<void> => {
  const apiKey = process.env["ANTHROPIC_API_KEY"];
  if (!apiKey) {
    res.status(500).json({
      error:
        "ANTHROPIC_API_KEY is not set. Add it in Replit's Secrets tab, then restart the server.",
    });
    return;
  }

  const incoming = req.body?.messages as ChatMessage[] | undefined;
  if (!Array.isArray(incoming) || incoming.length === 0) {
    res.status(400).json({ error: "messages must be a non-empty array." });
    return;
  }

  const cookie = req.headers.cookie;
  // Anthropic message content blocks — kept loose here since this array
  // mixes plain-text turns with tool_use/tool_result blocks as the loop
  // runs, and the SDK's own types aren't installed (no new dependency was
  // added for this feature — same philosophy as the rest of the API
  // server, see lib/db/src/auth/password.ts).
  const conversation: { role: string; content: unknown }[] = incoming.map(
    (m) => ({ role: m.role, content: m.content }),
  );

  const actions: { tool: string; input: unknown; ok: boolean }[] = [];

  try {
    for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
      const apiRes = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 1024,
          system: SYSTEM_PROMPT,
          tools: TOOLS,
          messages: conversation,
        }),
      });

      if (!apiRes.ok) {
        const errBody = await apiRes.text();
        logger.error({ status: apiRes.status, errBody }, "Anthropic API error");
        res
          .status(502)
          .json({ error: "The assistant is temporarily unavailable." });
        return;
      }

      const data = await apiRes.json();
      const blocks = (data.content ?? []) as {
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: Record<string, unknown>;
      }[];

      if (data.stop_reason !== "tool_use") {
        const reply = blocks
          .filter((b) => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        res.json({ reply: reply || "Done.", actions });
        return;
      }

      // Assistant's tool_use turn goes back into the conversation verbatim.
      conversation.push({ role: "assistant", content: blocks });

      const toolResults: {
        type: "tool_result";
        tool_use_id: string;
        content: string;
      }[] = [];

      for (const block of blocks) {
        if (block.type !== "tool_use" || !block.id || !block.name) continue;
        const input = block.input ?? {};
        let resultPayload: unknown;
        let ok = true;
        try {
          if (block.name === "find_records") {
            const q = encodeURIComponent(String(input["query"] ?? ""));
            resultPayload = await callInternal(`/search?q=${q}`, cookie);
          } else if (block.name === "get_record") {
            resultPayload = await callInternal(
              `/contracts/${input["id"]}`,
              cookie,
            );
          } else if (block.name === "update_record") {
            resultPayload = await callInternal(
              `/contracts/${input["id"]}`,
              cookie,
              {
                method: "PATCH",
                body: JSON.stringify(input["patch"] ?? {}),
              },
            );
          } else {
            throw new Error(`Unknown tool: ${block.name}`);
          }
        } catch (err) {
          ok = false;
          resultPayload = {
            error: err instanceof Error ? err.message : "Tool call failed",
          };
        }
        actions.push({ tool: block.name, input, ok });
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: JSON.stringify(resultPayload),
        });
      }

      conversation.push({ role: "user", content: toolResults });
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
