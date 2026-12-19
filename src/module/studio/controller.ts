import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { STUDIO_PERMISSIONS, type StudioPermission, type UserDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { personCard } from "../../utils/artist.js";
import { toObjectId } from "../../utils/objectId.js";
import { blockedBetween } from "../../utils/privacy.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { type Access, accessOf, can } from "../../utils/studio.js";
import { notificationModel } from "../notification/model.js";
import { userModel } from "../user/model.js";
import { studioModel } from "./model.js";
import { isDemo } from "../../utils/demo.js";
import { auditAs } from "../../middleware/audited.js";

const MAX_ROLES = 12;
const PERMISSION_NAMES: Record<StudioPermission, string> = { works: "works", orders: "orders", messages: "messages", posts: "posts", shows: "shows", team: "team", settings: "the studio page" };
const MAX_MEMBERS = 50;

const meOf = (req: Request) => toObjectId(req.user!.id)!;

// A suspended studio can still be looked at and left, but nothing about it changes until an admin lifts it.
async function loadStudio(req: Request, permission: StudioPermission | null, { changes = true } = {}) {
  const id = toObjectId(req.params.id);
  const studio = id ? await studioModel.findStudio(id) : null;
  const access = studio ? accessOf(studio, req.user!.id) : null;
  if (!studio || !access) throw new AppError(404, "This studio could not be found");
  if (!can(access, permission)) throw new AppError(403, `Your role at ${studio.name} cannot do this`);
  if (changes && studio.isBanned) throw new AppError(403, `${studio.name} is suspended, so it cannot be changed right now`);
  return { studio, access };
}

// People who manage the team hand out only the rights their own role has, and never change their own place.
function withinReach(access: Access, permissions: readonly StudioPermission[]) {
  if (access.owner) return;
  const missing = permissions.filter((p) => !access.permissions.includes(p));
  if (missing.length) throw new AppError(403, `Your role does not include ${missing.map((p) => PERMISSION_NAMES[p]).join(", ")}, so you cannot give it or take it away`);
}

const rightsOf = (studio: UserDoc, roleId: ObjectId | null | undefined) => studio.roles?.find((r) => roleId && r._id.equals(roleId))?.permissions ?? [];
const roleOfMember = (studio: UserDoc, userId: ObjectId) => studio.members?.find((m) => m.userId.equals(userId))?.roleId ?? null;

// Sample studios are run by shared demo accounts, so their team stays as it is.
async function notSample(req: Request) {
  const me = await userModel.findById(meOf(req));
  if (me && isDemo(me)) throw new AppError(403, "Demo accounts are shared by every visitor, so they cannot change a studio's team");
}

function roleOf(studio: UserDoc, roleId: string | null | undefined) {
  if (!roleId) return null;
  const role = studio.roles?.find((r) => String(r._id) === roleId);
  if (!role) throw new AppError(400, "That role does not exist in this studio");
  return role._id;
}

const studioCard = (studio: UserDoc) => ({ _id: String(studio._id), name: studio.name, image: studio.image ?? null });

async function mine(req: Request, res: Response) {
  const me = meOf(req);
  const studios = await studioModel.studiosOf(me);
  sendResponse(res, {
    message: "Your studios",
    data: studios.map((studio) => {
      const access = accessOf(studio, me)!;
      return { ...studioCard(studio), owner: access.owner, roleName: access.roleName, permissions: access.permissions, suspended: Boolean(studio.isBanned) };
    }),
  });
}

async function profile(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, null, { changes: false });
  sendResponse(res, {
    message: "Studio",
    data: {
      ...studioCard(studio),
      description: studio.businessDescription ?? null,
      city: studio.city ?? null,
      coverImage: studio.coverImage ?? null,
      messagesFrom: studio.messagesFrom ?? "everyone",
      suspended: Boolean(studio.isBanned),
      me: { owner: access.owner, roleName: access.roleName, permissions: access.permissions },
    },
  });
}

async function updateProfile(req: Request, res: Response) {
  const { studio } = await loadStudio(req, "settings");
  const { name, description, ...rest } = req.body as { name?: string; description?: string | null; city?: string | null; image?: string | null; coverImage?: string | null; messagesFrom?: UserDoc["messagesFrom"] };
  const set: Partial<UserDoc> = { ...rest };
  if (name !== undefined) Object.assign(set, { name, businessName: name });
  if (description !== undefined) set.businessDescription = description;
  const updated = await studioModel.updateProfile(studio._id, set);
  if (!updated) throw new AppError(404, "This studio could not be found");
  await Promise.all([userModel.syncSellerSnapshot(updated), userModel.syncCommunity(updated)]);
  sendResponse(res, { message: "Studio saved", data: studioCard(updated) });
}

