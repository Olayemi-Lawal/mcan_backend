import { createCanvas, loadImage } from "@napi-rs/canvas";
import { PDFDocument } from "pdf-lib";
import {
  destroyCloudinaryAssets,
  uploadBufferToCloudinary,
} from "../../config/cloudinary";
import { isSafeMediaUrl } from "../../utils/safeUrl";

const CARD_WIDTH = 1013; // ~85.6mm @ 300dpi (CR80 card size)
const CARD_HEIGHT = 638; // ~54mm @ 300dpi

export interface CardData {
  memberId: string;
  stateCode: string;
  firstName: string;
  lastName: string;
  membershipType: string;
  chapter: string;
  state: string;
  phone?: string | null;
  email?: string | null;
  status: "pending" | "approved";
  issuedAt?: Date | null;
  expiryDate?: Date | null;
  passportPhotoUrl: string;
  signatureUrl?: string | null;
  cardPublicIdBase?: string;
}

function formatCardDate(date: Date | null | undefined, fallback: string): string {
  if (!date) return fallback;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export async function renderCardPng(data: CardData): Promise<Buffer> {
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const ctx = canvas.getContext("2d");

  const isApproved = data.status === "approved";

  // Outer brand border & clean inner card surface
  ctx.fillStyle = "#0b6e4f";
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(20, 20, CARD_WIDTH - 40, CARD_HEIGHT - 40);

  // Header band
  ctx.fillStyle = "#0b6e4f";
  ctx.fillRect(20, 20, CARD_WIDTH - 40, 118);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 36px sans-serif";
  ctx.fillText("MCAN SOUTHWEST", 52, 72);
  ctx.font = "20px sans-serif";
  ctx.fillText("Muslim Corpers' Association of Nigeria", 52, 108);

  // Status pill in header
  const badgeText = isApproved ? "OFFICIAL / APPROVED" : "PENDING APPROVAL";
  ctx.fillStyle = isApproved ? "#d1fae5" : "#fef3c7";
  ctx.fillRect(CARD_WIDTH - 310, 44, 258, 46);
  ctx.fillStyle = isApproved ? "#065f46" : "#92400e";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText(badgeText, CARD_WIDTH - 292, 74);

  // Passport photograph
  ctx.strokeStyle = "#0b6e4f";
  ctx.lineWidth = 3;
  try {
    if (!isSafeMediaUrl(data.passportPhotoUrl)) {
      throw new Error("Blocked unsafe passport photo URL");
    }
    const photo = await loadImage(data.passportPhotoUrl);
    ctx.drawImage(photo, 52, 166, 220, 265);
    ctx.strokeRect(52, 166, 220, 265);
  } catch {
    ctx.fillStyle = "#f3f4f6";
    ctx.fillRect(52, 166, 220, 265);
    ctx.strokeRect(52, 166, 220, 265);
    ctx.fillStyle = "#6b7280";
    ctx.font = "18px sans-serif";
    ctx.fillText("PHOTO", 130, 305);
  }

  // Optional signature under passport photo
  if (data.signatureUrl && isSafeMediaUrl(data.signatureUrl)) {
    try {
      const sig = await loadImage(data.signatureUrl);
      ctx.drawImage(sig, 52, 448, 220, 74);
    } catch {
      // Ignore unreachable signature image and render signature line below
    }
  }
  ctx.strokeStyle = "#9ca3af";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(52, 532);
  ctx.lineTo(272, 532);
  ctx.stroke();
  ctx.fillStyle = "#4b5563";
  ctx.font = "16px sans-serif";
  ctx.fillText("Holder's Signature", 92, 556);

  // Member identity details
  ctx.fillStyle = "#111827";
  ctx.font = "bold 32px sans-serif";
  ctx.fillText(`${data.firstName} ${data.lastName}`, 308, 200);

  ctx.fillStyle = "#0b6e4f";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText(`NYSC State Code: ${data.stateCode}`, 308, 240);

  ctx.fillStyle = "#1f2937";
  ctx.font = "21px sans-serif";
  ctx.fillText(`MCAN Member ID: ${data.memberId}`, 308, 280);
  ctx.fillText(`Deployment: ${data.chapter}, ${data.state}`, 308, 316);
  ctx.fillText(`Membership: ${data.membershipType.toUpperCase()}`, 308, 352);

  if (data.phone) {
    ctx.fillText(`Contact: ${data.phone}`, 308, 388);
  }

  const issueText = isApproved
    ? formatCardDate(data.issuedAt, "N/A")
    : "Pending Official Approval";
  const expiryText = isApproved
    ? formatCardDate(data.expiryDate, "N/A")
    : "Pending Official Approval";

  ctx.fillStyle = "#374151";
  ctx.font = "20px sans-serif";
  ctx.fillText(`Issue Date: ${issueText}`, 308, 434);
  ctx.fillText(`Expiry Date: ${expiryText}`, 308, 468);

  ctx.fillStyle = isApproved ? "#065f46" : "#b45309";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText(
    `Card Status: ${isApproved ? "APPROVED — OFFICIALLY ISSUED" : "PENDING PREVIEW — NOT OFFICIAL"}`,
    308,
    512
  );

  // Footer strip
  ctx.fillStyle = "#ecfdf5";
  ctx.fillRect(20, CARD_HEIGHT - 60, CARD_WIDTH - 40, 40);
  ctx.fillStyle = "#065f46";
  ctx.font = "16px sans-serif";
  ctx.fillText(
    isApproved
      ? "Official MCAN Southwest Digital Membership Identification Card"
      : "Provisional Preview Only — Subject to MCAN Southwest Administrative Approval",
    52,
    CARD_HEIGHT - 34
  );

  // Clear diagonal watermark on pending preview cards
  if (!isApproved) {
    ctx.save();
    ctx.translate(CARD_WIDTH / 2, CARD_HEIGHT / 2);
    ctx.rotate(-Math.PI / 10);
    ctx.fillStyle = "rgba(180, 83, 9, 0.16)";
    ctx.font = "bold 54px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PENDING APPROVAL PREVIEW", 0, 12);
    ctx.restore();
  }

  return canvas.encode("png");
}

