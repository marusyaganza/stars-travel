import React, { forwardRef } from "react";
import styles from "./StarWarsChatbot.module.css";
import { CHAT_MAX_MESSAGE_LENGTH } from "@/constants";

interface ChatbotInputProps {
  userInput: string;
  currentCharacter: "yoda" | "c3po";
  onInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSendMessage: () => void;
  onKeyPress: (event: React.KeyboardEvent) => void;
  /** Messages left, e.g. "Force reserve: 7 of 10 messages left"; hidden when unknown */
  allowance?: string;
  /** Set when the user has no messages left: says when they come back */
  disabledReason?: string;
}

export const ChatbotInput = forwardRef<HTMLInputElement, ChatbotInputProps>(
  (
    {
      userInput,
      currentCharacter,
      onInputChange,
      onSendMessage,
      onKeyPress,
      allowance,
      disabledReason,
    },
    ref
  ) => {
    const disabled = Boolean(disabledReason);
    return (
      <>
        <div className={styles.chatbotInput}>
          <input
            ref={ref}
            type="text"
            id="userInput"
            aria-label={currentCharacter === "yoda" ? "Message to Master Yoda" : "Message to C-3PO"}
            aria-describedby={allowance ? "chatAllowance" : undefined}
            placeholder={
              disabledReason ??
              (currentCharacter === "yoda" ? "Ask Master Yoda..." : "Ask C-3PO...")
            }
            value={userInput}
            maxLength={CHAT_MAX_MESSAGE_LENGTH}
            onChange={onInputChange}
            onKeyPress={onKeyPress}
            disabled={disabled}
          />
          <button onClick={onSendMessage} disabled={disabled}>
            Send
          </button>
        </div>
        {allowance && (
          <p id="chatAllowance" className={styles.chatAllowance}>
            {allowance}
          </p>
        )}
      </>
    );
  }
);

ChatbotInput.displayName = "ChatbotInput";
