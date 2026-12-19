import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { slugify } from "../../utils/slugify.js";
import { isLive } from "../site/model.js";
import { categoryModel } from "./model.js";

async function getCategories(req: Request, res: Response) {
  const includeInactive = req.user?.role === "admin" && req.query.all === "true";
  const data = await categoryModel.listWithCounts(includeInactive, await isLive());
  sendResponse(res, { message: "Categories retrieved", data });
}

async function getCategory(req: Request, res: Response) {
  const category = await categoryModel.findBySlug(String(req.params.slug));
  if (!category || (!category.isActive && req.user?.role !== "admin")) throw new AppError(404, "Category not found");
  sendResponse(res, { message: "Category retrieved", data: category });
}

async function createCategory(req: Request, res: Response) {
  const slug = slugify(req.body.name);
  if (!slug) throw new AppError(400, "Use letters or numbers in the category name");
  if (await categoryModel.findBySlug(slug)) throw new AppError(409, "A category with this name already exists");
  const now = new Date();
  const data = await categoryModel.create({ ...req.body, slug, createdAt: now, updatedAt: now });
  sendResponse(res, { statusCode: 201, message: "Category created", data });
}

async function updateCategory(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid category id");
  const changes = { ...req.body };
  if (changes.name) {
    const slug = slugify(changes.name);
    const existing = await categoryModel.findBySlug(slug);
    if (existing && !existing._id.equals(id)) throw new AppError(409, "A category with this name already exists");
    changes.slug = slug;
  }
  const data = await categoryModel.update(id, changes);
  if (!data) throw new AppError(404, "Category not found");
  if (changes.name) await categoryModel.syncListings(id, { name: data.name, slug: data.slug });
  if (changes.isActive === true) await categoryModel.clearPending(id);
  sendResponse(res, { message: "Category updated", data });
}

async function deleteCategory(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid category id");
  const count = await categoryModel.countListings(id);
  if (count > 0) {
    throw new AppError(409, `This category still has ${count} listing${count === 1 ? "" : "s"}. Deactivate it instead.`);
  }
  const result = await categoryModel.remove(id);
  if (!result.deletedCount) throw new AppError(404, "Category not found");
  sendResponse(res, { message: "Category deleted" });
}

export const categoryController = { getCategories, getCategory, createCategory, updateCategory, deleteCategory };
