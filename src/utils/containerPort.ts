import { RESERVED_CONTAINER_PORTS } from '@/types/capp';

const FIRST_UNPRIVILEGED_PORT = 1024;

/** Why capp-backend would refuse the port, or undefined. */
export function reservedPortError(port?: number): string | undefined {
  if (port === undefined || !RESERVED_CONTAINER_PORTS.includes(port)) return undefined;
  return `Port ${port} is reserved by Knative. Use any port except ${RESERVED_CONTAINER_PORTS.join(', ')}.`;
}

/** Advice on a port that is allowed but often fails, or undefined. */
export function containerPortWarning(port?: number): string | undefined {
  if (port === undefined || port < 1 || port >= FIRST_UNPRIVILEGED_PORT) return undefined;
  const lowPort = "This is the port your app listens on inside the container, not the public port. Apps that don't run as root usually can't use ports below 1024.";
  return port === 443
    ? `${lowPort} Your app must serve plain HTTP on this port, because the platform handles HTTPS.`
    : lowPort;
}
