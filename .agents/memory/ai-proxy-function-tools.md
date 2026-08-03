---
name: AI proxy function tools quirk
description: gpt-5.6 models via Replit AI Integrations chat/completions reject function tools unless reasoning is disabled
---

The Replit AI Integrations OpenAI proxy returns 400 ("Function tools with reasoning_effort are not supported ... in /v1/chat/completions") when calling gpt-5.6-* with `tools` on the chat completions endpoint.

**Why:** the proxy defaults reasoning on; function tools + reasoning only work on `/v1/responses`.

**How to apply:** when using `tools` with gpt-5.6 models on `/chat/completions`, set `reasoning_effort: "none"` in the request body (or switch to the Responses API).
