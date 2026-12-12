import { NextFunction, Request, Response, Router } from "express";
import { asyncHandler } from "../../middleware/asyncHandler";
import { authGuard, roleGuard } from "../../middleware/authGuard";
import { validate } from "../../middleware/validate";
import { uploadGalleryMemory } from "../../middleware/upload";
import { galleryIdParamSchema, listGalleryQuerySchema } from "./gallery.validation";
import * as galleryController from "./gallery.controller";

export const galleryRouter = Router();

function optionalMultipartFields(req: Request, res: Response, next: NextFunction) {
  if (req.is("multipart/form-data")) {
    return uploadGalleryMemory.fields([
      { name: "file", maxCount: 1 },
      { name: "files", maxCount: 10 },
    ])(req, res, next);
  }
  return next();
}

function optionalMultipartSingle(req: Request, res: Response, next: NextFunction) {
  if (req.is("multipart/form-data")) {
    return uploadGalleryMemory.single("file")(req, res, next);
  }
  return next();
}

/**
 * @openapi
 * /gallery:
 *   get:
 *     tags: [Gallery]
 *     summary: List public gallery items with category filtering and pagination
 *     security: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *       - in: query
 *         name: category
 *         schema: { type: string, enum: [general, news, events, programs, activities, announcements, other] }
 *       - in: query
 *         name: newsId
 *         schema: { type: integer }
 *       - in: query
 *         name: eventId
 *         schema: { type: integer }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: sortOrder
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *     responses:
 *       200:
 *         description: Gallery items retrieved
 */
galleryRouter.get(
  "/",
  validate({ query: listGalleryQuerySchema }),
  asyncHandler(galleryController.list)
);

/**
 * @openapi
 * /gallery/admin/all:
 *   get:
 *     tags: [Gallery]
 *     summary: List all gallery items including private items (admin only)
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *       - in: query
 *         name: category
 *         schema: { type: string, enum: [general, news, events, programs, activities, announcements, other] }
 *       - in: query
 *         name: isPublic
 *         schema: { type: boolean }
 *     responses:
 *       200:
 *         description: Gallery items retrieved
 */
galleryRouter.get(
  "/admin/all",
  authGuard,
  roleGuard("admin", "superadmin"),
  validate({ query: listGalleryQuerySchema }),
  asyncHandler(galleryController.listAdmin)
);

/**
 * @openapi
 * /gallery/admin/{id}:
 *   get:
 *     tags: [Gallery]
 *     summary: Get any gallery item by ID including private items (admin only)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Gallery item retrieved
 */
galleryRouter.get(
  "/admin/:id",
  authGuard,
  roleGuard("admin", "superadmin"),
  validate({ params: galleryIdParamSchema }),
  asyncHandler(galleryController.getByIdAdmin)
);

/**
 * @openapi
 * /gallery/{id}:
 *   get:
 *     tags: [Gallery]
 *     summary: Get a single public gallery item by ID
 *     security: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Gallery item retrieved
 *       404:
 *         description: Gallery item not found
 */
galleryRouter.get(
  "/:id",
  validate({ params: galleryIdParamSchema }),
  asyncHandler(galleryController.getById)
);

/**
 * @openapi
 * /gallery/upload:
 *   post:
 *     tags: [Gallery]
 *     summary: Upload a single gallery image to Cloudinary (optionally saving directly to DB when save=true)
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file: { type: string, format: binary }
 *               save: { type: boolean }
 *               caption: { type: string }
 *               description: { type: string }
 *               category: { type: string, enum: [general, news, events, programs, activities, announcements, other] }
 *               newsId: { type: integer }
 *               eventId: { type: integer }
 *     responses:
 *       201:
 *         description: Image uploaded
 */
galleryRouter.post(
  "/upload",
  authGuard,
  roleGuard("admin", "superadmin"),
  uploadGalleryMemory.single("file"),
  asyncHandler(galleryController.upload)
);

/**
 * @openapi
 * /gallery/upload/multiple:
 *   post:
 *     tags: [Gallery]
 *     summary: Upload multiple gallery images and save them in a transaction (admin only)
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               files:
 *                 type: array
 *                 items: { type: string, format: binary }
 *               caption: { type: string }
 *               description: { type: string }
 *               category: { type: string, enum: [general, news, events, programs, activities, announcements, other] }
 *               newsId: { type: integer }
 *               eventId: { type: integer }
 *               isPublic: { type: boolean }
 *     responses:
 *       201:
 *         description: Gallery images uploaded successfully
 */
galleryRouter.post(
  "/upload/multiple",
  authGuard,
  roleGuard("admin", "superadmin"),
  uploadGalleryMemory.array("files", 10),
  asyncHandler(galleryController.uploadMultiple)
);

/**
 * @openapi
 * /gallery:
 *   post:
 *     tags: [Gallery]
 *     summary: Create gallery item(s) via JSON URL or multipart upload (admin only)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [src]
 *             properties:
 *               src: { type: string, format: uri }
 *               publicId: { type: string }
 *               caption: { type: string }
 *               description: { type: string }
 *               category: { type: string, enum: [general, news, events, programs, activities, announcements, other] }
 *               span: { type: string, enum: [wide, tall] }
 *               newsId: { type: integer }
 *               eventId: { type: integer }
 *               sortOrder: { type: integer }
 *               isPublic: { type: boolean }
 *     responses:
 *       201:
 *         description: Gallery item created
 */
galleryRouter.post(
  "/",
  authGuard,
  roleGuard("admin", "superadmin"),
  optionalMultipartFields,
  asyncHandler(galleryController.create)
);

/**
 * @openapi
 * /gallery/{id}:
 *   put:
 *     tags: [Gallery]
 *     summary: Update a gallery item and optionally replace its image (admin only)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               src: { type: string, format: uri }
 *               publicId: { type: string }
 *               caption: { type: string }
 *               description: { type: string }
 *               category: { type: string, enum: [general, news, events, programs, activities, announcements, other] }
 *               span: { type: string, enum: [wide, tall] }
 *               newsId: { type: integer, nullable: true }
 *               eventId: { type: integer, nullable: true }
 *               sortOrder: { type: integer }
 *               isPublic: { type: boolean }
 *     responses:
 *       200:
 *         description: Gallery item updated
 */
galleryRouter.put(
  "/:id",
  authGuard,
  roleGuard("admin", "superadmin"),
  validate({ params: galleryIdParamSchema }),
  optionalMultipartSingle,
  asyncHandler(galleryController.update)
);

/**
 * @openapi
 * /gallery/{id}:
 *   delete:
 *     tags: [Gallery]
 *     summary: Delete a gallery item and clean up its Cloudinary asset (admin only)
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Gallery item deleted
 */
galleryRouter.delete(
  "/:id",
  authGuard,
  roleGuard("admin", "superadmin"),
  validate({ params: galleryIdParamSchema }),
  asyncHandler(galleryController.remove)
);
