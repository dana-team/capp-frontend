// The studio mock: studio's API (see studio.ts) on its own port, as studio
// has its own URL. It allows any origin, as the real studio allows the
// console's (config console.url).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { fail, readBody, type Ctx, type Route, type User } from "./http";
import { Studio, type World } from "./studio";

export interface StudioMockOptions {
  world: World;
  /** The caller, or undefined when the token is missing or not valid (401). */
  whoami(req: IncomingMessage): User | undefined;
  consoleUrl: string;
  publicUrl: string;
  now?: () => number;
  /** Delay between the fake agent's steps, in ms (default 120). */
  agentDelayMs?: number;
  keepaliveMs?: number;
  log?: (line: string) => void;
}

export interface StudioMock {
  handle(req: IncomingMessage, res: ServerResponse): void;
  /** Stops the fake agent's timers. */
  close(): void;
}

const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "Authorization, Content-Type, Accept, Last-Event-ID",
};

export function createStudioMock(o: StudioMockOptions): StudioMock {
  const now = o.now ?? Date.now;
  const studio = new Studio({
    now,
    agentDelayMs: o.agentDelayMs ?? 120,
    keepaliveMs: o.keepaliveMs ?? 15_000,
    world: o.world,
    consoleUrl: o.consoleUrl.replace(/\/+$/, ""),
    publicUrl: o.publicUrl.replace(/\/+$/, ""),
  });
  const routes: Route[] = studio.routes();

  async function dispatch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
    if (req.method === "OPTIONS") return void res.writeHead(204).end();
    const url = new URL(req.url ?? "/", "http://mock");
    const method = req.method ?? "GET";
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return fail(res, 400, "INVALID_REQUEST", "malformed path");
    }
    const matching = routes.filter((r) => r.pattern.test(path));
    const r = matching.find((x) => x.method === method);
    if (!r) {
      if (matching.length) return fail(res, 405, "METHOD_NOT_ALLOWED", `${method} is not allowed here`);
      return fail(res, 404, "NOT_FOUND", "not found");
    }
    const m = r.pattern.exec(path)!;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]!]));
    const host = req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost";
    const proto = req.headers["x-forwarded-proto"] ?? "http";
    const ctx: Ctx = { req, res, method, path, query: url.searchParams, params, body: {}, origin: `${proto}://${host}` };
    if (r.auth) {
      ctx.user = o.whoami(req);
      if (!ctx.user) return fail(res, 401, "UNAUTHORIZED", "log in first");
    }
    if (method === "POST" || method === "PUT" || method === "PATCH") ctx.body = await readBody(req);
    await r.handler(ctx);
  }

  return {
    handle(req, res) {
      const started = now();
      res.on("finish", () => o.log?.(`${req.method} ${req.url} ${res.statusCode} ${now() - started}ms`));
      dispatch(req, res).catch((err: unknown) => {
        o.log?.(`error: ${String(err)}`);
        if (!res.headersSent) fail(res, 500, "INTERNAL", "the mock failed; see its log");
        else res.end();
      });
    },
    close: () => studio.close(),
  };
}

/** Serves the studio mock on port. */
export function startStudioMock(port: number, o: StudioMockOptions): Server {
  const mock = createStudioMock(o);
  const server = createServer((req, res) => mock.handle(req, res));
  server.on("close", () => mock.close());
  return server.listen(port);
}
