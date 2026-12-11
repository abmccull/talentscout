import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b110d",
};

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

const plusJakartaSans = localFont({
  src: "./fonts/PlusJakartaSans-Variable.ttf",
  weight: "300 800",
  style: "normal",
  preload: true,
  variable: "--font-jakarta",
  display: "swap",
});

const caveat = localFont({
  src: "./fonts/Caveat-Variable.ttf",
  weight: "400 700",
  style: "normal",
  // The handwritten face is used by the occasional career consequence screen.
  preload: false,
  variable: "--font-caveat",
  display: "swap",
});

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${plusJakartaSans.variable} ${caveat.variable}`}>
      <body className="min-h-screen antialiased">
        {children}
      </body>
    </html>
  );
}
