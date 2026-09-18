import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";

/**
 * The one Supabase client.
 *
 * Same project as the website, reached with the anon key — which is meant to
 * be public. Row-level security is what protects the data: the database checks
 * every row against the signed-in user, so a phone holding a token can only
 * ever see its owner's meals, exactly as a browser can.
 *
 * The session is kept in AsyncStorage on a phone, so the app opens signed in.
 * The web build uses the browser's own storage instead — and during static
 * rendering, where expo-router imports the app in Node, there is no browser at
 * all. Persisting anything there would reach for `window` and crash the render,
 * so nothing is stored until there is somewhere to store it.
 *
 * Sign-in uses PKCE: the code Google's round trip hands back is worthless
 * without a secret this device made when it started, so a code that lands
 * somewhere else cannot be spent. In the browser build `detectSessionInUrl`
 * trades that code for a session when the page comes back from Google; a
 * phone gets it from the auth sheet instead (see `lib/auth`).
 */

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const isSupabaseConfigured = Boolean(url && anonKey);

const inBrowser = typeof window !== "undefined";

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: Platform.OS === "web" ? undefined : AsyncStorage,
    persistSession: inBrowser || Platform.OS !== "web",
    autoRefreshToken: inBrowser || Platform.OS !== "web",
    detectSessionInUrl: Platform.OS === "web" && inBrowser,
    flowType: "pkce",
  },
});
