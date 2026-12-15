/**
 * Robot tokens (backend-policy only in the real backend). MOCK_ROBOTS=off
 * leaves the routes out, which hides the Robots tab like a backend without them.
 */
import type { ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import type { Robot, RobotRequest, RobotWithToken } from '../src/types/robot';

const MODE = process.env.MOCK_ROBOTS ?? 'on';
const DNS_1123 = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const DEFAULT_TTL_DAYS = 90;
const MAX_TTL_DAYS = 365;
const MAX_PER_NAMESPACE = 20;
const DAY_MS = 86_400_000;

interface Ctx {
  res: ServerResponse;
  params: Record<string, string>;
  body: Record<string, unknown>;
}

export interface RobotDeps {
  route: (method: string, pattern: string, handler: (ctx: Ctx) => void) => void;
  send: (res: ServerResponse, status: number, body?: unknown) => void;
  error: (res: ServerResponse, status: number, code: string, message: string, details?: Record<string, unknown>) => void;
  hasNamespace: (cluster: string, namespace: string) => boolean;
}

const robots = new Map<string, Robot>();
const key = (cluster: string, namespace: string, name: string) => `${cluster}/${namespace}/${name}`;
const inNamespace = (cluster: string, namespace: string) =>
  [...robots.values()].filter((r) => r.cluster === cluster && r.namespace === namespace).sort((a, b) => a.name.localeCompare(b.name));

function token(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const id = Array.from(randomBytes(26), (b) => alphabet[b % 32]).join('');
  return `capp_rbt_${id}_${randomBytes(32).toString('base64url')}`;
}

function fresh(robot: Robot): Robot {
  return { ...robot, expired: Date.parse(robot.expiresAt) <= Date.now() };
}

export function seedRobots(cluster: string, namespace: string): void {
  if (MODE === 'off') return;
  const now = Date.now();
  for (const robot of [
    { name: 'github-deploy', role: 'editor', description: 'github actions deploy', createdAt: now - 20 * DAY_MS, expiresAt: now + 70 * DAY_MS, orphaned: false },
    { name: 'nightly-report', role: 'viewer', description: '', createdAt: now - 400 * DAY_MS, expiresAt: now - 35 * DAY_MS, orphaned: false },
    { name: 'old-pipeline', role: 'editor', description: 'before the namespace was recreated', createdAt: now - 60 * DAY_MS, expiresAt: now + 30 * DAY_MS, orphaned: true },
  ] as const) {
    robots.set(key(cluster, namespace, robot.name), fresh({
      name: robot.name, namespace, cluster, role: robot.role, createdBy: 'alice', description: robot.description || undefined,
      createdAt: new Date(robot.createdAt).toISOString(), expiresAt: new Date(robot.expiresAt).toISOString(),
      expired: false, orphaned: robot.orphaned,
    }));
  }
}

export function registerRobotRoutes({ route, send, error, hasNamespace }: RobotDeps): void {
  if (MODE === 'off') return;
  const PATH = '/api/v1/clusters/:cluster/namespaces/:namespace/robots';
  const bad = (res: ServerResponse, message: string) => error(res, 400, 'BAD_REQUEST', message);
  const missing = (res: ServerResponse, name: string) => error(res, 404, 'NOT_FOUND', `robot "${name}" not found`);
  const noNamespace = ({ res, params }: Ctx) => {
    if (hasNamespace(params.cluster, params.namespace)) return false;
    error(res, 403, 'FORBIDDEN', 'operation is not permitted', { reason: 'POLICY_DENIED' });
    return true;
  };
  const withToken = (res: ServerResponse, status: number, robot: Robot) => {
    const body: RobotWithToken = { ...fresh(robot), token: token() };
    res.setHeader('Cache-Control', 'no-store');
    send(res, status, body);
  };

  route('GET', PATH, (ctx) => {
    if (noNamespace(ctx)) return;
    const items = inNamespace(ctx.params.cluster, ctx.params.namespace).map(fresh);
    send(ctx.res, 200, { items, total: items.length });
  });
  route('POST', PATH, (ctx) => {
    if (noNamespace(ctx)) return;
    const { res, params, body } = ctx;
    const req = body as unknown as RobotRequest;
    if (!req.name || !DNS_1123.test(req.name) || req.name.length > 63) return bad(res, 'name must be a DNS-1123 label');
    if (req.role !== 'viewer' && req.role !== 'editor') return bad(res, 'role must be "viewer" or "editor"');
    const ttl = req.ttlDays ?? DEFAULT_TTL_DAYS;
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_TTL_DAYS) return bad(res, `ttlDays must be between 1 and ${MAX_TTL_DAYS}`);
    if ((req.description ?? '').length > 256) return bad(res, 'description must be at most 256 characters');
    if (robots.has(key(params.cluster, params.namespace, req.name))) {
      return error(res, 409, 'CONFLICT', `robot "${req.name}" already exists; tokens cannot be shown again, rotate it to get a new one`, { reason: 'ALREADY_EXISTS' });
    }
    if (inNamespace(params.cluster, params.namespace).length >= MAX_PER_NAMESPACE) {
      return error(res, 409, 'CONFLICT', `namespace already has ${MAX_PER_NAMESPACE} robots, the maximum; delete one first`, { reason: 'ROBOT_LIMIT_REACHED' });
    }
    const now = Date.now();
    const robot: Robot = {
      name: req.name, namespace: params.namespace, cluster: params.cluster, role: req.role, createdBy: 'mock-user',
      createdAt: new Date(now).toISOString(), expiresAt: new Date(now + ttl * DAY_MS).toISOString(),
      description: req.description || undefined, expired: false, orphaned: false,
    };
    robots.set(key(params.cluster, params.namespace, req.name), robot);
    withToken(res, 201, robot);
  });
  route('GET', `${PATH}/:name`, (ctx) => {
    if (noNamespace(ctx)) return;
    const robot = robots.get(key(ctx.params.cluster, ctx.params.namespace, ctx.params.name));
    if (!robot) return missing(ctx.res, ctx.params.name);
    send(ctx.res, 200, fresh(robot));
  });
  route('DELETE', `${PATH}/:name`, (ctx) => {
    if (noNamespace(ctx)) return;
    if (!robots.delete(key(ctx.params.cluster, ctx.params.namespace, ctx.params.name))) return missing(ctx.res, ctx.params.name);
    send(ctx.res, 204);
  });
  route('POST', `${PATH}/:name/rotate`, (ctx) => {
    if (noNamespace(ctx)) return;
    const { res, params, body } = ctx;
    const k = key(params.cluster, params.namespace, params.name);
    const robot = robots.get(k);
    if (!robot) return missing(res, params.name);
    if (robot.orphaned) {
      return error(res, 409, 'CONFLICT', `robot "${robot.name}" belongs to a namespace that was deleted; delete the robot and create it again`, { reason: 'ROBOT_ORPHANED' });
    }
    const ttl = (body.ttlDays as number | undefined) ?? DEFAULT_TTL_DAYS;
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > MAX_TTL_DAYS) return bad(res, `ttlDays must be between 1 and ${MAX_TTL_DAYS}`);
    const rotated = { ...robot, expiresAt: new Date(Date.now() + ttl * DAY_MS).toISOString() };
    robots.set(k, rotated);
    withToken(res, 200, rotated);
  });
}
