import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ChatbotHeader } from "./ChatbotHeader";

const props = { isMinimized: false, currentCharacter: "yoda" as const, onToggle: vi.fn() };

describe("ChatbotHeader", () => {
  it("names the chat provider it is given", () => {
    render(<ChatbotHeader {...props} poweredBy="Cloudflare Workers AI" />);

    expect(screen.getByText("powered by Cloudflare Workers AI")).toBeInTheDocument();
    expect(screen.queryByText(/OpenAI/)).not.toBeInTheDocument();
  });

  it("shows no provider when none is given", () => {
    render(<ChatbotHeader {...props} />);

    expect(screen.queryByText(/powered by/)).not.toBeInTheDocument();
  });
});
