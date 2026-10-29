export const JWT_TOKEN_EXPIRES_IN = "1d";

// CSRF token expiration
export const CSRF_EXPIRES_IN = 60 * 60 * 24; // 24 hours in seconds

// Chatbot limits (keep OpenAI cost bounded)
export const CHAT_MAX_MESSAGE_LENGTH = 500;
export const CHAT_HISTORY_LIMIT = 10; // previous messages sent as context
export const CHAT_DAILY_LIMIT = 200; // messages per 24h across all users

// Carrier logos an admin can pick for a flight (files in public/img)
export const FLIGHT_LOGOS = [
  { value: "/img/empire-logo.png", text: "empire" },
  { value: "/img/rebels-logo.jpeg", text: "rebels" },
  { value: "/img/jedi-logo.png", text: "jedi" },
];
