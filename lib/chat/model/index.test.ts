// @vitest-environment node
import { describe, it, expect } from "vitest";
import { DEFAULT_CLOUDFLARE_MODEL, DEFAULT_OPENAI_MODEL, getChatModel } from ".";

const cloudflare = { CLOUDFLARE_ACCOUNT_ID: "account-1", CLOUDFLARE_API_TOKEN: "token-1" };

describe("getChatModel", () => {
  it("uses Cloudflare Workers AI by default", () => {
    expect(getChatModel(cloudflare)).toMatchObject({
      configured: true,
      model: { name: `cloudflare:${DEFAULT_CLOUDFLARE_MODEL}` },
    });
  });

  it("uses the model set in the environment", () => {
    expect(
      getChatModel({ ...cloudflare, CLOUDFLARE_MODEL: "@cf/meta/llama-3.1-8b-instruct-fp8-fast" })
    ).toMatchObject({
      model: { name: "cloudflare:@cf/meta/llama-3.1-8b-instruct-fp8-fast" },
    });
  });

  it("uses OpenAI when selected", () => {
    expect(getChatModel({ CHAT_PROVIDER: "openai", OPENAI_API_KEY: "key-1" })).toMatchObject({
      configured: true,
      model: { name: `openai:${DEFAULT_OPENAI_MODEL}` },
    });
  });

  it("names the missing variables", () => {
    expect(getChatModel({ CLOUDFLARE_ACCOUNT_ID: "account-1" })).toEqual({
      configured: false,
      reason: "Missing CLOUDFLARE_API_TOKEN",
    });
    expect(getChatModel({ CHAT_PROVIDER: "openai", ...cloudflare })).toEqual({
      configured: false,
      reason: "Missing OPENAI_API_KEY",
    });
  });

  it("refuses an unknown provider", () => {
    expect(getChatModel({ CHAT_PROVIDER: "gemini", ...cloudflare })).toMatchObject({
      configured: false,
    });
  });
});
