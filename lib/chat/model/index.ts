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

// What the privacy page says about each provider. Recheck the terms page when
// changing a provider, and update termsCheckedOn.
export const CHAT_PROVIDERS = {
  cloudflare: {
    label: "Cloudflare Workers AI",
    privacy: {
      sentTo: "Cloudflare Workers AI",
      statement:
        "Cloudflare states that it doesn't use this content to train AI models and keeps it only as long as needed to answer",
      termsCheckedOn: "December 2026",
      termsLabel: "Workers AI data usage",
      termsUrl: "https://developers.cloudflare.com/workers-ai/platform/data-usage/",
    },
  },
  openai: {
    label: "OpenAI",
    privacy: {
      sentTo: "the OpenAI API",
      statement:
        "OpenAI states that it doesn't use API content to train its models by default and keeps it for up to 30 days to monitor abuse",
      termsCheckedOn: "December 2026",
      termsLabel: "OpenAI API data controls",
      termsUrl: "https://developers.openai.com/api/docs/guides/your-data",
    },
  },
} as const;

export type ChatProvider = keyof typeof CHAT_PROVIDERS;

/** The provider selected by CHAT_PROVIDER, or undefined for an unknown value */
export function getChatProvider(env: Env = process.env): ChatProvider | undefined {
  const provider = env.CHAT_PROVIDER || "cloudflare";
  return Object.hasOwn(CHAT_PROVIDERS, provider) ? (provider as ChatProvider) : undefined;
}

function missing(env: Env, names: string[]) {
  return names.filter((name) => !env[name]);
}

/** The chat model selected by CHAT_PROVIDER: "cloudflare" (default) or "openai" */
export function getChatModel(env: Env = process.env): ChatModelConfig {
  const provider = getChatProvider(env);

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

  return { configured: false, reason: `Unknown CHAT_PROVIDER "${env.CHAT_PROVIDER}"` };
}