async function team(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, null, { changes: false });
  const showInvites = can(access, "team");
  const invites = showInvites ? await studioModel.invitesFor(studio._id) : [];
  const ids = [...(studio.members ?? []).map((m) => m.userId), ...invites.map((i) => i.userId)];
  const people = new Map((await studioModel.people(ids)).map((p) => [String(p._id), p]));
  const roleName = (roleId: ObjectId | null) => studio.roles?.find((r) => roleId && r._id.equals(roleId))?.name ?? null;
  sendResponse(res, {
    message: "Team",
    data: {
      studio: studioCard(studio),
      me: { _id: req.user!.id, owner: access.owner, permissions: access.permissions },
      ownerId: String(studio.ownerId),
      roles: (studio.roles ?? []).map((r) => ({ ...r, _id: String(r._id), members: (studio.members ?? []).filter((m) => m.roleId?.equals(r._id)).length })),
      members: (studio.members ?? [])
        .map((m) => {
          const person = people.get(String(m.userId));
          if (!person) return null;
          const owner = Boolean(studio.ownerId?.equals(m.userId));
          return { person: personCard(person), roleId: m.roleId ? String(m.roleId) : null, roleName: owner ? "Owner" : (roleName(m.roleId) ?? "No role yet"), owner, joinedAt: m.joinedAt, suspended: Boolean(person.isBanned) };
        })
        .filter(Boolean),
      invites: invites
        .map((i) => {
          const person = people.get(String(i.userId));
          return person ? { _id: String(i._id), person: personCard(person), roleId: i.roleId ? String(i.roleId) : null, roleName: roleName(i.roleId), createdAt: i.createdAt } : null;
        })
        .filter(Boolean),
    },
  });
}

async function addRole(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, "team");
  await notSample(req);
  withinReach(access, req.body.permissions ?? []);
  const roles = studio.roles ?? [];
  if (roles.length >= MAX_ROLES) throw new AppError(400, `A studio can have up to ${MAX_ROLES} roles`);
  if (roles.some((r) => r.name.toLowerCase() === req.body.name.toLowerCase())) throw new AppError(409, "There is already a role with that name");
  const role = { _id: new ObjectId(), ...req.body };
  await studioModel.setRoles(studio._id, [...roles, role]);
  sendResponse(res, { statusCode: 201, message: "Role added", data: { ...role, _id: String(role._id) } });
}

async function updateRole(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, "team");
  await notSample(req);
  const roleId = roleOf(studio, req.params.roleId as string)!;
  if (!access.owner && roleOfMember(studio, meOf(req))?.equals(roleId)) throw new AppError(403, "Ask the owner to change the role you hold");
  withinReach(access, [...rightsOf(studio, roleId), ...(req.body.permissions ?? [])]);
  const roles = studio.roles ?? [];
  if (req.body.name && roles.some((r) => !r._id.equals(roleId) && r.name.toLowerCase() === req.body.name.toLowerCase())) throw new AppError(409, "There is already a role with that name");
  await studioModel.setRoles(
    studio._id,
    roles.map((r) => (r._id.equals(roleId) ? { ...r, ...req.body } : r)),
  );
  sendResponse(res, { message: "Role saved" });
}

async function deleteRole(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, "team");
  await notSample(req);
  const roleId = roleOf(studio, req.params.roleId as string)!;
  if (!access.owner && roleOfMember(studio, meOf(req))?.equals(roleId)) throw new AppError(403, "Ask the owner to change the role you hold");
  withinReach(access, rightsOf(studio, roleId));
  await studioModel.setRoles(
    studio._id,
    (studio.roles ?? []).filter((r) => !r._id.equals(roleId)),
  );
  await studioModel.clearRole(studio._id, roleId);
  sendResponse(res, { message: "Role removed. People who had it now have no role until you give them one." });
}

