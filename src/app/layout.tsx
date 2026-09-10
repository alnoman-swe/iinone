import type { Metadata } from "next";
import { Archivo, IBM_Plex_Mono, Inter } from "next/font/google";
import { ToastProvider } from "@/components/Toast";
import "./globals.css";

/*
  The Registry's voice: Archivo for display — signage and document authority —
  over Inter for UI, with Plex Mono for reference numbers and clause
  citations, because a registry's vernacular is set in mono.
*/
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  // Every screen names itself, so tabs, history and screen readers can tell
  // Findings from Invoices. The default is the front door's own line.
  title: {
    default: "IINONE — one record, the whole certification cycle",
    template: "%s · IINONE",
  },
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
    <html
      lang="en"
      className={`${inter.variable} ${archivo.variable} ${plexMono.variable} h-full`}
      suppressHydrationWarning
    >
      <head>
        {/*
          The stored theme has to land on <html> before first paint, or a dark
          reader gets a white flash on every navigation that reloads the
          document. Light is the CSS default, so this only ever writes dark.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("iinone-theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`,
          }}
        />
      </head>
      <body className="relative min-h-full overflow-x-hidden">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
