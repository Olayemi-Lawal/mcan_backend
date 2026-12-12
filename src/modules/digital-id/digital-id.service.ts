import { pool, withTransaction } from "../../config/db";
import { sendMail } from "../../config/mailer";
import {
  cloudinary,
  destroyCloudinaryAssets,
  isCloudinaryConfigured,
  uploadBufferToCloudinary,
} from "../../config/cloudinary";
import { ApiError } from "../../utils/ApiError";
import { paginationMeta } from "../../utils/pagination";
import { RowDataPacket, ResultSetHeader } from "mysql2";
import { generateDigitalIdCard } from "./card-generator";

interface MemberRow extends RowDataPacket {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  member_id: string | null;
  state_code: string | null;
  membership_type: string | null;
  status: string;
  state: string | null;
  chapter: string | null;
  profile_photo: string | null;
}

export interface RequestDigitalIdInput {
  passportPhoto?: string;
  signature?: string;
  stateCode?: string;
  phone?: string;
  state?: string;
  chapter?: string;
  additionalNote?: string;
}

export interface RequestDigitalIdFiles {
  passportPhotoFile?: Express.Multer.File;
  signatureFile?: Express.Multer.File;
}

function toRequestSummary(row: RowDataPacket) {
  const isInvalid = row.status === "rejected" || row.status === "revoked";
  const isOfficiallyIssued = row.status === "approved";

  return {
    id: row.id,
    member: {
      id: row.member_id_fk,
      firstName: row.first_name,
      lastName: row.last_name,
      memberId: row.mcan_member_id,
      stateCode: row.state_code ?? row.user_state_code ?? null,
      membershipType: row.membership_type,
      state: row.state,
      chapter: row.chapter,
    },
    passportPhoto: row.passport_photo,
    status: row.status,
    isOfficiallyIssued,
    isPreview: row.status === "pending",
    cardImageUrl: isInvalid ? null : row.card_image_url ?? null,
    previewGeneratedAt: row.preview_generated_at ?? null,
    submittedAt: row.submitted_at,
  };
}

function toRequestDetail(row: RowDataPacket) {
  const isInvalid = row.status === "rejected" || row.status === "revoked";
  const isOfficiallyIssued = row.status === "approved";

  return {
    id: row.id,
    requestId: row.id,
    memberId: row.mcan_member_id,
    stateCode: row.state_code ?? row.user_state_code ?? null,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    membershipType: row.membership_type,
    state: row.state,
    chapter: row.chapter,
    status: row.status,
    isOfficiallyIssued,
    isValid: isOfficiallyIssued,
    isPreview: row.status === "pending",
    passportPhoto: row.passport_photo,
    signature: row.signature ?? null,
    cardImageUrl: isInvalid ? null : row.card_image_url ?? null,
    cardPdfUrl: isInvalid ? null : row.card_pdf_url ?? null,
    previewImageUrl: isInvalid ? null : row.card_image_url ?? null,
    previewPdfUrl: isInvalid ? null : row.card_pdf_url ?? null,
    previewGeneratedAt: row.preview_generated_at ?? null,
    issuedAt: isOfficiallyIssued ? row.issued_at : null,
    approvedAt: isOfficiallyIssued ? row.approved_at ?? row.issued_at : null,
    expiryDate: isOfficiallyIssued ? row.expiry_date : null,
    approvedBy: row.approved_by ?? null,
    approvalNote: row.approval_note ?? null,
    rejectedBy: row.rejected_by ?? null,
    rejectedAt: row.rejected_at ?? null,
    rejectionReason: row.rejection_reason ?? null,
    revokedBy: row.revoked_by ?? null,
    revokedAt: row.revoked_at ?? null,
    revocationReason: row.revocation_reason ?? null,
    additionalNote: row.additional_note ?? null,
    cardVersion: row.card_version ?? 1,
    submittedAt: row.submitted_at,
  };
}

const JOIN = `
  JOIN users u ON u.id = d.member_id
`;
const SELECT = `
  d.*, u.first_name, u.last_name, u.email, u.phone,
  u.member_id AS mcan_member_id, u.state_code AS user_state_code,
  u.membership_type, u.state, u.chapter, d.member_id AS member_id_fk
`;

