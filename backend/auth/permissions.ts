/**
 * RBAC: perfis -> permissões. Fonte ÚNICA de verdade sobre "quem pode o quê".
 *
 * Princípios aplicados:
 * - Deny by default: uma permissão que não está listada aqui é negada.
 * - Least privilege: cada perfil recebe só o necessário. Ex.: o ADMIN gerencia
 *   usuários e regras, mas NÃO laudar exames (isso é ato médico). Ter mais poder
 *   administrativo não implica poder clínico.
 *
 * Checamos PERMISSÕES nas rotas (e não "role === ADMIN" espalhado pelo código):
 * para criar um perfil novo amanhã basta editar este mapa.
 */
export const ROLES = ["DOCTOR", "MANAGER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "exams:read",
  "exams:assign", // assumir/liberar o PRÓPRIO exame
  "exams:reassign", // liberar exame de outro médico (gestão)
  "exams:ack", // confirmar ciência de alerta crítico
  "reports:write", // rascunho/finalização (somente do exame atribuído a si)
  "reports:sign",
  "priority:override",
  "patients:read",
  "metrics:read",
  "settings:read",
  "settings:write",
  "demo:simulate",
  "users:manage",
  "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  DOCTOR: ["exams:read", "exams:assign", "exams:ack", "reports:write", "reports:sign", "priority:override", "patients:read"],
  MANAGER: ["exams:read", "exams:reassign", "exams:ack", "priority:override", "patients:read", "metrics:read", "settings:read", "demo:simulate"],
  ADMIN: ["exams:read", "exams:reassign", "patients:read", "metrics:read", "settings:read", "settings:write", "demo:simulate", "users:manage", "audit:read"],
};

export const permissionsFor = (role: Role): ReadonlySet<Permission> => new Set(ROLE_PERMISSIONS[role] ?? []);
export const roleHas = (role: Role, permission: Permission): boolean => permissionsFor(role).has(permission);
