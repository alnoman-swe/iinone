import Link from "next/link";
import { Callout } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-4 py-16">
      <Callout tone="info" title="Nothing here">
        That page doesn&apos;t exist, or the record it showed has been removed. Check the link, or start again
        from your workspace.
      </Callout>
      <Link href="/" className="btn btn-quiet mt-4 self-start">
        Go to the start
      </Link>
    </main>
  );
}
