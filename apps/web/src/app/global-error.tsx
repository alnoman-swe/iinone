"use client";

/**
 * The last resort: the root layout itself failed, so none of the app's styles
 * or fonts are loaded. Plain inline styles, following the OS colour scheme.
 */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <body style={{ fontFamily: "system-ui, sans-serif", maxWidth: "32rem", margin: "15vh auto", padding: "0 1rem" }}>
        <title>Something went wrong</title>
        <h1 style={{ fontSize: "1.25rem" }}>Something went wrong</h1>
        <p style={{ lineHeight: 1.5 }}>The application couldn&apos;t load. Try again in a moment.</p>
        {error.digest && <p style={{ fontSize: "0.75rem", opacity: 0.7 }}>Reference: {error.digest}</p>}
        <button type="button" onClick={retry} style={{ padding: "0.5rem 1rem", cursor: "pointer" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
