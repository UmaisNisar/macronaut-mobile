import { Redirect } from "expo-router";

/**
 * Where Google's round trip lands on a phone: macronautmobile://auth.
 *
 * The auth sheet normally catches that link before the app sees it and hands
 * the code to `signInWithGoogle`. If the system delivers it to the app
 * instead, this sends the person home rather than to a missing page; the
 * session, if one was made, is already in place.
 */
export default function AuthReturn() {
  return <Redirect href="/" />;
}
