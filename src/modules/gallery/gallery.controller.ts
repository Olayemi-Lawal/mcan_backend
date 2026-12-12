import { Request, Response } from "express";
import { ZodError, ZodTypeAny } from "zod";
import { sendSuccess } from "../../utils/ApiResponse";
import { ApiError } from "../../utils/ApiError";
import * as galleryService from "./gallery.service";
import {
  gallerySchema,
  updateGallerySchema,
  uploadGalleryMetadataSchema,
} from "./gallery.validation";

function parseWithSchema<T>(schema: ZodTypeAny, payload: unknown): T {
  try {
    return schema.parse(payload) as T;
  } catch (err) {
    if (err instanceof ZodError) {
      const details = err.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));
      throw ApiError.validation("Validation failed", details);
    }
    throw err;
  }
}

export async function list(req: Request, res: Response) {
  const filters = req.validatedQuery as unknown as galleryService.GalleryListFilters;
  const result = await galleryService.listGalleryItems(filters, false);
  sendSuccess(res, 200, "Gallery items retrieved", { gallery: result.items }, result.meta);
}

export async function listAdmin(req: Request, res: Response) {
  const filters = req.validatedQuery as unknown as galleryService.GalleryListFilters;
  const result = await galleryService.listGalleryItems(filters, true);
  sendSuccess(res, 200, "Gallery items retrieved", { gallery: result.items }, result.meta);
}

export async function getById(req: Request, res: Response) {
  const item = await galleryService.getGalleryItemById(Number(req.params.id), false);
  sendSuccess(res, 200, "Gallery item retrieved", { item });
}

export async function getByIdAdmin(req: Request, res: Response) {
  const item = await galleryService.getGalleryItemById(Number(req.params.id), true);
  sendSuccess(res, 200, "Gallery item retrieved", { item });
}

export async function create(req: Request, res: Response) {
  if (req.is("multipart/form-data")) {
    const filesObj = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const files = [...(filesObj.file ?? []), ...(filesObj.files ?? [])];
    if (files.length === 0) {
      throw ApiError.badRequest("No image files provided");
    }
    const metadata = parseWithSchema<galleryService.GalleryUploadMetadata>(
      uploadGalleryMetadataSchema,
      req.body
    );
    const items = await galleryService.uploadAndCreateGalleryItems(
      files,
      metadata,
      req.user!.id
    );
    if (items.length === 1) {
      return sendSuccess(res, 201, "Gallery item created", { item: items[0], items });
    }
    return sendSuccess(res, 201, "Gallery items created", { items, count: items.length });
  }

  const input = parseWithSchema<galleryService.GalleryInput>(gallerySchema, req.body);
  const item = await galleryService.createGalleryItem(input, req.user!.id);
  sendSuccess(res, 201, "Gallery item created", { item });
}

export async function update(req: Request, res: Response) {
  const input = parseWithSchema<galleryService.GalleryUpdateInput>(updateGallerySchema, req.body);
  const item = await galleryService.updateGalleryItem(Number(req.params.id), input, req.file);
  sendSuccess(res, 200, "Gallery item updated", { item });
}

export async function remove(req: Request, res: Response) {
  await galleryService.deleteGalleryItem(Number(req.params.id));
  sendSuccess(res, 200, "Gallery item deleted");
}

export async function upload(req: Request, res: Response) {
  const file = req.file;
  if (!file) throw ApiError.badRequest("No file provided or file type not accepted");

  const body = parseWithSchema<
    galleryService.GalleryUploadMetadata & { save?: boolean }
  >(uploadGalleryMetadataSchema, req.body ?? {});

  if (body.save) {
    const [item] = await galleryService.uploadAndCreateGalleryItems(
      [file],
      body,
      req.user!.id
    );
    return sendSuccess(res, 201, "Image uploaded and saved to gallery", {
      item,
      url: item.src,
      publicId: item.publicId,
      width: item.width,
      height: item.height,
      size: item.fileSize,
      mimeType: item.mimeType,
    });
  }

  const uploaded = await galleryService.uploadSingleAssetOnly(file);
  sendSuccess(res, 201, "Image uploaded successfully", uploaded);
}

export async function uploadMultiple(req: Request, res: Response) {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) {
    throw ApiError.badRequest("Please provide at least one image file in 'files'");
  }
  const metadata = parseWithSchema<galleryService.GalleryUploadMetadata>(
    uploadGalleryMetadataSchema,
    req.body ?? {}
  );
  const items = await galleryService.uploadAndCreateGalleryItems(files, metadata, req.user!.id);
  sendSuccess(res, 201, "Gallery images uploaded successfully", {
    items,
    count: items.length,
  });
}
