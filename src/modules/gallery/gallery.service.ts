import { pool, withTransaction } from "../../config/db";
import { destroyCloudinaryAssets, uploadBufferToCloudinary } from "../../config/cloudinary";
import { ApiError } from "../../utils/ApiError";
import { paginationMeta } from "../../utils/pagination";
import { PoolConnection, RowDataPacket, ResultSetHeader } from "mysql2/promise";
import { GalleryCategory } from "./gallery.validation";

export interface GalleryInput {
  src: string;
  publicId?: string | null;
  caption?: string | null;
  description?: string | null;
  category?: GalleryCategory;
  span?: "wide" | "tall" | null;
  newsId?: number | null;
  eventId?: number | null;
  sortOrder?: number;
  isPublic?: boolean;
  mimeType?: string | null;
  fileSize?: number | null;
  width?: number | null;
  height?: number | null;
}

export interface GalleryUpdateInput {
  src?: string;
  publicId?: string | null;
  caption?: string | null;
  description?: string | null;
  category?: GalleryCategory;
  span?: "wide" | "tall" | null;
  newsId?: number | null;
  eventId?: number | null;
  sortOrder?: number;
  isPublic?: boolean;
}

export interface GalleryListFilters {
  page: number;
  limit: number;
  category?: GalleryCategory;
  newsId?: number;
  eventId?: number;
  search?: string;
  sortOrder: "asc" | "desc";
  isPublic?: boolean;
}

export interface GalleryUploadMetadata {
  caption?: string;
  captions?: string[];
  description?: string;
  category: GalleryCategory;
  span?: "wide" | "tall";
  newsId?: number;
  eventId?: number;
  sortOrder: number;
  isPublic: boolean;
}

export function toGalleryItem(row: RowDataPacket) {
  return {
    id: row.id,
    src: row.src,
    publicId: row.public_id ?? null,
    caption: row.caption ?? null,
    description: row.description ?? null,
    category: (row.category ?? "general") as GalleryCategory,
    span: row.span ?? undefined,
    newsId: row.news_id ?? null,
    eventId: row.event_id ?? null,
    uploadedBy: row.uploaded_by ?? null,
    mimeType: row.mime_type ?? null,
    fileSize: row.file_size ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
    sortOrder: row.sort_order ?? 0,
    isPublic: row.is_public === undefined ? true : Boolean(row.is_public),
    uploadedAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertReferencesExist(
  conn: PoolConnection | typeof pool,
  newsId?: number | null,
  eventId?: number | null
) {
  if (newsId) {
    const [newsRows] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM news WHERE id = ? AND is_deleted = 0",
      [newsId]
    );
    if (newsRows.length === 0) {
      throw ApiError.notFound("Referenced news article not found");
    }
  }
  if (eventId) {
    const [eventRows] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM events WHERE id = ? AND is_deleted = 0",
      [eventId]
    );
    if (eventRows.length === 0) {
      throw ApiError.notFound("Referenced event not found");
    }
  }
}

export async function listGalleryItems(filters: GalleryListFilters, includePrivate = false) {
  const conditions: string[] = ["1=1"];
  const params: unknown[] = [];

  if (!includePrivate) {
    conditions.push("is_public = 1");
  } else if (filters.isPublic !== undefined) {
    conditions.push("is_public = ?");
    params.push(filters.isPublic ? 1 : 0);
  }

  if (filters.category) {
    conditions.push("category = ?");
    params.push(filters.category);
  }
  if (filters.newsId) {
    conditions.push("news_id = ?");
    params.push(filters.newsId);
  }
  if (filters.eventId) {
    conditions.push("event_id = ?");
    params.push(filters.eventId);
  }
  if (filters.search) {
    conditions.push("(caption LIKE ? OR description LIKE ?)");
    const like = `%${filters.search}%`;
    params.push(like, like);
  }

  const whereClause = conditions.join(" AND ");
  const offset = (filters.page - 1) * filters.limit;
  const sortDirection = filters.sortOrder === "asc" ? "ASC" : "DESC";

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT * FROM gallery_items WHERE ${whereClause}
     ORDER BY sort_order ASC, id ${sortDirection} LIMIT ? OFFSET ?`,
    [...params, filters.limit, offset]
  );
  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM gallery_items WHERE ${whereClause}`,
    params
  );

  return {
    items: rows.map(toGalleryItem),
    meta: paginationMeta(countRows[0]?.total ?? 0, filters.page, filters.limit),
  };
}

