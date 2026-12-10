import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signIn } from "./setup";
import { useAuthStore } from "@/store/auth";
import { AppLoginPage } from "@/studio/pages/AppLoginPage";
import { errorResponse, jsonResponse, routeFetch } from "./helpers";

const query = `app=${encodeURIComponent("c1/ns1/shop")}&return=${encodeURIComponent("/notes")}&state=${"s".repeat(43)}`;

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/app-login?${query}`]}>
      <Routes>
        <Route path="/app-login" element={<AppLoginPage />} />
        <Route path="/login" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AppLoginPage", () => {
  let submitted: HTMLFormElement[];

  beforeEach(() => {
    localStorage.clear();
    submitted = [];
    vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (this: HTMLFormElement) {
      submitted.push(this);
    });
    useAuthStore.getState().logout();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("posts a form with token, state and return to the action", async () => {
    signIn("tok-1");
    const fetch = routeFetch({
      "POST /api/v1/app-login": () =>
        jsonResponse({
          action: "https://shop-ns1.apps.c1.example/_rcs/auth/callback",
          fields: { token: "app-token", state: "s".repeat(43), return: "/notes" },
        }),
    });
    vi.stubGlobal("fetch", fetch);
    renderPage();
    await vi.waitFor(() => expect(submitted).toHaveLength(1));
    const form = submitted[0]!;
    expect(form.method.toLowerCase()).toBe("post");
    expect(form.action).toBe("https://shop-ns1.apps.c1.example/_rcs/auth/callback");
    const fields = Object.fromEntries([...form.querySelectorAll("input")].map((i) => [i.name, i.value]));
    expect(fields).toEqual({ token: "app-token", state: "s".repeat(43), return: "/notes" });
    expect([...form.querySelectorAll("input")].every((i) => i.type === "hidden")).toBe(true);
    const [, init] = fetch.mock.calls[0]!;
    expect(JSON.parse(String(init!.body))).toEqual({ app: "c1/ns1/shop", state: "s".repeat(43), return: "/notes" });
  });

  it("no console session goes to the console's login and back", async () => {
    vi.stubGlobal("fetch", routeFetch({}));
    renderPage();
    const where = await screen.findByTestId("where");
    expect(where.textContent).toBe(`/login?return=${encodeURIComponent(`/app-login?${query}`)}`);
  });

  it("403 shows not allowed", async () => {
    signIn("tok-1");
    vi.stubGlobal("fetch", routeFetch({ "POST /api/v1/app-login": () => errorResponse(403, "NOT_ALLOWED", "you are not allowed to use this app") }));
    renderPage();
    expect(await screen.findByText("You are not allowed to use this app.")).toBeTruthy();
    expect(submitted).toHaveLength(0);
  });

  it("a console without a studio says so instead of asking", async () => {
    signIn("tok-1");
    window.CAPP_STUDIO_URL = "";
    const fetch = routeFetch({});
    vi.stubGlobal("fetch", fetch);
    renderPage();
    expect((await screen.findByRole("alert")).textContent).toMatch(/no studio/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
