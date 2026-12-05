import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BackendApiError } from '@/api/client';
import { createRobot, deleteRobot, listRobots, rotateRobot } from '@/api/robots';
import { getBackendUrl } from '@/lib/config';
import { NO_AUTO_REFETCH, refreshQueries } from '@/lib/query';
import { useAuthStore } from '@/store/auth';
import type { RobotRequest, RotateRobotRequest } from '@/types/robot';

/**
 * 404: the backend serves no robot routes (Kubernetes authorization mode, or
 * authorization.robots.enabled is false). 403: the user has no role in the
 * namespace. Both hide the Robots tab instead of showing an error.
 */
export function robotsUnavailable(error: unknown): boolean {
  return error instanceof BackendApiError && (error.status === 404 || error.status === 403);
}

const robotsKey = (backendUrl: string, cluster: string, namespace: string) =>
  ['robots', backendUrl, cluster, namespace] as const;

export function useRobots(namespace: string | undefined) {
  const cluster = useAuthStore((s) => s.cluster);
  return useQuery({
    queryKey: robotsKey(getBackendUrl(), cluster, namespace ?? ''),
    queryFn: () => listRobots(cluster, namespace as string),
    enabled: Boolean(cluster && namespace),
    retry: (failureCount, error) => !robotsUnavailable(error) && failureCount < 1,
    staleTime: 30_000,
    ...NO_AUTO_REFETCH,
  });
}

function useRobotMutation<TVars, TResult>(namespace: string, fn: (cluster: string, vars: TVars) => Promise<TResult>) {
  const queryClient = useQueryClient();
  const cluster = useAuthStore((s) => s.cluster);
  const backendUrl = getBackendUrl();
  return useMutation({
    mutationFn: (vars: TVars) => fn(cluster, vars),
    // The list is refetched after an error too: a create whose response was
    // lost may still have made the robot.
    onSettled: () => refreshQueries(queryClient, robotsKey(backendUrl, cluster, namespace)),
  });
}

export function useCreateRobot(namespace: string) {
  return useRobotMutation(namespace, (cluster, req: RobotRequest) => createRobot(cluster, namespace, req));
}

export function useRotateRobot(namespace: string) {
  return useRobotMutation(namespace, (cluster, { name, req }: { name: string; req?: RotateRobotRequest }) =>
    rotateRobot(cluster, namespace, name, req));
}

export function useDeleteRobot(namespace: string) {
  return useRobotMutation(namespace, (cluster, name: string) => deleteRobot(cluster, namespace, name));
}