async function getRawById(id: number, conn: PoolConnection | typeof pool = pool) {
  const [rows] = await conn.query<RowDataPacket[]>("SELECT * FROM gallery_items WHERE id = ?", [
    id,
  ]);
  const item = rows[0];
  if (!item) throw ApiError.notFound("Gallery item not found");
  return item;
}

export async function getGalleryItemById(id: number, includePrivate = false) {
  const row = await getRawById(id);
  if (!includePrivate && row.is_public === 0) {
    throw ApiError.notFound("Gallery item not found");
  }
  return toGalleryItem(row);
}

export async function listGalleryForNewsId(newsId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM gallery_items WHERE news_id = ? AND is_public = 1 ORDER BY sort_order ASC, id DESC",
    [newsId]
  );
  return rows.map(toGalleryItem);
}

export async function listGalleryForEventId(eventId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM gallery_items WHERE event_id = ? AND is_public = 1 ORDER BY sort_order ASC, id DESC",
    [eventId]
  );
  return rows.map(toGalleryItem);
}

export async function createGalleryItem(input: GalleryInput, uploaderId?: number) {
  return withTransaction(async (conn) => {
    await assertReferencesExist(conn, input.newsId, input.eventId);

    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO gallery_items
        (src, public_id, caption, description, category, span, news_id, event_id,
         uploaded_by, mime_type, file_size, width, height, sort_order, is_public)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.src,
        input.publicId ?? null,
        input.caption ?? null,
        input.description ?? null,
        input.category ?? "general",
        input.span ?? null,
        input.newsId ?? null,
        input.eventId ?? null,
        uploaderId ?? null,
        input.mimeType ?? null,
        input.fileSize ?? null,
        input.width ?? null,
        input.height ?? null,
        input.sortOrder ?? 0,
        input.isPublic === undefined ? 1 : input.isPublic ? 1 : 0,
      ]
    );
    return toGalleryItem(await getRawById(result.insertId, conn));
  });
}

export async function uploadSingleAssetOnly(file: Express.Multer.File) {
  const uploaded = await uploadBufferToCloudinary(file.buffer, {
    folder: "mcan/gallery",
    resource_type: "image",
  });
  return {
    url: uploaded.secure_url,
    publicId: uploaded.public_id,
    width: uploaded.width,
    height: uploaded.height,
    format: uploaded.format,
    size: uploaded.bytes,
    mimeType: file.mimetype,
  };
}

