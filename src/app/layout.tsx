import type { Metadata } from "next";
import { Caveat } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import "./globals.css";

export const metadata: Metadata = {
  title: "TalentScout — Football Scout Career Simulator",
  description:
    "Follow young footballers from their first touch at a local match to their first contract. Watch them play, write your report and stake your reputation on the call.",
  openGraph: {
    title: "TalentScout — Football Scout Career Simulator",
    description: "Build a football scouting career. Watch prospects, follow up on hunches and make your case to clubs.",
    type: "website",
  },
};

const caveat = Caveat({
  subsets: ["latin"],
  variable: "--font-caveat",
  display: "swap",
});

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const messages = await getMessages();

  return (
    <html lang="en" className={`dark ${caveat.variable}`}>
      <head>
        <meta
          httpEquiv="Content-Security-Policy"
          content="default-src 'self' file: data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' file:; style-src 'self' 'unsafe-inline' file:; connect-src 'self' file: https://*.supabase.co https: wss:; img-src 'self' file: data: blob:; font-src 'self' file: data:; media-src 'self' file: blob:"
        />
      </head>
      <body className="min-h-screen antialiased">
        <NextIntlClientProvider messages={messages}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
