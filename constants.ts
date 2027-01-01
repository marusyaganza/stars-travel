export const JWT_TOKEN_EXPIRES_IN = "1d";

// CSRF token expiration
export const CSRF_EXPIRES_IN = 60 * 60 * 24; // 24 hours in seconds

// Chatbot limits (keep OpenAI cost bounded)
export const CHAT_MAX_MESSAGE_LENGTH = 500;
export const CHAT_HISTORY_LIMIT = 10; // previous messages sent as context
export const CHAT_DAILY_LIMIT = 200; // model calls per 24h across all users; a message that searches flights uses 2–3
export const CHAT_USER_LIMIT = 10; // messages per user per window, both characters together
export const CHAT_USER_WINDOW_HOURS = 12; // fixed windows from 00:00 and 12:00 UTC

// Demo data lifetime (see lib/demo/cleanup.ts)
export const DEMO_ACCOUNT_HOURS = 24; // regular accounts, with their bookings and chat
export const PAST_FLIGHT_RETENTION_DAYS = 30; // flights after departure

// Carrier logos an admin can pick for a flight (files in public/img)
export const FLIGHT_LOGOS = [
  { value: "/img/empire-logo.png", text: "empire" },
  { value: "/img/rebels-logo.jpeg", text: "rebels" },
  { value: "/img/jedi-logo.png", text: "jedi" },
];
