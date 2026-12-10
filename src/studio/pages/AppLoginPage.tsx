// /app-login?app&return&state: the login broker page (studio spec D11). A
// published app sends its logged-out users here. With a console session
// there is nothing to type: the page gets a token for that one app as the
// logged-in user and posts it to the app's callback in a form, so the token
// never appears in a URL. Without one, the console's login comes first and
// comes back here.
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { CircleNotchIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { InkLandscape } from "@/components/landscape/InkLandscape";
import { Sheet } from "@/components/layout/Sheet";
import { buttonVariants } from "@/components/ui/button";
import { getStudioUrl } from "@/lib/config";
import { loginPathFor } from "@/lib/returnTo";
import { useAuthStore } from "@/store/auth";
import { StudioApiError, api } from "../api/client";

interface AppLogin {
  action: string;
  fields: Record<string, string>;
}

export function AppLoginPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [login, setLogin] = useState<AppLogin>();
  const [error, setError] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  const asked = useRef(false);
  const configured = getStudioUrl() !== "";

  useEffect(() => {
    if (!isAuthenticated || !configured || asked.current) return;
    asked.current = true;
    api<AppLogin>("/api/v1/app-login", {
      method: "POST",
      json: { app: params.get("app") ?? "", state: params.get("state") ?? "", return: params.get("return") ?? "/" },
    }).then(setLogin, (e: unknown) => {
      if (e instanceof StudioApiError && e.status === 401) return; // logged out: the redirect below takes over
      if (e instanceof StudioApiError && e.status === 403) setError("You are not allowed to use this app.");
      else setError(e instanceof StudioApiError ? e.message : "Studio did not answer; try again.");
    });
  }, [isAuthenticated, configured, params]);

  useEffect(() => {
    if (login) form.current?.submit();
  }, [login]);

  if (!isAuthenticated) return <Navigate to={loginPathFor(location.pathname + location.search)} replace />;

  const message = !configured ? "This console has no studio, so it cannot log you in to apps." : error;
  // app is <cluster>/<namespace>/<app>: the user knows the app by its name.
  const appName = (params.get("app") ?? "").split("/").pop() || "the app";
  return (
    <div className="relative min-h-screen overflow-hidden bg-background">
      <InkLandscape variant="stage" station={0.7} />
      <main className="relative z-[1] flex min-h-screen items-center justify-center px-4 py-10">
        <Sheet className="w-full max-w-sm p-8">
          {message ? (
            <>
              <h1 className="flex items-center gap-2.5 font-display text-2xl font-medium tracking-tight text-text">
                <WarningCircleIcon size={22} className="shrink-0 text-danger" aria-hidden="true" />
                Could not open {appName}
              </h1>
              <p role="alert" className="mt-3 text-sm leading-relaxed text-text-secondary">
                {sentence(message)}
              </p>
              <a href="/" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-6" })}>
                Back to the console
              </a>
            </>
          ) : (
            <>
              <h1 className="font-display text-2xl font-medium tracking-tight text-text">Opening {appName}</h1>
              <p className="mt-3 flex items-center gap-2 text-sm text-text-secondary">
                <CircleNotchIcon className="size-4 shrink-0 animate-spin text-text-muted" aria-hidden="true" />
                Signing you in with your console account…
              </p>
            </>
          )}
          {login && (
            <form ref={form} method="POST" action={login.action} hidden>
              {Object.entries(login.fields).map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))}
            </form>
          )}
        </Sheet>
      </main>
    </div>
  );
}

/** Studio's messages are lowercase clauses; shown alone, they read as a sentence. */
function sentence(text: string): string {
  const t = text.trim();
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".");
}
