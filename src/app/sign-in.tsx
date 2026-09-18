import { useState } from "react";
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

import { Label, Sticker } from "@/components/kit";
import { Momo } from "@/components/momo";
import { useAuth } from "@/lib/auth";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/** Email and password for now; Google and Apple come with the release work. */
export default function SignIn() {
  const p = useTheme();
  const { session, loading, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) return <SafeAreaView style={styles.screen} />;
  if (session) return <Redirect href="/" />;

  async function submit() {
    setBusy(true);
    setError(await signIn(email, password));
    setBusy(false);
  }

  const field = [styles.input, { backgroundColor: p.muted, color: p.ink }];
  const disabled = busy || !email || !password;

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.center}>
        <View style={styles.mascot}>
          <Momo mood={error ? "caring" : busy ? "thinking" : "idle"} size={110} />
        </View>
        <Sticker tint="violet">
          <Label style={{ color: p.violet }}>Macronaut</Label>
          <Text style={[styles.title, { color: p.ink }]}>Welcome back</Text>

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
              accessibilityLabel="Email"
            />
            <TextInput
              style={field}
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={p.inkSoft}
              secureTextEntry
              textContentType="password"
              accessibilityLabel="Password"
            />

            {error ? <Text style={[styles.error, { color: p.destructive }]}>{error}</Text> : null}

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
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Sign in</Text>}
            </Pressable>
          </View>
        </Sticker>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
  button: {
    height: 52,
    borderRadius: RADIUS.pill,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  buttonText: { color: "#fff", fontFamily: FONT.bodyBold, fontSize: 16 },
});
