"use client";

import { cn } from "@/lib/utils";

/**
 * TalentScoutCrest — bespoke gold-sage shield crest emblem shared across the
 * flagship launch screen, navigation shell, and onboarding moments.
 */
export function TalentScoutCrest({
  size = 56,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 drop-shadow-[0_6px_18px_rgba(184,220,159,0.28)]", className)}
    >
      <defs>
        <linearGradient id="ts-crest-rim" x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e4c686" />
          <stop offset="52%" stopColor="#b8dc9f" />
          <stop offset="100%" stopColor="#77ad86" />
        </linearGradient>
        <linearGradient id="ts-crest-fill" x1="32" y1="6" x2="32" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1b2a20" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#0d1510" stopOpacity="0.98" />
        </linearGradient>
      </defs>
      <path
        d="M32 5L53 13V30.5C53 44.3 44.1 54.4 32 59C19.9 54.4 11 44.3 11 30.5V13L32 5Z"
        fill="url(#ts-crest-fill)"
        stroke="url(#ts-crest-rim)"
        strokeWidth="2.2"
      />
      <path
        d="M32 10.5L48 16.6V30.2C48 41 41.3 49.1 32 53.2C22.7 49.1 16 41 16 30.2V16.6L32 10.5Z"
        stroke="rgba(228,198,134,0.28)"
        strokeWidth="1"
      />
      {/* Tactical pitch circle + scouting sightline */}
      <circle cx="32" cy="30" r="9.5" stroke="#b8dc9f" strokeWidth="1.6" strokeOpacity="0.85" />
      <path d="M22.5 30H41.5M32 20.5V39.5" stroke="#b8dc9f" strokeWidth="1.1" strokeOpacity="0.45" />
      {/* Gold star/eye focal mark */}
      <path
        d="M32 24.4L33.7 28.3L37.8 30L33.7 31.7L32 35.6L30.3 31.7L26.2 30L30.3 28.3L32 24.4Z"
        fill="#e4c686"
      />
      <circle cx="32" cy="30" r="1.7" fill="#101912" />
    </svg>
  );
}

/**
 * TacticalAmbientBackdrop — signature Floodlit Tactical Atelier surface.
 * Deep pitch-emerald obsidian canvas layered with soft floodlight luminance
 * and delicate architectural pitch-line watermarks. Pure CSS + inline SVG
 * for 60fps mobile performance, zero network requests, and clean high-contrast
 * fallbacks.
 */
export function TacticalAmbientBackdrop({
  variant = "workspace",
  className,
}: {
  variant?: "workspace" | "hero" | "pitch";
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "atelier-ambient-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden",
        className,
      )}
    >
      {/* Base emerald-obsidian depth gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            variant === "hero"
              ? "radial-gradient(120% 75% at 50% 0%, rgba(45, 78, 55, 0.42) 0%, rgba(15, 24, 18, 0.92) 55%, #090e0b 100%)"
              : "radial-gradient(100% 60% at 18% 0%, rgba(56, 94, 67, 0.24) 0%, transparent 62%), radial-gradient(85% 55% at 88% 12%, rgba(224, 190, 124, 0.08) 0%, transparent 56%), radial-gradient(95% 65% at 50% 100%, rgba(36, 65, 45, 0.22) 0%, transparent 65%), linear-gradient(180deg, #0b110d 0%, #0e1611 52%, #0a100c 100%)",
        }}
      />

      {/* Subtle architectural tactical pitch-line watermark */}
      <svg
        viewBox="0 0 420 860"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        className="atelier-pitch-watermark absolute inset-0 h-full w-full opacity-[0.095]"
      >
        {/* Outer touchline frame */}
        <rect x="26" y="24" width="368" height="812" rx="4" stroke="#b8dc9f" strokeWidth="1" />
        {/* Top penalty area & goal box */}
        <rect x="108" y="24" width="204" height="104" stroke="#b8dc9f" strokeWidth="1" />
        <rect x="156" y="24" width="108" height="40" stroke="#b8dc9f" strokeWidth="1" />
        <path d="M168 128 A52 52 0 0 0 252 128" stroke="#b8dc9f" strokeWidth="1" />
        <circle cx="210" cy="94" r="2.2" fill="#b8dc9f" />
        {/* Halfway line & center circle */}
        <line x1="26" y1="430" x2="394" y2="430" stroke="#b8dc9f" strokeWidth="1" />
        <circle cx="210" cy="430" r="68" stroke="#b8dc9f" strokeWidth="1" />
        <circle cx="210" cy="430" r="3" fill="#e4c686" fillOpacity="0.85" />
        {/* Bottom penalty area & arc */}
        <rect x="108" y="732" width="204" height="104" stroke="#b8dc9f" strokeWidth="1" />
        <rect x="156" y="796" width="108" height="40" stroke="#b8dc9f" strokeWidth="1" />
        <path d="M168 732 A52 52 0 0 1 252 732" stroke="#b8dc9f" strokeWidth="1" />
        {/* Subtle dashed tactical passing arcs */}
        <path
          d="M274 72 Q 362 128 340 248"
          stroke="#e4c686"
          strokeWidth="1.2"
          strokeDasharray="4 6"
          strokeOpacity="0.7"
        />
        <circle cx="274" cy="72" r="3" fill="#e4c686" fillOpacity="0.7" />
        <path
          d="M78 600 Q 48 708 136 774"
          stroke="#b8dc9f"
          strokeWidth="1.2"
          strokeDasharray="4 6"
          strokeOpacity="0.65"
        />
        <circle cx="78" cy="600" r="3" fill="#b8dc9f" fillOpacity="0.65" />
      </svg>
    </div>
  );
}
