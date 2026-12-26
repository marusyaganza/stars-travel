import { Spinner } from "@/components/Spinner/Spinner";
import { Suspense } from "react";
import styles from "./page.module.css";
import { ErrorBoundary } from "@/components/ErrorBoundary/ErrorBoundary";
import type { Metadata } from "next";
import { CHAT_PROVIDERS, getChatProvider } from "@/lib/chat/model";
import { DEMO_ACCOUNT_HOURS } from "@/constants";

export const metadata: Metadata = {
  title: "Privacy Notice",
  description:
    "Learn about how Stars Travel handles your data and privacy. This is a personal, experimental project for learning and demonstration purposes.",
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Privacy Notice - Stars Travel",
    description:
      "Learn about how Stars Travel handles your data and privacy. This is a personal, experimental project for learning and demonstration purposes.",
    url: "/privacy",
  },
  twitter: {
    title: "Privacy Notice - Stars Travel",
    description:
      "Learn about how Stars Travel handles your data and privacy. This is a personal, experimental project for learning and demonstration purposes.",
  },
};

function PrivacyContent() {
  // Where chat messages go depends on the provider the server is set up with
  const provider = getChatProvider();
  const terms = provider && CHAT_PROVIDERS[provider].privacy;

  return (
    <div className={styles.page}>
      <h1 className={styles.heading}>Privacy Notice</h1>
      <div className={styles.disclaimer}>
        <p>
          <span className={styles.warning}>Privacy Notice:</span> This is a
          personal, experimental project for learning and demonstration
          purposes.
        </p>
        {terms && (
          <p>
            Chat messages are sent to {terms.sentTo} to generate the replies.{" "}
            {terms.statement} (checked {terms.termsCheckedOn}). Their current
            terms: <a href={terms.termsUrl}>{terms.termsLabel}</a>.
          </p>
        )}
        <p>
          This app saves your chat history in its own database, so you can see
          it next time. Demo accounts and their chat history are deleted after{" "}
          {DEMO_ACCOUNT_HOURS} hours.
        </p>
        <p>
          <span className={styles.warning}>
            Please don&apos;t share personal or sensitive information.
          </span>
        </p>
        <p>No commercial guarantees or warranties apply.</p>
      </div>
    </div>
  );
}

export default function Privacy() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<Spinner />}>
        <PrivacyContent />
      </Suspense>
    </ErrorBoundary>
  );
}
