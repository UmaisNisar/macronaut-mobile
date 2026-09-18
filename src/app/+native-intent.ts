import { getShareExtensionKey } from "expo-share-intent";

/**
 * Where an incoming link goes. Something shared to Macronaut from another app
 * arrives as a link the router has no page for; it is sent to /share, which
 * reads what was shared. Every other link goes where it says.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes(`dataUrl=${getShareExtensionKey()}`)) return "/share";
    return path;
  } catch {
    return "/";
  }
}
