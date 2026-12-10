import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTree, FileTree } from "@/studio/components/FileTree";
import { Splitter } from "@/studio/components/Splitter";
import { StudioSessionPage } from "@/studio/pages/StudioSessionPage";
import { jsonResponse, routeFetch, shopApp } from "./helpers";
import { renderRoutes } from "./render";
import { signIn } from "./setup";

const S = "/api/v1/sessions/s1";

describe("buildTree", () => {
  it("nests files in folders, folders first, by name", () => {
    const tree = buildTree(["web/src/App.tsx", "rcs-app.yaml", "server/app.ts", "web/index.html", "package.json"]);
    const names = (nodes: ReturnType<typeof buildTree>): unknown[] => nodes.map((n) => (n.children ? [n.name, names(n.children)] : n.name));
    expect(names(tree)).toEqual([["server", ["app.ts"]], ["web", [["src", ["App.tsx"]], "index.html"]], "package.json", "rcs-app.yaml"]);
    expect(tree[1]!.children![0]!.children![0]!.path).toBe("web/src/App.tsx");
  });
});

describe("FileTree", () => {
  afterEach(cleanup);

  it("closes and opens folders, and opens the folders of a newly selected file", () => {
    const onSelect = vi.fn();
    const paths = ["server/app.ts", "web/src/App.tsx"];
    const { rerender } = render(<FileTree paths={paths} writing={new Set()} onSelect={onSelect} />);
    const web = screen.getByRole("button", { name: "web" });
    expect(web.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(web);
    expect(web.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "App.tsx" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "app.ts" }));
    expect(onSelect).toHaveBeenCalledWith("server/app.ts");
    // The agent writes web/src/App.tsx: its folders open.
    rerender(<FileTree paths={paths} selected="web/src/App.tsx" writing={new Set(["web/src/App.tsx"])} onSelect={onSelect} />);
    const file = screen.getByRole("button", { name: /App\.tsx/ });
    expect(file.getAttribute("aria-current")).toBe("true");
    expect(within(file).getByText("being written")).toBeTruthy();
  });
});

describe("Splitter", () => {
  afterEach(cleanup);

  it("moves with the keys within its bounds, and double-click resets it", () => {
    const onChange = vi.fn();
    render(<Splitter label="Chat width" value={400} min={300} max={600} step={24} initial={400} perPixel={() => 1} onChange={onChange} />);
    const sep = screen.getByRole("separator", { name: "Chat width" });
    expect(sep.getAttribute("aria-valuenow")).toBe("400");
    fireEvent.keyDown(sep, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith(424);
    fireEvent.keyDown(sep, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith(300);
    fireEvent.keyDown(sep, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith(600);
    fireEvent.doubleClick(sep);
    expect(onChange).toHaveBeenLastCalledWith(400);
  });
});

describe("editor layout", () => {
  beforeEach(() => {
    localStorage.clear();
    signIn("tok-1");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function stub() {
    const fetch = routeFetch({
      [`GET ${S}`]: () =>
        jsonResponse({
          session: { id: "s1", appId: "c1/team-a/shop", owner: "alice", status: "ready", workspaceUrl: "", draftHead: "abc", createdAt: "", lastSeen: "" },
          rounds: [],
        }),
      [`GET ${S}/events`]: () => new Response(new ReadableStream(), { status: 200, headers: { "content-type": "text/event-stream" } }),
      [`POST ${S}/heartbeat`]: () => jsonResponse({ expiresAt: "2099-01-01T00:00:00Z" }),
      [`POST ${S}/preview-link`]: () => jsonResponse({ url: "https://ws.example/_rcs/preview-login?t=1" }),
      [`GET ${S}/files`]: () => jsonResponse({ items: ["rcs-app.yaml", "web/src/App.tsx"] }),
      [`GET ${S}/files/rcs-app.yaml`]: () => new Response("name: shop\ntemplate: ts-react-hono\n", { status: 200 }),
      "GET /api/v1/clusters/c1/namespaces/team-a/apps/shop": () => jsonResponse(shopApp),
      "GET /api/v1/clusters/c1/namespaces/team-a/apps/shop/publishes": () => jsonResponse({ items: [] }),
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }
  const page = () => renderRoutes("/studio/sessions/s1", { "/studio/sessions/:id": <StudioSessionPage /> });
  const links = (fetch: ReturnType<typeof stub>) => fetch.mock.calls.filter(([u]) => String(u).endsWith("/preview-link")).length;

  it("switching views keeps the preview, so its one-time link is not spent again", async () => {
    const fetch = stub();
    page();
    const frame = (await screen.findByTitle("Live app")) as HTMLIFrameElement;
    await vi.waitFor(() => expect(frame.getAttribute("src")).toMatch(/preview-login/));
    fireEvent.click(screen.getByRole("button", { name: "Code" }));
    expect(screen.getByRole("button", { name: "Code" }).getAttribute("aria-pressed")).toBe("true");
    expect(await screen.findByRole("navigation", { name: "File tree" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New link" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByTitle("Live app")).toBe(frame);
    expect(links(fetch)).toBe(1);
  });

  it("the code view opens the app's manifest until a file is chosen", async () => {
    stub();
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Code" }));
    const code = await screen.findByLabelText("File content");
    await vi.waitFor(() => expect(code.textContent).toBe("name: shop\ntemplate: ts-react-hono\n"));
    expect(screen.getByRole("button", { name: "rcs-app.yaml" }).getAttribute("aria-current")).toBe("true");
  });

  it("the file tree can be hidden, and the choice is remembered", async () => {
    stub();
    const first = page();
    fireEvent.click(await screen.findByRole("button", { name: "Code" }));
    await screen.findByRole("navigation", { name: "File tree" });
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(screen.queryByRole("navigation", { name: "File tree" })).toBeNull();
    first.unmount();
    page();
    await screen.findByRole("button", { name: "Files" });
    expect(screen.queryByRole("navigation", { name: "File tree" })).toBeNull();
    expect(JSON.parse(localStorage.getItem("studio.editor")!)).toMatchObject({ view: "code", tree: false });
  });

  it("logs open in a drawer under the preview", async () => {
    stub();
    page();
    await screen.findByTitle("Live app");
    fireEvent.click(screen.getByRole("button", { name: /Logs/ }));
    expect(screen.getByRole("region", { name: "Logs" }).textContent).toBe("Nothing logged yet.");
    expect(screen.getByTitle("Live app")).toBeTruthy();
    await act(async () => {});
  });
});
