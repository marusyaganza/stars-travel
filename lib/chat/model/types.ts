export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

// A request object rather than positional arguments, so tools can be added later
export interface ChatRequest {
  systemPrompt: string;
  history: ChatTurn[];
  message: string;
}

export interface ChatModel {
  /** Provider and model, for logs */
  readonly name: string;
  /** The reply text, trimmed; empty when the model returned nothing */
  reply(request: ChatRequest): Promise<string>;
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
