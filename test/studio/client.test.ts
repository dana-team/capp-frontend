import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/store/auth";
import { StudioApiError, api } from "@/studio/api/client";
import { errorResponse, jsonResponse } from "./helpers";
import { STUDIO, signIn } from "./setup";

describe("studio api client", () => {
  beforeEach(() => {
    localStorage.clear();
    signIn("tok-1");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("calls studio's URL with the console's token", async () => {
    const fetch = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    expect(await api<{ ok: boolean }>("/api/v1/me")).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${STUDIO}/api/v1/me`);
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer tok-1");
  });

  it("sends json bodies and resolves a 204 to undefined", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    expect(await api("/api/v1/x", { method: "POST", json: { a: 1 } })).toBeUndefined();
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe('{"a":1}');
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

  it("a 401 refreshes the console's token once and retries", async () => {
    signIn("old", "refresh-1");
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/refresh")) return jsonResponse({ accessToken: "new", refreshToken: "refresh-2" });
      return new Headers(init?.headers).get("authorization") === "Bearer new" ? jsonResponse({ ok: true }) : errorResponse(401, "UNAUTHORIZED", "expired");
    });
    vi.stubGlobal("fetch", fetch);
    expect(await api("/api/v1/me")).toEqual({ ok: true });
    expect(useAuthStore.getState()).toMatchObject({ token: "new", refreshToken: "refresh-2", isAuthenticated: true });
  });

  it("a 401 without a refresh token logs the console out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => errorResponse(401, "UNAUTHORIZED", "token expired")));
    await expect(api("/api/v1/me")).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it("error bodies become StudioApiError with code and details", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => errorResponse(409, "LOCKED", "held by bob", { owner: "bob", expiresAt: "2026-12-10T12:00:00Z" })));
    const err = await api("/api/v1/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StudioApiError);
    expect(err).toMatchObject({ status: 409, code: "LOCKED", message: "held by bob", details: { owner: "bob", expiresAt: "2026-12-10T12:00:00Z" } });
  });

  it("a non-JSON error still becomes a StudioApiError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad gateway", { status: 502 })));
    await expect(api("/api/v1/x")).rejects.toMatchObject({ status: 502, code: "HTTP_502" });
  });
});
