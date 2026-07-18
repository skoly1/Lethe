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
    title: "Lethe — Advice that can question its memory",
    description:
      "A calm personal AI that helps with decisions and shows when an old belief changes its advice.",
    applicationName: "Lethe",
    keywords: ["AI memory", "identity", "counterfactual", "personal AI"],
    openGraph: {
      title: "Lethe — Advice that can question its memory",
      description:
        "Ask for advice. See when an old belief changes the answer.",
      type: "website",
      images: [{ url: "/og-chat.png", width: 1734, height: 907, alt: "Lethe — advice that can question its memory" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Lethe — Advice that can question its memory",
      description: "Ask for advice. See when an old belief changes the answer.",
      images: ["/og-chat.png"],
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
