export type Role = 'super_admin' | 'org_admin' | 'manager' | 'host' | 'viewer';

export type Permission =
  | 'tenants:read'
  | 'tenants:create'
  | 'tenants:manage'
  | 'members:read'
  | 'members:invite'
  | 'members:manage_roles'
  | 'members:remove'
  | 'event_types:read'
  | 'event_types:write_own'
  | 'event_types:write_all'
  | 'bookings:read_own'
  | 'bookings:read_all'
  | 'bookings:write_own'
  | 'bookings:write_all'
  | 'settings:read'
  | 'settings:manage'
  | 'notifications:read'
  | 'notifications:send_test'
  | 'smtp:manage'
  | 'audit:read';

export const ALL_ROLES: Role[] = ['super_admin', 'org_admin', 'manager', 'host', 'viewer'];

export const ROLE_HIERARCHY: Record<Role, number> = {
  super_admin: 100,
  org_admin: 80,
  manager: 60,
  host: 40,
  viewer: 20,
};

export interface RoleMeta {
  id: Role;
  label: string;
  description: string;
  color: string;
}

export const ROLE_META: Record<Role, RoleMeta> = {
  super_admin: {
    id: 'super_admin',
    label: 'Super Admin',
    description: 'Platform-wide access across all tenant workspaces, SMTP config, and audit logs.',
    color: '#7c3aed',
  },
  org_admin: {
    id: 'org_admin',
    label: 'Org Admin',
    description: 'Full control over workspace settings, members, roles, bookings, and audit logs.',
    color: '#0c7a5c',
  },
  manager: {
    id: 'manager',
    label: 'Manager',
    description: 'Manage team event types, view and coordinate all workspace bookings and alerts.',
    color: '#2563eb',
  },
  host: {
    id: 'host',
    label: 'Host',
    description: 'Manage own event types, availability, bookings, and notifications.',
    color: '#0891b2',
  },
  viewer: {
    id: 'viewer',
    label: 'Viewer',
    description: 'Read-only access to workspace bookings and event schedules.',
    color: '#64748b',
  },
};

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  super_admin: [
    'tenants:read',
    'tenants:create',
    'tenants:manage',
    'members:read',
    'members:invite',
    'members:manage_roles',
    'members:remove',
    'event_types:read',
    'event_types:write_own',
    'event_types:write_all',
    'bookings:read_own',
    'bookings:read_all',
    'bookings:write_own',
    'bookings:write_all',
    'settings:read',
    'settings:manage',
    'notifications:read',
    'notifications:send_test',
    'smtp:manage',
    'audit:read',
  ],
  org_admin: [
    'tenants:read',
    'tenants:manage',
    'members:read',
    'members:invite',
    'members:manage_roles',
    'members:remove',
    'event_types:read',
    'event_types:write_own',
    'event_types:write_all',
    'bookings:read_own',
    'bookings:read_all',
    'bookings:write_own',
    'bookings:write_all',
    'settings:read',
    'settings:manage',
    'notifications:read',
    'notifications:send_test',
    'smtp:manage',
    'audit:read',
  ],
  manager: [
    'tenants:read',
    'members:read',
    'event_types:read',
    'event_types:write_own',
    'event_types:write_all',
    'bookings:read_own',
    'bookings:read_all',
    'bookings:write_own',
    'bookings:write_all',
    'settings:read',
    'notifications:read',
    'audit:read',
  ],
  host: [
    'tenants:read',
    'event_types:read',
    'event_types:write_own',
    'bookings:read_own',
    'bookings:write_own',
    'settings:read',
    'notifications:read',
  ],
  viewer: [
    'tenants:read',
    'event_types:read',
    'bookings:read_all',
    'settings:read',
    'notifications:read',
  ],
};

export const PERMISSION_GROUPS: { group: string; items: { id: Permission; label: string }[] }[] = [
  {
    group: 'Workspaces & Tenants',
    items: [
      { id: 'tenants:read', label: 'View workspace' },
      { id: 'tenants:manage', label: 'Edit workspace & policies' },
      { id: 'tenants:create', label: 'Create new workspaces' },
    ],
  },
  {
    group: 'Team & RBAC',
    items: [
      { id: 'members:read', label: 'View team members' },
      { id: 'members:invite', label: 'Invite members' },
      { id: 'members:manage_roles', label: 'Change member roles' },
      { id: 'members:remove', label: 'Remove members' },
    ],
  },
  {
    group: 'Scheduling & Bookings',
    items: [
      { id: 'event_types:read', label: 'View event types' },
      { id: 'event_types:write_own', label: 'Edit own event types' },
      { id: 'event_types:write_all', label: 'Edit all team events' },
      { id: 'bookings:read_all', label: 'View all team bookings' },
      { id: 'bookings:write_all', label: 'Manage all team bookings' },
    ],
  },
  {
    group: 'Email, Security & Compliance',
    items: [
      { id: 'settings:manage', label: 'Edit workspace settings' },
      { id: 'notifications:send_test', label: 'Send test SMTP email' },
      { id: 'smtp:manage', label: 'View SMTP & outbox logs' },
      { id: 'audit:read', label: 'View audit logs' },
    ],
  },
];

export function hasPermission(role: Role | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function canAssignRole(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'super_admin') return true;
  if (actorRole === 'org_admin') {
    return targetRole !== 'super_admin';
  }
  return false;
}
