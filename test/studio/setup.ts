// Shared setup of the Studio tests: the console is logged in and has a studio.
import { useAuthStore } from "@/store/auth";

export const STUDIO = "http://studio.test";

/** Logs the console in (cluster c1) with token, and points it at a studio. */
export function signIn(token = "tok-1", refreshToken = "") {
  window.CAPP_STUDIO_URL = STUDIO;
  useAuthStore.setState({ cluster: "c1", token, refreshToken, isAuthenticated: true });
}
