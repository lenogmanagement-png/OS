// Browser regression checks intercept every API call and never use live data.
import { test } from "node:test";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);

test("assistant reports render tables and contract links, preserve actions on failure, and require edit mode", async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    const errors = [];
    const chats = [];
    const saved = new Map();
    const firstChatId = "11111111-1111-4111-8111-111111111111";
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/socket.io/**", (route) => route.abort());
    await page.route("**/api/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (body, status = 200) =>
        route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify(body),
        });
      if (path === "/api/auth/me")
        return json({
          user: {
            id: 11,
            firstName: "Fixture",
            lastName: "Admin",
            email: "fixture@example.invalid",
            companyType: "lenog",
            department: "Operation",
            role: "super_admin",
            status: "approved",
            moduleAccess: null,
            moduleViewOnly: [],
          },
        });
      if (path === "/api/notifications")
        return json({ modules: [], items: [] });
      if (path === "/api/workspace/tasks") return json({ categories: [] });
      if (path === "/api/ai-assistant/conversations") {
        if (route.request().method() === "POST") {
          const id =
            saved.size === 0
              ? firstChatId
              : "22222222-2222-4222-8222-222222222222";
          const conversation = {
            id,
            title: "New conversation",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            isProcessing: false,
          };
          saved.set(id, { conversation, messages: [] });
          return json({ conversation }, 201);
        }
        return json({
          conversations: [...saved.values()].map((chat) => ({
            ...chat.conversation,
            messageCount: chat.messages.length,
          })),
          offset: 0,
          limit: 50,
          hasMore: false,
        });
      }
      if (path.startsWith("/api/ai-assistant/conversations/")) {
        const chat = saved.get(path.split("/").at(-1));
        return chat
          ? json(chat)
          : json({ error: "Conversation not found." }, 404);
      }
      if (path === "/api/ai-assistant/chat") {
        const request = route.request().postDataJSON();
        chats.push(request);
        const chat = saved.get(request.conversationId);
        assert.ok(chat);
        if (!chat.messages.length)
          chat.conversation.title = request.message.slice(0, 90);
        const response =
          chats.length === 1
            ? {
                reply:
                  "## Contract report\n\n**As of 26 October 2026**\n\n| Contract | Unpaid |\n| --- | ---: |\n| [CTR-A](/contracts/1) | RM 100.00 |\n\n- [SRF-14](/contracts/1?srf=14) needs follow-up.\n\n<script>window.assistantUnsafe=true</script>\n[Unsafe](javascript:alert(1))",
                actions: [{ tool: "get_contract_report", input: {}, ok: true }],
              }
            : chats.length === 2
              ? {
                  error:
                    "The assistant could not finish. Review completed actions.",
                  actions: [
                    {
                      tool: "update_record",
                      input: { id: 14 },
                      ok: true,
                      detail: "SRF-14 (ID 14): verified paymentStatus.",
                    },
                  ],
                }
              : {
                  reply:
                    chats.length === 3
                      ? "Continued from the saved contract conversation."
                      : "Separate conversation saved.",
                  actions: [],
                };
        chat.messages.push(
          {
            id: `${request.requestId}-user`,
            requestId: request.requestId,
            role: "user",
            content: request.message,
            createdAt: new Date().toISOString(),
          },
          {
            id: `${request.requestId}-assistant`,
            requestId: request.requestId,
            role: "assistant",
            content: response.reply || response.error,
            actions: response.actions,
            createdAt: new Date().toISOString(),
          },
        );
        return json(
          { ...response, conversationId: request.conversationId },
          chats.length === 2 ? 502 : 200,
        );
      }
      return json([]);
    });
    await page.goto(
      `${process.env.OPS_TEST_URL || "http://127.0.0.1:24452"}/admin/ai-assistant`,
    );
    await page
      .getByText("Connected to Contract Management only.", { exact: false })
      .waitFor();
    const reportMode = page.getByRole("button", {
      name: "Report & analyse",
      exact: true,
    });
    const editMode = page.getByRole("button", {
      name: "Edit records",
      exact: true,
    });
    assert.equal(await reportMode.getAttribute("aria-pressed"), "true");
    await page
      .getByRole("button", {
        name: "What are the biggest red flags in Contract Management right now?",
        exact: true,
      })
      .click();
    await page.getByRole("table").waitFor();
    assert.equal(chats[0].allowUpdates, false);
    assert.equal(
      await page
        .getByRole("link", { name: "SRF-14", exact: true })
        .getAttribute("href"),
      "/contracts/1?srf=14",
    );
    assert.equal(
      await page.getByRole("table").locator("tbody tr").innerText(),
      "CTR-A\tRM 100.00",
    );
    assert.equal(
      await page.getByRole("link", { name: "Unsafe", exact: true }).count(),
      0,
    );
    assert.equal(await page.evaluate(() => window.assistantUnsafe), undefined);
    await page
      .getByText("Analysed contract records", { exact: true })
      .waitFor();
    await editMode.click();
    const input = page.getByRole("textbox", {
      name: "Message the Contract Management assistant",
    });
    await input.fill("Mark SRF-14 as Received Payment");
    await input.press("Enter");
    await page
      .getByText("SRF-14 (ID 14): verified paymentStatus.", { exact: true })
      .waitFor();
    assert.equal(chats[1].allowUpdates, true);
    assert.equal(chats[1].message, "Mark SRF-14 as Received Payment");
    assert.equal(chats[1].conversationId, firstChatId);
    assert.equal(typeof chats[1].requestId, "string");
    assert.equal(chats[1].messages, undefined); // Context comes from the saved server transcript.
    await page
      .getByRole("button", { name: "New conversation", exact: true })
      .click();
    assert.equal(await page.getByRole("table").count(), 0);
    assert.equal(await reportMode.getAttribute("aria-pressed"), "true");
    const savedChat = page.getByRole("button", {
      name: "Open conversation: What are the biggest red flags in Contract Management right now?",
      exact: true,
    });
    await savedChat.click();
    await page.getByRole("table").waitFor();
    await page
      .getByText("SRF-14 (ID 14): verified paymentStatus.", { exact: true })
      .waitFor();
    assert.equal(await reportMode.getAttribute("aria-pressed"), "true");
    await page.reload();
    await page.getByRole("table").waitFor();
    await input.fill("Continue the previous contract analysis");
    await input.press("Enter");
    await page
      .getByText("Continued from the saved contract conversation.", {
        exact: true,
      })
      .waitFor();
    assert.equal(chats[2].conversationId, firstChatId);
    assert.equal(chats[2].allowUpdates, false);
    assert.equal(saved.get(firstChatId).messages.length, 6);
    await page
      .getByRole("button", { name: "New conversation", exact: true })
      .click();
    assert.equal(await page.getByRole("table").count(), 0);
    await input.fill("Start a separate contract analysis");
    await input.press("Enter");
    await page
      .getByText("Separate conversation saved.", { exact: true })
      .waitFor();
    assert.equal(saved.size, 2);
    assert.notEqual(chats[3].conversationId, firstChatId);
    assert.equal(saved.get(firstChatId).messages.length, 6);
    await savedChat.click();
    await page.getByRole("table").waitFor();
    assert.equal(chats.length, 4); // Reopening does not resend old messages or actions.
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
