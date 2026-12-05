import type { Metadata } from "next";
import { Caveat } from "next/font/google";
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

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${caveat.variable}`}>
      <body className="min-h-screen antialiased">
        {children}
      </body>
    </html>
  );
}
