import { httpClient } from '../lib/httpClient';
import type {
  CreateOperatorUserRequest,
  OperatorUser,
  PageResponse,
  UpdateOperatorRoleRequest,
  UpdateOperatorStatusRequest,
  UserRole,
  UserStatus,
} from '../types/api';

export interface ListOperatorUsersParams {
  page?: number;
  size?: number;
  role?: UserRole | '';
  status?: UserStatus | '';
}

function cleanOptionalParam(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export const operatorsAdminService = {
  listUsers(params: ListOperatorUsersParams = {}): Promise<PageResponse<OperatorUser>> {
    return httpClient.get<PageResponse<OperatorUser>>('/api/v1/admin/users', {
      service: 'core',
      query: {
        page: params.page ?? 0,
        size: params.size ?? 20,
        role: cleanOptionalParam(params.role),
        status: cleanOptionalParam(params.status),
      },
    });
  },

  createUser(payload: CreateOperatorUserRequest): Promise<OperatorUser> {
    return httpClient.post<OperatorUser>('/api/v1/admin/users', payload, {
      service: 'core',
    });
  },

  updateUserRole(userId: string, role: UserRole): Promise<OperatorUser> {
    const payload: UpdateOperatorRoleRequest = { role };
    return httpClient.patch<OperatorUser>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/role`,
      payload,
      {
        service: 'core',
      },
    );
  },

  updateUserStatus(userId: string, status: UserStatus): Promise<OperatorUser> {
    const payload: UpdateOperatorStatusRequest = { status };
    return httpClient.patch<OperatorUser>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/status`,
      payload,
      {
        service: 'core',
      },
    );
  },
};
