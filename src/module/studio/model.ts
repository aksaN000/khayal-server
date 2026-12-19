import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { StudioInviteDoc, StudioPermission, StudioRole, UserDoc } from "../../types/index.js";
import { CARD_FIELDS } from "../../utils/artist.js";

const users = () => getDB().collection<UserDoc>("user");
const invites = () => getDB().collection<StudioInviteDoc>("studioInvites");

export const DEFAULT_ROLES = (): StudioRole[] => [
  { _id: new ObjectId(), name: "Manager", permissions: ["works", "orders", "messages", "posts", "shows", "team", "settings"], showOnPage: true },
  { _id: new ObjectId(), name: "Artist", permissions: ["posts", "messages"], showOnPage: true },
];

type StudioInput = { name: string; description?: string | null; city?: string | null; image?: string | null; coverImage?: string | null };

async function create(ownerId: ObjectId, input: StudioInput, extra: Partial<UserDoc> = {}) {
  const _id = new ObjectId();
  const now = new Date();
  const doc: UserDoc = {
    _id,
    kind: "studio",
    ownerId,
    members: [{ userId: ownerId, roleId: null, joinedAt: now }],
    roles: DEFAULT_ROLES(),
    name: input.name,
    email: `studio-${_id}@studios.khayal.art`,
    image: input.image ?? null,
    coverImage: input.coverImage ?? null,
    businessName: input.name,
    businessDescription: input.description ?? null,
    city: input.city ?? null,
    role: "seller",
    sellerStatus: "approved",
    followerCount: 0,
    followingCount: 0,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
  await users().insertOne(doc);
  return doc;
}

function findStudio(id: ObjectId) {
  return users().findOne({ _id: id, kind: "studio" });
}

function studiosOf(personId: ObjectId) {
  return users().find({ kind: "studio", "members.userId": personId }, { projection: { name: 1, image: 1, ownerId: 1, members: 1, roles: 1, isBanned: 1 } }).sort({ name: 1 }).toArray();
}

function updateProfile(id: ObjectId, set: Partial<UserDoc>) {
  return users().findOneAndUpdate({ _id: id, kind: "studio" }, { $set: { ...set, updatedAt: new Date() } }, { returnDocument: "after" });
}

function people(ids: ObjectId[]) {
  return users().find({ _id: { $in: ids } }, { projection: { ...CARD_FIELDS, email: 1, isBanned: 1, hidden: 1, showStudios: 1 } }).toArray();
}

function setRoles(id: ObjectId, roles: StudioRole[]) {
  return users().updateOne({ _id: id }, { $set: { roles, updatedAt: new Date() } });
}

function setMemberRole(id: ObjectId, userId: ObjectId, roleId: ObjectId | null) {
  return users().updateOne({ _id: id, "members.userId": userId }, { $set: { "members.$.roleId": roleId } });
}

function clearRole(id: ObjectId, roleId: ObjectId) {
  return users().updateOne({ _id: id }, { $set: { "members.$[m].roleId": null } }, { arrayFilters: [{ "m.roleId": roleId }] });
}

function addMember(id: ObjectId, userId: ObjectId, roleId: ObjectId | null) {
  return users().updateOne({ _id: id, "members.userId": { $ne: userId } }, { $push: { members: { userId, roleId, joinedAt: new Date() } } });
}

function removeMember(id: ObjectId, userId: ObjectId) {
  return users().updateOne({ _id: id }, { $pull: { members: { userId } } });
}

function transfer(id: ObjectId, from: ObjectId, to: ObjectId, keepRole: ObjectId | null) {
  return users().updateOne(
    { _id: id, ownerId: from },
    { $set: { ownerId: to, "members.$[old].roleId": keepRole, "members.$[next].roleId": null } },
    { arrayFilters: [{ "old.userId": from }, { "next.userId": to }] },
  );
}

const invitesFor = (studioId: ObjectId) => invites().find({ studioId }).sort({ createdAt: -1 }).toArray();
const invitesOf = (userId: ObjectId) => invites().find({ userId }).sort({ createdAt: -1 }).toArray();
const findInvite = (id: ObjectId) => invites().findOne({ _id: id });
const inviteFor = (studioId: ObjectId, userId: ObjectId) => invites().findOne({ studioId, userId });

async function addInvite(studioId: ObjectId, userId: ObjectId, roleId: ObjectId | null, invitedBy: ObjectId) {
  const doc = { _id: new ObjectId(), studioId, userId, roleId, invitedBy, createdAt: new Date() };
  await invites().insertOne(doc);
  return doc;
}

const removeInvite = (id: ObjectId) => invites().deleteOne({ _id: id });
// Invitations someone sent for a studio go when they leave it, so nobody gets back in through them.
const removeInvitesSentBy = (studioId: ObjectId, invitedBy: ObjectId) => invites().deleteMany({ studioId, invitedBy });
const removeInvitesOf = (userId: ObjectId) => invites().deleteMany({ $or: [{ userId }, { invitedBy: userId }] });

function ownedBy(personId: ObjectId) {
  return users().find({ kind: "studio", ownerId: personId }, { projection: { name: 1 } }).toArray();
}

function leaveAll(personId: ObjectId) {
  return users().updateMany({ kind: "studio", "members.userId": personId }, { $pull: { members: { userId: personId } } });
}

function membersWith(studio: Pick<UserDoc, "ownerId" | "members" | "roles">, permission: StudioPermission) {
  const allowed = new Set((studio.roles ?? []).filter((r) => r.permissions.includes(permission)).map((r) => String(r._id)));
  return (studio.members ?? []).filter((m) => (studio.ownerId && m.userId.equals(studio.ownerId)) || (m.roleId && allowed.has(String(m.roleId)))).map((m) => m.userId);
}

async function audienceOf(id: ObjectId, permission: StudioPermission) {
  const studio = await users().findOne({ _id: id, kind: "studio" }, { projection: { ownerId: 1, members: 1, roles: 1 } });
  return studio ? membersWith(studio, permission) : [id];
}

export const studioModel = { removeInvitesSentBy,
  audienceOf,
  create,
  findStudio,
  studiosOf,
  updateProfile,
  people,
  setRoles,
  setMemberRole,
  clearRole,
  addMember,
  removeMember,
  transfer,
  invitesFor,
  invitesOf,
  findInvite,
  inviteFor,
  addInvite,
  removeInvite,
  removeInvitesOf,
  ownedBy,
  leaveAll,
  membersWith,
};
