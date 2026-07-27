import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Sparkles, Send, User, AlertTriangle, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  actions?: { tool: string; input: unknown; ok: boolean }[];
};

const SUGGESTIONS = [
  "Find SRF-2026-004 and show me its current status",
  "Mark the payment for running number RN-014 as Received Payment",
  "Which records still have Pending Submission for SC status?",
];

function actionLabel(a: { tool: string; ok: boolean }) {
  const verb =
    a.tool === "find_records"
      ? "Searched records"
      : a.tool === "get_record"
        ? "Looked up a record"
        : "Updated a record";
  return a.ok ? verb : `${verb} — failed`;
}

export default function AiAssistant() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = useMutation({
    mutationFn: async (next: ChatMessage[]) => {
      const res = await fetch("/api/ai-assistant/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Request failed");
      return body as {
        reply: string;
        actions: { tool: string; input: unknown; ok: boolean }[];
      };
    },
    onSuccess: (data) => {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.reply, actions: data.actions },
      ]);
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            err instanceof Error
              ? err.message
              : "Something went wrong. Try again.",
        },
      ]);
    },
  });

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || send.isPending) return;
    const next: ChatMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(next);
    setInput("");
    send.mutate(next);
  }

  return (
    <div className="min-h-full flex flex-col max-w-3xl mx-auto p-5">
      {/* Header */}
      <div className="flex items-center gap-2.5 pb-4 border-b border-border mb-4">
        <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4 text-primary" />
        </div>
        <div>
          <h1 className="text-base font-bold leading-none">AI Assistant</h1>
          <p className="text-xs text-muted-foreground mt-1">
            Search, view, and update contract and SRF records by asking in plain
            language. Changes are applied immediately — there's no confirmation
            step, so double-check what you ask for.
          </p>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-4 overflow-y-auto pb-4">
        {messages.length === 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Try asking:</p>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => submit(s)}
                className="block w-full text-left text-xs px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted transition-colors"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {messages.map((m, i) => (
          <div
            key={i}
            className={`flex gap-2.5 ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            {m.role === "assistant" && (
              <div className="w-7 h-7 rounded-full bg-primary/15 flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
              </div>
            )}
            <div
              className={`max-w-[80%] rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                m.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-card border border-border"
              }`}
            >
              {m.content}
              {m.actions && m.actions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2 pt-2 border-t border-border/50">
                  {m.actions.map((a, ai) => (
                    <span
                      key={ai}
                      className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full ${
                        a.ok
                          ? "bg-muted text-muted-foreground"
                          : "bg-red-500/10 text-red-500"
                      }`}
                    >
                      {a.ok ? (
                        <Wrench className="w-2.5 h-2.5" />
                      ) : (
                        <AlertTriangle className="w-2.5 h-2.5" />
                      )}
                      {actionLabel(a)}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {m.role === "user" && (
              <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center shrink-0 mt-0.5">
                <User className="w-3.5 h-3.5 text-muted-foreground" />
              </div>
            )}
          </div>
        ))}

        {send.isPending && (
          <div className="flex gap-2.5">
            <div className="w-7 h-7 rounded-full bg-primary/15 flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-primary animate-pulse" />
            </div>
            <div className="bg-card border border-border rounded-xl px-3.5 py-2.5 text-sm text-muted-foreground">
              Working on it…
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="flex items-end gap-2 border-t border-border pt-3">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(input);
            }
          }}
          placeholder="Ask about a record, or tell it what to change…"
          className="min-h-[44px] max-h-32 text-sm resize-none"
          rows={1}
        />
        <Button
          onClick={() => submit(input)}
          disabled={send.isPending || !input.trim()}
          size="icon"
          className="shrink-0"
        >
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
