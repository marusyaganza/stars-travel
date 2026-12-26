import { ChatRequest } from "./types";

// Shared by every provider, so replies stay comparable when the provider changes
export const REPLY_SETTINGS = {
  max_tokens: 150,
  temperature: 0.8,
  presence_penalty: 0.6,
  frequency_penalty: 0.3,
  stop: ["\n\n", "User:", "Assistant:"], // Natural stopping points
};

export function toChatMessages({ systemPrompt, history, message }: ChatRequest) {
  return [
    { role: "system" as const, content: systemPrompt },
    ...history,
    { role: "user" as const, content: message },
  ];
}
