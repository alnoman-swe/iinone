import { redirect } from "next/navigation";

/** The "open statement" picker is a plain GET form; this turns its choice into the statement URL. */
export function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  redirect(id ? `/payouts/${encodeURIComponent(id)}` : "/payouts");
}
