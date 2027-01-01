import { Character } from "./types";

/**
 * The time a chat limit resets, in the user's own time zone and clock format, e.g. "21:00".
 * locale and timeZone are for tests; by default the browser's are used.
 */
export function formatResetTime(
  resetTime: string,
  locale?: string,
  timeZone?: string
): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(resetTime));
}

/**
 * What the character says when a limit refuses a message: fixed text, so a refusal costs
 * no model call. The user's limit says when chat comes back; the shared cap can't.
 */
export function limitMessage(
  character: Character,
  reason: "user" | "global",
  resetTime?: string,
  locale?: string,
  timeZone?: string
): string {
  if (reason === "global") {
    return character === "yoda"
      ? "The Force is tired across the whole galaxy today. Chat again later, you can."
      : "Oh my! The whole galaxy has been chatting today, and my circuits are quite overloaded. Please try again later.";
  }

  const when = resetTime ? `at ${formatResetTime(resetTime, locale, timeZone)}` : "later";
  return character === "yoda"
    ? `Rest now, you must. Your messages for now, used them all you have. Return ${when}, when the Force renews, you can.`
    : `Oh dear! I'm afraid my circuits need recharging. You've used all your messages. Please come back ${when}!`;
}

/** The counter under the chat input; with none left, it says when they come back */
export function allowanceText(
  remaining: number,
  limit: number,
  resetTime: string,
  locale?: string,
  timeZone?: string
): string {
  const text = `Force reserve: ${remaining} of ${limit} messages left`;
  return remaining > 0
    ? text
    : `${text}, back at ${formatResetTime(resetTime, locale, timeZone)}`;
}
