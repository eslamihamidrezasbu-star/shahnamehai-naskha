import type { Viewport } from "next";
import type { ReactNode } from "react";
import { LanguageMetadata } from "@/components/Language";
import { OfflineApp } from "@/components/OfflineApp";
import "./globals.css";
import "./library.css";

const base = process.env.NEXT_PUBLIC_BOOKWORM_PATH || "";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#161514",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <meta name="referrer" content="no-referrer" />
        <meta
          httpEquiv="Content-Security-Policy"
          content={
            "img-src 'self' data: blob: https://iiif.archive.org https://archive.org; " +
            "connect-src 'self' blob: data: https://iiif.archive.org https://archive.org https://fonts.googleapis.com https://fonts.gstatic.com; " +
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
            "font-src 'self' data: https://fonts.gstatic.com; " +
            "object-src 'none'; base-uri 'self';"
          }
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;600;700;800&display=swap"
          rel="stylesheet"
        />
        <link rel="manifest" href={base + "/manifest.webmanifest"} />
        <link rel="apple-touch-icon" href={base + "/bookworm-192.png"} />
      </head>
      <body className="antialiased">
        <LanguageMetadata />
        <OfflineApp />
        {children}
      </body>
    </html>
  );
}
