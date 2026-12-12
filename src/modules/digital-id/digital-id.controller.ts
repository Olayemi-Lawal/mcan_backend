import { Request, Response } from "express";
import { ZodError } from "zod";
import { sendSuccess } from "../../utils/ApiResponse";
import { ApiError } from "../../utils/ApiError";
import * as digitalIdService from "./digital-id.service";
import { requestDigitalIdSchema } from "./digital-id.validation";

function isAdmin(req: Request) {
  return req.user!.role === "admin" || req.user!.role === "superadmin";
}

function parseRequestInput(body: unknown) {
  try {
    return requestDigitalIdSchema.parse(body ?? {});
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

export async function request(req: Request, res: Response) {
  const input = parseRequestInput(req.body);
  const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
  const passportPhotoFile =
    req.file ?? filesMap.passportPhoto?.[0] ?? filesMap.file?.[0];
  const signatureFile = filesMap.signature?.[0];

  const result = await digitalIdService.requestDigitalId(req.user!.id, input, {
    passportPhotoFile,
    signatureFile,
  });

  sendSuccess(
    res,
    201,
    "Digital ID preview generated and submitted for administrative approval.",
    result
  );
}

export async function getMyId(req: Request, res: Response) {
  const digitalId = await digitalIdService.getMyDigitalId(req.user!.id);
  sendSuccess(res, 200, "Digital ID retrieved", { digitalId });
}

export async function list(req: Request, res: Response) {
  const result = await digitalIdService.listDigitalIds(req.validatedQuery as never);
  sendSuccess(res, 200, "Digital ID requests retrieved", { requests: result.items }, result.meta);
}

export async function getById(req: Request, res: Response) {
  const digitalId = await digitalIdService.getDigitalIdById(Number(req.params.id));
  sendSuccess(res, 200, "Digital ID request retrieved", { digitalId });
}

export async function approve(req: Request, res: Response) {
  const result = await digitalIdService.approveDigitalId(
    Number(req.params.id),
    req.user!.id,
    req.body.note
  );
  sendSuccess(res, 200, "Digital ID approved and official card generated successfully", result);
}

export async function reject(req: Request, res: Response) {
  const result = await digitalIdService.rejectDigitalId(
    Number(req.params.id),
    req.user!.id,
    req.body.reason
  );
  sendSuccess(res, 200, "Request rejected and member notified", result);
}

export async function revoke(req: Request, res: Response) {
  const result = await digitalIdService.revokeDigitalId(
    Number(req.params.id),
    req.user!.id,
    req.body.reason
  );
  sendSuccess(res, 200, "Digital ID revoked", result);
}

export async function previewImage(req: Request, res: Response) {
  const result = await digitalIdService.getDownloadUrl(
    Number(req.params.id),
    "image",
    req.user!.id,
    isAdmin(req),
    true
  );
  sendSuccess(res, 200, "Preview download link generated", result);
}

export async function previewPdf(req: Request, res: Response) {
  const result = await digitalIdService.getDownloadUrl(
    Number(req.params.id),
    "pdf",
    req.user!.id,
    isAdmin(req),
    true
  );
  sendSuccess(res, 200, "Preview download link generated", result);
}

export async function downloadImage(req: Request, res: Response) {
  const result = await digitalIdService.getDownloadUrl(
    Number(req.params.id),
    "image",
    req.user!.id,
    isAdmin(req),
    false
  );
  sendSuccess(res, 200, "Download link generated", result);
}

export async function downloadPdf(req: Request, res: Response) {
  const result = await digitalIdService.getDownloadUrl(
    Number(req.params.id),
    "pdf",
    req.user!.id,
    isAdmin(req),
    false
  );
  sendSuccess(res, 200, "Download link generated", result);
}
