"use client";

import { useEffect, useTransition } from "react";
import Link from "next/link";
import { Callout, Spinner } from "@/components/ui";

/**
 * What a page shows when it fails to render: the API was down, a record broke
 * a page's assumptions. Retrying re-fetches the segment, so a passing outage
 * clears without a full reload. Every error.tsx re-exports this.
 */
export function RouteError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const [pending, start] = useTransition();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl py-16">
      <Callout tone="danger" title="This page couldn't load">
        <p>
          Something went wrong while fetching it. Nothing you entered has been lost — try again, and if it keeps
          happening, pass the reference below to your administrator.
        </p>
        {process.env.NODE_ENV === "development" && <p className="mt-2 font-mono text-xs">{error.message}</p>}
        {error.digest && <p className="stamp mt-2">Reference: {error.digest}</p>}
      </Callout>
      <div className="mt-4 flex gap-2">
        <button type="button" className="btn" disabled={pending} onClick={() => start(retry)}>
          {pending && <Spinner />} Try again
        </button>
        <Link href="/" className="btn btn-quiet">
          Go to the start
        </Link>
      </div>
    </div>
  );
}
