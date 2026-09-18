import { useEffect } from "react";
import { Redirect } from "expo-router";
import * as QuickActions from "expo-quick-actions";
import { useQuickActionRouting } from "expo-quick-actions/router";
import { Tabs } from "expo-router/js-tabs";

import { Dock } from "@/components/dock";
import { useAuth } from "@/lib/auth";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { readProfile, syncedAt } from "@/lib/db/local";

/**
 * The five tabs, in the website's order, behind its dock. Signed-out people
 * never see them: every tab needs an account. Nor does an account that has
 * not been set up — once the server has been asked and holds no profile, it
 * goes to onboarding, as the website sends it to /onboarding.
 */
/**
 * A long press on the app icon: straight to logging, whichever way.
 * Harmless where there is no native side; the library does nothing there.
 */
const QUICK_ACTIONS: QuickActions.Action[] = [
  { id: "type", title: "Log a meal", icon: "symbol:square.and.pencil", params: { href: "/log" } },
  { id: "photo", title: "Snap a meal", icon: "symbol:camera", params: { href: "/log?with=photo" } },
  { id: "scan", title: "Scan a barcode", icon: "symbol:barcode.viewfinder", params: { href: "/log?with=scan" } },
];

export default function TabsLayout() {
  useQuickActionRouting();
  useEffect(() => {
    void QuickActions.setItems(QUICK_ACTIONS).catch(() => undefined);
  }, []);
  const { session, loading } = useAuth();
  const { db } = useLocalData();
  // Read together, so they always agree. Read apart, the sync time arrives a
  // render before the profile it brought, and for that one render a new
  // phone looks synced with no profile — and was sent to onboarding and back.
  const { value: account } = useLocal(async (db) => ({ synced: (await syncedAt(db)) !== null, profile: await readProfile(db) }));
  if (loading) return null;
  if (!session) return <Redirect href="/sign-in" />;
  if (db && account?.synced && account.profile === null) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      tabBar={(props) => <Dock {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: "transparent" } }}
    >
      <Tabs.Screen name="index" options={{ title: "Today" }} />
      <Tabs.Screen name="journal" options={{ title: "Journal" }} />
      <Tabs.Screen name="journey" options={{ title: "Journey" }} />
      <Tabs.Screen name="insights" options={{ title: "Insights" }} />
      <Tabs.Screen name="you" options={{ title: "You" }} />
    </Tabs>
  );
}
