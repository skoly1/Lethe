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
    title: "Lethe — Outgrow your AI",
    description:
      "An identity debugger that shows which memories steer your AI—and what changes when you let one go.",
    applicationName: "Lethe",
    keywords: ["AI memory", "identity", "counterfactual", "personal AI"],
    openGraph: {
      title: "Lethe — The right to outgrow your AI",
      description:
        "See which past version of you is steering the answer. Cross the river and compare.",
      type: "website",
      images: [{ url: "/og.png", width: 1200, height: 630, alt: "Lethe — The right to outgrow your AI" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Lethe — The right to outgrow your AI",
      description: "An identity debugger for personal AI.",
      images: ["/og.png"],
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
