import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { ManagedUser } from "@shared/api/types";
import { hashPassword } from "../../auth/password";
import { ROLES } from "../../auth/permissions";
import { revokeAllUserSessions } from "../../auth/session.service";
import { auditLogs, users } from "../../db/schema";
import { audit } from "../../lib/audit";
import { Conflict, Forbidden, NotFound } from "../../lib/errors";
import { authenticate } from "../../middlewares/authenticate";
import { authorize, authorizeResource } from "../../middlewares/authorize";
import { valid, validateRequest } from "../../middlewares/validateRequest";
import type { AppEnv } from "../../types";
import { PasswordSchema } from "../auth/auth.routes";

type UserRow = typeof users.$inferSelect;
const toManaged = (u: UserRow): ManagedUser => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, createdAt: u.createdAt.getTime() });

const IdParams = z.object({ id: z.string().uuid() }).strict();

// Mass assignment: o próprio usuário só altera o NOME. Enviar "role", "status",
// "organizationId" ou "authzVersion" resulta em 400 (schema strict).
const UpdateMeBody = z.object({ name: z.string().trim().min(2).max(120) }).strict();

const CreateUserBody = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(2).max(120),
  role: z.enum(ROLES),
  password: PasswordSchema,
}).strict();

const AdminUpdateBody = z.object({ role: z.enum(ROLES).optional(), status: z.enum(["active", "disabled"]).optional() })
  .strict()
  .refine((b) => b.role !== undefined || b.status !== undefined, "Informe role ou status.");

/** Rotas do próprio usuário. */
export function usersRoutes() {
  const r = new Hono<AppEnv>();
  r.use("*", authenticate);

  r.patch("/me", validateRequest({ json: UpdateMeBody }), async (c) => {
    const { db } = c.get("deps");
    const [u] = await db.update(users).set({ name: valid(c, "json", UpdateMeBody).name, updatedAt: sql`now()` }).where(eq(users.id, c.get("auth").id)).returning();
    return c.json({ user: toManaged(u) });
  });

  // Exemplo clássico de IDOR: GET /users/<id de outra pessoa>.
  // Policy: só o próprio perfil, ou um gestor de usuários da MESMA organização.
  r.get("/:id", validateRequest({ params: IdParams }), authorizeResource(async (c) => {
    const auth = c.get("auth");
    const id = valid(c, "params", IdParams).id;
    if (id !== auth.id && !auth.permissions.has("users:manage")) return null;
    const [u] = await c.get("deps").db.select().from(users).where(and(eq(users.id, id), eq(users.organizationId, auth.organizationId))).limit(1);
    return u ?? null;
  }), async (c) => c.json({ user: toManaged(c.get("resource") as UserRow) }));

  return r;
}

/** Área administrativa: exige users:manage em TODAS as rotas. */
export function adminRoutes() {
  const r = new Hono<AppEnv>();
  r.use("*", authenticate);

  r.get("/users", authorize("users:manage"), async (c) => {
    const rows = await c.get("deps").db.select().from(users).where(eq(users.organizationId, c.get("auth").organizationId)).orderBy(users.name);
    return c.json({ users: rows.map(toManaged) });
  });

  r.post("/users", authorize("users:manage"), validateRequest({ json: CreateUserBody }), async (c) => {
    const { db } = c.get("deps");
    const auth = c.get("auth");
    const body = valid(c, "json", CreateUserBody);
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
    if (exists) throw Conflict("Já existe um usuário com este e-mail.");
    // organizationId vem do ADMIN autenticado, nunca do body: não dá para criar usuário em outra organização.
    const [u] = await db.insert(users).values({ organizationId: auth.organizationId, email: body.email, name: body.name, role: body.role, passwordHash: await hashPassword(body.password) }).returning();
    await audit(db, { organizationId: auth.organizationId, actorId: auth.id, actorName: auth.name, action: `Usuário criado com perfil ${u.role}`, targetType: "user", targetId: u.id, ip: c.get("ip") });
    return c.json({ user: toManaged(u) }, 201);
  });

  r.patch("/users/:id", authorize("users:manage"), validateRequest({ params: IdParams, json: AdminUpdateBody }), async (c) => {
    const { db } = c.get("deps");
    const auth = c.get("auth");
    const { id } = valid(c, "params", IdParams);
    const body = valid(c, "json", AdminUpdateBody);

    // Evita que um admin se rebaixe/desative por engano e deixe a organização sem administrador.
    if (id === auth.id) throw Forbidden("Você não pode alterar o próprio perfil ou status.");

    // Alterar papel ou status incrementa authzVersion: os tokens emitidos antes perdem validade NA HORA.
    const [u] = await db.update(users)
      .set({ ...body, authzVersion: sql`${users.authzVersion} + 1`, updatedAt: sql`now()` })
      .where(and(eq(users.id, id), eq(users.organizationId, auth.organizationId)))
      .returning();
    if (!u) throw NotFound();

    if (body.status === "disabled") await revokeAllUserSessions(db, u.id, "user_disabled");
    await audit(db, { organizationId: auth.organizationId, actorId: auth.id, actorName: auth.name, action: "Usuário alterado", targetType: "user", targetId: u.id, detail: JSON.stringify(body), ip: c.get("ip") });
    return c.json({ user: toManaged(u) });
  });

  r.get("/audit", authorize("audit:read"), async (c) => {
    const rows = await c.get("deps").db.select().from(auditLogs).where(eq(auditLogs.organizationId, c.get("auth").organizationId)).orderBy(desc(auditLogs.at)).limit(200);
    return c.json({ events: rows.map((e) => ({ at: e.at.getTime(), actor: e.actorName, action: e.action, targetType: e.targetType, targetId: e.targetId, detail: e.detail, ip: e.ip })) });
  });

  return r;
}
