import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";

import { PrimaryButton, Sticker } from "@/components/kit";
import type { LogResult } from "@/lib/data/local-data";
import { mix } from "@/lib/color";
import { FONT, RADIUS, useTheme } from "@/lib/theme";

/**
 * "Scan a barcode" — the website's BarcodeScanner, with the phone's own
 * camera doing the reading (ML Kit on Android, the system scanner on iOS),
 * which is what the website could only approximate in a browser. Typing the
 * number is always there as the way out, and is the only way in the browser
 * build.
 */

const TYPES = ["ean13", "ean8", "upc_a", "upc_e"] as const;

export function BarcodeScanner({
  onCode,
  onDone,
  openWhen,
}: {
  onCode: (code: string) => Promise<LogResult>;
  onDone: (result: LogResult) => void;
  /** Open by itself when this changes to a new value — a quick action, say. */
  openWhen?: number;
}) {
  const p = useTheme();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<"scanning" | "manual">("scanning");
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  // The camera reports the same code many times a second; one lookup is enough.
  const handled = useRef(false);
  // A code that was just refused is not looked up again every frame it stays
  // in view; each lookup counts against the day's food allowance.
  const refused = useRef<string | null>(null);

  const start = () => {
    handled.current = false;
    refused.current = null;
    setProblem(null);
    setManual("");
    setPhase(Platform.OS === "web" ? "manual" : "scanning");
    setOpen(true);
    if (Platform.OS !== "web" && permission && !permission.granted && permission.canAskAgain) void requestPermission();
  };

  useEffect(() => {
    if (openWhen) start();
    // Only a new request opens it, not a re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openWhen]);

  async function look(code: string) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const result = await onCode(code);
    setBusy(false);
    if ("error" in result) {
      // Let the next steady read of a different code try.
      refused.current = code;
      handled.current = false;
      setProblem(result.error);
      return;
    }
    setOpen(false);
    onDone(result);
  }

  const cameraReady = Platform.OS !== "web" && permission?.granted;

  return (
    <>
      <Pressable
        onPress={start}
        accessibilityRole="button"
        accessibilityLabel="Log a packaged food by barcode"
        style={({ pressed }) => [
          styles.open,
          { borderColor: mix(p.violet, 35, p.inset), backgroundColor: pressed ? mix(p.violet, 10, p.inset) : p.inset },
        ]}
      >
        <Text style={[styles.openText, { color: p.ink }]}>🏷️ Scan</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        {/* The weigh-in's sheet: from the bottom, where a thumb is, and a tap
            outside closes it. */}
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <Sticker style={styles.sheet}>
            <View style={styles.head}>
              <Text style={[styles.title, { color: p.ink }]}>Scan a barcode 🏷️</Text>
              <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close scanner" hitSlop={10}>
                <Text style={[styles.close, { color: p.inkSoft }]}>✕</Text>
              </Pressable>
            </View>

            {phase === "scanning" ? (
              <View>
                {cameraReady ? (
                  <View style={styles.frame}>
                    <CameraView
                      style={StyleSheet.absoluteFill}
                      facing="back"
                      barcodeScannerSettings={{ barcodeTypes: [...TYPES] }}
                      onBarcodeScanned={
                        busy
                          ? undefined
                          : ({ data }) => {
                              const code = data.replace(/\D/g, "");
                              if (handled.current || code === refused.current || !/^\d{6,14}$/.test(code)) return;
                              handled.current = true;
                              void look(code);
                            }
                      }
                    />
                    {/* Where to hold the bars. */}
                    <View style={styles.band} />
                  </View>
                ) : (
                  <View style={[styles.frame, styles.noCamera, { backgroundColor: p.muted }]}>
                    <Text style={[styles.hint, { color: p.inkSoft }]}>
                      {permission && !permission.granted && !permission.canAskAgain
                        ? "Camera access is off for Macronaut. Turn it on in Settings, or type the number."
                        : "Starting the camera…"}
                    </Text>
                    {permission && !permission.granted && permission.canAskAgain ? (
                      <Pressable onPress={() => void requestPermission()} accessibilityRole="button">
                        <Text style={[styles.link, { color: p.violet }]}>Allow the camera</Text>
                      </Pressable>
                    ) : null}
                  </View>
                )}
                <Text style={[styles.hint, { color: problem ? p.peachText : p.inkSoft }]}>
                  {busy ? "Looking it up…" : (problem ?? "Point at the barcode — hold it steady")}
                </Text>
                <Pressable onPress={() => setPhase("manual")} accessibilityRole="button">
                  <Text style={[styles.link, { color: p.violet }]}>Type the number instead</Text>
                </Pressable>
              </View>
            ) : (
              <View>
                <Text style={[styles.hint, { color: p.inkSoft, marginTop: 0, marginBottom: 8, textAlign: "left" }]}>
                  Type the number under the bars and you still get the exact figures off the label.
                </Text>
                <TextInput
                  value={manual}
                  onChangeText={(v) => {
                    setManual(v.replace(/\D/g, ""));
                    setProblem(null);
                  }}
                  keyboardType="number-pad"
                  autoFocus
                  placeholder="e.g. 5449000214911"
                  placeholderTextColor={mix(p.inkSoft, 55, p.muted)}
                  accessibilityLabel="Barcode number"
                  onSubmitEditing={() => manual.length >= 6 && void look(manual)}
                  style={[styles.field, { backgroundColor: p.muted, color: p.ink, fontFamily: manual ? FONT.display : FONT.body }]}
                />
                <View style={{ marginTop: 12 }}>
                  <PrimaryButton label="Look it up" onPress={() => void look(manual)} busy={busy} disabled={manual.length < 6} />
                </View>
                {problem ? <Text style={[styles.hint, { color: p.peachText }]}>{problem}</Text> : null}
                {Platform.OS !== "web" ? (
                  <Pressable
                    onPress={() => {
                      handled.current = false;
                      setProblem(null);
                      setPhase("scanning");
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.link, { color: p.violet }]}>Use the camera instead</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </Sticker>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  open: { flex: 1, borderWidth: 2, borderRadius: RADIUS.pill, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  openText: { fontFamily: FONT.bodyBold, fontSize: 15 },
  backdrop: { flex: 1, justifyContent: "flex-end", alignItems: "center", padding: 12, backgroundColor: "rgba(18, 12, 36, 0.45)" },
  sheet: { width: "100%", maxWidth: 480, marginBottom: 12 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  title: { fontFamily: FONT.display, fontSize: 20 },
  close: { fontFamily: FONT.bodyBold, fontSize: 16 },
  frame: { aspectRatio: 4 / 3, width: "100%", borderRadius: 16, overflow: "hidden", backgroundColor: "#000" },
  band: { position: "absolute", left: 16, right: 16, top: "50%", height: 80, marginTop: -40, borderRadius: 12, borderWidth: 2, borderColor: "rgba(255,255,255,0.7)", pointerEvents: "none" },
  noCamera: { alignItems: "center", justifyContent: "center", gap: 8, padding: 16 },
  hint: { fontFamily: FONT.bodySemi, fontSize: 12, textAlign: "center", marginTop: 8 },
  link: { fontFamily: FONT.bodyBold, fontSize: 12, textAlign: "center", marginTop: 8 },
  field: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, fontFamily: FONT.display, fontSize: 18 },
});
