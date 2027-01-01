"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import { toast } from "react-hot-toast";
import styles from "./StarWarsChatbot.module.css";
import { checkAuth } from "@/actions/auth/checkAuth";
import { ChatAllowance, sendMessage } from "@/actions/sendMessage";
import { loadChatHistory } from "@/actions/loadChatHistory";
import { getChatAllowance } from "@/actions/getChatAllowance";
import { getCharacterResponse } from "./characterResponses";
import { allowanceText, formatResetTime, limitMessage } from "./limitMessages";
import { ChatbotHeader } from "./ChatbotHeader";
import { CharacterSelector } from "./CharacterSelector";
import { MessagesContainer } from "./MessagesContainer";
import { ChatbotInput } from "./ChatbotInput";
import { LoadingState, UnauthenticatedState } from "./AuthStates";
import { ChatHistory, Character } from "./types";

const DEFAULT_MESSAGES = {
  yoda: "Welcome, young one. Seek wisdom, do you? Ask me anything, you may. Guide you on your path, I will.",
  c3po: "Oh my! How wonderful it is to meet you! I am C-3PO, human-cyborg relations. I am fluent in over six million forms of communication. How may I assist you today?",
} as const;

const SCROLL_TIMEOUT = 2000;
const SCROLL_DELAY = 100;

interface StarWarsChatbotProps {
  /** The chat provider's name, from the server, which knows CHAT_PROVIDER */
  poweredBy?: string;
}

