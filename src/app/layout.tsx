import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";

/*
  Brevo pairs Tomato Grotesk (display) with Inter (UI). Tomato Grotesk is not
  licensed for redistribution, so headings use Space Grotesk — the same wide,
  slightly mechanical grotesk register — and the body keeps Inter exactly.
*/
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const grotesk = Space_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: "IINONE — one record, the whole certification cycle",
  description:
    "Certification lifecycle management for ISO 17021 certification bodies. Enter the client once; the application, audit programme, proposal, audit reports and certificate all derive from it.",
};

/*
  The root layout is the document shell and nothing else. Product chrome — nav,
  actor switcher, footer — lives in `(app)/layout.tsx`, so the marketing page at
  `/` can be full-bleed without fighting an app header it does not want.
*/
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${grotesk.variable} h-full`}>
      <body className="relative min-h-full overflow-x-hidden">{children}</body>
    </html>
  );
}
