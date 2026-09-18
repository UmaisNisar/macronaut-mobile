import { useEffect, useState } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";

import { PrimaryButton, SmallButton } from "@/components/kit";
import { mix } from "@/lib/color";
import type { KeyStatus } from "@/lib/data/reader";
import { useLocalData } from "@/lib/data/local-data";
import { FONT, useTheme } from "@/lib/theme";

/**
 * Your own Gemini key: which key Momo's calls go out on, adding one (checked
 * with Google first), replacing it and removing it. The website's AiKeyForm,
 * on the You tab and as a step of onboarding.
 */
export function KeyForm({ onChange }: { onChange?: (key: KeyStatus | null) => void }) {
  const p = useTheme();
  const { status: sync, keyStatus, saveKey, removeKey } = useLocalData();
  const [key, setKey] = useState<KeyStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (sync === "offline") return;
    let live = true;
    void keyStatus().then((s) => {
      if (!live) return;
      if (typeof s === "string") setProblem(s);
      else {
        setKey(s);
        onChange?.(s);
        setEditing(s.source === "none");
      }
    });
    return () => {
      live = false;
    };
  }, [keyStatus, sync, onChange]);

  const apply = (s: KeyStatus | string, after?: () => void) => {
    if (typeof s === "string") {
      setProblem(s);
      return;
    }
    setProblem(null);
    setKey(s);
    onChange?.(s);
    after?.();
    // With no key left, the way to add one is shown straight away.
    if (s.source === "none") setEditing(true);
  };

  return (
    <View>
      {key?.source === "none" && key.unreadable && key.hint ? (
        <Text style={[styles.warn, { backgroundColor: p.sunSoft, color: p.sunText }]}>
          The key ending in {key.hint} can no longer be read on this server. Paste it again to switch the AI back on.
        </Text>
      ) : null}

      {key?.source === "own" && !editing ? (
        <View style={[styles.keyRow, { backgroundColor: p.mintSoft }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.keyTitle, { color: p.ink }]}>✓ Your key is saved</Text>
            <Text style={[styles.small, { color: p.inkSoft }]}>Ending in {key.hint} · stored encrypted</Text>
          </View>
          <SmallButton label="Replace" onPress={() => setEditing(true)} />
          <SmallButton
            label="Remove"
            onPress={async () => {
              setPending(true);
              apply(await removeKey(), () => setEditing(false));
              setPending(false);
            }}
            disabled={pending}
          />
        </View>
      ) : null}

      {key?.source === "server" && !editing ? (
        <View style={[styles.keyRow, { backgroundColor: p.muted }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.keyTitle, { color: p.ink }]}>Using this server’s key</Text>
            <Text style={[styles.small, { color: p.inkSoft }]}>Add your own to spend your quota instead.</Text>
          </View>
          <SmallButton label="Use my own" onPress={() => setEditing(true)} />
        </View>
      ) : null}

      {editing ? (
        <View style={{ gap: 10 }}>
          {key?.source === "none" ? (
            <View style={{ gap: 8 }}>
              {[
                <Text key="1">
                  Open{" "}
                  <Text style={{ color: p.violet, fontFamily: FONT.bodyBold, textDecorationLine: "underline" }} onPress={() => void Linking.openURL("https://aistudio.google.com/apikey")}>
                    Google AI Studio
                  </Text>{" "}
                  and sign in with any Google account.
                </Text>,
                <Text key="2">
                  Press <Text style={{ fontFamily: FONT.bodyBold }}>Create API key</Text>. It is free, with no card needed.
                </Text>,
                <Text key="3">Copy the key and paste it below.</Text>,
              ].map((step, i) => (
                <View key={i} style={styles.step}>
                  <View style={[styles.stepNo, { backgroundColor: p.violetSoft }]}>
                    <Text style={[styles.stepNoText, { color: p.violet }]}>{i + 1}</Text>
                  </View>
                  <Text style={[styles.stepText, { color: p.ink }]}>{step}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <TextInput
            value={value}
            onChangeText={(v) => {
              setValue(v);
              setProblem(null);
            }}
            placeholder="Paste your key"
            placeholderTextColor={mix(p.inkSoft, 60, p.inset)}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Gemini API key"
            style={[styles.keyField, { backgroundColor: p.inset, color: p.ink }]}
          />
          <PrimaryButton
            label={pending ? "Checking with Google…" : "Check and save"}
            busy={pending}
            disabled={!value.trim() || sync === "offline"}
            onPress={async () => {
              setPending(true);
              apply(await saveKey(value), () => {
                setValue("");
                setEditing(false);
              });
              setPending(false);
            }}
          />
          {key && key.source !== "none" ? <SmallButton label="Cancel" onPress={() => setEditing(false)} /> : null}
        </View>
      ) : null}

      {problem ? <Text style={[styles.problem, { color: p.destructive }]}>{problem}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  warn: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontFamily: FONT.bodyBold, fontSize: 12, marginBottom: 12, overflow: "hidden" },
  keyRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 12 },
  keyTitle: { fontFamily: FONT.bodyBold, fontSize: 14 },
  small: { fontFamily: FONT.body, fontSize: 12, lineHeight: 18, marginTop: 2 },
  step: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  stepNo: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepNoText: { fontFamily: FONT.display, fontSize: 12 },
  stepText: { flex: 1, fontFamily: FONT.bodySemi, fontSize: 14, lineHeight: 20, paddingTop: 2 },
  keyField: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontFamily: FONT.bodySemi, fontSize: 15 },
  problem: { fontFamily: FONT.bodyBold, fontSize: 12, marginTop: 10 },
});
