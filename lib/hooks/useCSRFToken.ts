import { useState, useEffect } from "react";

interface CSRFTokenResponse {
  token: string;
}

interface UseCSRFTokenReturn {
  csrfToken: string;
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

// One request shared by every component on the page. The token must match the
// httpOnly cookie, so parallel requests (header + form) must not mint different tokens.
let sharedRequest: Promise<string> | null = null;

async function requestCSRFToken(): Promise<string> {
  const response = await fetch("/api/csrf");
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }

  const data: CSRFTokenResponse = await response.json();
  if (!data.token) {
    throw new Error("No CSRF token received");
  }
  return data.token;
}

function getSharedCSRFToken(forceRefresh = false): Promise<string> {
  if (!sharedRequest || forceRefresh) {
    sharedRequest = requestCSRFToken().catch((err) => {
      sharedRequest = null; // allow a retry after a failure
      throw err;
    });
  }
  return sharedRequest;
}

export function useCSRFToken(): UseCSRFTokenReturn {
  const [csrfToken, setCsrfToken] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCSRFToken = (
    isActive: () => boolean = () => true,
    forceRefresh = false
  ) =>
    getSharedCSRFToken(forceRefresh)
      .then((token) => {
        if (isActive()) setCsrfToken(token);
      })
      .catch((err) => {
        if (!isActive()) return;

        const errorMessage =
          err instanceof Error ? err.message : "Failed to fetch CSRF token";
        setError(errorMessage);
        console.error("Failed to fetch CSRF token:", err);
      })
      .finally(() => {
        if (isActive()) setIsLoading(false);
      });

  useEffect(() => {
    let active = true;

    fetchCSRFToken(() => active);

    return () => {
      active = false;
    };
  }, []);

  return {
    csrfToken,
    isLoading,
    error,
    refetch: () => {
      setIsLoading(true);
      setError(null);
      return fetchCSRFToken(undefined, true);
    },
  };
}