export async function uploadAndCreateGalleryItems(
  files: Express.Multer.File[],
  metadata: GalleryUploadMetadata,
  uploaderId: number
) {
  if (files.length === 0) {
    throw ApiError.badRequest("Please provide at least one image file");
  }

  await assertReferencesExist(pool, metadata.newsId, metadata.eventId);

  const uploadedResults: Array<{
    file: Express.Multer.File;
    url: string;
    publicId: string;
    width?: number;
    height?: number;
    size: number;
  }> = [];

  try {
    for (const file of files) {
      const res = await uploadBufferToCloudinary(file.buffer, {
        folder: "mcan/gallery",
        resource_type: "image",
      });
      uploadedResults.push({
        file,
        url: res.secure_url,
        publicId: res.public_id,
        width: res.width,
        height: res.height,
        size: res.bytes,
      });
    }

    const createdItems = await withTransaction(async (conn) => {
      await assertReferencesExist(conn, metadata.newsId, metadata.eventId);
      const items = [];
      for (let i = 0; i < uploadedResults.length; i++) {
        const uploaded = uploadedResults[i];
        const caption = metadata.captions?.[i] ?? metadata.caption ?? null;
        const [result] = await conn.query<ResultSetHeader>(
          `INSERT INTO gallery_items
            (src, public_id, caption, description, category, span, news_id, event_id,
             uploaded_by, mime_type, file_size, width, height, sort_order, is_public)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            uploaded.url,
            uploaded.publicId,
            caption,
            metadata.description ?? null,
            metadata.category,
            metadata.span ?? null,
            metadata.newsId ?? null,
            metadata.eventId ?? null,
            uploaderId,
            uploaded.file.mimetype,
            uploaded.size,
            uploaded.width ?? null,
            uploaded.height ?? null,
            metadata.sortOrder + i,
            metadata.isPublic ? 1 : 0,
          ]
        );
        items.push(toGalleryItem(await getRawById(result.insertId, conn)));
      }
      return items;
    });

    return createdItems;
  } catch (err) {
    await destroyCloudinaryAssets(
      uploadedResults.map((u) => ({ publicId: u.publicId, resourceType: "image" }))
    );
    throw err;
  }
}

export async function updateGalleryItem(
  id: number,
  input: GalleryUpdateInput,
  replacementFile?: Express.Multer.File
) {
  const existing = await getRawById(id);

  let uploadedReplacement: {
    url: string;
    publicId: string;
    width?: number;
    height?: number;
    size: number;
    mimeType: string;
  } | null = null;

  if (replacementFile) {
    await assertReferencesExist(pool, input.newsId, input.eventId);
    const res = await uploadBufferToCloudinary(replacementFile.buffer, {
      folder: "mcan/gallery",
      resource_type: "image",
    });
    uploadedReplacement = {
      url: res.secure_url,
      publicId: res.public_id,
      width: res.width,
      height: res.height,
      size: res.bytes,
      mimeType: replacementFile.mimetype,
    };
  }

  try {
    const updated = await withTransaction(async (conn) => {
      await assertReferencesExist(conn, input.newsId, input.eventId);

      const nextSrc = uploadedReplacement?.url ?? input.src ?? existing.src;
      const nextPublicId =
        uploadedReplacement?.publicId ??
        (input.publicId !== undefined ? input.publicId : existing.public_id);

      await conn.query(
        `UPDATE gallery_items
         SET src = ?, public_id = ?, caption = ?, description = ?, category = ?, span = ?,
             news_id = ?, event_id = ?, mime_type = ?, file_size = ?, width = ?, height = ?,
             sort_order = ?, is_public = ?
         WHERE id = ?`,
        [
          nextSrc,
          nextPublicId ?? null,
          input.caption !== undefined ? input.caption : existing.caption,
          input.description !== undefined ? input.description : existing.description,
          input.category ?? existing.category ?? "general",
          input.span !== undefined ? input.span : existing.span,
          input.newsId !== undefined ? input.newsId : existing.news_id,
          input.eventId !== undefined ? input.eventId : existing.event_id,
          uploadedReplacement?.mimeType ?? existing.mime_type ?? null,
          uploadedReplacement?.size ?? existing.file_size ?? null,
          uploadedReplacement?.width ?? existing.width ?? null,
          uploadedReplacement?.height ?? existing.height ?? null,
          input.sortOrder !== undefined ? input.sortOrder : existing.sort_order ?? 0,
          input.isPublic !== undefined ? (input.isPublic ? 1 : 0) : existing.is_public ?? 1,
          id,
        ]
      );

      return toGalleryItem(await getRawById(id, conn));
    });

    const newPublicId = uploadedReplacement?.publicId ?? input.publicId;
    if (existing.public_id && newPublicId && existing.public_id !== newPublicId) {
      await destroyCloudinaryAssets([{ publicId: existing.public_id, resourceType: "image" }]);
    }

    return updated;
  } catch (err) {
    if (uploadedReplacement) {
      await destroyCloudinaryAssets([
        { publicId: uploadedReplacement.publicId, resourceType: "image" },
      ]);
    }
    throw err;
  }
}

export async function deleteGalleryItem(id: number) {
  const existing = await withTransaction(async (conn) => {
    const row = await getRawById(id, conn);
    const [result] = await conn.query<ResultSetHeader>("DELETE FROM gallery_items WHERE id = ?", [
      id,
    ]);
    if (result.affectedRows === 0) throw ApiError.notFound("Gallery item not found");
    return row;
  });

  if (existing.public_id) {
    await destroyCloudinaryAssets([{ publicId: existing.public_id, resourceType: "image" }]);
  }
}
