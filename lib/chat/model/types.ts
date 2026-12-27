/** A tool the model may call. `parameters` is a JSON Schema object */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** A call the model asked for; `arguments` is the raw JSON text the model wrote */
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type ChatTurn =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ChatRequest {
  systemPrompt: string;
  /** The conversation so far, ending with the user's message or tool results */
  messages: ChatTurn[];
  /** Offered to the model; omitted or empty means it must answer in text */
  tools?: ToolDefinition[];
}

export interface ChatReply {
  /** The reply text, trimmed; empty when the model returned nothing or only tool calls */
  text: string;
  toolCalls: ToolCall[];
}

export interface ChatModel {
  /** Provider and model, for logs */
  readonly name: string;
  reply(request: ChatRequest): Promise<ChatReply>;
}

/** What went wrong, in terms the chat action can turn into a user-facing message */
export type ChatErrorKind =
  | "configuration"
  | "quota"
  | "busy"
  | "network"
  | "unknown";

export class ChatModelError extends Error {
  readonly kind: ChatErrorKind;
  readonly status?: number;
  readonly code?: string | number;

  constructor(
    kind: ChatErrorKind,
    message: string,
    details: { status?: number; code?: string | number; cause?: unknown } = {}
  ) {
    super(message, { cause: details.cause });
    this.name = "ChatModelError";
    this.kind = kind;
    this.status = details.status;
    this.code = details.code;
  }
}
