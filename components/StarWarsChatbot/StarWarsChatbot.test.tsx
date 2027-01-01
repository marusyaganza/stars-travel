// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { StarWarsChatbot } from "./StarWarsChatbot";
import { checkAuth } from "@/actions/auth/checkAuth";
import { sendMessage } from "@/actions/sendMessage";
import { loadChatHistory } from "@/actions/loadChatHistory";
import { getChatAllowance } from "@/actions/getChatAllowance";
import { toast } from "react-hot-toast";

vi.mock("@/actions/auth/checkAuth", () => ({ checkAuth: vi.fn() }));
vi.mock("@/actions/sendMessage", () => ({ sendMessage: vi.fn() }));
vi.mock("@/actions/loadChatHistory", () => ({ loadChatHistory: vi.fn() }));
vi.mock("@/actions/getChatAllowance", () => ({ getChatAllowance: vi.fn() }));
vi.mock("react-hot-toast", () => ({ toast: { error: vi.fn() } }));

const mockSend = vi.mocked(sendMessage);
const mockAllowance = vi.mocked(getChatAllowance);
const RESET = "2099-01-01T00:00:00.000Z";

async function renderSignedIn() {
  render(<StarWarsChatbot />);
  return screen.findByRole("textbox", { name: "Message to Master Yoda" });
}

function send(input: HTMLElement, text: string) {
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

describe("StarWarsChatbot chat allowance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkAuth).mockResolvedValue(true);
    vi.mocked(loadChatHistory).mockResolvedValue({ success: true, message: "", messages: [] });
    mockAllowance.mockResolvedValue({
      success: true,
      message: "",
      allowance: { remaining: 7, limit: 10, resetTime: RESET },
    });
  });

  it("shows the messages left and updates them after a reply", async () => {
    mockSend.mockResolvedValue({
      success: true,
      message: "",
      response: "Strong with the Force, you are.",
      allowance: { remaining: 6, limit: 10, resetTime: RESET },
    });
    const input = await renderSignedIn();
    expect(await screen.findByText("Force reserve: 7 of 10 messages left")).toBeInTheDocument();
    // After a reply the chat reloads its history, which now holds the exchange
    vi.mocked(loadChatHistory).mockResolvedValue({
      success: true,
      message: "",
      messages: [
        { content: "Hello", isUser: true },
        { content: "Strong with the Force, you are.", isUser: false },
      ],
    });

    send(input, "Hello");

    expect(await screen.findByText("Strong with the Force, you are.")).toBeInTheDocument();
    expect(screen.getByText("Force reserve: 6 of 10 messages left")).toBeInTheDocument();
  });

  it("shows a refusal as Yoda's reply and disables the input until the reset", async () => {
    mockSend.mockResolvedValue({
      success: false,
      message: "You have used all your chat messages for now.",
      error: "User chat limit reached",
      limitReached: { reason: "user", resetTime: RESET },
      allowance: { remaining: 0, limit: 10, resetTime: RESET },
    });
    const input = await renderSignedIn();

    send(input, "One more?");

    const log = screen.getByRole("log", { name: "Chat messages" });
    await waitFor(() => expect(log).toHaveTextContent("Rest now, you must."));
    expect(log).not.toHaveTextContent("Scripted reply");
    expect(toast.error).not.toHaveBeenCalled();
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute("placeholder", expect.stringMatching(/^Your messages come back at /));
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    expect(screen.getByText(/Force reserve: 0 of 10 messages left, back at/)).toBeInTheDocument();
  });

  it("keeps the input enabled when the shared cap refuses", async () => {
    mockSend.mockResolvedValue({
      success: false,
      message: "The chat has reached its daily message limit.",
      error: "Daily chat limit reached",
      limitReached: { reason: "global" },
      allowance: { remaining: 5, limit: 10, resetTime: RESET },
    });
    const input = await renderSignedIn();

    send(input, "Hello");

    expect(await screen.findByText(/The Force is tired across the whole galaxy today/)).toBeInTheDocument();
    expect(input).toBeEnabled();
  });

  it("hides the counter when the allowance can't be read", async () => {
    mockAllowance.mockResolvedValue({ success: false, message: "", error: "Chat limit unavailable" });
    const input = await renderSignedIn();

    await waitFor(() => expect(mockAllowance).toHaveBeenCalled());
    expect(screen.queryByText(/Force reserve/)).not.toBeInTheDocument();
    expect(input).toBeEnabled();
  });
});
