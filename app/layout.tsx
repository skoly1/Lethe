import type { Metadata } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const newsreader = Newsreader({
  variable: "--font-lethe-serif",
  subsets: ["latin"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ||
    requestHeaders.get("host") ||
    "localhost:3001";
  const protocol = requestHeaders.get("x-forwarded-proto") || "http";
  const metadataBase = new URL(
    process.env.NEXT_PUBLIC_SITE_URL || `${protocol}://${host}`,
  );

  return {
    metadataBase,
    title: "Lethe - A private journal for becoming",
    description:
      "A private growth journal that helps you notice what life is teaching you and choose one useful next step.",
    applicationName: "Lethe",
    keywords: ["AI journal", "reflection", "personal growth", "private diary"],
    openGraph: {
      title: "Lethe - A private journal for becoming",
      description:
        "Write what happened. Notice the pattern. Choose what comes next.",
      type: "website",
      images: [{ url: "/og.png", width: 1731, height: 909, alt: "Lethe, leave the day here and keep what matters" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Lethe - A private journal for becoming",
      description: "Write what happened. Notice the pattern. Choose what comes next.",
      images: ["/og.png"],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable}`}>
        {children}
      </body>
    </html>
  );
}
