import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signIn } from "./setup";

// The namespace chosen in the console's top bar.
const selected = vi.hoisted(() => ({ namespace: undefined as string | undefined }));
vi.mock("@/context/NamespaceContext", () => ({ useNamespaceContext: () => ({ selectedNamespace: selected.namespace }) }));
import { PrereqBanner } from "@/studio/components/PrereqBanner";
import { StudioHomePage } from "@/studio/pages/StudioHomePage";
import { errorResponse, jsonResponse, routeFetch, shopApp } from "./helpers";
import { renderRoutes } from "./render";

const NS = "/api/v1/clusters/c1/namespaces/team-a";

function home(namespace?: string) {
  selected.namespace = namespace;
  return renderRoutes("/studio", { "/studio": <StudioHomePage />, "/studio/apps/:namespace/:app": <p>app page</p> });
}

const base = {
  "GET /api/v1/clusters": () => jsonResponse({ items: ["c1"] }),
  [`GET ${NS}/prerequisites`]: () => jsonResponse({ items: [{ id: "nfs", status: "ok", message: "ok", fixable: false }] }),
};

describe("HomePage", () => {
  beforeEach(() => {
    localStorage.clear();
    signIn("tok-1");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lists the apps of the namespace chosen in the top bar", async () => {
    vi.stubGlobal("fetch", routeFetch({ ...base, [`GET ${NS}/apps`]: () => jsonResponse({ items: [shopApp] }) }));
    home("team-a");
    const link = await screen.findByRole("link", { name: /shop/ });
    expect(link.getAttribute("href")).toBe("/studio/apps/team-a/shop");
  });

  it("asks for a namespace when none is chosen", async () => {
    vi.stubGlobal("fetch", routeFetch(base));
    home(undefined);
    expect(await screen.findByText("Choose a namespace")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New app" })).toBeNull();
  });

  it("says so when studio does not serve the console's cluster", async () => {
    vi.stubGlobal("fetch", routeFetch({ ...base, "GET /api/v1/clusters": () => jsonResponse({ items: ["c2"] }) }));
    home("team-a");
    expect(await screen.findByText("Studio does not serve this cluster")).toBeTruthy();
  });

  it("creating an app shows its warnings", async () => {
    let apps: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      routeFetch({
        ...base,
        [`GET ${NS}/apps`]: () => jsonResponse({ items: apps }),
        [`POST ${NS}/apps`]: (init) => {
          expect(JSON.parse(String(init!.body))).toEqual({ name: "shop" });
          apps = [shopApp];
          return jsonResponse({ app: shopApp, warnings: ["NFS is not set up in team-a; the app cannot keep data until it is"] }, 201);
        },
      }),
    );
    home("team-a");
    fireEvent.click(await screen.findByRole("button", { name: "New app" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: "shop" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(await within(dialog).findByText(/NFS is not set up in team-a/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(await screen.findByRole("link", { name: /shop/ })).toBeTruthy();
  });

  it("EDIT_FORBIDDEN on create explains the user can only read", async () => {
    vi.stubGlobal(
      "fetch",
      routeFetch({
        ...base,
        [`GET ${NS}/apps`]: () => jsonResponse({ items: [] }),
        [`POST ${NS}/apps`]: () => errorResponse(403, "EDIT_FORBIDDEN", "you can read namespace team-a but not change it"),
      }),
    );
    home("team-a");
    fireEvent.click(await screen.findByRole("button", { name: "New app" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: "shop" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/can read this namespace but not change it/);
  });
});

describe("PrereqBanner", () => {
  beforeEach(() => {
    localStorage.clear();
    signIn("tok-1");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("missing items offer Fix and refresh after it", async () => {
    let fixed = false;
    const fetch = routeFetch({
      [`GET ${NS}/prerequisites`]: () =>
        jsonResponse({
          items: fixed
            ? [{ id: "pull-secret", status: "ok", message: "present", fixable: false }]
            : [
                { id: "pull-secret", status: "missing", message: "Secret studio-pull is missing", fixable: true },
                { id: "nfs", status: "info", message: "NFS is shared", fixable: false },
              ],
        }),
      [`POST ${NS}/prerequisites/fix`]: () => {
        fixed = true;
        return jsonResponse({ items: [] });
      },
    });
    vi.stubGlobal("fetch", fetch);
    renderRoutes("/x", { "/x": <PrereqBanner cluster="c1" namespace="team-a" /> });
    expect(await screen.findByText("Secret studio-pull is missing")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fix" }));
    await vi.waitFor(() => expect(screen.queryByText("Secret studio-pull is missing")).toBeNull());
    const gets = fetch.mock.calls.filter(([u, i]) => String(u).endsWith("/prerequisites") && (i?.method ?? "GET") === "GET");
    expect(gets.length).toBeGreaterThanOrEqual(2);
  });
});
