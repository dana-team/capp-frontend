import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signIn } from "./setup";

const selected = vi.hoisted(() => ({ namespace: "team-a" as string | undefined }));
vi.mock("@/context/NamespaceContext", () => ({ useNamespaceContext: () => ({ selectedNamespace: selected.namespace }) }));
import { StudioAppPage } from "@/studio/pages/StudioAppPage";
import { StudioHomePage } from "@/studio/pages/StudioHomePage";
import { errorResponse, jsonResponse, noAppObjects, publish, routeFetch, shopApp } from "./helpers";
import { renderRoutes, Where } from "./render";

const NS = "/api/v1/clusters/c1/namespaces/team-a";
const APP = `${NS}/apps/shop`;

const pending = {
  ...shopApp,
  phase: "pendingDeletion",
  deletion: { requestedBy: "alice", requestedAt: "2026-12-27T08:00:00Z", repoMarkedAt: "2026-12-27T08:00:05Z" },
};

const base = {
  ...noAppObjects(),
  [`GET ${APP}`]: () => jsonResponse({ ...shopApp, phase: "active" }),
  [`GET ${APP}/publishes`]: () => jsonResponse({ items: [publish("p0", "live")] }),
  [`GET ${NS}/prerequisites`]: () => jsonResponse({ items: [] }),
  "GET /api/v1/clusters": () => jsonResponse({ items: ["c1"] }),
};

function appPage() {
  return renderRoutes("/studio/apps/team-a/shop", { "/studio/apps/:namespace/:app": <StudioAppPage />, "/studio": <Where /> });
}

/** The page's Delete button, once the app has loaded. */
async function deleteButton(name = "Delete") {
  const button = (await screen.findByRole("button", { name })) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
}

/** Opens the confirm dialog and confirms. */
async function confirmDelete() {
  fireEvent.click(await deleteButton());
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toMatch(/GitLab keeps the repository for its deletion delay/);
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  return dialog;
}

describe("deleting a studio app", () => {
  beforeEach(() => {
    localStorage.clear();
    signIn("tok-1");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("asks first, then shows the app pending deletion with editing turned off", async () => {
    const fetch = routeFetch({ ...base, [`DELETE ${APP}`]: () => jsonResponse(pending, 202) });
    vi.stubGlobal("fetch", fetch);
    appPage();
    fireEvent.click(await deleteButton());
    await screen.findByRole("alertdialog");
    // Nothing is deleted until the dialog's Delete.
    expect(fetch.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "DELETE")).toBe(false);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Pending deletion")).toBeTruthy();
    expect(screen.getByText(/GitLab keeps its repository for the instance's deletion delay/)).toBeTruthy();
    for (const name of ["Open editor", "Publish", "Sync from main"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("goes back to the list when the app is already gone (204)", async () => {
    vi.stubGlobal("fetch", routeFetch({ ...base, [`DELETE ${APP}`]: () => new Response(null, { status: 204 }) }));
    appPage();
    await confirmDelete();
    expect((await screen.findByTestId("where")).textContent).toBe("/studio");
  });

  it("a refusal stays in the dialog", async () => {
    vi.stubGlobal(
      "fetch",
      routeFetch({ ...base, [`DELETE ${APP}`]: () => errorResponse(409, "LOCKED", "locked", { owner: "bob", expiresAt: "2026-12-27T09:00:00Z" }) }),
    );
    appPage();
    const dialog = await confirmDelete();
    expect((await within(dialog).findByRole("alert")).textContent).toContain("bob is editing until");
  });

  it("a stopped delete shows why and offers to delete again", async () => {
    const stopped = { ...shopApp, phase: "deleting", deletion: { requestedBy: "alice", requestedAt: "2026-12-27T08:00:00Z", error: "capp-backend: forbidden" } };
    vi.stubGlobal("fetch", routeFetch({ ...base, [`GET ${APP}`]: () => jsonResponse(stopped), [`DELETE ${APP}`]: () => jsonResponse(pending, 202) }));
    appPage();
    expect(await screen.findByText("Delete stopped")).toBeTruthy();
    expect(screen.getByText(/The delete stopped: capp-backend: forbidden/)).toBeTruthy();
    fireEvent.click(await deleteButton("Delete again"));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Pending deletion")).toBeTruthy();
  });

  it("the list marks apps pending deletion", async () => {
    vi.stubGlobal("fetch", routeFetch({ ...base, [`GET ${NS}/apps`]: () => jsonResponse({ items: [pending, { ...shopApp, id: "c1/team-a/blog", name: "blog", appUrl: "https://blog-team-a.apps.example.com" }] }) }));
    renderRoutes("/studio", { "/studio": <StudioHomePage /> });
    const row = (await screen.findByRole("link", { name: /shop/ })).closest("li")!;
    expect(within(row).getByText("Pending deletion")).toBeTruthy();
    const other = screen.getByRole("link", { name: /blog/ }).closest("li")!;
    expect(within(other).queryByText("Pending deletion")).toBeNull();
  });

  it("an app from a studio without deletion counts as active", async () => {
    vi.stubGlobal("fetch", routeFetch({ ...base, [`GET ${APP}`]: () => jsonResponse(shopApp) }));
    appPage();
    await deleteButton();
    expect((screen.getByRole("button", { name: "Open editor" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
