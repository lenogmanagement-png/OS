import { useEffect, useRef, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import {
  Sparkles,
  Send,
  User,
  AlertTriangle,
  Wrench,
  Plus,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AssistantReply } from "@/components/assistant-reply";
import { useAuth } from "@/lib/auth-context";
import type {
  AssistantAction as Action,
  AssistantChatMessage as ChatMessage,
} from "@workspace/db";

type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
  isProcessing?: boolean;
};
type ConversationDetail = {
  conversation: Conversation;
  messages: ChatMessage[];
};
type HistoryPage = {
  conversations: Conversation[];
  offset: number;
  limit: number;
  hasMore: boolean;
};
type ChatResponse = {
  conversationId?: string;
  reply?: string;
  error?: string;
  actions?: Action[];
  historySaved?: boolean;
};
class ChatRequestError extends Error {
  constructor(
    message: string,
    public body?: ChatResponse,
    public conversationId?: string,
  ) {
    super(message);
  }
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/ai-assistant${path}`, init);
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new ChatRequestError(body?.error || "Request failed", body);
  return body as T;
}
const SUGGESTIONS = [
  "What are the biggest red flags in Contract Management right now?",
  "Summarise all current contracts, including work progress, payments, profit and missing information.",
  "Compare contracts by unpaid invoice value and profitability.",
  "Analyse the monthly trend in PO value, invoices and profit.",
  "Which records still have Pending Submission for SC status?",
];
function actionLabel(action: Action) {
  const verb =
    action.tool === "find_records"
      ? "Searched records"
      : action.tool === "get_record"
        ? "Looked up a record"
        : action.tool === "get_contract_report"
          ? "Analysed contract records"
          : action.tool === "get_conversation_history"
            ? "Read earlier discussion"
            : action.tool === "update_record"
              ? "Updated a record"
              : "Assistant action";
  return action.ok ? verb : `${verb} — check details`;
}

export default function AiAssistant() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const activeId = new URLSearchParams(search).get("chat");
  const queryClient = useQueryClient();
  const historyKey = ["ai-conversations", user?.id];
  const detailKey = (id: string | null) => ["ai-conversation", user?.id, id];
  const [input, setInput] = useState("");
  const [allowUpdates, setAllowUpdates] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{
    conversationId: string | null;
    requestId: string;
    content: string;
  } | null>(null);
  const pendingRef = useRef(pending);
  const [unsaved, setUnsaved] = useState<{
    conversationId: string;
    message: ChatMessage;
  } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const history = useInfiniteQuery({
    queryKey: historyKey,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api<HistoryPage>(`/conversations?offset=${pageParam}&limit=50`),
    getNextPageParam: (last) =>
      last.hasMore ? last.offset + last.limit : undefined,
  });
  const detail = useQuery({
    queryKey: detailKey(activeId),
    enabled: Boolean(activeId),
    queryFn: () => api<ConversationDetail>(`/conversations/${activeId}`),
    refetchInterval: (query) =>
      query.state.data?.conversation.isProcessing ? 2000 : false,
  });
  const updatePending = (value: typeof pending) => {
    pendingRef.current = value;
    setPending(value);
  };
  const send = useMutation({
    retry: false,
    mutationFn: async (variables: {
      conversationId: string | null;
      requestId: string;
      message: string;
      allowUpdates: boolean;
    }) => {
      let id = variables.conversationId;
      if (!id) {
        const result = await api<{ conversation: Conversation }>(
          "/conversations",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          },
        );
        id = result.conversation.id;
        queryClient.setQueryData(detailKey(id), {
          conversation: result.conversation,
          messages: [],
        });
        updatePending({
          conversationId: id,
          requestId: variables.requestId,
          content: variables.message,
        });
        navigate(`/admin/ai-assistant?chat=${id}`);
        void queryClient.invalidateQueries({ queryKey: historyKey });
      }
      try {
        return await api<ChatResponse>("/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            conversationId: id,
            requestId: variables.requestId,
            message: variables.message,
            allowUpdates: variables.allowUpdates,
          }),
        });
      } catch (failure) {
        if (failure instanceof ChatRequestError) failure.conversationId = id;
        throw failure;
      }
    },
    onError: (failure, variables) => {
      setError(
        failure instanceof Error
          ? failure.message
          : "The assistant could not finish this request.",
      );
      if (
        failure instanceof ChatRequestError &&
        failure.body?.historySaved === false &&
        failure.conversationId
      ) {
        setUnsaved({
          conversationId: failure.conversationId,
          message: {
            id: crypto.randomUUID(),
            requestId: variables.requestId,
            role: "assistant",
            content:
              failure.body.reply || failure.body.error || failure.message,
            actions: failure.body.actions,
            createdAt: new Date().toISOString(),
          },
        });
      }
      if (
        !(failure instanceof ChatRequestError) ||
        !failure.body?.conversationId
      )
        setInput(variables.message);
    },
    onSettled: async () => {
      const id = pendingRef.current?.conversationId;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: historyKey }),
        ...(id
          ? [queryClient.invalidateQueries({ queryKey: detailKey(id) })]
          : []),
      ]);
      updatePending(null);
    },
  });
  useEffect(() => {
    setInput("");
    setAllowUpdates(false);
    setError("");
  }, [activeId]);
  const messages = [...(activeId ? (detail.data?.messages ?? []) : [])];
  if (
    pending &&
    pending.conversationId === activeId &&
    !messages.some(
      (message) =>
        message.requestId === pending.requestId && message.role === "user",
    )
  )
    messages.push({
      id: pending.requestId,
      requestId: pending.requestId,
      role: "user",
      content: pending.content,
      createdAt: new Date().toISOString(),
    });
  if (unsaved?.conversationId === activeId) messages.push(unsaved.message);
  const isWorking =
    send.isPending ||
    Boolean(activeId && detail.data?.conversation.isProcessing);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeId, messages.length, isWorking]);
  function openConversation(id: string | null) {
    setInput("");
    setError("");
    setAllowUpdates(false);
    setUnsaved(null);
    navigate(id ? `/admin/ai-assistant?chat=${id}` : "/admin/ai-assistant");
  }
  function submit(text: string) {
    const trimmed = text.trim();
    if (
      !trimmed ||
      isWorking ||
      (activeId && (detail.isPending || detail.isError))
    )
      return;
    const requestId = crypto.randomUUID();
    setError("");
    setUnsaved(null);
    setInput("");
    updatePending({ conversationId: activeId, requestId, content: trimmed });
    send.mutate({
      conversationId: activeId,
      requestId,
      message: trimmed,
      allowUpdates,
    });
  }
  const conversations =
    history.data?.pages.flatMap((page) => page.conversations) ?? [];

  return (
    <div className="min-h-full max-w-7xl mx-auto p-5 flex flex-col md:flex-row gap-5">
      <aside
        className="w-full md:w-60 shrink-0 md:border-r md:border-border md:pr-4"
        aria-label="Chat history"
      >
        <Button
          className="w-full mb-3"
          variant="outline"
          disabled={send.isPending}
          onClick={() => openConversation(null)}
        >
          <Plus className="h-4 w-4 mr-2" />
          New conversation
        </Button>
        <h2 className="text-xs font-semibold text-muted-foreground mb-2">
          Chat history
        </h2>
        {history.isPending && (
          <p className="text-xs text-muted-foreground">Loading history…</p>
        )}
        {history.isError && (
          <div className="text-xs text-destructive">
            Could not load chat history.{" "}
            <button className="underline" onClick={() => history.refetch()}>
              Retry history
            </button>
          </div>
        )}
        {!history.isPending && !history.isError && !conversations.length && (
          <p className="text-xs text-muted-foreground">
            Your conversations will appear here after you start chatting.
          </p>
        )}
        <div className="max-h-40 md:max-h-[65vh] space-y-1 overflow-y-auto">
          {conversations.map((conversation) => (
            <button
              key={conversation.id}
              onClick={() => openConversation(conversation.id)}
              disabled={send.isPending}
              aria-label={`Open conversation: ${conversation.title}`}
              aria-current={activeId === conversation.id ? "page" : undefined}
              className={`w-full text-left rounded-lg p-2.5 text-xs transition-colors ${activeId === conversation.id ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}
            >
              <span className="flex gap-2 items-start">
                <MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {conversation.title}
                  </span>
                  <span className="block text-[10px] text-muted-foreground mt-1">
                    {new Date(conversation.updatedAt).toLocaleDateString()}
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
        {history.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            disabled={history.isFetchingNextPage}
            onClick={() => history.fetchNextPage()}
            className="w-full mt-2"
          >
            {history.isFetchingNextPage
              ? "Loading…"
              : "Load older conversations"}
          </Button>
        )}
      </aside>
      <div className="min-w-0 flex-1 flex flex-col">
        <div className="flex items-center gap-2.5 pb-4 border-b border-border mb-4">
          <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold leading-none">AI Assistant</h1>
            <p className="text-xs text-muted-foreground mt-1">
              Reports, red flags, data analysis and complete contract summaries.
              Connected to Contract Management only.
            </p>
          </div>
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
          <Button
            size="sm"
            variant={allowUpdates ? "outline" : "secondary"}
            aria-pressed={!allowUpdates}
            disabled={isWorking}
            onClick={() => setAllowUpdates(false)}
          >
            Report &amp; analyse
          </Button>
          <Button
            size="sm"
            variant={allowUpdates ? "secondary" : "outline"}
            aria-pressed={allowUpdates}
            disabled={isWorking}
            onClick={() => setAllowUpdates(true)}
          >
            Edit records
          </Button>
          <span className="text-muted-foreground">
            {allowUpdates
              ? "Requested field changes are applied immediately."
              : "Read-only analysis. Ask about all contracts or a specific contract/SRF."}
          </span>
        </div>
        {activeId && detail.data && (
          <p
            className="text-xs text-muted-foreground mb-4 truncate"
            title={detail.data.conversation.title}
          >
            {detail.data.conversation.title} · Saved conversation
          </p>
        )}
        {activeId && detail.isPending && (
          <p className="text-sm text-muted-foreground mb-4">
            Loading conversation…
          </p>
        )}
        {activeId && detail.isError && (
          <div role="alert" className="text-sm text-destructive mb-4">
            {detail.error.message}{" "}
            <button className="underline" onClick={() => detail.refetch()}>
              Retry conversation
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive mb-3">
            {error}
          </p>
        )}
        <div
          className="flex-1 space-y-4 overflow-y-auto pb-4"
          aria-label="Conversation messages"
        >
          {!messages.length &&
            !isWorking &&
            !(activeId && (detail.isPending || detail.isError)) && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Try asking:</p>
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => submit(suggestion)}
                    className="block w-full text-left text-xs px-3 py-2 rounded-lg border border-border bg-card hover:bg-muted transition-colors"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          {messages.map((message) => (
            <div
              key={message.id}
              className={`flex gap-2.5 ${message.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {message.role === "assistant" && (
                <div className="w-7 h-7 rounded-full bg-primary/15 flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                </div>
              )}
              <div
                className={`min-w-0 max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm ${message.role === "user" ? "bg-primary text-primary-foreground" : "bg-card border border-border"}`}
              >
                {message.role === "assistant" ? (
                  <AssistantReply content={message.content} />
                ) : (
                  <p className="whitespace-pre-wrap break-words">
                    {message.content}
                  </p>
                )}
                {Boolean(message.actions?.length) && (
                  <div className="flex flex-wrap gap-1.5 mt-2 pt-2 border-t border-border/50">
                    {message.actions!.map((action, index) => (
                      <span
                        key={index}
                        title={action.detail}
                        className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full ${action.ok ? "bg-muted text-muted-foreground" : "bg-red-500/10 text-red-500"}`}
                      >
                        {action.ok ? (
                          <Wrench className="w-2.5 h-2.5" />
                        ) : (
                          <AlertTriangle className="w-2.5 h-2.5" />
                        )}
                        {actionLabel(action)}
                      </span>
                    ))}
                  </div>
                )}
                {message.actions?.some((action) => action.detail) && (
                  <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {message.actions
                      .filter((action) => action.detail)
                      .map((action, index) => (
                        <p key={index}>{action.detail}</p>
                      ))}
                  </div>
                )}
              </div>
              {message.role === "user" && (
                <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                </div>
              )}
            </div>
          ))}
          {isWorking && (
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
        <div className="flex items-end gap-2 border-t border-border pt-3">
          <Textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit(input);
              }
            }}
            placeholder={
              allowUpdates
                ? "Find a record or describe the fields to change…"
                : "Ask for a report, red flags, a comparison or a contract summary…"
            }
            aria-label="Message the Contract Management assistant"
            maxLength={12000}
            disabled={Boolean(activeId && (detail.isPending || detail.isError))}
            className="min-h-[44px] max-h-32 text-sm resize-none"
            rows={1}
          />
          <Button
            onClick={() => submit(input)}
            disabled={
              isWorking ||
              !input.trim() ||
              Boolean(activeId && (detail.isPending || detail.isError))
            }
            size="icon"
            aria-label="Send message"
            className="shrink-0"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
