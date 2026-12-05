import { backendClient, clusterBase } from './client';
import type { RobotListResponse, RobotRequest, RobotWithToken, RotateRobotRequest } from '@/types/robot';

const robotsPath = (cluster: string, namespace: string) =>
  `${clusterBase(cluster)}/namespaces/${encodeURIComponent(namespace)}/robots`;

export function listRobots(cluster: string, namespace: string): Promise<RobotListResponse> {
  return backendClient<RobotListResponse>(robotsPath(cluster, namespace));
}

export function createRobot(cluster: string, namespace: string, req: RobotRequest): Promise<RobotWithToken> {
  return backendClient<RobotWithToken>(robotsPath(cluster, namespace), {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function rotateRobot(cluster: string, namespace: string, name: string, req: RotateRobotRequest = {}): Promise<RobotWithToken> {
  return backendClient<RobotWithToken>(`${robotsPath(cluster, namespace)}/${encodeURIComponent(name)}/rotate`, {
    method: 'POST',
    body: JSON.stringify(req),
  });
}

export function deleteRobot(cluster: string, namespace: string, name: string): Promise<void> {
  return backendClient<void>(`${robotsPath(cluster, namespace)}/${encodeURIComponent(name)}`, { method: 'DELETE' });
}
