import OpenAI from "openai";
import { ChatModel, ChatModelError } from "./types";
import { REPLY_SETTINGS, fromWireMessage, toWireRequest } from "./settings";

function toChatModelError(error: unknown): unknown {
  // A subclass of APIError without a status, so it is checked first
  if (error instanceof OpenAI.APIConnectionError) {
    return new ChatModelError("network", "OpenAI connection error", {
      cause: error,
    });
  }
  if (!(error instanceof OpenAI.APIError)) return error;

  const details = { status: error.status, code: error.code ?? undefined, cause: error };
  if (error.status === 401) {
    return new ChatModelError("configuration", "OpenAI rejected the API key", details);
  }
  if (error.status === 429) {
    return error.code === "insufficient_quota"
      ? new ChatModelError("quota", "OpenAI quota exceeded", details)
      : new ChatModelError("busy", "OpenAI rate limit", details);
  }
  return new ChatModelError("unknown", `OpenAI error ${error.status}`, details);
}

export function createOpenAIModel(options: {
  apiKey: string;
  model: string;
}): ChatModel {
  const client = new OpenAI({ apiKey: options.apiKey });

  return {
    name: `openai:${options.model}`,
    async reply(request) {
      try {
        const completion = await client.chat.completions.create({
          model: options.model,
          ...toWireRequest(request),
          ...REPLY_SETTINGS,
        });
        return fromWireMessage(completion.choices[0]?.message);
      } catch (error) {
        throw toChatModelError(error);
      }
    },
  };
}
