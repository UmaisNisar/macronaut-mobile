import { Platform } from "react-native";

import { supabase } from "@/lib/supabase/client";

/**
 * Where the phone's failures go: the website's error_log table, through its
 * own `record_error` function, which stamps the row with the signed-in
 * person, trims every field and keeps each account to its latest 200.
 *
 * The website's ErrorReporter, for a phone: best-effort, never blocking, and
 * never shown to anyone at the time — they already saw whatever went wrong.
 * "Recent hiccups" on the You tab is where it can be read afterwards.
 */

/** Identical errors fire in bursts; each distinct one is sent once per run. */
const seen = new Set<string>();

export type ErrorKind = "uncaught" | "unhandled-rejection" | "render" | "sync-refused";

export function reportError(kind: ErrorKind, message: string, detail?: string, path?: string): void {
  if (!message) return;
  const key = `${kind}:${message}`.slice(0, 200);
  if (seen.has(key)) return;
  seen.add(key);
  void Promise.resolve(
    supabase.rpc("record_error", {
      p_source: "client",
      p_kind: kind,
      p_message: message.slice(0, 500),
      p_detail: detail?.slice(0, 4000) ?? null,
      p_path: (path ?? `app/${Platform.OS}`).slice(0, 300),
    }),
  ).catch(() => {
    // Offline, signed out, or the reporting is itself what is broken. None of
    // those is worth a second failure in front of anyone.
  });
}

/** Forget what has been sent — for tests, and for a new sign-in. */
export function resetReported(): void {
  seen.clear();
}

type Handler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };

let installed = false;

/**
 * Catch what nothing else does: an error thrown outside rendering. The
 * handler already in place — the red screen in development, the crash in a
 * release — still runs afterwards; this only takes a note first. In the
 * browser build, promise rejections nobody awaited are caught as well.
 */
export function installErrorReporter(): void {
  if (installed) return;
  installed = true;

  const utils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (utils) {
    const previous = utils.getGlobalHandler();
    utils.setGlobalHandler((error, isFatal) => {
      const e = error instanceof Error ? error : new Error(String(error));
      reportError("uncaught", e.message, `${isFatal ? "fatal\n" : ""}${e.stack ?? ""}`);
      previous(error, isFatal);
    });
  }

  if (Platform.OS === "web" && typeof window !== "undefined") {
    window.addEventListener("error", (event) => {
      reportError("uncaught", event.message, `${event.filename ?? ""}:${event.lineno ?? 0} ${event.error?.stack ?? ""}`.trim());
    });
    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason;
      reportError(
        "unhandled-rejection",
        reason instanceof Error ? reason.message : String(reason ?? "unknown"),
        reason instanceof Error ? reason.stack : undefined,
      );
    });
  }
}

export type LoggedError = { id: string; kind: string; message: string; path: string | null; createdAt: string };

/** The account's latest recorded failures, newest first — the website's listErrors. */
export async function recentErrors(limit = 10): Promise<LoggedError[] | null> {
  const { data, error } = await supabase
    .from("error_log")
    .select("id, kind, message, path, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return null;
  return (data ?? []).map((r) => ({
    id: r.id as string,
    kind: r.kind as string,
    message: r.message as string,
    path: (r.path as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
}
