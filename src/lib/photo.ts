import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Alert, Platform } from "react-native";

/**
 * A photo of a meal, ready to send: at most 1024px on its longer side and a
 * JPEG at 0.72 — the website's numbers. A phone camera hands over several
 * megabytes; a plate of food is perfectly legible at a fraction of that, and
 * the upload is the slow part on a weak signal.
 *
 * Null means the person backed out; a string is why it did not work.
 */
export type Snap = { base64: string } | { problem: string } | null;

const LONGEST_SIDE = 1024;

async function where(): Promise<"camera" | "library" | null> {
  // A browser shows its own chooser, camera included on a phone.
  if (Platform.OS === "web") return "library";
  return new Promise((resolve) =>
    Alert.alert("Log a meal from a photo", undefined, [
      { text: "Take a photo", onPress: () => resolve("camera") },
      { text: "Choose from library", onPress: () => resolve("library") },
      { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
    ], { cancelable: true, onDismiss: () => resolve(null) }),
  );
}

export async function snapMeal(): Promise<Snap> {
  const source = await where();
  if (!source) return null;

  let picked: ImagePicker.ImagePickerResult;
  try {
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return { problem: "Macronaut needs the camera to read a photo. You can allow it in Settings." };
      picked = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 });
    } else {
      picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    }
  } catch {
    return { problem: "The camera could not be opened." };
  }
  if (picked.canceled || !picked.assets[0]) return null;

  const { uri, width, height } = picked.assets[0];
  return prepareImage(uri, width, height);
}

/**
 * Any image by its address — the camera's, or one shared from another app —
 * made ready to send. Sizes that are not known are read from the image.
 */
export async function prepareImage(uri: string, width?: number | null, height?: number | null): Promise<Snap> {
  try {
    let w = width ?? 0;
    let h = height ?? 0;
    if (!w || !h) {
      const probe = await ImageManipulator.manipulate(uri).renderAsync();
      w = probe.width;
      h = probe.height;
    }
    const context = ImageManipulator.manipulate(uri);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(w || LONGEST_SIDE, h || LONGEST_SIDE));
    if (scale < 1) context.resize(w >= h ? { width: Math.round(w * scale) } : { height: Math.round(h * scale) });
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.72, base64: true });
    if (!saved.base64) return { problem: "That image could not be opened." };
    // The web build hands back a data URL; the function wants the bare data.
    return { base64: saved.base64.replace(/^data:[^,]*,/, "") };
  } catch {
    return { problem: "That image could not be opened." };
  }
}
