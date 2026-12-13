import { ChatModel } from "./types";
import { createCloudflareModel } from "./cloudflare";
import { createOpenAIModel } from "./openai";

export * from "./types";

export const DEFAULT_CLOUDFLARE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
export const DEFAULT_OPENAI_MODEL = "gpt-3.5-turbo";

export type ChatModelConfig =
  | { configured: true; model: ChatModel }
  | { configured: false; reason: string };

type Env = Record<string, string | undefined>;

function missing(env: Env, names: string[]) {
  return names.filter((name) => !env[name]);
}

/** The chat model selected by CHAT_PROVIDER: "cloudflare" (default) or "openai" */
export function getChatModel(env: Env = process.env): ChatModelConfig {
  const provider = env.CHAT_PROVIDER || "cloudflare";

  if (provider === "cloudflare") {
    const unset = missing(env, ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]);
    if (unset.length) return { configured: false, reason: `Missing ${unset.join(", ")}` };
    return {
      configured: true,
      model: createCloudflareModel({
        accountId: env.CLOUDFLARE_ACCOUNT_ID!,
        apiToken: env.CLOUDFLARE_API_TOKEN!,
        model: env.CLOUDFLARE_MODEL || DEFAULT_CLOUDFLARE_MODEL,
      }),
    };
  }

  if (provider === "openai") {
    const unset = missing(env, ["OPENAI_API_KEY"]);
    if (unset.length) return { configured: false, reason: `Missing ${unset.join(", ")}` };
    return {
      configured: true,
      model: createOpenAIModel({
        apiKey: env.OPENAI_API_KEY!,
        model: env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
      }),
    };
  }

  return { configured: false, reason: `Unknown CHAT_PROVIDER "${provider}"` };
}
