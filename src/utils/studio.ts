import type { ObjectId } from "mongodb";
import { STUDIO_PERMISSIONS, type StudioPermission, type UserDoc } from "../types/index.js";

export type Access = { owner: boolean; permissions: StudioPermission[]; roleName: string };

export const isStudio = (user: Pick<UserDoc, "kind"> | null | undefined) => user?.kind === "studio";

export function accessOf(studio: Pick<UserDoc, "ownerId" | "members" | "roles">, personId: ObjectId | string): Access | null {
  const id = String(personId);
  if (studio.ownerId && String(studio.ownerId) === id) return { owner: true, permissions: [...STUDIO_PERMISSIONS], roleName: "Owner" };
  const member = studio.members?.find((m) => String(m.userId) === id);
  if (!member) return null;
  const role = studio.roles?.find((r) => member.roleId && r._id.equals(member.roleId));
  return { owner: false, permissions: role?.permissions ?? [], roleName: role?.name ?? "Member" };
}

export const can = (access: Access | null, permission: StudioPermission | null) => Boolean(access && (permission === null || access.permissions.includes(permission)));