export const StarWarsChatbot: React.FC<StarWarsChatbotProps> = ({ poweredBy }) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [currentCharacter, setCurrentCharacter] = useState<Character>("yoda");
  const [userInput, setUserInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [showScrollbar, setShowScrollbar] = useState(true);
  const [chatHistories, setChatHistories] = useState<ChatHistory>({
    yoda: [],
    c3po: [],
  });
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  // The user's chat messages left; null until loaded, or if the limit can't be read
  const [allowance, setAllowance] = useState<ChatAllowance | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const scrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const currentMessages = useMemo(
    () => chatHistories[currentCharacter],
    [chatHistories, currentCharacter]
  );

  const refreshAllowance = useCallback(async () => {
    try {
      const result = await getChatAllowance();
      setAllowance(result.success && result.allowance ? result.allowance : null);
    } catch {
      setAllowance(null);
    }
  }, []);

  // Out of messages until the window ends; the server refuses them anyway
  const isOutOfMessages = allowance !== null && allowance.remaining === 0;

  // When the window ends, read the allowance again, which enables the input
  useEffect(() => {
    if (!isOutOfMessages || !allowance) return;
    const delay = Math.max(0, Date.parse(allowance.resetTime) - Date.now()) + 1000;
    const timer = setTimeout(refreshAllowance, delay);
    return () => clearTimeout(timer);
  }, [isOutOfMessages, allowance, refreshAllowance]);

  // Load chat history for a specific character
  const loadChatHistoryForCharacter = useCallback(
    async (character: Character) => {
      if (!isAuthenticated) return;

      setIsLoadingHistory(true);
      try {
        const result = await loadChatHistory(character);
        if (result.success && result.messages) {
          setChatHistories((prev) => ({
            ...prev,
            [character]: result.messages || [],
          }));
        } else {
          // If no history exists, add default welcome message
          const defaultMessage = DEFAULT_MESSAGES[character];
          setChatHistories((prev) => ({
            ...prev,
            [character]: [{ content: defaultMessage, isUser: false }],
          }));
        }
      } catch {
        toast.error("Failed to load chat history. Please try again.");
      } finally {
        setIsLoadingHistory(false);
      }
    },
    [isAuthenticated]
  );

  const scrollToBottom = useCallback(() => {
    setTimeout(() => {
      const messagesContainer = messagesContainerRef.current;
      if (messagesContainer) {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
      }
    }, SCROLL_DELAY);
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function initializeChatbot() {
      try {
        const authStatus = await checkAuth();
        if (isMounted) {
          setIsAuthenticated(authStatus);
          if (authStatus) {
            // Load chat history for the current character when authenticated
            refreshAllowance();
            await loadChatHistoryForCharacter(currentCharacter);
            scrollToBottom();
          }
        }
      } catch {
        if (isMounted) {
          setIsAuthenticated(false);
        }
      }
    }

    initializeChatbot();

    return () => {
      isMounted = false;
    };
  }, [currentCharacter, loadChatHistoryForCharacter, refreshAllowance, scrollToBottom]);

  const handleScroll = useCallback(() => {
    // Show scrollbar when scrolling
    setShowScrollbar(true);

    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
    }

    scrollTimeoutRef.current = setTimeout(() => {
      setShowScrollbar(false);
    }, SCROLL_TIMEOUT);
  }, []);

  useEffect(() => {
    const messagesContainer = messagesContainerRef.current;

    if (messagesContainer) {
      messagesContainer.addEventListener("scroll", handleScroll);

      scrollToBottom();

      return () => {
        messagesContainer.removeEventListener("scroll", handleScroll);
        if (scrollTimeoutRef.current) {
          clearTimeout(scrollTimeoutRef.current);
        }
      };
    }
  }, [chatHistories, isTyping, handleScroll, scrollToBottom]);

  const toggleChatbot = () => {
    setIsMinimized(!isMinimized);
  };

  const switchCharacter = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const newCharacter = event.target.value as Character;
    if (newCharacter !== currentCharacter) {
      setCurrentCharacter(newCharacter);
    }
  };

  const addMessage = useCallback(
    (content: string, isUser: boolean = false, isScripted: boolean = false) => {
      setChatHistories((prev) => ({
        ...prev,
        [currentCharacter]: [
          ...prev[currentCharacter],
          { content, isUser, isScripted },
        ],
      }));

      // Show scrollbar when new message is added
      setShowScrollbar(true);

      // Clear existing timeout and set new one to hide scrollbar
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
      scrollTimeoutRef.current = setTimeout(() => {
        setShowScrollbar(false);
      }, SCROLL_TIMEOUT);
    },
    [currentCharacter]
  );

  const showTypingIndicator = () => {
    setIsTyping(true);
  };

  const hideTypingIndicator = () => {
    setIsTyping(false);
  };

  const handleSendMessage = useCallback(async () => {
    const message = userInput.trim();

    if (message && !isOutOfMessages) {
      addMessage(message, true);
      setUserInput("");

      showTypingIndicator();

      try {
        const result = await sendMessage(message, currentCharacter);

        hideTypingIndicator();
        if (result.allowance) setAllowance(result.allowance);

        if (result.limitReached) {
          // A limit, not a failure: the character says so, and no canned reply follows
          addMessage(
            limitMessage(
              currentCharacter,
              result.limitReached.reason,
              result.limitReached.resetTime
            )
          );
        } else if (result.success && result.response) {
          addMessage(result.response);
          // Reload chat history to get the latest messages from database
          loadChatHistoryForCharacter(currentCharacter);
        } else {
          // Show why the AI reply failed, then a clearly labelled canned reply
          toast.error(result.message || "Chat service is unavailable.");
          const fallbackResponse = getCharacterResponse(
            currentCharacter,
            message
          );
          addMessage(fallbackResponse, false, true);
        }
      } catch {
        toast.error("Failed to send message. Using fallback response.");
        hideTypingIndicator();
        // Fallback to local responses on error
        const fallbackResponse = getCharacterResponse(
          currentCharacter,
          message
        );
        addMessage(fallbackResponse, false, true);
      }
    }
  }, [userInput, isOutOfMessages, addMessage, currentCharacter, loadChatHistoryForCharacter]);

  const handleKeyPress = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Enter") {
        handleSendMessage();
      }
    },
    [handleSendMessage]
  );

  if (isAuthenticated === null) {
    return (
      <LoadingState
        isMinimized={isMinimized}
        onToggle={toggleChatbot}
        isLoadingHistory={isLoadingHistory}
        showScrollbar={showScrollbar}
        poweredBy={poweredBy}
      />
    );
  }

  // Show login prompt for unauthenticated users
  if (!isAuthenticated) {
    return (
      <UnauthenticatedState
        isMinimized={isMinimized}
        onToggle={toggleChatbot}
        isLoadingHistory={false}
        showScrollbar={showScrollbar}
        poweredBy={poweredBy}
      />
    );
  }

  // Show full chatbot for authenticated users
  return (
    <div className={`${styles.chatbot} ${isMinimized ? styles.minimized : ""}`}>
      <ChatbotHeader
        isMinimized={isMinimized}
        currentCharacter={currentCharacter}
        onToggle={toggleChatbot}
        showCharacterIcon={true}
        poweredBy={poweredBy}
      />

      <CharacterSelector
        currentCharacter={currentCharacter}
        onCharacterChange={switchCharacter}
      />

      <MessagesContainer
        ref={messagesContainerRef}
        messages={currentMessages}
        currentCharacter={currentCharacter}
        isTyping={isTyping}
        showScrollbar={showScrollbar}
        messagesEndRef={messagesEndRef}
      />

      <ChatbotInput
        ref={inputRef}
        userInput={userInput}
        currentCharacter={currentCharacter}
        onInputChange={(e) => setUserInput(e.target.value)}
        onSendMessage={handleSendMessage}
        onKeyPress={handleKeyPress}
        allowance={
          allowance
            ? allowanceText(allowance.remaining, allowance.limit, allowance.resetTime)
            : undefined
        }
        disabledReason={
          isOutOfMessages
            ? `Your messages come back at ${formatResetTime(allowance.resetTime)}`
            : undefined
        }
      />
    </div>
  );
};
