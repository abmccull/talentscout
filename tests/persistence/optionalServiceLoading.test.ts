import "fake-indexeddb/auto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

const loads = vi.hoisted(() => {
  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
  return { supabase: 0, sentry: 0 };
});
vi.mock("@supabase/supabase-js", () => {
  loads.supabase += 1;
  throw new Error("Optional Supabase SDK must stay unloaded during offline startup");
});
vi.mock("@sentry/nextjs", () => {
  loads.sentry += 1;
  throw new Error("Optional Sentry SDK must stay unloaded without a renderer DSN");
});

import { createSaveProvider } from "@/lib/saveProvider";
import { useAuthStore } from "@/stores/authStore";
import { isFeedbackSubmissionAvailable } from "@/lib/feedbackService";

describe("offline optional-service loading", () => {
  afterAll(() => vi.unstubAllEnvs());
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists local saves and clears disabled cloud state without either network SDK", async () => {
    useAuthStore.getState().initialize();
    await expect(createSaveProvider({ userId: null, includeSteam: false }).listSaves())
      .resolves.toEqual([]);
    expect(useAuthStore.getState()).toMatchObject({ isLoading: false, isAuthenticated: false });
    expect(isFeedbackSubmissionAvailable()).toBe(false);
    expect(loads).toEqual({ supabase: 0, sentry: 0 });
  });

  it("does not import reporting for an unconfigured renderer error", async () => {
    vi.stubGlobal("window", {});
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    const { reportRendererError } = await import("@/lib/reportRendererError");
    await expect(reportRendererError(new Error("local only"))).resolves.toBeUndefined();
    expect(loads.sentry).toBe(0);
  });
});
