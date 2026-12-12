import { z } from "zod";
import { optionalStateCodeSchema } from "../../utils/stateCode";
import { isSafeMediaUrl } from "../../utils/safeUrl";

const safeOptionalUrlSchema = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z
    .string()
    .url()
    .refine((u) => isSafeMediaUrl(u), {
      message: "URL must be a public HTTP/HTTPS media URL",
    })
    .optional()
);

export const digitalIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const listDigitalIdsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["pending", "approved", "rejected", "revoked"]).optional(),
  search: z.string().optional(),
});

export const requestDigitalIdSchema = z.object({
  passportPhoto: safeOptionalUrlSchema,
  signature: safeOptionalUrlSchema,
  stateCode: optionalStateCodeSchema,
  phone: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(7).max(30).optional()),
  state: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(1).max(100).optional()),
  chapter: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().min(1).max(150).optional()),
  additionalNote: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(500).optional()),
});

export const approveDigitalIdSchema = z.object({
  note: z.string().max(500).optional(),
});

export const rejectDigitalIdSchema = z.object({
  reason: z.string().min(10).max(500),
});

export const revokeDigitalIdSchema = z.object({
  reason: z.string().min(1).max(500),
});
