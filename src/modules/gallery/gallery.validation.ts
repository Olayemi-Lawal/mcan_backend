import { z } from "zod";

export const GALLERY_CATEGORIES = [
  "general",
  "news",
  "events",
  "programs",
  "activities",
  "announcements",
  "other",
] as const;

export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];

const CATEGORY_ALIASES: Record<string, GalleryCategory> = {
  general: "general",
  "general gallery": "general",
  news: "news",
  events: "events",
  event: "events",
  programs: "programs",
  program: "programs",
  activities: "activities",
  activity: "activities",
  announcements: "announcements",
  announcement: "announcements",
  other: "other",
  "other organizational photographs": "other",
  "other organizational photos": "other",
};

function normalizeCategory(val: unknown): unknown {
  if (typeof val !== "string") return val;
  const key = val.trim().toLowerCase();
  return CATEGORY_ALIASES[key] ?? key;
}

function parseOptionalInt(val: unknown): unknown {
  if (val === undefined || val === "" || val === null) return val === null ? null : undefined;
  return val;
}

function parseOptionalBool(val: unknown): unknown {
  if (val === undefined || val === "") return undefined;
  if (val === "true" || val === "1" || val === true) return true;
  if (val === "false" || val === "0" || val === false) return false;
  return val;
}

const categorySchema = z.preprocess(normalizeCategory, z.enum(GALLERY_CATEGORIES));

export const galleryIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const listGalleryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  category: z.preprocess(
    (v) => (v === "" ? undefined : normalizeCategory(v)),
    z.enum(GALLERY_CATEGORIES).optional()
  ),
  newsId: z.preprocess(parseOptionalInt, z.coerce.number().int().positive().optional()),
  eventId: z.preprocess(parseOptionalInt, z.coerce.number().int().positive().optional()),
  search: z.string().trim().max(100).optional(),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
  isPublic: z.preprocess(parseOptionalBool, z.boolean().optional()),
});

export const gallerySchema = z.object({
  src: z.string().url(),
  publicId: z.string().max(255).optional().nullable(),
  caption: z.string().max(255).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
  category: categorySchema.default("general"),
  span: z.enum(["wide", "tall"]).optional().nullable(),
  newsId: z.number().int().positive().optional().nullable(),
  eventId: z.number().int().positive().optional().nullable(),
  sortOrder: z.number().int().min(0).default(0),
  isPublic: z.boolean().default(true),
  mimeType: z.string().max(100).optional().nullable(),
  fileSize: z.number().int().nonnegative().optional().nullable(),
  width: z.number().int().nonnegative().optional().nullable(),
  height: z.number().int().nonnegative().optional().nullable(),
});

export const updateGallerySchema = z.object({
  src: z.string().url().optional(),
  publicId: z.string().max(255).optional().nullable(),
  caption: z.string().max(255).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
  category: categorySchema.optional(),
  span: z.enum(["wide", "tall"]).optional().nullable(),
  newsId: z.preprocess(parseOptionalInt, z.coerce.number().int().positive().nullable().optional()),
  eventId: z.preprocess(parseOptionalInt, z.coerce.number().int().positive().nullable().optional()),
  sortOrder: z.coerce.number().int().min(0).optional(),
  isPublic: z.preprocess(parseOptionalBool, z.boolean().optional()),
});

export const uploadGalleryMetadataSchema = z.object({
  caption: z.string().max(255).optional(),
  captions: z
    .preprocess((val) => {
      if (typeof val === "string") {
        try {
          const parsed = JSON.parse(val);
          return Array.isArray(parsed) ? parsed : [val];
        } catch {
          return [val];
        }
      }
      return val;
    }, z.array(z.string().max(255)).optional()),
  description: z.string().max(2000).optional(),
  category: categorySchema.default("general"),
  span: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["wide", "tall"]).optional()),
  newsId: z.preprocess(parseOptionalInt, z.coerce.number().int().positive().optional()),
  eventId: z.preprocess(parseOptionalInt, z.coerce.number().int().positive().optional()),
  sortOrder: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).default(0)),
  isPublic: z.preprocess(parseOptionalBool, z.boolean().default(true)),
  save: z.preprocess(parseOptionalBool, z.boolean().optional()),
});
