import { v2 as cloudinary, UploadApiOptions, UploadApiResponse } from "cloudinary";
import { env } from "./env";
import { logger } from "./logger";
import { ApiError } from "../utils/ApiError";

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET
  );
}

export function uploadBufferToCloudinary(
  buffer: Buffer,
  options: UploadApiOptions
): Promise<UploadApiResponse> {
  if (!isCloudinaryConfigured()) {
    return Promise.reject(
      new ApiError(503, "INTERNAL_ERROR", "Media storage (Cloudinary) is not configured")
    );
  }
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
      if (err || !result) {
        return reject(err ?? new Error("Cloudinary upload returned no result"));
      }
      resolve(result);
    });
    stream.end(buffer);
  });
}

export async function destroyCloudinaryAsset(
  publicId: string | null | undefined,
  resourceType: "image" | "raw" = "image"
): Promise<void> {
  if (!publicId || !isCloudinaryConfigured()) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
  } catch (err) {
    logger.warn({ err, publicId, resourceType }, "Failed to destroy Cloudinary asset");
  }
}

export async function destroyCloudinaryAssets(
  assets: Array<{ publicId?: string | null; resourceType?: "image" | "raw" }>
): Promise<void> {
  await Promise.allSettled(
    assets
      .filter((a) => Boolean(a.publicId))
      .map((a) => destroyCloudinaryAsset(a.publicId, a.resourceType ?? "image"))
  );
}

export { cloudinary };
