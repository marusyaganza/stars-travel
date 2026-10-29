export interface Message {
  content: string;
  isUser: boolean;
  // Canned local reply shown when the AI chat is unavailable
  isScripted?: boolean;
}

export interface ChatHistory {
  yoda: Message[];
  c3po: Message[];
}

export type Character = "yoda" | "c3po";
