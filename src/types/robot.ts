/** Robot tokens (capp-backend pkg/api/robots). Backend-policy only. */

export type RobotRole = 'viewer' | 'editor';

export interface RobotRequest {
  name: string;
  role: RobotRole;
  /** Token lifetime in days; omitted means the backend's default. */
  ttlDays?: number;
  description?: string;
}

export interface RotateRobotRequest {
  ttlDays?: number;
}

export interface Robot {
  name: string;
  namespace: string;
  cluster: string;
  role: RobotRole;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  description?: string;
  /** The token has expired; the robot is kept until deleted or rotated. */
  expired: boolean;
  /** The namespace was recreated after the robot was made; it grants nothing. */
  orphaned: boolean;
}

/** Create and rotate responses. The token is never returned again. */
export interface RobotWithToken extends Robot {
  token: string;
}

export interface RobotListResponse {
  items: Robot[];
  total: number;
}

export const ROBOT_DESCRIPTION_MAX = 256;
