import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import type { Session } from "@supabase/supabase-js";

import { CredentialsInput } from "@/lib/schemas";
import { unregisterPush } from "@/lib/push";
import { supabase } from "@/lib/supabase/client";

/**
 * Who is signed in, for the whole app.
 *
 * `loading` is the state that matters: on a cold start the session is read
 * back from storage, and for those few milliseconds we know neither that
 * someone is signed in nor that they are not. Screens wait rather than
 * flashing a sign-in form at somebody who is already signed in.
 */

type AuthState = {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  /**
   * A new account. With email confirmation on (as it is), there is no
   * session until the link in the email is followed, and `confirm` says so.
   */
  signUp: (email: string, password: string) => Promise<{ error: string } | { confirm: boolean }>;
  /** Null on success or when the person closes the sheet; otherwise why not. */
  signInWithGoogle: () => Promise<string | null>;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    // Fires on sign-in, sign-out and every silent token refresh, so a session
    // that expires mid-use updates the UI instead of failing the next query.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const value: AuthState = {
    session,
    loading,
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      return error ? error.message : null;
    },
    async signUp(email, password) {
      const parsed = CredentialsInput.safeParse({ email, password });
      if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details." };
      const { data, error } = await supabase.auth.signUp(parsed.data);
      if (error) return { error: error.message };
      return { confirm: !data.session };
    },
    async signInWithGoogle() {
      // In a browser the page itself goes to Google and comes back; the
      // client picks the code up from the address bar when it does.
      if (Platform.OS === "web") {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: window.location.origin },
        });
        return error ? error.message : null;
      }

      // On a phone: Google in a secure sheet over the app, returning to the
      // app's own link — macronautmobile://auth in a build, an exp:// link
      // under Expo Go — with a one-time code to trade for a session.
      const redirectTo = Linking.createURL("auth");
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error || !data.url) return error?.message ?? "Could not start Google sign-in.";

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type !== "success") return null;

      const params = Linking.parse(result.url).queryParams ?? {};
      const code = typeof params.code === "string" ? params.code : null;
      if (!code) {
        const why = params.error_description ?? params.error;
        return typeof why === "string" ? why : "Google did not send a sign-in code back.";
      }
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      return exchangeError ? exchangeError.message : null;
    },
    async signOut() {
      // The push address goes first: once signed out, the server will not
      // let this phone remove it.
      await unregisterPush().catch(() => undefined);
      await supabase.auth.signOut();
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(Ctx);
  if (!value) throw new Error("useAuth used outside AuthProvider");
  return value;
}