async function invite(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, "team");
  await notSample(req);
  rateLimit(`studio-invite:${req.user!.id}`, 30, 60 * 60 * 1000, "You have sent many invitations. Please try again later.");
  const userId = toObjectId(req.body.userId)!;
  const roleId = roleOf(studio, req.body.roleId);
  withinReach(access, rightsOf(studio, roleId));
  const [person] = await studioModel.people([userId]);
  const full = person ? await userModel.findById(userId) : null;
  if (!full || full.kind === "studio" || full.isBanned || full.role === "admin" || full.hidden) throw new AppError(404, "This person could not be found");
  if ((studio.members ?? []).some((m) => m.userId.equals(userId))) throw new AppError(409, `${full.name} is already part of ${studio.name}`);
  if ((studio.members ?? []).length >= MAX_MEMBERS) throw new AppError(400, `A studio can have up to ${MAX_MEMBERS} people`);
  if (await studioModel.inviteFor(studio._id, userId)) throw new AppError(409, `${full.name} has already been invited`);
  if (isDemo(full)) throw new AppError(403, "Demo accounts are shared by every visitor, so they cannot join studios");
  const rule = full.invitesFrom ?? "everyone";
  if (rule === "nobody") throw new AppError(403, `${full.name} is not taking studio invitations`);
  if (rule === "following" && !(await userModel.isFollowing(userId, meOf(req))) && !(await userModel.isFollowing(userId, studio._id))) {
    throw new AppError(403, `${full.name} only takes studio invitations from people and studios they follow`);
  }
  if ((await blockedBetween(meOf(req), userId)) || (await blockedBetween(studio._id, userId))) throw new AppError(403, "You cannot invite this person");
  const doc = await studioModel.addInvite(studio._id, userId, roleId, meOf(req));
  await notificationModel.notify(userId, "studio_invite", `${req.user!.name} invited you to join ${studio.name}.`, "/dashboard/studios");
  sendResponse(res, { statusCode: 201, message: `Invitation sent to ${full.name}`, data: { _id: String(doc._id) } });
}

async function cancelInvite(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, "team");
  await notSample(req);
  const inviteId = toObjectId(req.params.inviteId);
  const found = inviteId ? await studioModel.findInvite(inviteId) : null;
  if (!found || !found.studioId.equals(studio._id)) throw new AppError(404, "This invitation could not be found");
  withinReach(access, rightsOf(studio, found.roleId));
  await studioModel.removeInvite(found._id);
  sendResponse(res, { message: "Invitation withdrawn" });
}

async function myInvites(req: Request, res: Response) {
  const list = await studioModel.invitesOf(meOf(req));
  const studios = await Promise.all(list.map((i) => studioModel.findStudio(i.studioId)));
  const inviters = new Map((await studioModel.people(list.map((i) => i.invitedBy))).map((p) => [String(p._id), p.name]));
  sendResponse(res, {
    message: "Invitations",
    data: list
      .map((i, n) => {
        const studio = studios[n];
        if (!studio || studio.isBanned) return null;
        const role = studio.roles?.find((r) => i.roleId && r._id.equals(i.roleId));
        return { _id: String(i._id), studio: studioCard(studio), roleName: role?.name ?? null, permissions: role?.permissions ?? [], invitedBy: inviters.get(String(i.invitedBy)) ?? null, createdAt: i.createdAt };
      })
      .filter(Boolean),
  });
}

async function answer(req: Request, accept: boolean) {
  const inviteId = toObjectId(req.params.inviteId);
  const found = inviteId ? await studioModel.findInvite(inviteId) : null;
  if (!found || !found.userId.equals(meOf(req))) throw new AppError(404, "This invitation could not be found");
  const studio = await studioModel.findStudio(found.studioId);
  await studioModel.removeInvite(found._id);
  if (!studio || studio.isBanned) throw new AppError(404, "This studio is no longer on Khayal");
  if (accept) {
    const roleId = studio.roles?.some((r) => found.roleId && r._id.equals(found.roleId)) ? found.roleId : null;
    // an invitation counts only while the person who sent it can still bring people in with that role
    const inviter = accessOf(studio, found.invitedBy);
    const fits = inviter && can(inviter, "team") && (inviter.owner || rightsOf(studio, roleId).every((p) => inviter.permissions.includes(p)));
    if (!fits) throw new AppError(410, "This invitation is no longer valid. Ask the studio to invite you again.");
    if ((studio.members ?? []).length >= MAX_MEMBERS) throw new AppError(409, `${studio.name} already has ${MAX_MEMBERS} people`);
    if ((await blockedBetween(meOf(req), studio._id)) || (await blockedBetween(meOf(req), found.invitedBy))) throw new AppError(403, "You cannot join this studio");
    await studioModel.addMember(studio._id, meOf(req), roleId);
    await notificationModel.notify(found.invitedBy, "studio_joined", `${req.user!.name} joined ${studio.name}.`, `/dashboard/studio/${studio._id}/team`);
  }
  return studio;
}

async function accept(req: Request, res: Response) {
  const studio = await answer(req, true);
  sendResponse(res, { message: `Welcome to ${studio.name}`, data: studioCard(studio) });
}

async function decline(req: Request, res: Response) {
  await answer(req, false);
  sendResponse(res, { message: "Invitation declined" });
}

