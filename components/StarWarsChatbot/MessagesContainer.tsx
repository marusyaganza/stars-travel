import React, { forwardRef } from "react";
import styles from "./StarWarsChatbot.module.css";
import { Message } from "./types";

interface MessagesContainerProps {
  messages: Message[];
  currentCharacter: "yoda" | "c3po";
  isTyping: boolean;
  showScrollbar: boolean;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
}

export const MessagesContainer = forwardRef<
  HTMLDivElement,
  MessagesContainerProps
>(
  (
    { messages, currentCharacter, isTyping, showScrollbar, messagesEndRef },
    ref
  ) => {
    return (
      <div
        ref={ref}
        className={`${styles.chatbotMessages} ${
          !showScrollbar ? styles["auto-hide-scrollbar"] : ""
        }`}
        id="messages"
        // A log: screen readers announce each new reply, refusals included
        role="log"
        aria-label="Chat messages"
      >
        {messages.map((msg, index) => (
          <div
            key={index}
            className={`${styles.message} ${
              msg.isUser
                ? styles.userMessage
                : currentCharacter === "yoda"
                ? styles.yodaMessage
                : styles.c3poMessage
            }`}
          >
            {msg.content}
            {msg.isScripted && (
              <span className={styles.scriptedNote}>
                Scripted reply: AI chat is unavailable
              </span>
            )}
          </div>
        ))}

        {isTyping && (
          <div
            className={`${styles.typingIndicator} ${
              currentCharacter === "c3po" ? styles.c3po : ""
            }`}
          >
            <div className={styles.typingDots}>
              <div className={styles.typingDot}></div>
              <div className={styles.typingDot}></div>
              <div className={styles.typingDot}></div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>
    );
  }
);

MessagesContainer.displayName = "MessagesContainer";
