/**
 * Commentary Engine
 *
 * Generates rich, context-aware match commentary using the template system
 * from commentaryTemplates.ts. Commentary is position-aware, form-aware,
 * and scouting-relevant.
 *
 * Tokens: {playerName}, {secondaryName}, {minute}, {clubName}
 *
 * Pure engine function — no React imports, no side effects.
 */

import type { Position, MatchEventType } from "@/engine/core/types";
import {
  type CommentaryTemplate,
  COMMENTARY_TEMPLATES,
  FORM_PREFIXES,
  SCOUTING_CONTEXT,
  HISTORICAL_REFERENCES,
} from "./commentaryTemplates";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Context passed into commentary generation for each event. */
export interface CommentaryContext {
  /** The type of match event. */
  eventType: MatchEventType;
  /** Match minute (1-90). */
  minute: number;
  /** Primary player's full name. */
  playerName: string;
  /** Primary player's position. */
  position: Position;
  /** Primary player's form [-3, 3]. */
  form: number;
  /** Whether the primary player is being scouted (focused on). */
  isScoutingTarget: boolean;
  /** Secondary player name (for passes, tackles, etc.). */
  secondaryName?: string;
  /** Club name for token replacement. */
  clubName?: string;
}

// ---------------------------------------------------------------------------
// Form classification
// ---------------------------------------------------------------------------

type FormBand = "high" | "neutral" | "low";

function getFormBand(form: number): FormBand {
  if (form >= 2) return "high";
  if (form <= -2) return "low";
  return "neutral";
}

// ---------------------------------------------------------------------------
// Template selection
// ---------------------------------------------------------------------------

/**
 * Picks a template from an array using minute as a deterministic seed.
 * Not cryptographically random — sufficient for display purposes.
 */
function pickIndex(length: number, minute: number, salt: number = 0): number {
  // Use a simple hash-like formula for variety
  return Math.abs((minute * 7 + salt * 13 + 3) % length);
}

/**
 * Selects the best commentary string from a template, considering:
 * 1. Scouting context (if player is being observed)
 * 2. Position-specific variant (if available for the player's position)
 * 3. Form-aware variant (if player is in high/low form)
 * 4. Generic fallback
 *
 * The priority order ensures scouting-relevant text appears ~40% of the time
 * for scouted players, position-specific ~60% of the time when available,
 * and form ~30% when applicable.
 */
function selectTemplateText(
  template: CommentaryTemplate,
  position: Position,
  formBand: FormBand,
  isScoutingTarget: boolean,
  minute: number,
): string {
  // Scouting context: ~40% chance if available and player is target
  if (isScoutingTarget && template.scoutingRelevant) {
    if ((minute * 11 + 5) % 5 < 2) {
      return template.scoutingRelevant;
    }
  }

  // Position-specific: use if available
  if (template.byPosition) {
    const positionText = template.byPosition[position];
    if (positionText) {
      // ~70% chance to use position-specific when available
      if ((minute * 3 + 7) % 10 < 7) {
        return positionText;
      }
    }
  }

  // Form-aware: use if applicable
  if (template.formAware && formBand !== "neutral") {
    const formText = formBand === "high"
      ? template.formAware.highForm
      : template.formAware.lowForm;
    // ~40% chance to use form variant when applicable
    if ((minute * 13 + 11) % 5 < 2) {
      return formText;
    }
  }

  return template.generic;
}

// ---------------------------------------------------------------------------
// Token replacement
// ---------------------------------------------------------------------------

function applyTokens(
  text: string,
  ctx: CommentaryContext,
): string {
  let result = text;
  result = result.replace(/\{playerName\}/g, ctx.playerName);
  result = result.replace(/\{minute\}/g, String(ctx.minute));
  if (ctx.secondaryName) {
    result = result.replace(/\{secondaryName\}/g, ctx.secondaryName);
  }
  if (ctx.clubName) {
    result = result.replace(/\{clubName\}/g, ctx.clubName);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Form prefix
// ---------------------------------------------------------------------------

/**
 * Returns a form-context prefix ~25% of the time when form is extreme.
 */
function getFormPrefix(formBand: FormBand, minute: number): string {
  if (formBand === "neutral") return "";
  // ~25% chance
  if ((minute * 7 + 3) % 4 !== 0) return "";

  const prefixes = formBand === "high" ? FORM_PREFIXES.high : FORM_PREFIXES.low;
  const idx = pickIndex(prefixes.length, minute, 17);
  return prefixes[idx] + " ";
}

// ---------------------------------------------------------------------------
// Scouting context suffix
// ---------------------------------------------------------------------------

/**
 * Returns a scouting context suffix ~20% of the time for scouted players.
 */
function getScoutingSuffix(isScoutingTarget: boolean, minute: number): string {
  if (!isScoutingTarget) return "";
  // ~20% chance
  if ((minute * 11 + 7) % 5 !== 0) return "";

  const idx = pickIndex(SCOUTING_CONTEXT.length, minute, 23);
  return " " + SCOUTING_CONTEXT[idx];
}

// ---------------------------------------------------------------------------
// Historical reference suffix
// ---------------------------------------------------------------------------

/**
 * Returns a historical reference ~12% of the time.
 */
function getHistoricalReference(minute: number): string {
  // ~12% chance
  if ((minute * 13 + 5) % 8 !== 0) return "";

  const idx = pickIndex(HISTORICAL_REFERENCES.length, minute, 31);
  return " " + HISTORICAL_REFERENCES[idx];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates a commentary string for a match event with full context awareness.
 *
 * The generated commentary considers:
 * - Player position (striker goals differ from centre-back goals)
 * - Player form (hot streak vs poor run)
 * - Scouting focus (adds evaluation-relevant observations)
 * - Historical references (occasional callbacks to prior performances)
 *
 * @param ctx - Full context for the commentary event
 * @returns A rich commentary string
 */
export function generateCommentary(ctx: CommentaryContext): string {
  const templates = COMMENTARY_TEMPLATES[ctx.eventType];

  // Fallback for unknown event types
  if (!templates || templates.length === 0) {
    return `${ctx.minute}' — ${ctx.playerName} is involved in the play.`;
  }

  // Pick a template from the bank
  const templateIdx = pickIndex(templates.length, ctx.minute, ctx.eventType.length);
  const template = templates[templateIdx];

  const formBand = getFormBand(ctx.form);

  // Select the best text variant from the template
  const rawText = selectTemplateText(
    template,
    ctx.position,
    formBand,
    ctx.isScoutingTarget,
    ctx.minute,
  );

  // Apply token replacements
  let commentary = applyTokens(rawText, ctx);

  // Prepend form prefix (occasional)
  const formPrefix = getFormPrefix(formBand, ctx.minute);
  if (formPrefix) {
    // Lowercase the first character of commentary after the minute marker
    // We prepend the form prefix after the minute+dash pattern
    const minutePattern = `${ctx.minute}' — `;
    if (commentary.startsWith(minutePattern)) {
      const afterMinute = commentary.slice(minutePattern.length);
      const lowerFirst = afterMinute.charAt(0).toLowerCase() + afterMinute.slice(1);
      commentary = `${minutePattern}${formPrefix}${lowerFirst}`;
    }
  }

  // Append scouting suffix (occasional)
  commentary += getScoutingSuffix(ctx.isScoutingTarget, ctx.minute);

  // Append historical reference (occasional)
  commentary += getHistoricalReference(ctx.minute);

  return commentary;
}
