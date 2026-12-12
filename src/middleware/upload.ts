import path from "path";
import { Request } from "express";
import multer, { StorageEngine } from "multer";
import { UploadApiOptions } from "cloudinary";
import { cloudinary, isCloudinaryConfigured } from "../config/cloudinary";
import { ApiError } from "../utils/ApiError";

const ALLOWED_IMAGE_FOLDERS = ["members", "news", "events", "digital-id", "gallery", "general"];
const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const ALLOWED_SIGNATURE_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
const ALLOWED_SIGNATURE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png"]);

function isValidFileExtension(originalname: string, allowed: Set<string>): boolean {
  const ext = path.extname(originalname || "").toLowerCase();
  return ext.length > 0 && allowed.has(ext);
}

class CloudinaryStorage implements StorageEngine {
  constructor(private optionsFactory: (req: Request) => UploadApiOptions) {}

  _handleFile(
    req: Request,
    file: Express.Multer.File,
    cb: (error?: unknown, info?: Partial<Express.Multer.File>) => void
  ) {
    if (!isCloudinaryConfigured()) {
      return cb(new ApiError(503, "INTERNAL_ERROR", "Media storage (Cloudinary) is not configured"));
    }
    const uploadOptions = this.optionsFactory(req);
    const stream = cloudinary.uploader.upload_stream(uploadOptions, (err, result) => {
      if (err || !result) return cb(err ?? new Error("Upload failed"));
      cb(null, {
        path: result.secure_url,
        filename: result.public_id,
        size: result.bytes,
        // @ts-expect-error — extra Cloudinary metadata attached for the controller
        width: result.width,
        height: result.height,
        format: result.format,
      });
    });
    file.stream.pipe(stream);
  }

  _removeFile(_req: Request, _file: Express.Multer.File, cb: (error: Error | null) => void) {
    cb(null);
  }
}

const imageStorage = new CloudinaryStorage((req) => {
  const requested = (req.body?.folder as string) || "general";
  const folder = ALLOWED_IMAGE_FOLDERS.includes(requested) ? requested : "general";
  return { folder: `mcan/${folder}`, resource_type: "image" };
});

const documentStorage = new CloudinaryStorage(() => ({
  folder: "mcan/documents",
  resource_type: "raw",
}));

const signatureStorage = new CloudinaryStorage(() => ({
  folder: "mcan/signatures",
  resource_type: "image",
  transformation: [{ width: 400, height: 200, crop: "fit", effect: "grayscale" }],
}));

function imageFileFilter(
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) {
  if (
    !ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype) ||
    !isValidFileExtension(file.originalname, ALLOWED_IMAGE_EXTENSIONS)
  ) {
    return cb(ApiError.badRequest("Please upload a valid JPEG, PNG, or WebP image."));
  }
  cb(null, true);
}

export const uploadImage = multer({
  storage: imageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: imageFileFilter,
});

export const uploadGalleryMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
  fileFilter: imageFileFilter,
});

export const uploadPassportMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
  fileFilter: imageFileFilter,
});

export const uploadDocument = multer({
  storage: documentStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (
      file.mimetype !== "application/pdf" ||
      !isValidFileExtension(file.originalname, new Set([".pdf"]))
    ) {
      return cb(ApiError.badRequest("Please upload a valid PDF document."));
    }
    cb(null, true);
  },
});

export const uploadSignature = multer({
  storage: signatureStorage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (
      !ALLOWED_SIGNATURE_MIME_TYPES.has(file.mimetype) ||
      !isValidFileExtension(file.originalname, ALLOWED_SIGNATURE_EXTENSIONS)
    ) {
      return cb(ApiError.badRequest("Please upload a valid JPEG or PNG signature image."));
    }
    cb(null, true);
  },
});