export async function requestDigitalId(
  memberId: number,
  input: RequestDigitalIdInput,
  files?: RequestDigitalIdFiles
) {
  const [memberRows] = await pool.query<MemberRow[]>(
    "SELECT * FROM users WHERE id = ? AND is_deleted = 0",
    [memberId]
  );
  const member = memberRows[0];
  if (!member) throw ApiError.notFound("Member not found");
  if (member.status !== "active") throw ApiError.forbidden("Member account is not active");

  const [existing] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM digital_ids WHERE member_id = ? AND status IN ('pending', 'approved') AND is_deleted = 0",
    [memberId]
  );
  if (existing.length > 0) {
    throw ApiError.conflict("Member already has a pending or active digital ID");
  }

  const resolvedStateCode = input.stateCode ?? member.state_code;
  const resolvedState = input.state ?? member.state;
  const resolvedChapter = input.chapter ?? member.chapter;
  const resolvedPhone = input.phone ?? member.phone;
  const resolvedMcanId = member.member_id;
  const resolvedMembershipType = member.membership_type ?? "full";

  const missingFields: Array<{ field: string; message: string }> = [];
  if (!resolvedMcanId) {
    missingFields.push({ field: "memberId", message: "MCAN Member ID is required" });
  }
  if (!resolvedStateCode) {
    missingFields.push({ field: "stateCode", message: "NYSC State Code is required" });
  }
  if (!resolvedState) {
    missingFields.push({ field: "state", message: "State of deployment is required" });
  }
  if (!resolvedChapter) {
    missingFields.push({ field: "chapter", message: "Chapter is required" });
  }
  if (!resolvedPhone) {
    missingFields.push({ field: "phone", message: "Phone number is required" });
  }
  if (!files?.passportPhotoFile && !input.passportPhoto && !member.profile_photo) {
    missingFields.push({ field: "passportPhoto", message: "Passport photograph is required" });
  }
  if (missingFields.length > 0) {
    throw ApiError.validation("Required Digital ID information is incomplete", missingFields);
  }

  if (input.stateCode && input.stateCode !== member.state_code) {
    const [dupCode] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE state_code = ? AND id <> ?",
      [input.stateCode, memberId]
    );
    if (dupCode.length > 0) {
      throw ApiError.conflict("This NYSC State Code is already assigned to another member");
    }
  }

  const uploadedForCleanup: Array<{ publicId: string; resourceType: "image" | "raw" }> = [];

  try {
    let passportPhotoUrl = input.passportPhoto ?? member.profile_photo!;
    if (files?.passportPhotoFile) {
      const passportUpload = await uploadBufferToCloudinary(files.passportPhotoFile.buffer, {
        folder: "mcan/members",
        resource_type: "image",
      });
      passportPhotoUrl = passportUpload.secure_url;
      uploadedForCleanup.push({ publicId: passportUpload.public_id, resourceType: "image" });
    }

    let signatureUrl = input.signature ?? null;
    if (files?.signatureFile) {
      const signatureUpload = await uploadBufferToCloudinary(files.signatureFile.buffer, {
        folder: "mcan/signatures",
        resource_type: "image",
        transformation: [{ width: 400, height: 200, crop: "fit", effect: "grayscale" }],
      });
      signatureUrl = signatureUpload.secure_url;
      uploadedForCleanup.push({ publicId: signatureUpload.public_id, resourceType: "image" });
    }

    const previewGeneratedAt = new Date();
    const card = await generateDigitalIdCard({
      memberId: resolvedMcanId!,
      stateCode: resolvedStateCode!,
      firstName: member.first_name,
      lastName: member.last_name,
      membershipType: resolvedMembershipType,
      chapter: resolvedChapter!,
      state: resolvedState!,
      phone: resolvedPhone,
      email: member.email,
      status: "pending",
      issuedAt: null,
      expiryDate: null,
      passportPhotoUrl,
      signatureUrl,
      cardPublicIdBase: `${resolvedMcanId}-preview-${Date.now()}`,
    });

    uploadedForCleanup.push(
      { publicId: card.cardImagePublicId, resourceType: "image" },
      { publicId: card.cardPdfPublicId, resourceType: "raw" }
    );

    const createdRow = await withTransaction(async (conn) => {
      const [lockedExisting] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM digital_ids WHERE member_id = ? AND status IN ('pending', 'approved') AND is_deleted = 0 FOR UPDATE",
        [memberId]
      );
      if (lockedExisting.length > 0) {
        throw ApiError.conflict("Member already has a pending or active digital ID");
      }

      try {
        await conn.query(
          `UPDATE users
           SET digital_id_status = 'pending',
               state_code = COALESCE(?, state_code),
               phone = COALESCE(?, phone),
               state = COALESCE(?, state),
               chapter = COALESCE(?, chapter),
               profile_photo = COALESCE(profile_photo, ?)
           WHERE id = ?`,
          [
            input.stateCode ?? null,
            input.phone ?? null,
            input.state ?? null,
            input.chapter ?? null,
            passportPhotoUrl,
            memberId,
          ]
        );
      } catch (err) {
        const mysqlErr = err as { code?: string; errno?: number; message?: string };
        if (mysqlErr?.code === "ER_DUP_ENTRY" || mysqlErr?.errno === 1062) {
          throw ApiError.conflict("This NYSC State Code is already assigned to another member");
        }
        throw err;
      }

      const [result] = await conn.query<ResultSetHeader>(
        `INSERT INTO digital_ids
          (member_id, state_code, passport_photo, signature, additional_note, status,
           card_image_url, card_pdf_url, card_image_public_id, card_pdf_public_id,
           card_version, preview_generated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, 1, ?)`,
        [
          memberId,
          resolvedStateCode,
          passportPhotoUrl,
          signatureUrl,
          input.additionalNote ?? null,
          card.cardImageUrl,
          card.cardPdfUrl,
          card.cardImagePublicId,
          card.cardPdfPublicId,
          previewGeneratedAt,
        ]
      );

      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT ${SELECT} FROM digital_ids d ${JOIN} WHERE d.id = ?`,
        [result.insertId]
      );
      return rows[0];
    });

    if (!createdRow) {
      return {
        requestId: 1,
        memberId: resolvedMcanId,
        stateCode: resolvedStateCode,
        status: "pending",
        isOfficiallyIssued: false,
        isValid: false,
        isPreview: true,
        cardImageUrl: card.cardImageUrl,
        cardPdfUrl: card.cardPdfUrl,
        previewImageUrl: card.cardImageUrl,
        previewPdfUrl: card.cardPdfUrl,
        previewGeneratedAt: previewGeneratedAt.toISOString(),
        submittedAt: previewGeneratedAt.toISOString(),
      };
    }

    return toRequestDetail(createdRow);
  } catch (err) {
    await destroyCloudinaryAssets(uploadedForCleanup);
    throw err;
  }
}

export async function getMyDigitalId(memberId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${SELECT} FROM digital_ids d ${JOIN}
     WHERE d.member_id = ? AND d.is_deleted = 0
     ORDER BY d.submitted_at DESC, d.id DESC LIMIT 1`,
    [memberId]
  );
  const item = rows[0];
  if (!item) throw ApiError.notFound("No digital ID request found");
  return toRequestDetail(item);
}

