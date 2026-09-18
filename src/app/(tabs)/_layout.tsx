import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";

import { Dock } from "@/components/dock";
import { useAuth } from "@/lib/auth";
import { useLocal, useLocalData } from "@/lib/data/local-data";
import { readProfile } from "@/lib/db/local";

/**
 * The five tabs, in the website's order, behind its dock. Signed-out people
 * never see them: every tab needs an account. Nor does an account that has
 * not been set up — once the server has been asked and holds no profile, it
 * goes to onboarding, as the website sends it to /onboarding.
 */
export default function TabsLayout() {
  const { session, loading } = useAuth();
  const { db, syncedAt } = useLocalData();
  const { value: profile } = useLocal(readProfile);
  if (loading) return null;
  if (!session) return <Redirect href="/sign-in" />;
  if (db && syncedAt && profile === null) return <Redirect href="/onboarding" />;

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
