// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import { MessagesContainer } from "./MessagesContainer";
import { Message } from "./types";

function renderMessages(messages: Message[]) {
  render(
    <MessagesContainer
      messages={messages}
      currentCharacter="yoda"
      isTyping={false}
      showScrollbar
      messagesEndRef={createRef<HTMLDivElement>()}
    />
  );
}

describe("MessagesContainer", () => {
  it("labels scripted fallback replies", () => {
    renderMessages([{ content: "Patience you must have.", isUser: false, isScripted: true }]);

    expect(screen.getByText(/Scripted reply/)).toBeInTheDocument();
  });

  it("does not label AI replies", () => {
    renderMessages([{ content: "Strong with the Force, you are.", isUser: false }]);

    expect(screen.queryByText(/Scripted reply/)).not.toBeInTheDocument();
  });
});
