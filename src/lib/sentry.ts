import { rendererDiagnosticTags } from "./rendererDiagnostics";
import { isSourceMapId } from "./rendererDiagnosticRules.mjs";
import * as Sentry from "@sentry/nextjs";

const standardErrorTypes = new Set([
  "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError",
  "URIError", "EvalError", "AggregateError",
]);
const errorIntegrations = new Set([
  "EventFilters", "BrowserApiErrors", "GlobalHandlers", "Dedupe",
]);
const privateMessage = "Renderer exception (message omitted for privacy)";

function applicationChunk(location?: string): string | undefined {
  const file = location?.split(/[?#]/, 1)[0];
  const assetOffset = file?.indexOf("/_next/static/") ?? -1;
  if (!file || assetOffset < 0) return undefined;
  const filename = file.slice(assetOffset);
  if (/^\/_next\/static\/[a-zA-Z0-9_./-]+\.js$/.test(filename) && !filename.split("/").includes("..")) return filename;
}

/** Keep useful compiled locations without sending local paths or source data. */
function applicationFrame(frame: Sentry.StackFrame): Sentry.StackFrame[] {
  const filename = applicationChunk(frame.filename);
  if (!filename) return [];
  return [{
    filename,
    function: frame.function && /^[\w.$<>\[\]-]{1,160}$/.test(frame.function)
      ? frame.function
      : undefined,
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: true,
  }];
}

/** Allowlist the event payload: error messages can contain saves or account data. */
export function sanitizeRendererError(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const exceptions = event.exception?.values ?? [{ type: "Error" }];
  const values = exceptions.slice(-5).map((exception) => ({
    type: standardErrorTypes.has(exception.type ?? "") ? exception.type : "Error",
    value: privateMessage,
    stacktrace: exception.stacktrace ? {
      frames: exception.stacktrace.frames?.flatMap(applicationFrame).slice(-50),
    } : undefined,
  }));
  const files = new Set(values.flatMap((exception) => exception.stacktrace?.frames?.map((frame) => frame.filename) ?? []));
  const images = (event.debug_meta?.images ?? []).flatMap((image) => {
    const code_file = applicationChunk(image.code_file);
    if (image.type !== "sourcemap" || !code_file || !files.has(code_file)
        || !isSourceMapId(image.debug_id)) return [];
    return [{ type: "sourcemap" as const, code_file, debug_id: image.debug_id }];
  }).slice(0, 250);
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: "javascript",
    level: "error",
    release: process.env.NEXT_PUBLIC_BUILD_VERSION || "development",
    environment: process.env.NODE_ENV,
    tags: rendererDiagnosticTags(event.exception?.values?.at(-1)?.type),
    exception: { values },
    ...(images.length > 0 ? { debug_meta: { images } } : {}),
  };
}

export function initializeClientErrorReporting(): boolean {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (typeof window === "undefined" || !dsn) return false;
  if (Sentry.getClient()) return true;

  Sentry.init({
    dsn,
    release: process.env.NEXT_PUBLIC_BUILD_VERSION || "development",
    environment: process.env.NODE_ENV,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      graphQL: { document: false, variables: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    maxBreadcrumbs: 0,
    sendClientReports: false,
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    beforeSendLog: () => null,
    beforeSendMetric: () => null,
    integrations: (defaults) => defaults.filter(({ name }) => errorIntegrations.has(name)),
    beforeSend: (event, hint) => {
      // Scope attachments bypass event fields unless removed from the send hint.
      hint.attachments = [];
      return sanitizeRendererError(event);
    },
  });
  return true;
}

export function captureException(error: unknown): void {
  // Also initialize on direct capture, protecting error boundaries that run early.
  if (initializeClientErrorReporting()) Sentry.captureException(error);
}
