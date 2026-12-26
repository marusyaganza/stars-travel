import { ChatErrorKind, ChatModel, ChatModelError } from "./types";
import { REPLY_SETTINGS, toChatMessages } from "./settings";

const REQUEST_TIMEOUT_MS = 30_000;

// Workers AI error codes: https://developers.cloudflare.com/workers-ai/platform/errors/
const DAILY_ALLOCATION_USED = 3036;
const NO_SUCH_MODEL = 5007;
const INVALID_MODEL_ID = 3042;

// Cloudflare sends errors as { errors: [{ code, message }] }, which the openai
// package doesn't read, so this provider calls the OpenAI-compatible endpoint with fetch
interface CloudflareErrorBody {
  errors?: { code?: number; message?: string }[];
}

function errorKind(status: number, code: number | undefined): ChatErrorKind {
  if (status === 401 || status === 403) return "configuration";
  if (code === NO_SUCH_MODEL || code === INVALID_MODEL_ID) return "configuration";
  if (status === 429) return code === DAILY_ALLOCATION_USED ? "quota" : "busy";
  if (status === 408 || status >= 500) return "busy";
  return "unknown";
}

export function createCloudflareModel(options: {
  accountId: string;
  apiToken: string;
  model: string;
}): ChatModel {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    options.accountId
  )}/ai/v1/chat/completions`;

  return {
    name: `cloudflare:${options.model}`,
    async reply(request) {
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: options.model,
            messages: toChatMessages(request),
            ...REPLY_SETTINGS,
          }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        const timedOut =
          error instanceof DOMException && error.name === "TimeoutError";
        throw new ChatModelError(
          timedOut ? "busy" : "network",
          timedOut ? "Cloudflare Workers AI timed out" : "Cloudflare Workers AI connection error",
          { cause: error }
        );
      }

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as CloudflareErrorBody | null;
        const first = body?.errors?.[0];
        throw new ChatModelError(
          errorKind(response.status, first?.code),
          `Cloudflare Workers AI error ${response.status}: ${first?.message ?? "no details"}`,
          { status: response.status, code: first?.code }
        );
      }

      const data = await response.json();
      const content = data?.choices?.[0]?.message?.content;
      return typeof content === "string" ? content.trim() : "";
    },
  };
}
