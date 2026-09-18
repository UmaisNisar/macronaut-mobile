import { useRef, useState } from "react";
import { Redirect } from "expo-router";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Canvas, Group, Path } from "@shopify/react-native-skia";

import { Label, Sticker } from "@/components/kit";
import { Momo } from "@/components/momo";
import { useAuth } from "@/lib/auth";
import { svgPath } from "@/lib/skia";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * The website's AuthPanel. Google first — it is the one-tap path, and the one
 * most accounts were made with, new ones included. Email and password below
 * it, for signing in or making an account. Sign in with Apple joins these
 * before the App Store release, which requires it.
 *
 * A new account has no profile, so the tabs send it on to onboarding.
 */

type Mode = "signin" | "signup";
export default function SignIn() {
  const p = useTheme();
  const { session, loading, signIn, signUp, signInWithGoogle } = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [google, setGoogle] = useState(false);
  const [sent, setSent] = useState(false);
  const passwordRef = useRef<TextInput>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <SafeAreaView style={styles.screen} />;
  if (session) return <Redirect href="/" />;

  async function submit() {
    setBusy(true);
    setSent(false);
    if (mode === "signin") {
      setError(await signIn(email, password));
    } else {
      const made = await signUp(email, password);
      if ("error" in made) setError(made.error);
      else {
        setError(null);
        // With a session the layout moves on by itself; without one, the
        // email has to be confirmed first, as on the website.
        if (made.confirm) {
          setSent(true);
          setMode("signin");
          setPassword("");
        }
      }
    }
    setBusy(false);
  }

  function pick(next: Mode) {
    setMode(next);
    setError(null);
  }

  async function continueWithGoogle() {
    setGoogle(true);
    setError(null);
    const problem = await signInWithGoogle();
    // In a browser the page leaves for Google on success, so this only
    // matters for a failure or a sheet closed on a phone.
    setError(problem);
    setGoogle(false);
  }

  const field = [styles.input, { backgroundColor: p.muted, color: p.ink }];
  const disabled = busy || google || !email || !password;

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.center}>
        <View style={styles.mascot}>
          <Momo mood={error ? "caring" : busy ? "thinking" : "idle"} size={110} />
        </View>
        <Sticker tint="violet">
          <Label style={{ color: p.violet }}>Macronaut</Label>
          <Text style={[styles.title, { color: p.ink }]}>{mode === "signin" ? "Welcome back" : "Nice to meet you"}</Text>

          <Pressable
            onPress={continueWithGoogle}
            disabled={busy || google}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.google,
              {
                backgroundColor: p.card,
                borderColor: p.track,
                boxShadow: pressed ? `0px 1px 0px 0px ${p.lip}` : `0px 3px 0px 0px ${p.lip}`,
                transform: [{ translateY: pressed ? 2 : 0 }],
              },
            ]}
          >
            {google ? <ActivityIndicator color={p.violet} /> : <GoogleMark />}
            <Text style={[styles.googleText, { color: p.ink }]}>Continue with Google</Text>
          </Pressable>

          <View style={styles.divider}>
            <View style={[styles.rule, { backgroundColor: p.track }]} />
            <Label style={{ fontSize: 9 }}>or with email</Label>
            <View style={[styles.rule, { backgroundColor: p.track }]} />
          </View>

          <View style={[styles.modes, { backgroundColor: p.muted }]} accessibilityRole="tablist">
            {(["signin", "signup"] as const).map((m) => {
              const on = mode === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => pick(m)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  style={[styles.mode, on ? { backgroundColor: p.violetSolid } : null]}
                >
                  <Text style={[styles.modeText, { color: on ? "#fff" : p.inkSoft }]}>{m === "signin" ? "Sign in" : "Create account"}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ gap: 12 }}>
            <TextInput
              style={field}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={p.inkSoft}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              accessibilityLabel="Email"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <TextInput
              style={field}
              value={password}
              onChangeText={setPassword}
              placeholder={mode === "signin" ? "Password" : "At least 8 characters"}
              placeholderTextColor={p.inkSoft}
              ref={passwordRef}
              secureTextEntry
              returnKeyType="go"
              onSubmitEditing={() => {
                if (!disabled) void submit();
              }}
              textContentType={mode === "signin" ? "password" : "newPassword"}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              accessibilityLabel="Password"
            />

            {error ? <Text style={[styles.error, { color: p.destructive }]}>{error}</Text> : null}
            {sent ? (
              <View style={[styles.sent, { backgroundColor: p.mintSoft }]}>
                <Text style={[styles.sentTitle, { color: p.ink }]}>Check your inbox 💌</Text>
                <Text style={[styles.sentBody, { color: p.inkSoft }]}>Confirm your email, then come back and sign in.</Text>
              </View>
            ) : null}

            <Pressable
              onPress={submit}
              disabled={disabled}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.button,
                {
                  backgroundColor: "#6a4ef0",
                  boxShadow: pressed ? "0px 1px 0px 0px #4f36c4" : "0px 4px 0px 0px #4f36c4",
                  transform: [{ translateY: pressed ? 3 : 0 }],
                  opacity: disabled && !busy ? 0.6 : 1,
                },
              ]}
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.buttonText}>{mode === "signin" ? "Let me in 🍓" : "Start with Momo 🚀"}</Text>
              )}
            </Pressable>
          </View>
        </Sticker>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Google's four-colour mark, the website's paths, drawn rather than fetched. */
function GoogleMark() {
  return (
    <Canvas style={{ width: 18, height: 18 }}>
      <Group>
        <Path
          path={svgPath("M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z")}
          color="#4285F4"
        />
        <Path
          path={svgPath("M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z")}
          color="#34A853"
        />
        <Path
          path={svgPath("M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z")}
          color="#FBBC05"
        />
        <Path
          path={svgPath("M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z")}
          color="#EA4335"
        />
      </Group>
    </Canvas>
  );
}

const styles = StyleSheet.create({
  google: {
    height: 52,
    borderRadius: RADIUS.pill,
    borderWidth: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  googleText: { fontFamily: FONT.bodyBold, fontSize: 16 },
  divider: { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 20 },
  rule: { flex: 1, height: 2, borderRadius: 999 },
  screen: { flex: 1, backgroundColor: "transparent" },
  center: { flex: 1, justifyContent: "center", padding: 16 },
  mascot: { alignItems: "center", marginBottom: 8 },
  title: { fontFamily: FONT.display, fontSize: 28, letterSpacing: -0.4, marginTop: 4, marginBottom: 16 },
  input: {
    height: 50,
    borderRadius: RADIUS.md,
    paddingHorizontal: 16,
    fontFamily: FONT.bodySemi,
    fontSize: 16,
  },
  error: { fontFamily: FONT.bodySemi, fontSize: 13 },
  modes: { flexDirection: "row", gap: 4, borderRadius: 999, padding: 4, marginBottom: 16 },
  mode: { flex: 1, alignItems: "center", borderRadius: 999, paddingVertical: 10 },
  modeText: { fontFamily: FONT.bodyBold, fontSize: 14 },
  sent: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 },
  sentTitle: { fontFamily: FONT.bodyBold, fontSize: 14 },
  sentBody: { fontFamily: FONT.bodySemi, fontSize: 12, marginTop: 2 },
  button: {
    height: 52,
    borderRadius: RADIUS.pill,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  buttonText: { color: "#fff", fontFamily: FONT.bodyBold, fontSize: 16 },
});