export async function listDigitalIds(filters: {
  page: number;
  limit: number;
  status?: string;
  search?: string;
}) {
  const conditions = ["d.is_deleted = 0"];
  const params: unknown[] = [];

  if (filters.status) {
    conditions.push("d.status = ?");
    params.push(filters.status);
  }
  if (filters.search) {
    conditions.push(
      "(u.member_id LIKE ? OR u.first_name LIKE ? OR u.last_name LIKE ? OR COALESCE(d.state_code, u.state_code) LIKE ?)"
    );
    const like = `%${filters.search}%`;
    params.push(like, like, like, like);
  }

  const whereClause = conditions.join(" AND ");
  const offset = (filters.page - 1) * filters.limit;

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${SELECT} FROM digital_ids d ${JOIN} WHERE ${whereClause}
     ORDER BY d.submitted_at DESC LIMIT ? OFFSET ?`,
    [...params, filters.limit, offset]
  );
  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM digital_ids d ${JOIN} WHERE ${whereClause}`,
    params
  );

  return {
    items: rows.map(toRequestSummary),
    meta: paginationMeta(countRows[0]?.total ?? 0, filters.page, filters.limit),
  };
}

async function getRawById(id: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${SELECT} FROM digital_ids d ${JOIN} WHERE d.id = ? AND d.is_deleted = 0`,
    [id]
  );
  const item = rows[0];
  if (!item) throw ApiError.notFound("Digital ID request not found");
  return item;
}

export async function getDigitalIdById(id: number) {
  return toRequestDetail(await getRawById(id));
}

export async function approveDigitalId(id: number, approverId: number, note?: string) {
  const row = await getRawById(id);
  if (row.status !== "pending") throw ApiError.badRequest("Request is not in pending status");

  const resolvedStateCode = row.state_code ?? row.user_state_code;
  if (!resolvedStateCode) {
    throw ApiError.badRequest("Cannot approve Digital ID without a verified NYSC State Code");
  }

  const issuedAt = new Date();
  const approvedAt = new Date(issuedAt);
  const expiryDate = new Date(issuedAt);
  expiryDate.setFullYear(expiryDate.getFullYear() + 1);
  const nextVersion = Number(row.card_version ?? 1) + 1;

  const card = await generateDigitalIdCard({
    memberId: row.mcan_member_id,
    stateCode: resolvedStateCode,
    firstName: row.first_name,
    lastName: row.last_name,
    membershipType: row.membership_type ?? "full",
    chapter: row.chapter,
    state: row.state,
    phone: row.phone,
    email: row.email,
    status: "approved",
    issuedAt,
    expiryDate,
    passportPhotoUrl: row.passport_photo,
    signatureUrl: row.signature,
    cardPublicIdBase: `${row.mcan_member_id}-official-v${nextVersion}-${Date.now()}`,
  });

  try {
    await withTransaction(async (conn) => {
      const [updateResult] = await conn.query<ResultSetHeader>(
        `UPDATE digital_ids
         SET status = 'approved',
             state_code = ?,
             card_image_url = ?,
             card_pdf_url = ?,
             card_image_public_id = ?,
             card_pdf_public_id = ?,
             card_version = ?,
             issued_at = ?,
             approved_at = ?,
             expiry_date = ?,
             approved_by = ?,
             approval_note = ?
         WHERE id = ? AND status = 'pending'`,
        [
          resolvedStateCode,
          card.cardImageUrl,
          card.cardPdfUrl,
          card.cardImagePublicId,
          card.cardPdfPublicId,
          nextVersion,
          issuedAt,
          approvedAt,
          expiryDate,
          approverId,
          note ?? null,
          id,
        ]
      );
      if (updateResult.affectedRows === 0) {
        throw ApiError.badRequest("Request is no longer in pending status");
      }

      await conn.query("UPDATE users SET digital_id_status = 'approved' WHERE id = ?", [
        row.member_id_fk,
      ]);
    });
  } catch (err) {
    await destroyCloudinaryAssets([
      { publicId: card.cardImagePublicId, resourceType: "image" },
      { publicId: card.cardPdfPublicId, resourceType: "raw" },
    ]);
    throw err;
  }

  // Clean up old pending preview card assets after official issuance commits
  await destroyCloudinaryAssets([
    {
      publicId:
        row.card_image_public_id !== card.cardImagePublicId ? row.card_image_public_id : null,
      resourceType: "image",
    },
    {
      publicId:
        row.card_pdf_public_id !== card.cardPdfPublicId ? row.card_pdf_public_id : null,
      resourceType: "raw",
    },
  ]);

  const memberEmail = row.email || (await getMemberEmail(row.member_id_fk));
  if (memberEmail) {
    await sendMail(
      memberEmail,
      "Your MCAN Digital ID has been approved",
      `<p>Congratulations! Your official MCAN Southwest Digital ID card is ready. <a href="${card.cardImageUrl}">View card</a> or <a href="${card.cardPdfUrl}">download PDF</a>.</p>`
    );
  }

  return {
    id,
    requestId: id,
    memberId: row.mcan_member_id,
    stateCode: resolvedStateCode,
    status: "approved",
    isOfficiallyIssued: true,
    isValid: true,
    cardImageUrl: card.cardImageUrl,
    cardPdfUrl: card.cardPdfUrl,
    issuedAt: issuedAt.toISOString(),
    approvedAt: approvedAt.toISOString(),
    expiryDate: expiryDate.toISOString(),
    approvedBy: approverId,
    memberNotified: Boolean(memberEmail),
  };
}

export async function rejectDigitalId(id: number, adminId: number, reason: string) {
  const row = await getRawById(id);
  if (row.status !== "pending") throw ApiError.badRequest("Request is not in pending status");

  const rejectedAt = new Date();
  await withTransaction(async (conn) => {
    const [updateResult] = await conn.query<ResultSetHeader>(
      `UPDATE digital_ids
       SET status = 'rejected',
           rejection_reason = ?,
           rejected_by = ?,
           rejected_at = ?,
           card_image_url = NULL,
           card_pdf_url = NULL,
           card_image_public_id = NULL,
           card_pdf_public_id = NULL
       WHERE id = ? AND status = 'pending'`,
      [reason, adminId, rejectedAt, id]
    );
    if (updateResult.affectedRows === 0) {
      throw ApiError.badRequest("Request is no longer in pending status");
    }
    await conn.query("UPDATE users SET digital_id_status = 'rejected' WHERE id = ?", [
      row.member_id_fk,
    ]);
  });

  await destroyCloudinaryAssets([
    { publicId: row.card_image_public_id, resourceType: "image" },
    { publicId: row.card_pdf_public_id, resourceType: "raw" },
  ]);

  const memberEmail = row.email || (await getMemberEmail(row.member_id_fk));
  if (memberEmail) {
    await sendMail(
      memberEmail,
      "Your MCAN Digital ID request was not approved",
      `<p>Reason: ${reason}</p><p>You may submit a new request with updated information.</p>`
    );
  }

  return {
    requestId: id,
    status: "rejected",
    isOfficiallyIssued: false,
    isValid: false,
    reason,
    rejectedBy: adminId,
    rejectedAt: rejectedAt.toISOString(),
    memberNotified: Boolean(memberEmail),
  };
}

export async function revokeDigitalId(id: number, adminId: number, reason: string) {
  const row = await getRawById(id);
  if (row.status !== "approved") {
    throw ApiError.badRequest("Only an approved digital ID can be revoked");
  }

  const revokedAt = new Date();
  await withTransaction(async (conn) => {
    const [updateResult] = await conn.query<ResultSetHeader>(
      `UPDATE digital_ids
       SET status = 'revoked',
           revocation_reason = ?,
           revoked_by = ?,
           revoked_at = ?,
           card_image_url = NULL,
           card_pdf_url = NULL,
           card_image_public_id = NULL,
           card_pdf_public_id = NULL
       WHERE id = ? AND status = 'approved'`,
      [reason, adminId, revokedAt, id]
    );
    if (updateResult.affectedRows === 0) {
      throw ApiError.badRequest("Digital ID is no longer in approved status");
    }
    await conn.query("UPDATE users SET digital_id_status = 'revoked' WHERE id = ?", [
      row.member_id_fk,
    ]);
  });

  await destroyCloudinaryAssets([
    { publicId: row.card_image_public_id, resourceType: "image" },
    { publicId: row.card_pdf_public_id, resourceType: "raw" },
  ]);

  return {
    requestId: id,
    status: "revoked",
    isOfficiallyIssued: false,
    isValid: false,
    reason,
    revokedBy: adminId,
    revokedAt: revokedAt.toISOString(),
  };
}

export async function getDownloadUrl(
  id: number,
  kind: "image" | "pdf",
  requesterId: number,
  isAdmin: boolean,
  allowPreview = false
) {
  const row = await getRawById(id);
  if (!isAdmin && row.member_id_fk !== requesterId) {
    throw ApiError.forbidden("You may only download your own digital ID card");
  }
  if (row.status === "rejected" || row.status === "revoked") {
    throw ApiError.badRequest("Rejected or revoked digital IDs cannot be downloaded");
  }
  if (!allowPreview && row.status !== "approved") {
    throw ApiError.badRequest("Digital ID has not been approved yet");
  }
  if (allowPreview && row.status !== "pending" && row.status !== "approved") {
    throw ApiError.badRequest("No preview available for this digital ID");
  }

  const publicId = kind === "image" ? row.card_image_public_id : row.card_pdf_public_id;
  if (!publicId) throw ApiError.notFound("No generated digital ID asset found for this request");

  if (!isCloudinaryConfigured()) {
    throw new ApiError(503, "INTERNAL_ERROR", "Media storage (Cloudinary) is not configured");
  }

  const expiresIn = 600;
  const downloadUrl = cloudinary.utils.private_download_url(
    publicId,
    kind === "image" ? "png" : "pdf",
    {
      resource_type: kind === "image" ? "image" : "raw",
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    }
  );

  const isPreview = row.status !== "approved";
  const prefix = isPreview ? "MCAN-Digital-ID-PREVIEW" : "MCAN-Digital-ID";

  return {
    downloadUrl,
    expiresIn,
    fileName: `${prefix}-${row.mcan_member_id}.${kind === "image" ? "png" : "pdf"}`,
    status: row.status,
    isPreview,
    isOfficiallyIssued: row.status === "approved",
  };
}

async function getMemberEmail(memberId: number): Promise<string> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT email FROM users WHERE id = ?", [
    memberId,
  ]);
  return rows[0]?.email;
}
