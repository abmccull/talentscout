import { isDiagnosticTag } from "./rendererDiagnosticRules.mjs";

type DiagnosticContext = {
  screen?: string;
  week?: number;
  season?: number;
  specialization?: string;
  workerRoute?: string | null;
};

let current: DiagnosticContext = {};

export function setRendererDiagnosticContext(context: DiagnosticContext): void {
  current = context;
}

export function rendererDiagnosticTags(code?: unknown): Record<string, string> {
  const tags: Record<string, string> = { runtime: "renderer" };
  for (const [key, value] of Object.entries({ ...current, errorCode: code })) {
    const text = typeof value === "number" ? String(value) : value;
    if (typeof text === "string" && isDiagnosticTag(key, text)) tags[key] = text;
  }
  return tags;
}
