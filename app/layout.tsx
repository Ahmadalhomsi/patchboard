import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { THEME_INIT_SCRIPT } from "@/components/theme-toggle";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  let metadataBase: URL | undefined;
  try {
    metadataBase = process.env.AUTH_URL ? new URL(process.env.AUTH_URL) : undefined;
  } catch {
    metadataBase = undefined;
  }
  return {
    metadataBase,
    title: { default: "Patchboard", template: "%s · Patchboard" },
    description: "Keep every repo patched, from one board.",
    applicationName: "Patchboard",
    // A private dashboard: keep it out of search engines.
    robots: { index: false, follow: false },
    openGraph: {
      title: "Patchboard",
      description: "Keep every repo patched, from one board.",
      siteName: "Patchboard",
      type: "website",
    },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0f14" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Set by proxy.ts; required for the strict Content-Security-Policy.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col bg-bg text-fg antialiased">{children}</body>
    </html>
  );
}
