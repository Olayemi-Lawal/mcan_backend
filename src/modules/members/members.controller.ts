import { Request, Response } from "express";
import { sendSuccess } from "../../utils/ApiResponse";
import { ApiError } from "../../utils/ApiError";
import * as membersService from "./members.service";

function isAdminRole(req: Request) {
  return req.user?.role === "admin" || req.user?.role === "superadmin";
}

export async function list(req: Request, res: Response) {
  const result = await membersService.listMembers(req.validatedQuery as never);
  sendSuccess(res, 200, "Members retrieved", { members: result.items }, result.meta);
}

export async function getById(req: Request, res: Response) {
  const identifier = String(req.params.id);
  const member = await membersService.getMemberByIdentifier(identifier);

  if (!isAdminRole(req) && member.id !== req.user!.id) {
    throw ApiError.forbidden("You may only view your own profile");
  }

  sendSuccess(res, 200, "Member retrieved", { member });
}

export async function update(req: Request, res: Response) {
  const identifier = String(req.params.id);
  const isAdmin = isAdminRole(req);
  const target = await membersService.getMemberByIdentifier(identifier);

  if (!isAdmin && target.id !== req.user!.id) {
    throw ApiError.forbidden("You may only update your own profile");
  }

  if (
    !isAdmin &&
    (req.body.status !== undefined ||
      req.body.membershipType !== undefined ||
      req.body.role !== undefined ||
      req.body.stateCode === null)
  ) {
    throw ApiError.forbidden("Only administrators can modify status, membershipType, role, or clear stateCode");
  }

  const member = await membersService.updateMember(String(target.id), req.body, isAdmin);
  sendSuccess(res, 200, "Profile updated successfully", { member });
}

export async function updateStatus(req: Request, res: Response) {
  const result = await membersService.updateMemberStatus(
    String(req.params.id),
    req.body.status,
    req.body.reason
  );
  sendSuccess(res, 200, `Member status updated to ${result.status}`, result);
}

export async function updatePhoto(req: Request, res: Response) {
  const identifier = String(req.params.id);
  const target = await membersService.getMemberByIdentifier(identifier);

  if (!isAdminRole(req) && target.id !== req.user!.id) {
    throw ApiError.forbidden("You may only update your own photo");
  }
  const file = req.file as Express.Multer.File & { path: string };
  if (!file) throw ApiError.badRequest("No photo provided");

  const profilePhoto = await membersService.updateMemberPhoto(String(target.id), file.path);
  sendSuccess(res, 200, "Profile photo updated", { profilePhoto });
}

export async function remove(req: Request, res: Response) {
  await membersService.softDeleteMember(String(req.params.id));
  sendSuccess(res, 200, "Member account deactivated successfully");
}
