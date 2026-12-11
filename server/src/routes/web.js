import { Router } from "express";
import bcrypt from "bcryptjs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import {
  authRequired,
  requireRoles,
  signToken,
  sanitizeUser,
} from "../auth.js";
import { config } from "../config.js";
import { query, transaction } from "../db/pool.js";
import { HttpError, notFound } from "../http/errors.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsRoot = path.join(__dirname, "..", "..", config.uploadDir);
const router = Router();
const adminOnly = [authRequired, requireRoles("admin", "menaxher")];

// Short in-memory cache for read-heavy endpoints (/settings, /category-tree),
// automatically invalidated on any mutating request (POST/PUT/DELETE/PATCH).
const webMemoryCache = new Map();
const WEB_CACHE_TTL_MS = 60_000;

function getWebCache(key) {
  const entry = webMemoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    webMemoryCache.delete(key);
    return null;
  }
  return entry.data;
}

function setWebCache(key, data, ttlMs = WEB_CACHE_TTL_MS) {
  webMemoryCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

router.use((req, _res, next) => {
  if (
    req.method !== "GET" &&
    req.method !== "HEAD" &&
    req.method !== "OPTIONS"
  ) {
    webMemoryCache.clear();
  }
  next();
});

const upload = multer({
  storage: multer.diskStorage({
    destination: async (_req, _file, cb) => {
      await fs.mkdir(uploadsRoot, { recursive: true });
      cb(null, uploadsRoot);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
    },
  }),
  limits: {
    fileSize: Number(process.env.UPLOAD_MAX_FILE_SIZE_MB ?? 300) * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const isImage =
      /^image\//i.test(file.mimetype) ||
      /\.(png|jpe?g|webp|svg|gif|avif|bmp|ico)$/i.test(file.originalname);
    const isVideo =
      /^video\//i.test(file.mimetype) ||
      /\.(mp4|mov|webm|mkv|avi|m4v|3gp|wmv)$/i.test(file.originalname);
    const isDoc =
      /^application\/(pdf|msword|vnd\.openxmlformats|vnd\.ms-|zip|x-rar|octet-stream)/i.test(
        file.mimetype,
      ) ||
      /^text\//i.test(file.mimetype) ||
      /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|csv|zip|rar)$/i.test(
        file.originalname,
      );
    const ok = isImage || isVideo || isDoc;
    cb(
      ok ? null : new Error("Only images, videos, and documents are allowed"),
      ok,
    );
  },
});

function bool(value) {
  return value === true || value === "true" || value === "1" || value === 1;
}

function numberOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function assetPath(file) {
  return file?.filename || null;
}

function productAssetPath(file) {
  return file?.filename ? `/uploads/${file.filename}` : null;
}

