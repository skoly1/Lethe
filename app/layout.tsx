import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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
    title: "Lethe — Test what your AI remembers",
    description:
      "See when an old belief is steering today’s AI advice by comparing the same decision with and without selected memories.",
    applicationName: "Lethe",
    keywords: ["AI memory", "identity", "counterfactual", "personal AI"],
    openGraph: {
      title: "Lethe — Test what your AI remembers",
      description:
        "See when an old belief is steering today’s AI advice.",
      type: "website",
      images: [{ url: "/og-v2.png", width: 1734, height: 907, alt: "Lethe — See when an old belief is steering today's AI advice" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Lethe — Test what your AI remembers",
      description: "See when an old belief is steering today’s AI advice.",
      images: ["/og-v2.png"],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        {children}
      </body>
    </html>
  );
}