export async function renderCardPdf(pngBuffer: Buffer): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([CARD_WIDTH, CARD_HEIGHT]);
  const image = await pdfDoc.embedPng(pngBuffer);
  page.drawImage(image, { x: 0, y: 0, width: CARD_WIDTH, height: CARD_HEIGHT });
  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export async function generateDigitalIdCard(data: CardData) {
  const png = await renderCardPng(data);
  const pdf = await renderCardPdf(png);

  const baseId = data.cardPublicIdBase ?? `${data.memberId}-${data.status}-${Date.now()}`;
  let imagePublicId: string | null = null;
  let pdfPublicId: string | null = null;

  try {
    const imageResult = await uploadBufferToCloudinary(png, {
      folder: "mcan/digital-id/cards",
      public_id: baseId,
      resource_type: "image",
      overwrite: true,
    });
    imagePublicId = imageResult.public_id;

    const pdfResult = await uploadBufferToCloudinary(pdf, {
      folder: "mcan/digital-id/cards",
      public_id: `${baseId}-pdf`,
      resource_type: "raw",
      overwrite: true,
    });
    pdfPublicId = pdfResult.public_id;

    return {
      cardImageUrl: imageResult.secure_url,
      cardImagePublicId: imageResult.public_id,
      cardPdfUrl: pdfResult.secure_url,
      cardPdfPublicId: pdfResult.public_id,
    };
  } catch (err) {
    await destroyCloudinaryAssets([
      { publicId: imagePublicId, resourceType: "image" },
      { publicId: pdfPublicId, resourceType: "raw" },
    ]);
    throw err;
  }
}