function splitCategoryPath(rawValue) {
  return String(rawValue || "")
    .split(/->|\/|>/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function normalizeProductTypes(...values) {
  const out = [];
  for (const value of values.flat()) {
    if (Array.isArray(value)) {
      out.push(...normalizeProductTypes(value));
      continue;
    }
    const raw = String(value || "").trim();
    if (!raw) continue;
    if (raw.startsWith("[") && raw.endsWith("]")) {
      try {
        out.push(...normalizeProductTypes(JSON.parse(raw)));
        continue;
      } catch {
        // Fall through to delimiter parsing.
      }
    }
    for (const part of raw
      .split(/\r?\n|,|;/)
      .map((item) => item.trim())
      .filter(Boolean)) {
      if (!out.some((item) => item.toLowerCase() === part.toLowerCase()))
        out.push(part);
    }
  }
  return out;
}

function formatPriceRange(price, listPrice, currentValue) {
  if (typeof currentValue === "string" && currentValue.trim()) {
    // If it contains letters (like "Contact for pricing"), preserve it.
    // If it's just numbers/decimals/ranges, recalculate it.
    const isCustomText = /[a-zA-Z]/.test(currentValue);
    if (isCustomText) {
      return currentValue.trim();
    }
  }
  const sale = Number(price || 0);
  const regular = Number(listPrice || 0);
  if (sale > 0 && regular > sale)
    return `${sale.toFixed(2)} - ${regular.toFixed(2)}`;
  if (sale > 0) return sale.toFixed(2);
  if (regular > 0) return regular.toFixed(2);
  return null;
}

function parseCategoryNameAndId(rawName) {
  const normalized = String(rawName || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!normalized) return { name: "", id: null };
  const idMatch = normalized.match(
    /^(.*?)\(\s*(?:id\s*[:#-]?\s*)?(\d+)\s*\)$/i,
  );
  if (idMatch) {
    const parsedId = Number(idMatch[2]);
    const cleanName = String(idMatch[1] || "")
      .trim()
      .replace(/\s+/g, " ");
    return {
      name: cleanName || normalized,
      id: Number.isFinite(parsedId) && parsedId > 0 ? parsedId : null,
    };
  }
  return { name: normalized, id: null };
}

async function getOrCreateMainCategoryId(rawName) {
  const { name: normalized, id: explicitId } = parseCategoryNameAndId(rawName);
  if (!normalized && !explicitId) return null;
  if (explicitId) {
    const byId = await query(
      "select id from main_categories where id = $1 limit 1",
      [explicitId],
    );
    if (byId.rows[0]) return byId.rows[0].id;
  }
  if (!normalized) return null;
  const exact = await query(
    "select id from main_categories where trim(name) = $1 limit 1",
    [normalized],
  );
  if (exact.rows[0]) return exact.rows[0].id;
  const existing = await query(
    "select id from main_categories where lower(trim(name)) = lower($1) limit 1",
    [normalized],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const inserted = await query(
    "insert into main_categories (name) values ($1) returning id",
    [normalized],
  );
  return inserted.rows[0].id;
}

async function getOrCreateSubcategoryId(mainCategoryId, rawName) {
  const { name: normalized, id: explicitId } = parseCategoryNameAndId(rawName);
  if (!mainCategoryId || (!normalized && !explicitId)) return null;
  if (explicitId) {
    const byId = await query(
      `select id from subcategories
		 where id = $1 and main_category_id = $2
		 limit 1`,
      [explicitId, mainCategoryId],
    );
    if (byId.rows[0]) return byId.rows[0].id;
  }
  if (!normalized) return null;
  const exact = await query(
    `select id from subcategories
		 where main_category_id = $1 and trim(name) = $2
		 limit 1`,
    [mainCategoryId, normalized],
  );
  if (exact.rows[0]) return exact.rows[0].id;
  const existing = await query(
    `select id from subcategories
		 where main_category_id = $1 and lower(trim(name)) = lower($2)
		 limit 1`,
    [mainCategoryId, normalized],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const inserted = await query(
    "insert into subcategories (main_category_id, name) values ($1, $2) returning id",
    [mainCategoryId, normalized],
  );
  return inserted.rows[0].id;
}

async function assignCategoryPath(productId, rawCategory) {
  const segments = splitCategoryPath(rawCategory);
  if (!segments.length) {
    await query(
      "update products set main_category_id = null, subcategory_id = null, category = null where id = $1",
      [productId],
    );
    return;
  }
  const mainName = segments[0];
  const subName = segments.length > 1 ? segments[segments.length - 1] : null;
  const mainCategoryId = await getOrCreateMainCategoryId(mainName);
  const subcategoryId = subName
    ? await getOrCreateSubcategoryId(mainCategoryId, subName)
    : null;
  const cleanMainName = parseCategoryNameAndId(mainName).name || mainName;
  const cleanSubName = subName
    ? parseCategoryNameAndId(subName).name || subName
    : null;
  await query(
    `update products
		 set main_category_id = $1, subcategory_id = $2, category = $3
		 where id = $4`,
    [mainCategoryId, subcategoryId, cleanSubName || cleanMainName, productId],
  );
}

/**
 * Propagate unified rich sections (features, certifications, documents, strong_points)
 * to all other products in the same subcategory.
 */
async function syncSubcategorySections(productId, sections = {}) {
  try {
    const pRes = await query(
      "select subcategory_id, category, product_type, btu_info_image, combinations_info_file, documents, features, strong_points, btu_info_shared, combinations_info_shared, documents_shared, features_shared, strong_points_shared from products where id = $1",
      [productId],
    );
    if (!pRes.rows.length) return;
    const prodRow = pRes.rows[0];
    const subcategoryId = prodRow.subcategory_id;
    const category = prodRow.category;
    const productType = String(prodRow.product_type || "").trim();

    const normalizeScope = (rawScope, sharedFlag) => {
      const s = String(rawScope || "").trim().toLowerCase();
      if (s === "subcategory" || s === "product_type" || s === "product") {
        return s;
      }
      return sharedFlag ? "subcategory" : "product";
    };

    const btuShared =
      sections.btu_info_shared !== undefined
        ? bool(sections.btu_info_shared)
        : prodRow.btu_info_shared !== false;
    const combShared =
      sections.combinations_info_shared !== undefined
        ? bool(sections.combinations_info_shared)
        : prodRow.combinations_info_shared !== false;
    const docsShared =
      sections.documents_shared !== undefined
        ? bool(sections.documents_shared)
        : prodRow.documents_shared !== false;
    const featsShared =
      sections.features_shared !== undefined
        ? bool(sections.features_shared)
        : prodRow.features_shared !== false;
    const spShared =
      sections.strong_points_shared !== undefined
        ? bool(sections.strong_points_shared)
        : prodRow.strong_points_shared !== false;

    const btuScope = normalizeScope(sections.btu_info_scope, btuShared);
    const combScope = normalizeScope(sections.combinations_info_scope, combShared);
    const docsScope = normalizeScope(sections.documents_scope, docsShared);
    const featsScope = normalizeScope(sections.features_scope, featsShared);
    const spScope = normalizeScope(sections.strong_points_scope, spShared);

    const effectiveSections = { ...sections };
    const productTypeSections = {};
    delete effectiveSections.btu_info_shared;
    delete effectiveSections.combinations_info_shared;
    delete effectiveSections.documents_shared;
    delete effectiveSections.features_shared;
    delete effectiveSections.strong_points_shared;
    delete effectiveSections.btu_info_scope;
    delete effectiveSections.combinations_info_scope;
    delete effectiveSections.documents_scope;
    delete effectiveSections.features_scope;
    delete effectiveSections.strong_points_scope;

    if (btuScope === "subcategory") {
      if (
        effectiveSections.btu_info_image === undefined &&
        prodRow.btu_info_image &&
        String(prodRow.btu_info_image).trim()
      ) {
        effectiveSections.btu_info_image = prodRow.btu_info_image;
      }
      if (effectiveSections.btu_info_image !== undefined) {
        effectiveSections.btu_info_shared = true;
      }
    } else if (btuScope === "product_type") {
      const val =
        effectiveSections.btu_info_image !== undefined
          ? effectiveSections.btu_info_image
          : prodRow.btu_info_image;
      delete effectiveSections.btu_info_image;
      if (productType && val !== undefined) {
        productTypeSections.btu_info_image = val;
        productTypeSections.btu_info_shared = false;
      }
    } else {
      delete effectiveSections.btu_info_image;
      if (
        sections.btu_info_shared !== undefined &&
        prodRow.btu_info_image &&
        subcategoryId
      ) {
        await query(
          `update products set btu_info_image = null, updated_at = now()
           where subcategory_id = $1 and id != $2 and btu_info_image = $3 and deleted_at is null`,
          [subcategoryId, productId, prodRow.btu_info_image],
        );
      }
    }

    if (combScope === "subcategory") {
      if (
        effectiveSections.combinations_info_file === undefined &&
        prodRow.combinations_info_file &&
        String(prodRow.combinations_info_file).trim()
      ) {
        effectiveSections.combinations_info_file =
          prodRow.combinations_info_file;
      }
      if (effectiveSections.combinations_info_file !== undefined) {
        effectiveSections.combinations_info_shared = true;
      }
    } else if (combScope === "product_type") {
      const val =
        effectiveSections.combinations_info_file !== undefined
          ? effectiveSections.combinations_info_file
          : prodRow.combinations_info_file;
      delete effectiveSections.combinations_info_file;
      if (productType && val !== undefined) {
        productTypeSections.combinations_info_file = val;
        productTypeSections.combinations_info_shared = false;
      }
    } else {
      delete effectiveSections.combinations_info_file;
      if (
        sections.combinations_info_shared !== undefined &&
        prodRow.combinations_info_file &&
        subcategoryId
      ) {
        await query(
          `update products set combinations_info_file = null, updated_at = now()
           where subcategory_id = $1 and id != $2 and combinations_info_file = $3 and deleted_at is null`,
          [subcategoryId, productId, prodRow.combinations_info_file],
        );
      }
    }

    if (docsScope === "subcategory") {
      if (effectiveSections.documents !== undefined) {
        effectiveSections.documents_shared = true;
      }
    } else if (docsScope === "product_type") {
      const val =
        effectiveSections.documents !== undefined
          ? effectiveSections.documents
          : prodRow.documents;
      delete effectiveSections.documents;
      if (productType && val !== undefined) {
        productTypeSections.documents = val;
        productTypeSections.documents_shared = false;
      }
    } else {
      delete effectiveSections.documents;
    }

    if (featsScope === "subcategory") {
      if (effectiveSections.features !== undefined) {
        effectiveSections.features_shared = true;
      }
    } else if (featsScope === "product_type") {
      const val =
        effectiveSections.features !== undefined
          ? effectiveSections.features
          : prodRow.features;
      delete effectiveSections.features;
      if (productType && val !== undefined) {
        productTypeSections.features = val;
        productTypeSections.features_shared = false;
      }
    } else {
      delete effectiveSections.features;
    }

    if (spScope === "subcategory") {
      if (effectiveSections.strong_points !== undefined) {
        effectiveSections.strong_points_shared = true;
      }
    } else if (spScope === "product_type") {
      const val =
        effectiveSections.strong_points !== undefined
          ? effectiveSections.strong_points
          : prodRow.strong_points;
      delete effectiveSections.strong_points;
      if (productType && val !== undefined) {
        productTypeSections.strong_points = val;
        productTypeSections.strong_points_shared = false;
      }
    } else {
      delete effectiveSections.strong_points;
    }

    const allowedKeys = [
      "features",
      "certifications",
      "documents",
      "strong_points",
      "btu_info_image",
      "combinations_info_file",
      "btu_info_shared",
      "combinations_info_shared",
      "documents_shared",
      "features_shared",
      "strong_points_shared",
    ];
    const sets = [];
    const vals = [];

    for (const key of allowedKeys) {
      if (effectiveSections[key] !== undefined) {
        vals.push(
          typeof effectiveSections[key] === "boolean" ||
            typeof effectiveSections[key] === "string"
            ? effectiveSections[key]
            : effectiveSections[key] === null
              ? null
              : JSON.stringify(effectiveSections[key]),
        );
        sets.push(`${key} = $${vals.length}`);
      }
    }

    if (sets.length) {
      if (subcategoryId) {
        vals.push(subcategoryId);
        vals.push(productId);
        await query(
          `update products set ${sets.join(", ")}, updated_at = now()
           where subcategory_id = $${vals.length - 1} and id != $${vals.length} and deleted_at is null`,
          vals,
        );
      } else if (category) {
        vals.push(category);
        vals.push(productId);
        await query(
          `update products set ${sets.join(", ")}, updated_at = now()
           where category = $${vals.length - 1} and id != $${vals.length} and deleted_at is null`,
          vals,
        );
      }
    }

    // Propagate product-type-scoped file updates to siblings sharing the same product_type
    const ptSets = [];
    const ptVals = [];
    for (const [key, val] of Object.entries(productTypeSections)) {
      ptVals.push(
        typeof val === "boolean" || typeof val === "string"
          ? val
          : val === null
            ? null
            : JSON.stringify(val),
      );
      ptSets.push(`${key} = $${ptVals.length}`);
    }
    if (ptSets.length && productType) {
      if (subcategoryId) {
        ptVals.push(subcategoryId, productType, productId);
        await query(
          `update products set ${ptSets.join(", ")}, updated_at = now()
           where subcategory_id = $${ptVals.length - 2}
             and lower(trim(coalesce(product_type, ''))) = lower(trim($${ptVals.length - 1}))
             and id != $${ptVals.length}
             and deleted_at is null`,
          ptVals,
        );
      } else if (category) {
        ptVals.push(category, productType, productId);
        await query(
          `update products set ${ptSets.join(", ")}, updated_at = now()
           where category = $${ptVals.length - 2}
             and lower(trim(coalesce(product_type, ''))) = lower(trim($${ptVals.length - 1}))
             and id != $${ptVals.length}
             and deleted_at is null`,
          ptVals,
        );
      }
    }

    // If this product itself is missing any subcategory-level section/file (and wasn't explicitly cleared), inherit from siblings
    if (
      sections.btu_info_image !== null &&
      sections.combinations_info_file !== null
    ) {
      await inheritSubcategorySections(productId);
    }
  } catch (err) {
    console.error("Failed to sync subcategory sections:", err);
  }
}

/**
 * If a newly created or imported product has empty sections,
 * inherit non-empty sections from a sibling product in the same subcategory.
 */
async function inheritSubcategorySections(productId) {
  try {
    const pRes = await query(
      "select subcategory_id, category, features, certifications, documents, strong_points, btu_info_image, combinations_info_file, btu_info_shared, combinations_info_shared, documents_shared, features_shared from products where id = $1",
      [productId],
    );
    if (!pRes.rows.length) return;
    const prod = pRes.rows[0];
    const subcatId = prod.subcategory_id;
    if (!subcatId) return;

    const siblingRes = await query(
      `select features, certifications, documents, strong_points, btu_info_image, combinations_info_file,
              btu_info_shared, combinations_info_shared, documents_shared, features_shared
       from products
       where subcategory_id = $1 and id != $2 and deleted_at is null
       order by updated_at desc nulls last, id desc limit 10`,
      [subcatId, productId],
    );
    if (!siblingRes.rows.length) return;

    const updates = [];
    const vals = [];
    const keys = [
      "features",
      "certifications",
      "documents",
      "strong_points",
      "btu_info_image",
      "combinations_info_file",
    ];
    const sharedFlagByKey = {
      features: "features_shared",
      documents: "documents_shared",
      strong_points: "strong_points_shared",
      btu_info_image: "btu_info_shared",
      combinations_info_file: "combinations_info_shared",
    };

    for (const key of keys) {
      const sharedCol = sharedFlagByKey[key];
      if (sharedCol && prod[sharedCol] === false) continue;
      const currentVal = prod[key];
      const isEmpty =
        !currentVal ||
        currentVal === "[]" ||
        String(currentVal).trim().length <= 4;
      if (isEmpty) {
        const siblingWithVal = siblingRes.rows.find(
          (s) =>
            (!sharedCol || s[sharedCol] !== false) &&
            s[key] &&
            s[key] !== "[]" &&
            String(s[key]).trim().length > 4,
        );
        if (siblingWithVal) {
          vals.push(siblingWithVal[key]);
          updates.push(`${key} = $${vals.length}`);
        }
      }
    }

    if (updates.length > 0) {
      vals.push(productId);
      await query(
        `update products set ${updates.join(", ")}, updated_at = now() where id = $${vals.length}`,
        vals,
      );
    }
  } catch (err) {
    console.error("Failed to inherit subcategory sections:", err);
  }
}

/**
 * Synchronize existing products across all subcategories in the database
 * so all products in the same subcategory share unified sections.
 */
async function syncExistingSubcategorySections() {
  try {
    const allowedKeys = [
      "features",
      "certifications",
      "documents",
      "strong_points",
      "btu_info_image",
      "combinations_info_file",
    ];
    const sharedFlagByKey = {
      features: "features_shared",
      documents: "documents_shared",
      strong_points: "strong_points_shared",
      btu_info_image: "btu_info_shared",
      combinations_info_file: "combinations_info_shared",
    };
    for (const key of allowedKeys) {
      const sharedCol = sharedFlagByKey[key];
      const sharedCond = sharedCol
        ? `and coalesce(${sharedCol}, true) = true`
        : "";
      const targetSharedCond = sharedCol
        ? `and coalesce(p.${sharedCol}, true) = true`
        : "";
      await query(`
        update products p
        set ${key} = src.${key}, updated_at = now()
        from (
          select distinct on (subcategory_id) subcategory_id, ${key}
          from products
          where deleted_at is null
            and subcategory_id is not null
            ${sharedCond}
            and ${key} is not null
            and length(trim(${key})) > 4
            and trim(${key}) != '[]'
          order by subcategory_id, updated_at desc nulls last, id desc
        ) src
        where p.subcategory_id = src.subcategory_id
          and p.deleted_at is null
          ${targetSharedCond}
          and (p.${key} is null or length(trim(p.${key})) <= 4 or trim(p.${key}) = '[]')
      `);
    }
  } catch (err) {
    console.error("Failed to sync existing subcategory sections:", err);
  }
}

const productListSelect = `
	select
		p.id, p.product_code, p.sku, p.model, p.name, p.category,
		p.main_category_id, p.subcategory_id,
		p.product_type, p.power, p.product_trait, p.is_accessory,
		p.price, p.list_price, p.old_price, p.price_range,
		p.amount, p.stock, p.in_store, p.btu,
		p.energy_class, p.seer, p.scop, p.warranty_years,
		p.wifi_enabled, p.heating_cooling,
		p.is_featured, p.is_visible, p.sort_order,
		p.image, p.main_image,
		p.short_description, p.description, p.specs,
		p.btu_info_image, p.combinations_info_file,
		p.btu_info_shared, p.combinations_info_shared,
		p.created_at, p.updated_at,
		mc.name as main_category_name,
		sc.name as subcategory_name,
		coalesce(
			(select pi.image_path from product_images pi where pi.product_id = p.id and pi.is_main = true limit 1),
			(select pi.image_path from product_images pi where pi.product_id = p.id order by pi.position, pi.id limit 1),
			p.main_image,
			p.image
		) as display_image
	from products p
	left join subcategories sc on sc.id = p.subcategory_id
	left join main_categories mc on mc.id = coalesce(p.main_category_id, sc.main_category_id)
`;

const productSelect = `
	select p.*,
		mc.name as main_category_name,
		sc.name as subcategory_name,
		sc.tagline as subcategory_tagline,
		sc.short_description as subcategory_short_description,
		sc.short_description_2 as subcategory_short_description_2,
		coalesce(
			(select pi.image_path from product_images pi where pi.product_id = p.id and pi.is_main = true limit 1),
			(select pi.image_path from product_images pi where pi.product_id = p.id order by pi.position, pi.id limit 1),
			p.main_image,
			p.image
		) as display_image,
		(select count(*)::int from product_images pi where pi.product_id = p.id) as image_count,
		coalesce(
			nullif(nullif(p.strong_points, ''), '[]'),
			case when coalesce(p.strong_points_shared, true) = true then
				(select p2.strong_points from products p2 where p2.subcategory_id = p.subcategory_id and p2.deleted_at is null and coalesce(p2.strong_points_shared, true) = true and p2.strong_points is not null and length(trim(p2.strong_points)) > 4 order by p2.updated_at desc nulls last, p2.id desc limit 1)
			else null end
		) as strong_points,
		coalesce(
			nullif(nullif(p.documents, ''), '[]'),
			case when coalesce(p.documents_shared, true) = true then
				(select p2.documents from products p2 where p2.subcategory_id = p.subcategory_id and p2.deleted_at is null and coalesce(p2.documents_shared, true) = true and p2.documents is not null and length(trim(p2.documents)) > 4 order by p2.updated_at desc nulls last, p2.id desc limit 1)
			else null end
		) as documents,
		coalesce(
			nullif(nullif(p.certifications, ''), '[]'),
			(select p2.certifications from products p2 where p2.subcategory_id = p.subcategory_id and p2.deleted_at is null and p2.certifications is not null and length(trim(p2.certifications)) > 4 order by p2.id desc limit 1)
		) as certifications,
		coalesce(
			nullif(nullif(p.features, ''), '[]'),
			case when coalesce(p.features_shared, true) = true then
				(select p2.features from products p2 where p2.subcategory_id = p.subcategory_id and p2.deleted_at is null and coalesce(p2.features_shared, true) = true and p2.features is not null and length(trim(p2.features)) > 4 order by p2.updated_at desc nulls last, p2.id desc limit 1)
			else null end
		) as features,
		p.features as own_features,
		coalesce(
			nullif(trim(p.btu_info_image), ''),
			case when coalesce(p.btu_info_shared, true) = true then
				(select p2.btu_info_image from products p2 where p2.subcategory_id = p.subcategory_id and p2.deleted_at is null and coalesce(p2.btu_info_shared, true) = true and p2.btu_info_image is not null and length(trim(p2.btu_info_image)) > 0 order by p2.updated_at desc nulls last, p2.id desc limit 1)
			else null end
		) as btu_info_image,
		coalesce(
			nullif(trim(p.combinations_info_file), ''),
			case when coalesce(p.combinations_info_shared, true) = true then
				(select p2.combinations_info_file from products p2 where p2.subcategory_id = p.subcategory_id and p2.deleted_at is null and coalesce(p2.combinations_info_shared, true) = true and p2.combinations_info_file is not null and length(trim(p2.combinations_info_file)) > 0 order by p2.updated_at desc nulls last, p2.id desc limit 1)
			else null end
		) as combinations_info_file
	from products p
	left join subcategories sc on sc.id = p.subcategory_id
	left join main_categories mc on mc.id = coalesce(p.main_category_id, sc.main_category_id)
`;

function mapProduct(row) {
  const category =
    row.subcategory_name ||
    row.main_category_name ||
    row.category ||
    "Imported";
  const pathNames = [row.main_category_name, row.subcategory_name].filter(
    Boolean,
  );
  return {
    ...row,
    category,
    main_category: row.main_category_name || category,
    subcategory: row.subcategory_name || null,
    category_path: pathNames,
    category_path_label: pathNames.join(" -> ") || category,
    image: row.display_image || row.image || row.main_image || null,
    imported: Boolean(row.product_code),
    is_featured: Boolean(row.is_featured),
    is_visible: row.is_visible !== false,
  };
}

async function addProductImages(productId, primaryImage, galleryImages = []) {
  const hasExistingMain =
    (
      await query(
        "select id from product_images where product_id = $1 and is_main = true limit 1",
        [productId],
      )
    ).rows.length > 0;

  if (primaryImage) {
    await query(
      "update product_images set is_main = false where product_id = $1",
      [productId],
    );
    const existing = await query(
      "select id from product_images where product_id = $1 and image_path = $2 limit 1",
      [productId, primaryImage],
    );
    if (existing.rows[0]) {
      await query(
        "update product_images set is_main = true, position = 0, updated_at = now() where id = $1",
        [existing.rows[0].id],
      );
    } else {
      await query(
        "insert into product_images (product_id, image_path, is_main, position) values ($1, $2, true, 0)",
        [productId, primaryImage],
      );
    }
  }

  const maxPosResult = await query(
    "select max(position) as max_pos from product_images where product_id = $1",
    [productId],
  );
  let startPos = (maxPosResult.rows[0]?.max_pos ?? 0) + 1;

  for (let index = 0; index < galleryImages.length; index += 1) {
    const image = galleryImages[index];
    if (!image || image === primaryImage) continue;
    const existing = await query(
      "select id from product_images where product_id = $1 and image_path = $2 limit 1",
      [productId, image],
    );
    const shouldBeMain = !primaryImage && !hasExistingMain && index === 0;
    if (existing.rows[0]) {
      await query(
        "update product_images set position = $1, is_main = coalesce($2, is_main), updated_at = now() where id = $3",
        [startPos++, shouldBeMain ? true : null, existing.rows[0].id],
      );
    } else {
      await query(
        "insert into product_images (product_id, image_path, is_main, position) values ($1, $2, $3, $4)",
        [productId, image, shouldBeMain, startPos++],
      );
    }
  }
}

router.post("/auth/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      throw new HttpError(400, "Email and password required");
    const result = await query(
      `select users.*, roles.name as role, 'user' as type
			 from users
			 left join roles on roles.id = users.role_id
			 where users.email = $1 and users.deleted_at is null
			 limit 1`,
      [email],
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password ?? ""))) {
      throw new HttpError(401, "Invalid credentials");
    }
    res.json({ token: signToken(user), user: sanitizeUser(user) });
  } catch (error) {
    next(error);
  }
});

router.get("/auth/me", authRequired, (req, res) => {
  res.json({
    id: req.user.id,
    email: req.user.email,
    name: req.user.name,
    role: req.user.role,
  });
});

router.post(
  "/auth/create-admin",
  authRequired,
  requireRoles("admin"),
  async (req, res, next) => {
    try {
      const { name, email, password } = req.body;
      if (!name || !email || !password)
        throw new HttpError(400, "All fields required");
      const role = await query(
        "select id from roles where name = 'admin' limit 1",
      );
      const passwordHash = await bcrypt.hash(password, 10);
      await query(
        `insert into users (name, email, password, role_id)
			 values ($1, $2, $3, $4)`,
        [name, email, passwordHash, role.rows[0]?.id ?? null],
      );
      res.json({ message: "Admin created" });
    } catch (error) {
      next(error);
    }
  },
);

const MIRRORED_MAIN_CATEGORY_PAIRS = [["MINI VRF", "MINI VRF GMV5"]];

async function getMirroredSubcategoryMap() {
  const [mainRes, subRes, customMirrorsRes] = await Promise.all([
    query("select id, name from main_categories"),
    query("select id, name, main_category_id from subcategories"),
    query(
      "select source_subcategory_id, target_subcategory_id, bidirectional from subcategory_mirrors",
    ).catch(() => ({ rows: [] })),
  ]);
  const mainByNorm = new Map();
  const mainById = new Map();
  for (const m of mainRes.rows) {
    const entry = {
      id: Number(m.id),
      name: m.name,
    };
    mainById.set(entry.id, entry);
    mainByNorm.set(
      String(m.name || "")
        .trim()
        .toUpperCase(),
      entry,
    );
  }
  const subsByMainId = new Map();
  const subById = new Map();
  for (const s of subRes.rows) {
    const mid = Number(s.main_category_id);
    const subEntry = {
      id: Number(s.id),
      name: s.name,
      mainId: mid,
      mainName: mainById.get(mid)?.name || "",
      norm: String(s.name || "")
        .trim()
        .toLowerCase(),
    };
    subById.set(subEntry.id, subEntry);
    if (!subsByMainId.has(mid)) subsByMainId.set(mid, []);
    subsByMainId.get(mid).push(subEntry);
  }

  const mirrorMap = new Map();
  const addLink = (fromSubId, target) => {
    if (!fromSubId || !target?.subId || fromSubId === target.subId) return;
    if (!mirrorMap.has(fromSubId)) mirrorMap.set(fromSubId, []);
    const list = mirrorMap.get(fromSubId);
    if (!list.some((x) => x.subId === target.subId)) list.push(target);
  };

  for (const [nameA, nameB] of MIRRORED_MAIN_CATEGORY_PAIRS) {
    const mainA = mainByNorm.get(nameA.toUpperCase());
    const mainB = mainByNorm.get(nameB.toUpperCase());
    if (!mainA || !mainB) continue;
    const subsA = subsByMainId.get(mainA.id) || [];
    const subsB = subsByMainId.get(mainB.id) || [];
    for (const sa of subsA) {
      const sb = subsB.find((x) => x.norm === sa.norm);
      if (!sb) continue;
      addLink(sa.id, {
        subId: sb.id,
        subName: sb.name,
        mainId: mainB.id,
        mainName: mainB.name,
      });
      addLink(sb.id, {
        subId: sa.id,
        subName: sa.name,
        mainId: mainA.id,
        mainName: mainA.name,
      });
    }
  }

  for (const rule of customMirrorsRes.rows || []) {
    const src = subById.get(Number(rule.source_subcategory_id));
    const dst = subById.get(Number(rule.target_subcategory_id));
    if (!src || !dst) continue;
    addLink(src.id, {
      subId: dst.id,
      subName: dst.name,
      mainId: dst.mainId,
      mainName: dst.mainName,
    });
    if (rule.bidirectional !== false) {
      addLink(dst.id, {
        subId: src.id,
        subName: src.name,
        mainId: src.mainId,
        mainName: src.mainName,
      });
    }
  }
  return mirrorMap;
}

router.get("/web/products", async (req, res, next) => {
  try {
    const params = [];
    const includeHidden = String(req.query.includeHidden || "") === "1";
    const includeAccessories =
      String(req.query.includeAccessories || "") === "1";
    const accessoriesOnly = String(req.query.accessoriesOnly || "") === "1";
    const mirrorMap = includeHidden
      ? new Map()
      : await getMirroredSubcategoryMap();
    const where = ["p.deleted_at is null"];
    if (accessoriesOnly) {
      where.push("coalesce(p.is_accessory, false) = true");
    } else if (!includeAccessories) {
      where.push("coalesce(p.is_accessory, false) = false");
    }
    if (!includeHidden) {
      where.push("p.is_visible = true");
    }
    if (req.query.category) {
      params.push(String(req.query.category));
      where.push("coalesce(sc.name, mc.name, p.category) = $" + params.length);
    }
    if (req.query.subcategory_id) {
      const subId = Number(req.query.subcategory_id);
      if (Number.isFinite(subId) && subId > 0) {
        const linkedSubIds = [
          subId,
          ...(mirrorMap.get(subId) || []).map((m) => m.subId),
        ];
        params.push(linkedSubIds);
        where.push("p.subcategory_id = any($" + params.length + "::bigint[])");
      }
    }
    const selectClause = includeHidden ? productSelect : productListSelect;
    const result = await query(
      `${selectClause}
			 where ${where.join(" and ")}
			 order by p.sort_order asc, p.created_at desc`,
      params,
    );
    let rows = result.rows.map(mapProduct);
    if (!includeHidden && mirrorMap.size > 0 && !req.query.subcategory_id) {
      const mirroredRows = [];
      for (const row of rows) {
        const mirrors = mirrorMap.get(Number(row.subcategory_id)) || [];
        for (const m of mirrors) {
          mirroredRows.push({
            ...row,
            main_category_id: m.mainId,
            main_category_name: m.mainName,
            main_category: m.mainName,
            subcategory_id: m.subId,
            subcategory_name: m.subName,
            subcategory: m.subName,
            category: m.subName,
            category_path: [m.mainName, m.subName],
            category_path_label: `${m.mainName} -> ${m.subName}`,
            is_mirrored: true,
          });
        }
      }
      if (mirroredRows.length) {
        rows = [...rows, ...mirroredRows];
      }
    }
    if (req.query.main_category) {
      const value = String(req.query.main_category).toUpperCase();
      rows = rows.filter(
        (row) => String(row.main_category || "").toUpperCase() === value,
      );
    }
    if (req.query.subcategory) {
      const value = String(req.query.subcategory).toUpperCase();
      rows = rows.filter(
        (row) =>
          String(row.subcategory || row.category || "").toUpperCase() === value,
      );
    }
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

router.get("/web/products/categories", async (_req, res, next) => {
  try {
    const result = await query(
      `${productSelect}
			 where p.deleted_at is null and p.is_visible = true and coalesce(p.is_accessory, false) = false
			 order by coalesce(sc.name, mc.name, p.category) asc`,
    );
    res.json([
      ...new Set(
        result.rows.map((row) => mapProduct(row).category).filter(Boolean),
      ),
    ]);
  } catch (error) {
    next(error);
  }
});

let categorySchemaReadyPromise = null;
function ensureWebCategorySchema() {
  if (!categorySchemaReadyPromise) {
    const alters = [
      "alter table main_categories add column if not exists sort_order integer not null default 0",
      "alter table main_categories add column if not exists is_special boolean not null default false",
      "alter table main_categories add column if not exists is_header boolean not null default false",
      "alter table main_categories add column if not exists is_horizontal boolean not null default false",
      "alter table main_categories add column if not exists is_stacked boolean not null default false",
      "alter table main_categories add column if not exists tree_type varchar(50) not null default 'residential_gas'",
      "alter table subcategories add column if not exists tagline varchar(255)",
      "alter table subcategories add column if not exists short_description text",
      "alter table subcategories add column if not exists short_description_2 text",
      "alter table subcategories add column if not exists image varchar(500)",
      "alter table subcategories add column if not exists is_special boolean not null default false",
      "alter table subcategories add column if not exists is_header boolean not null default false",
      "alter table subcategories add column if not exists sort_order integer not null default 0",
      "alter table products add column if not exists is_visible boolean not null default true",
      "alter table products add column if not exists strong_points text",
      "alter table products add column if not exists documents text",
      "alter table products add column if not exists certifications text",
      "alter table products alter column energy_class type varchar(50)",
      "alter table products alter column seer type varchar(50)",
      "alter table products alter column scop type varchar(50)",
      "alter table products add column if not exists product_type varchar(150)",
      "alter table products add column if not exists power varchar(100)",
      "alter table products add column if not exists product_trait varchar(150)",
      "alter table products add column if not exists is_accessory boolean not null default false",
      "alter table product_images add column if not exists linked_accessory_id bigint",
      "alter table product_images add column if not exists linked_label varchar(150)",
      "alter table products add column if not exists btu_info_image varchar(500)",
      "alter table products add column if not exists combinations_info_file varchar(500)",
      "alter table products add column if not exists btu_info_shared boolean not null default true",
      "alter table products add column if not exists combinations_info_shared boolean not null default true",
      "alter table products add column if not exists documents_shared boolean not null default true",
      "alter table products add column if not exists features_shared boolean not null default true",
      "alter table products add column if not exists strong_points_shared boolean not null default true",
      "select setval(pg_get_serial_sequence('products', 'id'), greatest(coalesce((select max(id) from products), 1), 1), (select count(*) > 0 from products))",
      "select setval(pg_get_serial_sequence('product_images', 'id'), greatest(coalesce((select max(id) from product_images), 1), 1), (select count(*) > 0 from product_images))",
      "select setval(pg_get_serial_sequence('main_categories', 'id'), greatest(coalesce((select max(id) from main_categories), 1), 1), (select count(*) > 0 from main_categories))",
      "select setval(pg_get_serial_sequence('subcategories', 'id'), greatest(coalesce((select max(id) from subcategories), 1), 1), (select count(*) > 0 from subcategories))",
      "create index if not exists idx_products_subcat_visible on products (subcategory_id, deleted_at, is_visible)",
      "create index if not exists idx_products_maincat_visible on products (main_category_id, deleted_at, is_visible)",
      "create index if not exists idx_product_images_prod_main_pos on product_images (product_id, is_main, position, id)",
      `create table if not exists subcategory_mirrors (
        id serial primary key,
        source_subcategory_id bigint not null,
        target_subcategory_id bigint not null,
        bidirectional boolean not null default true,
        created_at timestamptz not null default now(),
        unique (source_subcategory_id, target_subcategory_id)
      )`,
    ];
    categorySchemaReadyPromise = (async () => {
      for (const sql of alters) {
        try {
          await query(sql);
        } catch (err) {
          console.warn("[web] Schema alter warning:", err.message);
        }
      }
      await syncExistingSubcategorySections();
    })();
  }
  return categorySchemaReadyPromise;
}
ensureWebCategorySchema();

router.get(
  "/web/subcategories/mirrors",
  ...adminOnly,
  async (_req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const result = await query(
        `select sm.id,
              sm.source_subcategory_id,
              sm.target_subcategory_id,
              sm.bidirectional,
              s1.name as source_subcategory_name,
              m1.name as source_main_category_name,
              s2.name as target_subcategory_name,
              m2.name as target_main_category_name
       from subcategory_mirrors sm
       join subcategories s1 on s1.id = sm.source_subcategory_id
       join main_categories m1 on m1.id = s1.main_category_id
       join subcategories s2 on s2.id = sm.target_subcategory_id
       join main_categories m2 on m2.id = s2.main_category_id
       order by sm.id desc`,
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/web/subcategories/mirrors",
  ...adminOnly,
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const sourceId = Number(req.body.source_subcategory_id);
      const targetId = Number(req.body.target_subcategory_id);
      const bidirectional =
        req.body.bidirectional !== undefined
          ? bool(req.body.bidirectional)
          : true;
      if (
        !Number.isFinite(sourceId) ||
        !Number.isFinite(targetId) ||
        sourceId <= 0 ||
        targetId <= 0
      ) {
        throw new HttpError(400, "Zgjidhni të dyja nënkategoritë");
      }
      if (sourceId === targetId) {
        throw new HttpError(
          400,
          "Nënkategoria burim dhe destinacion duhet të jenë të ndryshme",
        );
      }
      const result = await query(
        `insert into subcategory_mirrors (source_subcategory_id, target_subcategory_id, bidirectional)
       values ($1, $2, $3)
       on conflict (source_subcategory_id, target_subcategory_id)
       do update set bidirectional = excluded.bidirectional
       returning *`,
        [sourceId, targetId, bidirectional],
      );
      res.json({
        message: "Rregulli i pasqyrimit u ruajt",
        mirror: result.rows[0],
      });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/web/subcategories/mirrors/:id",
  ...adminOnly,
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      await query("delete from subcategory_mirrors where id = $1", [
        Number(req.params.id),
      ]);
      res.json({ message: "Rregulli i pasqyrimit u fshi" });
    } catch (error) {
      next(error);
    }
  },
);

router.get("/web/products/category-tree", async (req, res, next) => {
  try {
    await ensureWebCategorySchema();
    const includeEmpty = String(req.query.includeEmpty || "") === "1";
    const cacheKey = `category-tree:${includeEmpty ? "1" : "0"}`;
    const cached = getWebCache(cacheKey);
    if (cached) return res.json(cached);
    const [mainRows, subRows, countsRows, mirrorMap] = await Promise.all([
      query(
        "select id, name, sort_order, is_special, is_header, is_horizontal, is_stacked, tree_type from main_categories order by sort_order asc, id asc",
      ),
      query(
        "select id, name, main_category_id, tagline, short_description, short_description_2, is_special, is_header, sort_order, image from subcategories order by sort_order asc, id asc",
      ),
      query(
        `select main_category_id, subcategory_id, count(*)::int as total
				 from products
				 where deleted_at is null and is_visible = true and coalesce(is_accessory, false) = false
				 group by main_category_id, subcategory_id`,
      ),
      getMirroredSubcategoryMap(),
    ]);
    const mainCounts = new Map();
    const subCounts = new Map();
    for (const row of countsRows.rows) {
      if (row.main_category_id)
        mainCounts.set(
          Number(row.main_category_id),
          (mainCounts.get(Number(row.main_category_id)) || 0) + row.total,
        );
      if (row.subcategory_id) {
        const sid = Number(row.subcategory_id);
        subCounts.set(sid, (subCounts.get(sid) || 0) + row.total);
        const mirrors = mirrorMap.get(sid) || [];
        for (const m of mirrors) {
          subCounts.set(m.subId, (subCounts.get(m.subId) || 0) + row.total);
          mainCounts.set(m.mainId, (mainCounts.get(m.mainId) || 0) + row.total);
        }
      }
    }
    const nodes = new Map(
      mainRows.rows.map((row) => [
        Number(row.id),
        {
          id: Number(row.id),
          name: row.name,
          sort_order: Number(row.sort_order || 0),
          is_special: Boolean(row.is_special),
          is_header: Boolean(row.is_header),
          is_horizontal: Boolean(row.is_horizontal),
          is_stacked: Boolean(row.is_stacked),
          tree_type: row.tree_type || "residential_gas",
          parent_id: 0,
          type: "main",
          product_count: mainCounts.get(Number(row.id)) || 0,
          children: [],
        },
      ]),
    );
    for (const row of subRows.rows) {
      const mainId = Number(row.main_category_id || 0);
      if (!nodes.has(mainId)) continue;
      const child = {
        id: Number(row.id),
        name: row.name,
        parent_id: mainId,
        main_category_id: mainId,
        type: "sub",
        tagline: row.tagline || null,
        short_description: row.short_description || null,
        short_description_2: row.short_description_2 || null,
        is_special: Boolean(row.is_special),
        is_header: Boolean(row.is_header),
        sort_order: Number(row.sort_order || 0),
        image: row.image || null,
        product_count: subCounts.get(Number(row.id)) || 0,
        children: [],
      };
      if (includeEmpty || child.product_count > 0 || child.is_header)
        nodes.get(mainId).children.push(child);
    }
    const payload = [...nodes.values()].filter(
      (node) =>
        includeEmpty ||
        node.product_count > 0 ||
        node.children.length ||
        node.is_header,
    );
    setWebCache(cacheKey, payload);
    res.json(payload);
  } catch (error) {
    next(error);
  }
});

async function getProductImagesWithLinks(productId) {
  const res = await query(
    `select pi.id, pi.image_path, pi.is_main, pi.position, pi.image_path as image,
            pi.linked_accessory_id, pi.linked_label,
            lp.name as linked_accessory_name
     from product_images pi
     left join products lp on lp.id = pi.linked_accessory_id and lp.deleted_at is null
     where pi.product_id = $1
     order by pi.position asc, pi.id asc`,
    [productId],
  );
  return res.rows;
}

router.get("/web/products/:id", async (req, res, next) => {
  try {
    const productId = Number(req.params.id) || req.params.id;
    const [base, imagesRows, prices, options, features] = await Promise.all([
      query(`${productSelect} where p.id = $1 and p.deleted_at is null`, [
        productId,
      ]),
      getProductImagesWithLinks(productId),
      query(
        "select pp.usergroup_id, pp.lower_limit, pp.price, ug.name as usergroup_name from product_prices pp left join user_groups ug on ug.id = pp.usergroup_id where pp.product_id = $1 order by pp.lower_limit asc",
        [productId],
      ),
      query(
        "select po.id, o.name as option_name, po.variant_id, ov.name as variant_name from product_options po join options o on o.id = po.option_id join option_variants ov on ov.id = po.variant_id where po.product_id = $1 order by o.name, ov.name",
        [productId],
      ),
      query(
        "select pfv.id, f.name as feature_name, pfv.variant_id, fv.name as variant_name from product_feature_values pfv join features f on f.id = pfv.feature_id join feature_variants fv on fv.id = pfv.variant_id where pfv.product_id = $1 order by f.name, fv.name",
        [productId],
      ),
    ]);
    if (!base.rows[0]) throw notFound();
    const productImages = imagesRows.length
      ? imagesRows
      : base.rows[0].display_image
        ? [
            {
              id: "main",
              image_path: base.rows[0].display_image,
              image: base.rows[0].display_image,
              is_main: true,
              position: 0,
            },
          ]
        : [];
    res.json({
      ...mapProduct(base.rows[0]),
      images: productImages,
      prices: prices.rows,
      options: options.rows,
      feature_values: features.rows,
    });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/web/products/categories",
  ...adminOnly,
  upload.single("image"),
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const name = String(req.body?.name || "").trim();
      const parentId = numberOrNull(req.body?.parent_id);
      if (!name) throw new HttpError(400, "Category name is required");
      const image = req.file
        ? productAssetPath(req.file)
        : req.body?.image
          ? String(req.body.image).trim()
          : null;
      if (parentId) {
        const result = await query(
          `insert into subcategories (main_category_id, name, tagline, short_description, short_description_2, is_special, is_header, sort_order, image)
				 values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
				 returning *`,
          [
            parentId,
            name,
            req.body.tagline || null,
            req.body.short_description || null,
            req.body.short_description_2 || null,
            bool(req.body.is_special),
            bool(req.body.is_header),
            Number(req.body.sort_order || 0),
            image,
          ],
        );
        return res.json({
          message: "Category saved",
          category: { ...result.rows[0], parent_id: parentId, type: "sub" },
        });
      }
      const treeType = String(req.body?.tree_type || "residential_gas");
      const result = await query(
        "insert into main_categories (name, sort_order, is_special, is_header, is_horizontal, is_stacked, tree_type) values ($1, $2, $3, $4, $5, $6, $7) returning *",
        [
          name,
          Number(req.body.sort_order || 0),
          bool(req.body.is_special),
          bool(req.body.is_header),
          bool(req.body.is_horizontal),
          bool(req.body.is_stacked),
          treeType,
        ],
      );
      res.json({
        message: "Category saved",
        category: { ...result.rows[0], parent_id: 0, type: "main" },
      });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/products/categories/:id",
  ...adminOnly,
  upload.single("image"),
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const id = Number(req.params.id);
      const name = String(req.body?.name || "").trim();
      const isSub = String(req.body?.type || "").toLowerCase() === "sub";
      if (!id || !name)
        throw new HttpError(400, "Category id and name are required");
      if (isSub) {
        const mainCategoryId = numberOrNull(req.body.main_category_id);
        const hasNewFile = Boolean(req.file);
        const newImage = hasNewFile
          ? productAssetPath(req.file)
          : req.body?.image !== undefined
            ? req.body.image || null
            : undefined;
        if (newImage !== undefined) {
          await query(
            `update subcategories
					 set name = $1, main_category_id = $2, tagline = $3, short_description = $4, short_description_2 = $5,
					     is_special = $6, is_header = $7, sort_order = $8, image = $9, updated_at = now()
					 where id = $10`,
            [
              name,
              mainCategoryId,
              req.body.tagline || null,
              req.body.short_description || null,
              req.body.short_description_2 || null,
              bool(req.body.is_special),
              bool(req.body.is_header),
              Number(req.body.sort_order || 0),
              newImage,
              id,
            ],
          );
        } else {
          await query(
            `update subcategories
					 set name = $1, main_category_id = $2, tagline = $3, short_description = $4, short_description_2 = $5,
					     is_special = $6, is_header = $7, sort_order = $8, updated_at = now()
					 where id = $9`,
            [
              name,
              mainCategoryId,
              req.body.tagline || null,
              req.body.short_description || null,
              req.body.short_description_2 || null,
              bool(req.body.is_special),
              bool(req.body.is_header),
              Number(req.body.sort_order || 0),
              id,
            ],
          );
        }
        await query(
          "update products set category = $1 where subcategory_id = $2",
          [name, id],
        );
        return res.json({
          message: "Category updated",
          category: {
            id,
            name,
            parent_id: mainCategoryId,
            main_category_id: mainCategoryId,
            short_description_2: req.body.short_description_2 || null,
            image: newImage,
            type: "sub",
          },
        });
      }
      const treeType = String(req.body?.tree_type || "residential_gas");
      await query(
        "update main_categories set name = $1, sort_order = $2, is_special = $3, is_header = $4, is_horizontal = $5, is_stacked = $6, tree_type = $7, updated_at = now() where id = $8",
        [
          name,
          Number(req.body.sort_order || 0),
          bool(req.body.is_special),
          bool(req.body.is_header),
          bool(req.body.is_horizontal),
          bool(req.body.is_stacked),
          treeType,
          id,
        ],
      );
      res.json({
        message: "Category updated",
        category: {
          id,
          name,
          parent_id: 0,
          is_header: bool(req.body.is_header),
          is_horizontal: bool(req.body.is_horizontal),
          is_stacked: bool(req.body.is_stacked),
          tree_type: treeType,
          type: "main",
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/web/products/categories/:id",
  ...adminOnly,
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (
        String(req.query.type || req.body?.type || "").toLowerCase() === "sub"
      ) {
        await query(
          "update products set subcategory_id = null where subcategory_id = $1",
          [id],
        );
        await query("delete from subcategories where id = $1", [id]);
        return res.json({ message: "Subcategory deleted", deleted_ids: [id] });
      }
      await transaction(async (client) => {
        await client.query(
          "update products set main_category_id = null, subcategory_id = null where main_category_id = $1",
          [id],
        );
        await client.query(
          "delete from subcategories where main_category_id = $1",
          [id],
        );
        await client.query("delete from main_categories where id = $1", [id]);
      });
      res.json({ message: "Main category deleted", deleted_ids: [id] });
    } catch (error) {
      next(error);
    }
  },
);

async function ensureUniqueSku(candidateSku, excludeProductId = null) {
  const base = String(candidateSku || "").trim() || `WEB-${Date.now()}`;
  let sku = base;
  let counter = 1;
  while (true) {
    const check = excludeProductId
      ? await query(
          "select id from products where sku = $1 and id <> $2 limit 1",
          [sku, excludeProductId],
        )
      : await query("select id from products where sku = $1 limit 1", [sku]);
    if (!check.rows.length) return sku;
    sku = `${base}-${counter++}`;
  }
}

router.post(
  "/web/products",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "images", maxCount: 20 },
    { name: "btu_info_image", maxCount: 1 },
    { name: "combinations_info_file", maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const primaryImage =
        productAssetPath(req.files?.image?.[0]) ||
        productAssetPath(req.files?.images?.[0]);
      const btuInfoImage =
        productAssetPath(req.files?.btu_info_image?.[0]) || null;
      const combinationsInfoFile =
        productAssetPath(req.files?.combinations_info_file?.[0]) || null;
      const gallery = (req.files?.images || [])
        .map(productAssetPath)
        .filter(Boolean);
      const price = Number(req.body.price || 0);
      const listPrice = Number(req.body.list_price || 0);
      const stockAmount = Number(req.body.amount ?? req.body.stock ?? 0);
      const uniqueSku = await ensureUniqueSku(
        req.body.product_code || req.body.sku || `WEB-${Date.now()}`,
      );
      const btuInfoShared =
        req.body.btu_info_shared !== undefined
          ? bool(req.body.btu_info_shared)
          : true;
      const combinationsInfoShared =
        req.body.combinations_info_shared !== undefined
          ? bool(req.body.combinations_info_shared)
          : true;
      const documentsShared =
        req.body.documents_shared !== undefined
          ? bool(req.body.documents_shared)
          : true;
      const featuresShared =
        req.body.features_shared !== undefined
          ? bool(req.body.features_shared)
          : true;
      const strongPointsShared =
        req.body.strong_points_shared !== undefined
          ? bool(req.body.strong_points_shared)
          : true;
      const isAccessory = bool(req.body.is_accessory);
      const result = await query(
        `insert into products
			 (product_code, sku, name, category, product_type, power, product_trait, is_accessory, btu_info_image, combinations_info_file,
			  btu_info_shared, combinations_info_shared, documents_shared, features_shared, strong_points_shared,
			  description, short_description, specs, features,
			  strong_points, documents, certifications, price_range,
			  is_featured, is_visible, image, main_image, price, list_price, old_price, amount, stock, tracking, exceptions_type)
			 values ($1, $2, $3, $4, $5, $6, $29, $30, $7, $8, $25, $26, $27, $28, $31, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $19, $20, $21, $21, $22::numeric, $22::int, $23, $24)
			 returning id`,
        [
          req.body.product_code || null,
          uniqueSku,
          req.body.name,
          req.body.category || null,
          String(req.body.product_type || "").trim() || null,
          String(req.body.power || "").trim() || null,
          btuInfoImage,
          combinationsInfoFile,
          req.body.description || null,
          req.body.short_description || req.body.description || null,
          req.body.specs || null,
          req.body.features || null,
          req.body.strong_points || null,
          req.body.documents || null,
          req.body.certifications || null,
          formatPriceRange(price, listPrice, req.body.price_range),
          bool(req.body.is_featured),
          req.body.is_visible !== undefined ? bool(req.body.is_visible) : true,
          primaryImage,
          price,
          listPrice,
          stockAmount,
          req.body.tracking || "B",
          req.body.exceptions_type || "A",
          btuInfoShared,
          combinationsInfoShared,
          documentsShared,
          featuresShared,
          String(req.body.product_trait || "").trim() || null,
          isAccessory,
          strongPointsShared,
        ],
      );
      if (req.body.category)
        await assignCategoryPath(result.rows[0].id, req.body.category);
      await addProductImages(result.rows[0].id, primaryImage, gallery);

      const hasSections =
        req.body.features ||
        req.body.strong_points ||
        req.body.documents ||
        req.body.certifications ||
        btuInfoImage ||
        combinationsInfoFile;
      if (hasSections) {
        await syncSubcategorySections(result.rows[0].id, {
          features: req.body.features,
          strong_points: req.body.strong_points,
          documents: req.body.documents,
          certifications: req.body.certifications,
          btu_info_image: btuInfoImage || undefined,
          combinations_info_file: combinationsInfoFile || undefined,
          btu_info_shared: btuInfoShared,
          combinations_info_shared: combinationsInfoShared,
          documents_shared: documentsShared,
          features_shared: featuresShared,
          btu_info_scope: req.body.btu_info_scope,
          combinations_info_scope: req.body.combinations_info_scope,
          documents_scope: req.body.documents_scope,
          features_scope: req.body.features_scope,
          strong_points_scope: req.body.strong_points_scope,
          strong_points_shared:
            req.body.strong_points_shared !== undefined
              ? bool(req.body.strong_points_shared)
              : true,
        });
      } else {
        await inheritSubcategorySections(result.rows[0].id);
      }

      res.json({ id: result.rows[0].id, message: "Product created" });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/products/:id",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "images", maxCount: 20 },
    { name: "btu_info_image", maxCount: 1 },
    { name: "combinations_info_file", maxCount: 1 },
  ]),
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const primaryImage =
        productAssetPath(req.files?.image?.[0]) ||
        productAssetPath(req.files?.images?.[0]);
      const btuInfoImage = productAssetPath(req.files?.btu_info_image?.[0]);
      const combinationsInfoFile = productAssetPath(
        req.files?.combinations_info_file?.[0],
      );
      const gallery = (req.files?.images || [])
        .map(productAssetPath)
        .filter(Boolean);
      const price = Number(req.body.price || 0);
      const listPrice = Number(req.body.list_price || 0);
      const uniqueSku = await ensureUniqueSku(
        req.body.product_code || req.body.sku || `WEB-${req.params.id}`,
        req.params.id,
      );
      const fields = {
        product_code: req.body.product_code || null,
        sku: uniqueSku,
        name: req.body.name,
        category: req.body.category || null,
        product_type:
          req.body.product_type !== undefined
            ? String(req.body.product_type || "").trim() || null
            : undefined,
        power:
          req.body.power !== undefined
            ? String(req.body.power || "").trim() || null
            : undefined,
        product_trait:
          req.body.product_trait !== undefined
            ? String(req.body.product_trait || "").trim() || null
            : undefined,
        is_accessory:
          req.body.is_accessory !== undefined
            ? bool(req.body.is_accessory)
            : undefined,
        description: req.body.description || null,
        short_description:
          req.body.short_description || req.body.description || null,
        specs:
          req.body.specs !== undefined ? req.body.specs || null : undefined,
        features:
          req.body.features !== undefined
            ? req.body.features || null
            : undefined,
        strong_points:
          req.body.strong_points !== undefined
            ? req.body.strong_points || null
            : undefined,
        documents:
          req.body.documents !== undefined
            ? req.body.documents || null
            : undefined,
        certifications:
          req.body.certifications !== undefined
            ? req.body.certifications || null
            : undefined,
        price_range: formatPriceRange(price, listPrice, req.body.price_range),
        is_featured: bool(req.body.is_featured),
        is_visible:
          req.body.is_visible !== undefined
            ? bool(req.body.is_visible)
            : undefined,
        price,
        list_price: listPrice,
        old_price: listPrice,
        amount: Number(req.body.amount ?? req.body.stock ?? 0),
        stock: Number(req.body.amount ?? req.body.stock ?? 0),
        tracking: req.body.tracking || "B",
        exceptions_type: req.body.exceptions_type || "A",
        btu_info_shared:
          req.body.btu_info_shared !== undefined
            ? bool(req.body.btu_info_shared)
            : undefined,
        combinations_info_shared:
          req.body.combinations_info_shared !== undefined
            ? bool(req.body.combinations_info_shared)
            : undefined,
        documents_shared:
          req.body.documents_shared !== undefined
            ? bool(req.body.documents_shared)
            : undefined,
        features_shared:
          req.body.features_shared !== undefined
            ? bool(req.body.features_shared)
            : undefined,
        strong_points_shared:
          req.body.strong_points_shared !== undefined
            ? bool(req.body.strong_points_shared)
            : undefined,
      };
      if (primaryImage) {
        fields.image = primaryImage;
        fields.main_image = primaryImage;
      } else if (
        bool(req.body.remove_image) ||
        bool(req.body.remove_main_image)
      ) {
        fields.image = null;
        fields.main_image = null;
      }
      if (btuInfoImage) {
        fields.btu_info_image = btuInfoImage;
      } else if (bool(req.body.remove_btu_info_image)) {
        fields.btu_info_image = null;
      }
      if (combinationsInfoFile) {
        fields.combinations_info_file = combinationsInfoFile;
      } else if (bool(req.body.remove_combinations_info_file)) {
        fields.combinations_info_file = null;
      }
      const entries = Object.entries(fields).filter(
        ([, value]) => value !== undefined,
      );
      await query(
        `update products set ${entries.map(([key], index) => `${key} = $${index + 1}`).join(", ")}, updated_at = now()
			 where id = $${entries.length + 1} and deleted_at is null`,
        [...entries.map(([, value]) => value), req.params.id],
      );
      if (req.body.category)
        await assignCategoryPath(req.params.id, req.body.category);
      if (primaryImage || gallery.length) {
        await addProductImages(req.params.id, primaryImage, gallery);
      }

      await syncSubcategorySections(req.params.id, {
        features: fields.features,
        strong_points: fields.strong_points,
        documents: fields.documents,
        certifications: fields.certifications,
        btu_info_image: fields.btu_info_image,
        combinations_info_file: fields.combinations_info_file,
        btu_info_shared: fields.btu_info_shared,
        combinations_info_shared: fields.combinations_info_shared,
        documents_shared: fields.documents_shared,
        features_shared: fields.features_shared,
        btu_info_scope: req.body.btu_info_scope,
        combinations_info_scope: req.body.combinations_info_scope,
        documents_scope: req.body.documents_scope,
        features_scope: req.body.features_scope,
        strong_points_scope: req.body.strong_points_scope,
        strong_points_shared: fields.strong_points_shared,
      });

      res.json({ message: "Product updated" });
    } catch (error) {
      next(error);
    }
  },
);

router.delete("/web/products/:id", ...adminOnly, async (req, res, next) => {
  try {
    await query(
      "update products set deleted_at = now(), updated_at = now() where id = $1",
      [req.params.id],
    );
    res.json({ message: "Deleted" });
  } catch (error) {
    next(error);
  }
});

router.get("/web/products/:id/images", async (req, res, next) => {
  try {
    const productId = Number(req.params.id);
    const [prodRes, imagesRows] = await Promise.all([
      query(
        "select id, image, main_image from products where id = $1 and deleted_at is null",
        [productId],
      ),
      getProductImagesWithLinks(productId),
    ]);
    if (!prodRes.rows[0]) throw notFound();
    let images = imagesRows;
    const fallback = prodRes.rows[0].main_image || prodRes.rows[0].image;
    if (!images.length && fallback) {
      images = [
        {
          id: "main",
          image_path: fallback,
          image: fallback,
          is_main: true,
          position: 0,
          linked_accessory_id: null,
          linked_label: null,
          linked_accessory_name: null,
        },
      ];
    }
    res.json(images);
  } catch (error) {
    next(error);
  }
});

router.put(
  "/web/products/:id/images/:imageId/link",
  ...adminOnly,
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const productId = Number(req.params.id);
      const imageId = req.params.imageId;
      const linkedAccessoryId = req.body.linked_accessory_id
        ? Number(req.body.linked_accessory_id)
        : null;
      const linkedLabel =
        String(req.body.linked_label || "")
          .trim()
          .slice(0, 150) || null;

      if (imageId === "main") {
        throw new HttpError(
          400,
          "Ngarkoni imazhin në galeri për ta lidhur me një faqe aksesori",
        );
      }

      const found = await query(
        "select id from product_images where id = $1 and product_id = $2",
        [imageId, productId],
      );
      if (!found.rows[0]) throw notFound();

      await query(
        "update product_images set linked_accessory_id = $1, linked_label = $2, updated_at = now() where id = $3",
        [linkedAccessoryId, linkedLabel, imageId],
      );

      const updated = await getProductImagesWithLinks(productId);
      res.json({ message: "Image link updated", images: updated });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/web/products/:id/images",
  ...adminOnly,
  upload.array("images", 20),
  async (req, res, next) => {
    try {
      const productId = Number(req.params.id);
      const gallery = (req.files || []).map(productAssetPath).filter(Boolean);
      if (gallery.length) {
        await addProductImages(productId, null, gallery);
      }
      const updated = await query(
        "select id, image_path, is_main, position, image_path as image from product_images where product_id = $1 order by position asc, id asc",
        [productId],
      );
      res.json({ message: "Images uploaded", images: updated.rows });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/products/:id/images/:imageId/set-main",
  ...adminOnly,
  async (req, res, next) => {
    try {
      const productId = Number(req.params.id);
      const imageId = req.params.imageId;
      if (imageId === "main") {
        return res.json({ message: "Already main" });
      }
      const found = await query(
        "select * from product_images where id = $1 and product_id = $2",
        [imageId, productId],
      );
      if (!found.rows[0]) throw notFound();

      await query(
        "update product_images set is_main = false where product_id = $1",
        [productId],
      );
      await query("update product_images set is_main = true where id = $1", [
        imageId,
      ]);
      await query(
        "update products set image = $1, main_image = $1, updated_at = now() where id = $2",
        [found.rows[0].image_path, productId],
      );

      const updated = await query(
        "select id, image_path, is_main, position, image_path as image from product_images where product_id = $1 order by position asc, id asc",
        [productId],
      );
      res.json({ message: "Main image updated", images: updated.rows });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/products/:id/images/reorder",
  ...adminOnly,
  async (req, res, next) => {
    try {
      const productId = Number(req.params.id);
      const { order } = req.body;
      if (!Array.isArray(order) || order.length === 0) {
        throw new HttpError(400, "Invalid order array");
      }

      for (let i = 0; i < order.length; i++) {
        const item = order[i];
        const isMain = i === 0;
        if (
          typeof item === "number" ||
          (!isNaN(Number(item)) && String(item).trim() !== "")
        ) {
          await query(
            "update product_images set position = $1, is_main = $2, updated_at = now() where id = $3 and product_id = $4",
            [i, isMain, item, productId],
          );
        } else {
          await query(
            "update product_images set position = $1, is_main = $2, updated_at = now() where image_path = $3 and product_id = $4",
            [i, isMain, String(item), productId],
          );
        }
      }

      const updated = await query(
        "select id, image_path, is_main, position, image_path as image from product_images where product_id = $1 order by position asc, id asc",
        [productId],
      );

      if (updated.rows[0]) {
        await query(
          "update products set image = $1, main_image = $1, updated_at = now() where id = $2",
          [updated.rows[0].image_path, productId],
        );
      }

      res.json({ message: "Images reordered", images: updated.rows });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/web/products/:id/images/:imageId",
  ...adminOnly,
  async (req, res, next) => {
    try {
      const productId = Number(req.params.id);
      const imageId = req.params.imageId;
      if (imageId === "main" || imageId === "legacy-main") {
        await query(
          "update products set image = null, main_image = null, updated_at = now() where id = $1",
          [productId],
        );
        return res.json({ message: "Image removed", images: [] });
      }
      const found = await query(
        "select * from product_images where id = $1 and product_id = $2",
        [imageId, productId],
      );
      if (!found.rows[0]) throw notFound();

      const { image_path, is_main } = found.rows[0];
      await query("delete from product_images where id = $1", [imageId]);

      try {
        const cleanRel = image_path.replace(/^\/?uploads\//i, "");
        const filePath = path.join(uploadsRoot, cleanRel);
        await fs.unlink(filePath).catch(() => {});
      } catch {}

      const remaining = await query(
        "select id, image_path, is_main, position, image_path as image from product_images where product_id = $1 order by position asc, id asc",
        [productId],
      );
      if (is_main || remaining.rows.length === 0) {
        const newMain = remaining.rows[0]?.image_path || null;
        if (newMain) {
          await query(
            "update product_images set is_main = true where id = $1",
            [remaining.rows[0].id],
          );
          await query(
            "update products set image = $1, main_image = $1, updated_at = now() where id = $2",
            [newMain, productId],
          );
          remaining.rows[0].is_main = true;
        } else {
          await query(
            "update products set image = null, main_image = null, updated_at = now() where id = $1",
            [productId],
          );
        }
      }
      res.json({ message: "Image removed", images: remaining.rows });
    } catch (error) {
      next(error);
    }
  },
);

const webProjectSelect = `
	select wp.*,
		prod.id as linked_product_id,
		prod.name as linked_product_name,
		prod.product_code as linked_product_code,
		coalesce(sc.name, mc.name, prod.category) as linked_product_category,
		coalesce(prod.main_image, prod.image) as linked_product_image
	from web_projects wp
	left join products prod on prod.id = wp.product_id
	left join subcategories sc on sc.id = prod.subcategory_id
	left join main_categories mc on mc.id = coalesce(prod.main_category_id, sc.main_category_id)
`;

function mapWebProject(row) {
  const productTypes = normalizeProductTypes(
    row.product_types,
    row.product_type,
  );
  const displayTypes = productTypes.length
    ? productTypes
    : normalizeProductTypes(row.linked_product_category);
  return {
    ...row,
    product_types: productTypes,
    product_type: productTypes[0] || row.product_type || null,
    display_product_name: row.linked_product_name || productTypes[0] || null,
    display_product_type:
      displayTypes[0] ||
      row.linked_product_category ||
      row.linked_product_name ||
      null,
    display_product_types: displayTypes,
    product: row.linked_product_id
      ? {
          id: row.linked_product_id,
          name: row.linked_product_name,
          product_code: row.linked_product_code,
          category: row.linked_product_category,
          image: row.linked_product_image,
        }
      : null,
  };
}

router.get("/web/projects", async (req, res, next) => {
  try {
    const params = [];
    const where = [];
    if (req.query.category && req.query.category !== "All") {
      params.push(req.query.category);
      where.push(`wp.category = $${params.length}`);
    }
    if (req.query.business_type && req.query.business_type !== "All") {
      params.push(req.query.business_type);
      where.push(`wp.business_type = $${params.length}`);
    }
    if (req.query.product_id) {
      params.push(req.query.product_id);
      where.push(`wp.product_id = $${params.length}`);
    }
    const result = await query(
      `${webProjectSelect}
			 ${where.length ? `where ${where.join(" and ")}` : ""}
			 order by wp.updated_at desc, wp.id desc`,
      params,
    );
    const productType = String(req.query.product_type || "")
      .trim()
      .toUpperCase();
    let rows = result.rows.map(mapWebProject);
    if (productType && productType !== "ALL") {
      rows = rows.filter((row) =>
        row.product_types.some((value) => value.toUpperCase() === productType),
      );
    }
    res.json(rows);
  } catch (error) {
    next(error);
  }
});

router.get("/web/projects/:id", async (req, res, next) => {
  try {
    const [project, gallery] = await Promise.all([
      query(`${webProjectSelect} where wp.id = $1`, [req.params.id]),
      query(
        "select id, image, sort_order from web_project_gallery where project_id = $1 order by sort_order asc, id asc",
        [req.params.id],
      ),
    ]);
    if (!project.rows[0]) throw notFound();
    res.json({ ...mapWebProject(project.rows[0]), gallery: gallery.rows });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/web/projects",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "video", maxCount: 1 },
    { name: "gallery", maxCount: 30 },
  ]),
  async (req, res, next) => {
    try {
      const productTypes = normalizeProductTypes(
        req.body.product_types,
        req.body.product_type,
      );
      if (!productTypes.length || !req.body.business_type)
        throw new HttpError(400, "Product type and business type are required");
      const result = await query(
        `insert into web_projects
			 (title, category, product_id, product_type, product_types, business_type, business_type_sq, power_kw, location, description, tags, image, video)
			 values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13)
			 returning id`,
        [
          req.body.title,
          req.body.region || req.body.category || "Albania",
          numberOrNull(req.body.product_id),
          productTypes[0],
          JSON.stringify(productTypes),
          req.body.business_type,
          req.body.business_type_sq || null,
          req.body.power_kw || null,
          req.body.location || null,
          req.body.description || null,
          req.body.tags || null,
          assetPath(req.files?.image?.[0]),
          assetPath(req.files?.video?.[0]),
        ],
      );
      const gallery = (req.files?.gallery || []).map(assetPath).filter(Boolean);
      for (let index = 0; index < gallery.length; index += 1) {
        await query(
          "insert into web_project_gallery (project_id, image, sort_order) values ($1, $2, $3)",
          [result.rows[0].id, gallery[index], index],
        );
      }
      res.json({ id: result.rows[0].id, message: "Project created" });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/projects/:id",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "video", maxCount: 1 },
    { name: "gallery", maxCount: 30 },
  ]),
  async (req, res, next) => {
    try {
      const productTypes = normalizeProductTypes(
        req.body.product_types,
        req.body.product_type,
      );
      if (!productTypes.length || !req.body.business_type)
        throw new HttpError(400, "Product type and business type are required");
      const fields = {
        title: req.body.title,
        category: req.body.region || req.body.category || "Albania",
        product_id: numberOrNull(req.body.product_id),
        product_type: productTypes[0],
        product_types: JSON.stringify(productTypes),
        business_type: req.body.business_type,
        business_type_sq: req.body.business_type_sq || null,
        power_kw: req.body.power_kw || null,
        location: req.body.location || null,
        description: req.body.description || null,
        tags: req.body.tags || null,
      };
      const image = assetPath(req.files?.image?.[0]);
      const video = assetPath(req.files?.video?.[0]);
      if (image) fields.image = image;
      if (video) fields.video = video;
      const entries = Object.entries(fields);
      await query(
        `update web_projects set ${entries.map(([key], index) => `${key} = $${index + 1}${key === "product_types" ? "::jsonb" : ""}`).join(", ")}, updated_at = now()
			 where id = $${entries.length + 1}`,
        [...entries.map(([, value]) => value), req.params.id],
      );
      const gallery = (req.files?.gallery || []).map(assetPath).filter(Boolean);
      for (let index = 0; index < gallery.length; index += 1) {
        await query(
          "insert into web_project_gallery (project_id, image, sort_order) values ($1, $2, coalesce((select max(sort_order) + 1 from web_project_gallery where project_id = $1), 0) + $3)",
          [req.params.id, gallery[index], index],
        );
      }
      res.json({ message: "Project updated" });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/web/projects/:id/gallery/:imageId",
  ...adminOnly,
  async (req, res, next) => {
    try {
      await query(
        "delete from web_project_gallery where id = $1 and project_id = $2",
        [req.params.imageId, req.params.id],
      );
      const gallery = await query(
        "select id, image, sort_order from web_project_gallery where project_id = $1 order by sort_order asc, id asc",
        [req.params.id],
      );
      res.json({ message: "Gallery image deleted", gallery: gallery.rows });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/projects/:id/gallery/:imageId/reorder",
  ...adminOnly,
  async (req, res, next) => {
    try {
      const direction = req.body.direction;
      if (!["up", "down"].includes(direction))
        throw new HttpError(400, "Invalid direction");
      const current = await query(
        "select id, sort_order from web_project_gallery where id = $1 and project_id = $2",
        [req.params.imageId, req.params.id],
      );
      if (!current.rows[0]) throw notFound();
      const target = await query(
        direction === "up"
          ? "select id, sort_order from web_project_gallery where project_id = $1 and sort_order < $2 order by sort_order desc, id desc limit 1"
          : "select id, sort_order from web_project_gallery where project_id = $1 and sort_order > $2 order by sort_order asc, id asc limit 1",
        [req.params.id, current.rows[0].sort_order],
      );
      if (target.rows[0]) {
        await query(
          "update web_project_gallery set sort_order = case when id = $1 then $2 when id = $3 then $4 end where id in ($1, $3)",
          [
            current.rows[0].id,
            target.rows[0].sort_order,
            target.rows[0].id,
            current.rows[0].sort_order,
          ],
        );
      }
      const gallery = await query(
        "select id, image, sort_order from web_project_gallery where project_id = $1 order by sort_order asc, id asc",
        [req.params.id],
      );
      res.json({
        message: target.rows[0] ? "Gallery reordered" : "No reorder needed",
        gallery: gallery.rows,
      });
    } catch (error) {
      next(error);
    }
  },
);

router.delete("/web/projects/:id", ...adminOnly, async (req, res, next) => {
  try {
    await query("delete from web_projects where id = $1", [req.params.id]);
    res.json({ message: "Project deleted" });
  } catch (error) {
    next(error);
  }
});

router.get("/web/news", async (_req, res, next) => {
  try {
    const result = await query(
      "select * from web_news order by created_at desc",
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.get("/web/news/:id", async (req, res, next) => {
  try {
    const [news, gallery] = await Promise.all([
      query("select * from web_news where id = $1", [req.params.id]),
      query(
        "select id, image, sort_order from web_news_gallery where news_id = $1 order by sort_order asc, id asc",
        [req.params.id],
      ),
    ]);
    if (!news.rows[0]) throw notFound();
    res.json({ ...news.rows[0], gallery: gallery.rows });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/web/news",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "gallery", maxCount: 30 },
  ]),
  async (req, res, next) => {
    try {
      const primaryImage =
        assetPath(req.files?.image?.[0]) ||
        (req.file ? assetPath(req.file) : null);
      const gallery = (req.files?.gallery || []).map(assetPath).filter(Boolean);
      const result = await query(
        "insert into web_news (title, content, excerpt, image) values ($1, $2, $3, $4) returning id",
        [
          req.body.title,
          req.body.content || null,
          req.body.excerpt || null,
          primaryImage || gallery[0] || null,
        ],
      );
      for (let index = 0; index < gallery.length; index += 1) {
        await query(
          "insert into web_news_gallery (news_id, image, sort_order) values ($1, $2, $3)",
          [result.rows[0].id, gallery[index], index],
        );
      }
      res.json({ id: result.rows[0].id, message: "News created" });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/news/:id",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "gallery", maxCount: 30 },
  ]),
  async (req, res, next) => {
    try {
      const fields = {
        title: req.body.title,
        content: req.body.content || null,
        excerpt: req.body.excerpt || null,
      };
      const image =
        assetPath(req.files?.image?.[0]) ||
        (req.file ? assetPath(req.file) : null);
      if (image) fields.image = image;
      const entries = Object.entries(fields);
      await query(
        `update web_news set ${entries.map(([key], index) => `${key} = $${index + 1}`).join(", ")}, updated_at = now() where id = $${entries.length + 1}`,
        [...entries.map(([, value]) => value), req.params.id],
      );
      const gallery = (req.files?.gallery || []).map(assetPath).filter(Boolean);
      for (let index = 0; index < gallery.length; index += 1) {
        await query(
          "insert into web_news_gallery (news_id, image, sort_order) values ($1, $2, coalesce((select max(sort_order) + 1 from web_news_gallery where news_id = $1), 0) + $3)",
          [req.params.id, gallery[index], index],
        );
      }
      res.json({ message: "News updated" });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/web/news/:id/gallery/:imageId",
  ...adminOnly,
  async (req, res, next) => {
    try {
      await query(
        "delete from web_news_gallery where id = $1 and news_id = $2",
        [req.params.imageId, req.params.id],
      );
      const gallery = await query(
        "select id, image, sort_order from web_news_gallery where news_id = $1 order by sort_order asc, id asc",
        [req.params.id],
      );
      res.json({ message: "Gallery image deleted", gallery: gallery.rows });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/news/:id/gallery/:imageId/reorder",
  ...adminOnly,
  async (req, res, next) => {
    try {
      const direction = req.body.direction;
      if (!["up", "down"].includes(direction))
        throw new HttpError(400, "Invalid direction");
      const current = await query(
        "select id, sort_order from web_news_gallery where id = $1 and news_id = $2",
        [req.params.imageId, req.params.id],
      );
      if (!current.rows[0]) throw notFound();
      const target = await query(
        direction === "up"
          ? "select id, sort_order from web_news_gallery where news_id = $1 and sort_order < $2 order by sort_order desc, id desc limit 1"
          : "select id, sort_order from web_news_gallery where news_id = $1 and sort_order > $2 order by sort_order asc, id asc limit 1",
        [req.params.id, current.rows[0].sort_order],
      );
      if (target.rows[0]) {
        await query(
          "update web_news_gallery set sort_order = case when id = $1 then $2 when id = $3 then $4 end where id in ($1, $3)",
          [
            current.rows[0].id,
            target.rows[0].sort_order,
            target.rows[0].id,
            current.rows[0].sort_order,
          ],
        );
      }
      const gallery = await query(
        "select id, image, sort_order from web_news_gallery where news_id = $1 order by sort_order asc, id asc",
        [req.params.id],
      );
      res.json({
        message: target.rows[0] ? "Gallery reordered" : "No reorder needed",
        gallery: gallery.rows,
      });
    } catch (error) {
      next(error);
    }
  },
);

router.delete("/web/news/:id", ...adminOnly, async (req, res, next) => {
  try {
    await query("delete from web_news where id = $1", [req.params.id]);
    res.json({ message: "News deleted" });
  } catch (error) {
    next(error);
  }
});

function simpleCrud({
  route,
  table,
  fields,
  fileField,
  fileColumn,
  orderBy = "sort_order asc, created_at desc",
}) {
  router.get(route, async (_req, res, next) => {
    try {
      const result = await query(`select * from ${table} order by ${orderBy}`);
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  });
  router.post(
    route,
    ...adminOnly,
    fileField ? upload.single(fileField) : (_req, _res, next) => next(),
    async (req, res, next) => {
      try {
        const data = Object.fromEntries(
          fields.map((field) => [field, req.body[field] || null]),
        );
        if (fileColumn) data[fileColumn] = assetPath(req.file);
        const entries = Object.entries(data);
        const result = await query(
          `insert into ${table} (${entries.map(([key]) => key).join(", ")})
				 values (${entries.map((_, index) => `$${index + 1}`).join(", ")})
				 returning id`,
          entries.map(([, value]) => value),
        );
        res.json({ id: result.rows[0].id, message: `${table} created` });
      } catch (error) {
        next(error);
      }
    },
  );
  router.put(
    `${route}/:id`,
    ...adminOnly,
    fileField ? upload.single(fileField) : (_req, _res, next) => next(),
    async (req, res, next) => {
      try {
        const data = Object.fromEntries(
          fields.map((field) => [field, req.body[field] || null]),
        );
        if (fileColumn && req.file) data[fileColumn] = assetPath(req.file);
        const entries = Object.entries(data);
        await query(
          `update ${table} set ${entries.map(([key], index) => `${key} = $${index + 1}`).join(", ")}, updated_at = now()
				 where id = $${entries.length + 1}`,
          [...entries.map(([, value]) => value), req.params.id],
        );
        res.json({ message: "Updated" });
      } catch (error) {
        next(error);
      }
    },
  );
  router.delete(`${route}/:id`, ...adminOnly, async (req, res, next) => {
    try {
      await query(`delete from ${table} where id = $1`, [req.params.id]);
      res.json({ message: "Deleted" });
    } catch (error) {
      next(error);
    }
  });
}

simpleCrud({
  route: "/services",
  table: "services",
  fields: ["title", "title_sq", "description", "description_sq"],
  fileField: "icon",
  fileColumn: "icon",
});
simpleCrud({
  route: "/certificates",
  table: "certificates",
  fields: ["name"],
  fileField: "image",
  fileColumn: "image",
});

router.get("/showroom", async (_req, res, next) => {
  try {
    const [images, video] = await Promise.all([
      query("select * from showroom order by sort_order asc, created_at desc"),
      query(
        "select setting_value from settings where setting_key = 'showroom_video'",
      ),
    ]);
    res.json({
      images: images.rows,
      video: video.rows[0]?.setting_value || null,
    });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/showroom/video",
  ...adminOnly,
  upload.single("video"),
  async (req, res, next) => {
    try {
      const video = assetPath(req.file);
      if (!video) throw new HttpError(400, "No video file provided");
      await query(
        "insert into settings (setting_key, setting_value) values ('showroom_video', $1) on conflict (setting_key) do update set setting_value = excluded.setting_value",
        [video],
      );
      res.json({ message: "Video uploaded", video });
    } catch (error) {
      next(error);
    }
  },
);

router.delete("/showroom/video", ...adminOnly, async (_req, res, next) => {
  try {
    await query(
      "update settings set setting_value = null where setting_key = 'showroom_video'",
    );
    res.json({ message: "Video removed" });
  } catch (error) {
    next(error);
  }
});

simpleCrud({
  route: "/showroom",
  table: "showroom",
  fields: ["caption"],
  fileField: "image",
  fileColumn: "image",
});

async function upsertSetting(key, value) {
  await query(
    `insert into settings (setting_key, setting_value)
		 values ($1, $2)
		 on conflict (setting_key) do update set setting_value = excluded.setting_value`,
    [key, value ?? ""],
  );
}

router.get("/settings", async (_req, res, next) => {
  try {
    const cached = getWebCache("settings");
    if (cached) return res.json(cached);
    const result = await query("select * from settings");
    const payload = Object.fromEntries(
      result.rows.map((row) => [row.setting_key, row.setting_value]),
    );
    setWebCache("settings", payload);
    res.json(payload);
  } catch (error) {
    next(error);
  }
});

router.put("/settings", ...adminOnly, async (req, res, next) => {
  try {
    for (const [key, value] of Object.entries(req.body || {}))
      await upsertSetting(key, value);
    res.json({ message: "Settings updated" });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/settings/home-banners",
  ...adminOnly,
  upload.array("banners", 20),
  async (req, res, next) => {
    try {
      const current = await query(
        "select setting_value from settings where setting_key = 'home_banners'",
      );
      const existing = String(current.rows[0]?.setting_value || "")
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean);
      const incoming = (req.files || []).map(assetPath).filter(Boolean);
      const banners = [...existing, ...incoming];
      await upsertSetting("home_banners", banners.join("\n"));
      res.json({ message: "Banners uploaded", banners });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/settings/home-banners/:filename",
  ...adminOnly,
  async (req, res, next) => {
    try {
      const current = await query(
        "select setting_value from settings where setting_key = 'home_banners'",
      );
      const filename = decodeURIComponent(req.params.filename || "");
      const banners = String(current.rows[0]?.setting_value || "")
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean)
        .filter(
          (item) => item !== filename && path.basename(item) !== filename,
        );
      await upsertSetting("home_banners", banners.join("\n"));
      res.json({ message: "Banner removed", banners });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/settings/page-banners/:key",
  ...adminOnly,
  upload.single("banner"),
  async (req, res, next) => {
    try {
      const value = assetPath(req.file);
      if (!value) throw new HttpError(400, "No banner file provided");
      await upsertSetting(req.params.key, value);
      res.json({ message: "Page banner uploaded", key: req.params.key, value });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/settings/page-banners/:key",
  ...adminOnly,
  async (req, res, next) => {
    try {
      await query("delete from settings where setting_key = $1", [
        req.params.key,
      ]);
      res.json({
        message: "Page banner removed",
        key: req.params.key,
        value: "",
      });
    } catch (error) {
      next(error);
    }
  },
);

router.post("/contact", async (req, res, next) => {
  try {
    const { name, email, phone, subject, message } = req.body;
    if (!name || !phone || !message)
      throw new HttpError(400, "Name, phone, and message are required");
    const resolvedEmail = email || `no-email-${Date.now()}@local.gree`;
    const result = await query(
      "insert into contact_messages (name, email, phone, subject, message) values ($1, $2, $3, $4, $5) returning id",
      [name, resolvedEmail, phone, subject || null, message],
    );
    res.json({ id: result.rows[0].id, message: "Message sent successfully" });
  } catch (error) {
    next(error);
  }
});

router.get("/contact", ...adminOnly, async (_req, res, next) => {
  try {
    const result = await query(
      "select * from contact_messages order by created_at desc",
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.delete("/contact/:id", ...adminOnly, async (req, res, next) => {
  try {
    await query("delete from contact_messages where id = $1", [req.params.id]);
    res.json({ message: "Deleted" });
  } catch (error) {
    next(error);
  }
});

router.post("/professionals", async (req, res, next) => {
  try {
    const experience = Array.isArray(req.body.experience)
      ? req.body.experience
      : String(req.body.experience || "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
    const fullName =
      req.body.full_name ||
      `${req.body.first_name || ""} ${req.body.last_name || ""}`.trim();
    const profession = req.body.profession || experience.join(", ");
    if (!fullName || !req.body.phone || !req.body.city || !profession) {
      throw new HttpError(
        400,
        "First name, last name, phone, city and profession are required",
      );
    }
    const result = await query(
      `insert into professionals (full_name, email, phone, company, profession, city, message)
			 values ($1, $2, $3, $4, $5, $6, $7)
			 returning id`,
      [
        fullName,
        req.body.email || `no-email-${Date.now()}@local.gree`,
        req.body.phone,
        req.body.company || null,
        profession,
        req.body.city,
        req.body.message || null,
      ],
    );
    res.json({
      id: result.rows[0].id,
      message: "Application submitted successfully",
    });
  } catch (error) {
    next(error);
  }
});

router.get("/professionals", ...adminOnly, async (_req, res, next) => {
  try {
    const result = await query(
      "select * from professionals order by created_at desc",
    );
    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

// ─── CATALOGS ────────────────────────────────────────────────────────────────
router.get("/web/catalogs", async (_req, res, next) => {
  try {
    const result = await query(
      "select * from catalogs order by sort_order asc, created_at desc",
    );
    const mapped = result.rows.map((row) => ({
      ...row,
      pages: String(row.pages || "")
        .split("\n")
        .map((p) => p.trim())
        .filter(Boolean),
    }));
    res.json(mapped);
  } catch (error) {
    next(error);
  }
});

router.post(
  "/web/catalogs",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "pages", maxCount: 100 },
  ]),
  async (req, res, next) => {
    try {
      const title = req.body.title;
      const title_sq = req.body.title_sq || null;
      if (!title) throw new HttpError(400, "Catalog title is required");

      const image = assetPath(req.files?.image?.[0]) || null;
      const pages = (req.files?.pages || [])
        .map(assetPath)
        .filter(Boolean)
        .join("\n");

      const result = await query(
        `insert into catalogs (title, title_sq, image, pages, sort_order)
			 values ($1, $2, $3, $4, $5)
			 returning id`,
        [title, title_sq, image, pages, Number(req.body.sort_order || 0)],
      );
      res.json({ id: result.rows[0].id, message: "Catalog created" });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/web/catalogs/:id",
  ...adminOnly,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "pages", maxCount: 100 },
  ]),
  async (req, res, next) => {
    try {
      const id = req.params.id;
      const title = req.body.title;
      const title_sq = req.body.title_sq;

      const existingResult = await query(
        "select * from catalogs where id = $1",
        [id],
      );
      if (!existingResult.rows[0]) throw notFound();
      const existing = existingResult.rows[0];

      const image = assetPath(req.files?.image?.[0]) || existing.image;

      let currentPages = [];
      if (req.body.pages_order !== undefined) {
        currentPages = String(req.body.pages_order)
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean);
      } else {
        currentPages = String(existing.pages || "")
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean);
      }

      const newPages = (req.files?.pages || []).map(assetPath).filter(Boolean);
      const pages = [...currentPages, ...newPages].join("\n");

      await query(
        `update catalogs
			 set title = $1, title_sq = $2, image = $3, pages = $4, sort_order = $5, updated_at = now()
			 where id = $6`,
        [
          title || existing.title,
          title_sq !== undefined ? title_sq : existing.title_sq,
          image,
          pages,
          req.body.sort_order !== undefined
            ? Number(req.body.sort_order)
            : existing.sort_order,
          id,
        ],
      );
      res.json({ message: "Catalog updated" });
    } catch (error) {
      next(error);
    }
  },
);

router.delete("/web/catalogs/:id", ...adminOnly, async (req, res, next) => {
  try {
    await query("delete from catalogs where id = $1", [req.params.id]);
    res.json({ message: "Catalog deleted" });
  } catch (error) {
    next(error);
  }
});

router.put(
  "/web/products/:id/sections",
  ...adminOnly,
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const allowedKeys = [
        "strong_points",
        "documents",
        "certifications",
        "features",
        "specs",
        "btu_info_image",
        "combinations_info_file",
      ];
      const updates = [];
      const values = [];
      for (const key of allowedKeys) {
        if (req.body[key] !== undefined) {
          values.push(
            typeof req.body[key] === "string"
              ? req.body[key]
              : req.body[key] === null
                ? null
                : JSON.stringify(req.body[key]),
          );
          updates.push(`${key} = $${values.length}`);
        }
      }
      if (req.body.is_visible !== undefined) {
        values.push(bool(req.body.is_visible));
        updates.push(`is_visible = $${values.length}`);
      }
      for (const boolKey of [
        "btu_info_shared",
        "combinations_info_shared",
        "documents_shared",
        "features_shared",
        "strong_points_shared",
        "is_accessory",
      ]) {
        if (req.body[boolKey] !== undefined) {
          values.push(bool(req.body[boolKey]));
          updates.push(`${boolKey} = $${values.length}`);
        }
      }
      if (
        req.body.product_code !== undefined &&
        req.body.product_code !== null
      ) {
        const val = String(req.body.product_code).trim();
        if (val) {
          values.push(val);
          updates.push(`product_code = $${values.length}`);
        }
      }
      if (req.body.model !== undefined && req.body.model !== null) {
        const val = String(req.body.model).trim();
        if (val) {
          values.push(val);
          updates.push(`model = $${values.length}`);
        }
      }
      if (
        req.body.price !== undefined &&
        req.body.price !== null &&
        req.body.price !== ""
      ) {
        const numPrice = Number(String(req.body.price).replace(/,/g, ""));
        if (Number.isFinite(numPrice) && numPrice > 0) {
          values.push(numPrice);
          updates.push(`price = $${values.length}`);
        }
      }
      if (!updates.length) {
        return res.json({ message: "No changes" });
      }
      values.push(req.params.id);
      await query(
        `update products set ${updates.join(", ")}, updated_at = now() where id = $${values.length} and deleted_at is null`,
        values,
      );

      // UNIFY WITH SUBCATEGORY PRODUCTS:
      await syncSubcategorySections(req.params.id, req.body);

      res.json({ message: "Product sections updated" });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  ["/web/subcategories/:id/sections", "/subcategories/:id/sections"],
  ...adminOnly,
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const subcategoryId = req.params.id;
      const allowedKeys = [
        "features",
        "certifications",
        "documents",
        "strong_points",
        "btu_info_image",
        "combinations_info_file",
      ];
      const sets = [];
      const vals = [];

      for (const key of allowedKeys) {
        if (req.body[key] !== undefined) {
          vals.push(
            typeof req.body[key] === "string"
              ? req.body[key]
              : req.body[key] === null
                ? null
                : JSON.stringify(req.body[key]),
          );
          sets.push(`${key} = $${vals.length}`);
        }
      }

      if (!sets.length) {
        return res.json({ message: "No sections to update" });
      }

      vals.push(subcategoryId);
      const updateResult = await query(
        `update products set ${sets.join(", ")}, updated_at = now()
         where subcategory_id = $${vals.length} and deleted_at is null`,
        vals,
      );

      res.json({
        message: `Seksionet u sinkronizuan për ${updateResult.rowCount} produkte të nënkategorisë.`,
        updatedCount: updateResult.rowCount,
      });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  ["/web/subcategories/:id/features", "/subcategories/:id/features"],
  ...adminOnly,
  async (req, res, next) => {
    try {
      const subcategoryId = req.params.id;
      const { features, productIds } = req.body;

      if (!features) {
        return res.status(400).json({ message: "Features array is required" });
      }

      let incomingList = [];
      try {
        incomingList = Array.isArray(features)
          ? features
          : typeof features === "string"
            ? JSON.parse(features)
            : [];
      } catch {
        incomingList = [];
      }

      // Find the target products
      let prodsQuery;
      let params;
      if (Array.isArray(productIds) && productIds.length > 0) {
        const ids = productIds
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0);
        prodsQuery = `select id, name, features from products where id = any($1::int[]) and deleted_at is null`;
        params = [ids];
      } else {
        prodsQuery = `select id, name, features from products where subcategory_id = $1 and deleted_at is null`;
        params = [subcategoryId];
      }

      const { rows: targetProducts } = await query(prodsQuery, params);

      const cleanText = (str) =>
        String(str || "")
          .toLowerCase()
          .replace(/[ëé]/g, "e")
          .replace(/[ç]/g, "c")
          .replace(/[^a-z0-9]/g, "");

      // 1. Gather all existing icons across products in this subcategory line
      const subcatIcons = [];
      const subcatOrderedIcons = [];
      for (const p of targetProducts) {
        let fList = [];
        try {
          fList =
            typeof p.features === "string"
              ? JSON.parse(p.features)
              : p.features || [];
        } catch {
          fList = [];
        }
        if (Array.isArray(fList)) {
          fList.forEach((f, idx) => {
            if (f && f.icon) {
              subcatIcons.push({ key: f.key, label: f.label, icon: f.icon });
              if (!subcatOrderedIcons[idx]) {
                subcatOrderedIcons[idx] = f.icon;
              }
            }
          });
        }
      }

      const isSingleTarget = targetProducts.length === 1;

      const findMatchedIcon = (fnLabel, fnKey, idx, ownIcons, ownFeatures) => {
        const normLabel = cleanText(fnLabel);
        const normKey = cleanText(fnKey);

        const iconPools = isSingleTarget
          ? [{ icons: ownIcons, features: ownFeatures }]
          : [
              { icons: ownIcons, features: ownFeatures },
              { icons: subcatIcons, features: subcatOrderedIcons },
            ];

        for (const pool of iconPools) {
          if (!pool.icons || pool.icons.length === 0) continue;

          // If icons on this product were uploaded without labels (e.g. batch icon upload), match by slot position first
          const allLabelsEmpty = pool.icons.every((ex) => !cleanText(ex.label));
          if (allLabelsEmpty && idx >= 0) {
            const slotIcon = Array.isArray(pool.features)
              ? pool.features[idx]?.icon || pool.features[idx]
              : null;
            if (slotIcon && typeof slotIcon === "string") {
              return slotIcon;
            }
          }

          // Direct label or custom key match
          for (const ex of pool.icons) {
            const exKey = cleanText(ex.key);
            const exLabel = cleanText(ex.label);
            if (
              (exLabel && normLabel === exLabel) ||
              (exLabel && exKey && (normKey === exKey || normLabel === exKey))
            ) {
              return ex.icon;
            }
          }

          // Domain keyword rules (only against explicit labels, or keys when label is present)
          const rules = [
            { keys: ["sleep", "gjume"], match: ["sleep"] },
            { keys: ["qet", "silent"], match: ["silent", "qet"] },
            { keys: ["wifi"], match: ["wifi"] },
            { keys: ["feel"], match: ["feel", "ifeel"] },
            { keys: ["turbo"], match: ["turbo"] },
            { keys: ["plasma", "jon", "coldplasma"], match: ["plasma", "jon"] },
            { keys: ["filter", "filter"], match: ["filter", "filt"] },
            { keys: ["timer", "kohemates", "ore"], match: ["timer", "kohe"] },
            {
              keys: ["fan", "ventilator", "shpejtesi", "xfan", "7"],
              match: ["fan", "fan7", "xfan"],
            },
            { keys: ["3d", "qarkullim", "ajri3d"], match: ["3d", "3dair"] },
            { keys: ["ngroh", "preheat", "8c"], match: ["preheat", "heat"] },
            { keys: ["tension", "volt"], match: ["volt", "lowvolt"] },
            { keys: ["shkrirje", "defrost"], match: ["defrost", "shkrirje"] },
            {
              keys: ["pastrim", "vetpastrim", "clean"],
              match: ["clean", "pastrim"],
            },
            { keys: ["bllokim", "femije", "lock"], match: ["lock", "bllokim"] },
            { keys: ["rinisje", "restart"], match: ["restart", "rinisje"] },
            {
              keys: ["diagnostik", "diagnose"],
              match: ["diagnose", "diagnostik"],
            },
            { keys: ["uv", "uvc", "sterilizim"], match: ["uv", "uvc"] },
          ];

          for (const r of rules) {
            if (r.keys.some((k) => normLabel.includes(k))) {
              for (const ex of pool.icons) {
                const exLabel = cleanText(ex.label);
                if (exLabel && r.match.some((m) => exLabel.includes(m))) {
                  return ex.icon;
                }
              }
            }
          }

          // Slot / Position fallback
          if (idx >= 0) {
            const slotIcon = Array.isArray(pool.features)
              ? pool.features[idx]?.icon || pool.features[idx]
              : null;
            if (slotIcon && typeof slotIcon === "string") {
              return slotIcon;
            }
          }
        }

        return "";
      };

      for (const prod of targetProducts) {
        let existingFeatures = [];
        try {
          existingFeatures =
            typeof prod.features === "string"
              ? JSON.parse(prod.features)
              : prod.features || [];
        } catch {
          existingFeatures = [];
        }
        if (!Array.isArray(existingFeatures)) existingFeatures = [];

        const ownIcons = existingFeatures
          .filter((f) => f && f.icon)
          .map((f) => ({ key: f.key, label: f.label, icon: f.icon }));

        const merged = incomingList.map((fn, idx) => {
          let preservedIcon = fn.icon || "";

          // If no icon in incoming row, strictly preserve from existing icons
          if (!preservedIcon) {
            preservedIcon = findMatchedIcon(
              fn.label,
              fn.key,
              idx,
              ownIcons,
              existingFeatures,
            );
          }

          return {
            key: fn.key || `feat-${idx}`,
            label: fn.label || "",
            description: fn.description || "",
            icon: preservedIcon,
          };
        });

        await query(
          `update products set features = $1, updated_at = now() where id = $2`,
          [JSON.stringify(merged), prod.id],
        );
      }

      res.json({
        message: `U përditësuan tekstet e funksioneve për ${targetProducts.length} produkte duke ruajtur ikonat ekzistuese.`,
        updatedCount: targetProducts.length,
      });
    } catch (error) {
      next(error);
    }
  },
);

const batchImportJobs = new Map();
const BATCH_JOB_TTL_MS = 60 * 60 * 1000; // 1 hour

function pruneBatchImportJobs() {
  const now = Date.now();
  for (const [id, job] of batchImportJobs.entries()) {
    if (job.finishedAt && now - job.finishedAt > BATCH_JOB_TTL_MS) {
      batchImportJobs.delete(id);
    }
  }
}

async function processBatchImportItems(
  items,
  { shouldUpdateExisting = true, shouldCreateNew = true, job = null } = {},
) {
  let updatedCount = 0;
  let createdCount = 0;
  let skippedCount = 0;
  const errors = [];

  for (let i = 0; i < items.length; i++) {
    const row = items[i];
    try {
      let rawSpecs = row.specs || row["Specifikimet Teknike"] || "";
      if (rawSpecs) {
        rawSpecs = String(rawSpecs)
          .replace(/_x000D_\n/g, "\n")
          .replace(/_x000D_/g, "\n")
          .replace(/\r\n/g, "\n")
          .trim();
      }

      const parseBool = (val, defaultVal = false) => {
        if (val === undefined || val === null || val === "")
          return defaultVal;
        const str = String(val).trim().toUpperCase();
        return (
          str === "PO" || str === "TRUE" || str === "1" || str === "YES"
        );
      };

      const parseNum = (val, defaultVal = 0) => {
        if (val === undefined || val === null || val === "")
          return defaultVal;
        const num = Number(String(val).replace(/,/g, "").trim());
        return Number.isFinite(num) ? num : defaultVal;
      };

      const rawId =
        row.id || row.ID ? String(row.id || row.ID).trim() : null;
      const id = rawId && /^\d+$/.test(rawId) ? rawId : null;
      const code = String(
        row.product_code ||
          row["Kodi i Produktit"] ||
          row.model ||
          row["Modeli"] ||
          "",
      ).trim();
      const name = String(row.name || row["Emri"] || "").trim();
      const model = String(row.model || row["Modeli"] || "").trim();
      const price = parseNum(row.price || row["Çmimi (Lek)"]);
      const oldPrice = parseNum(
        row.old_price || row["Çmimi i Vjetër (Lek)"],
      );
      const listPrice = parseNum(
        row.list_price || row["Çmimi i Listës (Lek)"],
      );
      const warrantyYears = parseNum(
        row.warranty_years || row["Garancia (Vite)"],
        3,
      );
      const isVisible = parseBool(
        row.is_visible ?? row["Shfaqet në Web"],
        true,
      );
      const isFeatured = parseBool(
        row.is_featured ?? row["I Veçuar (Featured)"],
        false,
      );
      const wifiEnabled = parseBool(
        row.wifi_enabled ?? row["Wi-Fi"],
        false,
      );
      const heatingCooling = parseBool(
        row.heating_cooling ?? row["Ngrohje / Ftohje"],
        true,
      );
      const stock = parseNum(row.stock || row["Stoku"], 0);
      const inStore = parseNum(row.in_store || row["Në Dyqan"], 0);
      const energyClass =
        String(row.energy_class || row["Klasa e Energjisë"] || "")
          .trim()
          .slice(0, 50) || null;
      const seer =
        String(row.seer || row["SEER"] || "")
          .trim()
          .slice(0, 50) || null;
      const scop =
        String(row.scop || row["SCOP"] || "")
          .trim()
          .slice(0, 50) || null;
      const rawBtu = String(row.btu || row["BTU"] || "").replace(
        /[^0-9]/g,
        "",
      );
      const btu = rawBtu ? parseInt(rawBtu, 10) : null;
      const getExcelCol = (...keys) => {
        for (const k of keys) {
          if (
            row[k] !== undefined &&
            row[k] !== null &&
            String(row[k]).trim() !== ""
          ) {
            return row[k];
          }
        }
        const normalizedKeys = keys.map((k) =>
          String(k).trim().toLowerCase(),
        );
        for (const [rk, rv] of Object.entries(row)) {
          if (
            normalizedKeys.includes(String(rk).trim().toLowerCase()) &&
            rv !== undefined &&
            rv !== null &&
            String(rv).trim() !== ""
          ) {
            return rv;
          }
        }
        return "";
      };

      const productType =
        String(
          getExcelCol(
            "product_type",
            "Tipi i Produktit",
            "Tipi i produktit",
            "Tipi",
            "Product Type",
          ),
        )
          .trim()
          .slice(0, 150) || null;
      const powerVal =
        String(getExcelCol("power", "Fuqia", "Power", "Kapaciteti"))
          .trim()
          .slice(0, 100) || null;
      const productTrait =
        String(getExcelCol("product_trait", "Karakteristika"))
          .trim()
          .slice(0, 150) || null;
      const rawAccessoryVal = getExcelCol(
        "is_accessory",
        "Pult / Aksesor",
        "Aksesor",
        "Accessory",
      );
      const isAccessory =
        rawAccessoryVal !== "" ? parseBool(rawAccessoryVal, false) : null;
      const shortDesc =
        String(
          row.short_description || row["Përshkrimi i Shkurtër"] || "",
        ).trim() || null;
      const desc =
        String(
          row.description || row["Përshkrimi i Plotë"] || shortDesc || "",
        ).trim() || null;

      const rawMainCat = String(
        row.main_category_name ||
          row["Kategoria Kryesore"] ||
          row.main_category ||
          "",
      ).trim();
      const rawSubCat = String(
        row.subcategory_name ||
          row["Nënkategoria"] ||
          row.subcategory ||
          "",
      ).trim();
      const rawFullPath = String(
        row.category_path_label || row["Shtegu i Plotë"] || "",
      ).trim();
      const fullPathSegments = splitCategoryPath(rawFullPath);
      const mainHasExplicitId =
        /\(\s*(?:id\s*[:#-]?\s*)?\d+\s*\)\s*$/i.test(rawMainCat);
      const pathMainHasExplicitId =
        fullPathSegments.length > 0 &&
        /\(\s*(?:id\s*[:#-]?\s*)?\d+\s*\)\s*$/i.test(fullPathSegments[0]);
      const effectiveMainCat = mainHasExplicitId
        ? rawMainCat
        : pathMainHasExplicitId
          ? fullPathSegments[0]
          : rawMainCat || fullPathSegments[0] || "";
      const effectiveSubCat =
        rawSubCat ||
        (fullPathSegments.length > 1
          ? fullPathSegments[fullPathSegments.length - 1]
          : "");
      const catPath = String(
        effectiveMainCat && effectiveSubCat
          ? `${effectiveMainCat} -> ${effectiveSubCat}`
          : rawFullPath ||
              effectiveMainCat ||
              effectiveSubCat ||
              row.category ||
              "",
      ).trim();

      // Match product by ID or Code
      let targetProductId = null;
      if (id) {
        const check = await query(
          "select id from products where id = $1 and deleted_at is null",
          [id],
        );
        if (check.rows.length) targetProductId = check.rows[0].id;
      }
      if (!targetProductId && code) {
        const check = await query(
          "select id from products where (product_code = $1 or model = $1) and deleted_at is null limit 1",
          [code],
        );
        if (check.rows.length) targetProductId = check.rows[0].id;
      }

      if (targetProductId) {
        if (!shouldUpdateExisting) {
          skippedCount++;
        } else {
          await query(
            `update products
             set name = coalesce(nullif($1, ''), name),
                 model = coalesce(nullif($2, ''), model),
                 product_code = coalesce(nullif($3, ''), product_code),
                 price = $4,
                 old_price = $5,
                 list_price = $6,
                 warranty_years = $7,
                 is_visible = $8,
                 is_featured = $9,
                 wifi_enabled = $10,
                 heating_cooling = $11,
                 stock = $12::int,
                 amount = $12::numeric,
                 in_store = $13,
                 energy_class = coalesce($14, energy_class),
                 seer = coalesce($15, seer),
                 scop = coalesce($16, scop),
                 btu = coalesce($17, btu),
                  short_description = coalesce($18, short_description),
                  description = coalesce($19, description),
                  specs = coalesce(nullif($20, ''), specs),
                  product_type = coalesce($21, product_type),
                  power = coalesce($22, power),
                  product_trait = coalesce($24, product_trait),
                  is_accessory = coalesce($25, is_accessory),
                  updated_at = now()
              where id = $23`,
            [
              name,
              model,
              code,
              price,
              oldPrice,
              listPrice,
              warrantyYears,
              isVisible,
              isFeatured,
              wifiEnabled,
              heatingCooling,
              stock,
              inStore,
              energyClass,
              seer,
              scop,
              btu,
              shortDesc,
              desc,
              rawSpecs,
              productType,
              powerVal,
              targetProductId,
              productTrait,
              isAccessory,
            ],
          );

          if (catPath) {
            await assignCategoryPath(targetProductId, catPath);
          }

          updatedCount++;
        }
      } else {
        if (!shouldCreateNew) {
          skippedCount++;
        } else if (name) {
          const uniqueSku = await ensureUniqueSku(
            code || `WEB-${Date.now()}-${i}`,
          );
          const insertRes = await query(
            `insert into products
              (product_code, model, sku, name, description, short_description, specs,
               price, list_price, old_price, warranty_years, is_visible, is_featured,
               wifi_enabled, heating_cooling, stock, amount, in_store, energy_class, seer, scop, btu, product_type, power, product_trait, is_accessory, tracking, exceptions_type)
              values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::int, $16::numeric, $17, $18, $19, $20, $21, $22, $23, $24, $25, 'B', 'A')
              returning id`,
            [
              code || null,
              model || null,
              uniqueSku,
              name,
              desc,
              shortDesc,
              rawSpecs || null,
              price,
              listPrice,
              oldPrice,
              warrantyYears,
              isVisible,
              isFeatured,
              wifiEnabled,
              heatingCooling,
              stock,
              inStore,
              energyClass,
              seer,
              scop,
              btu,
              productType,
              powerVal,
              productTrait,
              Boolean(isAccessory),
            ],
          );
          const newId = insertRes.rows[0].id;
          if (catPath) {
            await assignCategoryPath(newId, catPath);
          }
          await inheritSubcategorySections(newId);
          createdCount++;
        }
      }
    } catch (rowErr) {
      errors.push({ row: i + 1, error: rowErr.message });
    }

    if (job) {
      job.processed = i + 1;
      job.updatedCount = updatedCount;
      job.createdCount = createdCount;
      job.skippedCount = skippedCount;
      job.errors = errors;
    }
  }

  if (job) {
    job.stage = "syncing";
  }
  await syncExistingSubcategorySections();
  webMemoryCache.clear();

  const message = `Importi përfundoi me sukses: ${updatedCount} produkte u përditësuan, ${createdCount} produkte u shtuan${skippedCount ? `, ${skippedCount} u kapërcyen` : ""}.`;
  return {
    message,
    updatedCount,
    createdCount,
    skippedCount,
    errors,
  };
}

router.get(
  ["/web/products/batch-import/latest", "/products/batch-import/latest"],
  ...adminOnly,
  (_req, res) => {
    pruneBatchImportJobs();
    let latest = null;
    for (const job of batchImportJobs.values()) {
      if (!latest || job.startedAt > latest.startedAt) {
        latest = job;
      }
    }
    res.json({ job: latest });
  },
);

router.get(
  ["/web/products/batch-import/jobs/:jobId", "/products/batch-import/jobs/:jobId"],
  ...adminOnly,
  (req, res) => {
    pruneBatchImportJobs();
    const job = batchImportJobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ message: "Procesi i importit nuk u gjet." });
    }
    res.json(job);
  },
);

router.post(
  ["/web/products/batch-import", "/products/batch-import"],
  ...adminOnly,
  async (req, res, next) => {
    try {
      await ensureWebCategorySchema();
      const {
        items,
        updateExisting = true,
        createNew = true,
        background = false,
      } = req.body;
      if (!Array.isArray(items) || !items.length) {
        return res
          .status(400)
          .json({ message: "Nuk u gjet asnjë rresht për importim." });
      }

      const shouldUpdateExisting =
        updateExisting !== false &&
        updateExisting !== "false" &&
        updateExisting !== 0 &&
        updateExisting !== "0";
      const shouldCreateNew =
        createNew !== false &&
        createNew !== "false" &&
        createNew !== 0 &&
        createNew !== "0";

      if (background) {
        pruneBatchImportJobs();
        const jobId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const job = {
          jobId,
          status: "running",
          stage: "importing",
          total: items.length,
          processed: 0,
          updatedCount: 0,
          createdCount: 0,
          skippedCount: 0,
          errors: [],
          message: "",
          error: null,
          startedAt: Date.now(),
          finishedAt: null,
        };
        batchImportJobs.set(jobId, job);

        setImmediate(async () => {
          try {
            const result = await processBatchImportItems(items, {
              shouldUpdateExisting,
              shouldCreateNew,
              job,
            });
            job.status = "completed";
            job.stage = "done";
            job.message = result.message;
            job.updatedCount = result.updatedCount;
            job.createdCount = result.createdCount;
            job.skippedCount = result.skippedCount;
            job.errors = result.errors;
            job.finishedAt = Date.now();
          } catch (err) {
            job.status = "failed";
            job.stage = "failed";
            job.error = err?.message || "Dështoi importimi në sfond.";
            job.finishedAt = Date.now();
          }
        });

        return res.status(202).json(job);
      }

      const result = await processBatchImportItems(items, {
        shouldUpdateExisting,
        shouldCreateNew,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

router.post("/upload", ...adminOnly, upload.single("file"), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    const url = `/uploads/${req.file.filename}`;
    res.json({
      url,
      filename: req.file.filename,
      originalName: req.file.originalname,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get(["/gree-global", "/web/gree-global"], async (_req, res, next) => {
  try {
    const upstreamRes = await fetch(
      "https://global.gree.com/channels/140.html",
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        },
      },
    );
    let html = await upstreamRes.text();

    // Rewrite root-relative src/href/data-image/url(...) to https://global.gree.com/
    // while keeping local page anchors like href="#distributorzone3" untouched
    html = html
      .replace(
        /\b(src|href|data-image)=["']\/(?!\/)([^"']*)["']/gi,
        '$1="https://global.gree.com/$2"',
      )
      .replace(
        /url\(\s*["']?\/(?!\/)([^"')]+)["']?\s*\)/gi,
        'url("https://global.gree.com/$1")',
      );

    // Pre-open Europe (#distributorzone3) and Albania (#collapse330) directly in the HTML
    // 1. Remove default active class from North America tab & pane
    html = html
      .replace(
        /<li role="presentation" class="active">(\s*<a href="#distributorzone1")/i,
        '<li role="presentation">$1',
      )
      .replace(
        /<li role="presentation">(\s*<a href="#distributorzone3")/i,
        '<li role="presentation" class="active">$1',
      )
      .replace(
        /<div role="tabpanel" class="tab-pane active" id="distributorzone1">/i,
        '<div role="tabpanel" class="tab-pane" id="distributorzone1">',
      )
      .replace(
        /<div role="tabpanel" class="tab-pane" id="distributorzone3">/i,
        '<div role="tabpanel" class="tab-pane active" id="distributorzone3">',
      )
      .replace(
        /src="https:\/\/global\.gree\.com\/upload\/images\/2021\/4\/8624f6d5259188a1\.png"/i,
        'src="https://global.gree.com/upload/images/2021/4/81a3c7d3958388cd.png"',
      )
      .replace(
        /<a class="collapsed" role="button" data-toggle="collapse" data-parent="#accordion" href="#collapse330"/i,
        '<a role="button" data-toggle="collapse" data-parent="#accordion" href="#collapse330"',
      )
      .replace(
        /<div id="collapse330" class="panel-collapse collapse"/i,
        '<div id="collapse330" class="panel-collapse collapse in" style="height:auto;"',
      );

    // Highlight both Globe Shops shpk and E.G.S paragraphs with the same callout style
    html = html
      .replace(
        /(<p[^>]*>)\s*(Globe Shops shpk)\s*(<\/p>)/i,
        '<p id="globe-shops-shpk" style="white-space: normal; padding: 12px 14px; margin: 8px 0; line-height: 24px; color: #004ea2; font-weight: 800; font-size: 16px; background: #eff6ff; border-left: 4px solid #004ea2; border-radius: 4px;">$2</p>',
      )
      .replace(
        /(<p[^>]*>)\s*(E\.G\.S[\s\S]*?Gree Professional)\s*(<\/p>)/i,
        '<p id="egs-gree-professional" style="white-space: normal; padding: 12px 14px; margin: 8px 0; line-height: 24px; color: #004ea2; font-weight: 800; font-size: 16px; background: #eff6ff; border-left: 4px solid #004ea2; border-radius: 4px;">$2</p>',
      );

    const injectedScriptAndStyle = `
<style>
  #egs-official-floating-bar {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 999999;
    background: #004ea2;
    color: #ffffff;
    padding: 10px 18px;
    border-radius: 999px;
    box-shadow: 0 10px 25px rgba(0, 78, 162, 0.35);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 13px;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 12px;
    white-space: nowrap;
  }
  #egs-official-floating-bar a {
    background: #ffffff;
    color: #004ea2 !important;
    padding: 6px 14px;
    border-radius: 999px;
    text-decoration: none !important;
    font-weight: 700;
    font-size: 12px;
    transition: opacity 0.2s;
  }
  #egs-official-floating-bar a:hover {
    opacity: 0.92;
  }
  @media (max-width: 640px) {
    #egs-official-floating-bar {
      bottom: 12px;
      padding: 8px 14px;
      font-size: 11px;
      max-width: 94vw;
      white-space: normal;
      text-align: center;
    }
  }
</style>
<div id="egs-official-floating-bar">
  <span>Gree Global Official Distributor — Europe / Albania (E.G.S - Gree Professional)</span>
  <a href="https://global.gree.com/channels/140.html" target="_top" rel="noopener noreferrer">
    Hap në global.gree.com ↗
  </a>
</div>
<script>
  (function() {
    function focusEgs() {
      try {
        if (window.jQuery) {
          var $ = window.jQuery;
          $('a[href="#distributorzone3"]').tab('show');
          $('.distributor-map').attr('src', 'https://global.gree.com/upload/images/2021/4/81a3c7d3958388cd.png');
          $('#collapse330').addClass('in').css('height', 'auto');
        }
        var target = document.getElementById('egs-gree-professional') || document.getElementById('distributor-30');
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } catch (e) {}
    }
    window.addEventListener('DOMContentLoaded', function() {
      setTimeout(focusEgs, 150);
      setTimeout(focusEgs, 600);
    });
    window.addEventListener('load', function() {
      setTimeout(focusEgs, 200);
    });
  })();
</script>
`;

    html = html.replace(/<\/body>/i, `${injectedScriptAndStyle}\n</body>`);

    res.setHeader(
      "Content-Security-Policy",
      "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:;",
    );
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
  } catch (error) {
    next(error);
  }
});

router.get(["/download", "/web/download"], async (req, res, next) => {
  try {
    const rawFile = String(req.query.file || "").trim();
    if (!rawFile) throw new HttpError(400, "File parameter required");
    const cleanRel = rawFile
      .replace(/^https?:\/\/[^/]+/i, "")
      .replace(/^\/?uploads\//i, "");
    const safeRelative = path.normalize(cleanRel).replace(/^(\.\.[\/\\])+/, "");
    const filePath = path.join(uploadsRoot, safeRelative);
    await fs.access(filePath);
    const customName =
      String(req.query.name || "").trim() || path.basename(filePath);
    res.download(filePath, customName);
  } catch (error) {
    next(error);
  }
});

export default router;