function targetMember(req: Request, studio: UserDoc, access: Access) {
  const userId = toObjectId(req.params.userId as string);
  if (!userId || !(studio.members ?? []).some((m) => m.userId.equals(userId))) throw new AppError(404, "This person is not part of the studio");
  if (studio.ownerId?.equals(userId)) throw new AppError(400, "The owner's place cannot be changed here. Transfer ownership first.");
  if (userId.equals(meOf(req))) throw new AppError(403, "Ask the owner to change your own place in the studio");
  withinReach(access, rightsOf(studio, roleOfMember(studio, userId)));
  return userId;
}

async function setRole(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, "team");
  await notSample(req);
  const userId = targetMember(req, studio, access);
  const roleId = roleOf(studio, req.body.roleId);
  withinReach(access, rightsOf(studio, roleId));
  await studioModel.setMemberRole(studio._id, userId, roleId);
  sendResponse(res, { message: "Role changed" });
}

async function removeMember(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, "team");
  await notSample(req);
  const userId = targetMember(req, studio, access);
  await Promise.all([studioModel.removeMember(studio._id, userId), studioModel.removeInvitesSentBy(studio._id, userId)]);
  await notificationModel.notify(userId, "studio_removed", `You are no longer part of ${studio.name}.`, "/dashboard");
  sendResponse(res, { message: "Removed from the studio" });
}

async function leave(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, null, { changes: false });
  if (access.owner) throw new AppError(400, "Transfer ownership to someone in the studio before you leave");
  await Promise.all([studioModel.removeMember(studio._id, meOf(req)), studioModel.removeInvitesSentBy(studio._id, meOf(req))]);
  sendResponse(res, { message: `You left ${studio.name}` });
}

// Hands a studio to one of its members, by its owner or by the Khayal team. The new owner must be able to sign in,
// and the old owner keeps every right (a role that has them all, or a new Partner role).
async function handOver(studio: UserDoc, userId: ObjectId) {
  const member = (studio.members ?? []).find((m) => m.userId.equals(userId));
  if (!member || studio.ownerId?.equals(userId)) throw new AppError(400, "Choose someone who is already part of the studio");
  const next = await userModel.findById(userId);
  if (!next || next.isBanned) throw new AppError(409, "This person's account is suspended, so they cannot look after the studio");
  let keep = (studio.roles ?? []).find((r) => STUDIO_PERMISSIONS.every((p) => r.permissions.includes(p)))?._id;
  if (!keep) {
    keep = new ObjectId();
    await studioModel.setRoles(studio._id, [...(studio.roles ?? []), { _id: keep, name: "Partner", permissions: [...STUDIO_PERMISSIONS], showOnPage: true }]);
  }
  await studioModel.transfer(studio._id, studio.ownerId!, userId, keep);
  await notificationModel.notify(userId, "studio_owner", `You are now the owner of ${studio.name}.`, `/dashboard/studio/${studio._id}`);
}

async function transfer(req: Request, res: Response) {
  const { studio, access } = await loadStudio(req, null);
  if (!access.owner) throw new AppError(403, "Only the owner can hand over the studio");
  await notSample(req);
  await handOver(studio, toObjectId(req.body.userId)!);
  sendResponse(res, { message: "Ownership handed over" });
}

// For the team: a studio's people, so a studio whose owner was suspended can still be handed on
async function peopleForAdmin(req: Request, res: Response) {
  const studio = await studioModel.findStudio(toObjectId(req.params.id)!);
  if (!studio) throw new AppError(404, "This studio could not be found");
  const people = new Map((await studioModel.people((studio.members ?? []).map((m) => m.userId))).map((p) => [String(p._id), p]));
  const members = (studio.members ?? [])
    .map((m) => {
      const person = people.get(String(m.userId));
      return person ? { person: personCard(person), owner: Boolean(studio.ownerId?.equals(m.userId)), suspended: Boolean(person.isBanned) } : null;
    })
    .filter(Boolean);
  sendResponse(res, { message: "Studio people", data: members });
}

async function handOverByAdmin(req: Request, res: Response) {
  const studio = await studioModel.findStudio(toObjectId(req.params.id)!);
  if (!studio) throw new AppError(404, "This studio could not be found");
  auditAs(res, studio.name, `/artists/${String(studio._id)}`);
  await handOver(studio, toObjectId(req.body.userId)!);
  if (studio.ownerId) await notificationModel.notify(studio.ownerId, "studio_owner_changed", `The Khayal team handed ${studio.name} to another member.`, "/dashboard/studios");
  sendResponse(res, { message: "The studio has a new owner" });
}

export const studioController = { peopleForAdmin, handOverByAdmin, mine, profile, updateProfile, team, addRole, updateRole, deleteRole, invite, cancelInvite, myInvites, accept, decline, setRole, removeMember, leave, transfer };
