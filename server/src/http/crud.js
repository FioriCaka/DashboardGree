import { z } from "zod";
import { query, transaction } from "../db/pool.js";
import { HttpError, notFound } from "./errors.js";
import { logAudit, resolveModuleFromTable } from "../audit.js";

const nullableNumber = () =>
	z.preprocess(
		(value) => (value === "" || value === undefined ? null : value),
		z.coerce.number().nullable(),
	);

const optionalNullableNumber = () => nullableNumber().optional();
const optionalEnum = (values, fallback) =>
	z.preprocess(
		(value) =>
			value === "" || value === null || value === undefined ? undefined : value,
		z.enum(values).default(fallback),
	);

function toSnake(value) {
	return value.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function pick(input, keys) {
	return Object.fromEntries(
		keys
			.filter((key) => input[key] !== undefined)
			.map((key) => [key, input[key]]),
	);
}

export function parsePagination(req) {
	const page = Math.max(Number(req.query.page ?? 1), 1);
	const perPage = Math.min(
		Math.max(Number(req.query.per_page ?? req.query.perPage ?? 15), 1),
		100,
	);
	return { page, perPage, offset: (page - 1) * perPage };
}

export function resourceRouter(config) {
	const {
		table,
		select = `${table}.*`,
		listJoins = "",
		searchColumns = [],
		writable,
		schema,
		orderBy = `${table}.created_at desc`,
		groupBy = "",
		id = "id",
		softDelete = true,
		beforeCreate,
		beforeUpdate,
		afterCreate,
		afterUpdate,
	} = config;

	const filterableColumns = new Set([
		id,
		...(writable ?? []).map(toSnake),
		"status",
		"status_id",
		"priority",
		"priority_id",
		"category_id",
		"main_category_id",
		"subcategory_id",
		"client_id",
		"product_id",
		"role_id",
		"type",
		"is_visible",
		"created_at",
		"updated_at",
	]);

	async function list(req, res, next) {
		try {
			const { page, perPage, offset } = parsePagination(req);
			const params = [];
			const where = softDelete ? [`${table}.deleted_at is null`] : [];
			if (req.query.search && searchColumns.length) {
				params.push(`%${String(req.query.search).toLowerCase()}%`);
				where.push(
					`(${searchColumns.map((column) => `lower(coalesce(${column}::text, '')) like $${params.length}`).join(" or ")})`,
				);
			}
			for (const [key, val] of Object.entries(req.query)) {
				if (
					[
						"page",
						"per_page",
						"perPage",
						"search",
						"sort_by",
						"sortBy",
						"sort_dir",
						"sortDir",
					].includes(key)
				)
					continue;
				if (val !== undefined && val !== null && val !== "") {
					const snakeKey = toSnake(key);
					if (
						!/^[a-z][a-z0-9_]*$/.test(snakeKey) ||
						!filterableColumns.has(snakeKey)
					) {
						continue;
					}
					const parsedVal = typeof val === "string" && !isNaN(val) && val.trim() !== "" ? Number(val) : val;
					params.push(parsedVal);
					where.push(`${table}.${snakeKey} = $${params.length}`);
				}
			}
			const rawSortBy = req.query.sort_by ?? req.query.sortBy;
			const rawSortDir = String(req.query.sort_dir ?? req.query.sortDir ?? "asc").toLowerCase();
			const sortDir = rawSortDir === "desc" ? "desc" : "asc";
			let effectiveOrderBy = orderBy;
			if (rawSortBy) {
				const snakeSort = toSnake(String(rawSortBy));
				if (
					/^[a-z][a-z0-9_]*$/.test(snakeSort) &&
					filterableColumns.has(snakeSort)
				) {
					effectiveOrderBy = `${table}.${snakeSort} ${sortDir} nulls last, ${table}.${id} desc`;
				}
			}
			const whereSql = where.length ? `where ${where.join(" and ")}` : "";
			const totalResult = await query(
				`select count(distinct ${table}.${id})::int as total from ${table} ${listJoins} ${whereSql}`,
				params,
			);
			const result = await query(
				`select ${select} from ${table} ${listJoins} ${whereSql} ${groupBy} order by ${effectiveOrderBy} limit $${params.length + 1} offset $${params.length + 2}`,
				[...params, perPage, offset],
			);
			res.json({
				data: result.rows,
				meta: { page, per_page: perPage, total: totalResult.rows[0].total },
			});
		} catch (error) {
			next(error);
		}
	}

	async function show(req, res, next) {
		try {
			const result = await query(
				`select ${select} from ${table} ${listJoins} where ${table}.${id} = $1 ${softDelete ? `and ${table}.deleted_at is null` : ""} ${groupBy}`,
				[req.params[id] ?? req.params.id],
			);
			const row = result.rows[0];
			if (!row) throw notFound();
			res.json({ data: row });
		} catch (error) {
			next(error);
		}
	}

	async function create(req, res, next) {
		try {
			const payload = schema
				? schema.parse(req.body)
				: pick(req.body, writable);
			const prepared = beforeCreate
				? await beforeCreate(payload, req)
				: payload;
			const keys = Object.keys(pick(prepared, writable));
			if (!keys.length) throw new HttpError(422, "No writable fields supplied");
			const columns = keys.map(toSnake);
			const values = keys.map((key) => {
				const val = prepared[key];
				if ((key === "photos" || key === "videos" || key === "items") && (Array.isArray(val) || (typeof val === "object" && val !== null))) {
					return JSON.stringify(val);
				}
				return val;
			});
			const placeholders = values.map((_, index) => `$${index + 1}`);
			const result = await query(
				`insert into ${table} (${columns.join(", ")}) values (${placeholders.join(", ")}) returning *`,
				values,
			);
			if (afterCreate) await afterCreate(result.rows[0], prepared, req);
			await logAudit({
				req,
				module: resolveModuleFromTable(table),
				action: "create",
				recordId: result.rows[0]?.[id],
				newRow: result.rows[0],
			});
			res.status(201).json({ data: result.rows[0] });
		} catch (error) {
			next(error);
		}
	}

	async function update(req, res, next) {
		try {
			const payload = schema
				? schema.partial().parse(req.body)
				: pick(req.body, writable);
			const prepared = beforeUpdate
				? await beforeUpdate(payload, req)
				: payload;
			const keys = Object.keys(pick(prepared, writable));
			if (!keys.length) throw new HttpError(422, "No writable fields supplied");
			const values = keys.map((key) => {
				const val = prepared[key];
				if ((key === "photos" || key === "videos" || key === "items") && (Array.isArray(val) || (typeof val === "object" && val !== null))) {
					return JSON.stringify(val);
				}
				return val;
			});
			const recordKey = req.params[id] ?? req.params.id;
			const beforeRes = await query(
				`select * from ${table} where ${id} = $1 ${softDelete ? "and deleted_at is null" : ""}`,
				[recordKey],
			);
			const oldRow = beforeRes.rows[0];
			if (!oldRow) throw notFound();

			const sets = keys.map((key, index) => `${toSnake(key)} = $${index + 1}`);
			const result = await query(
				`update ${table} set ${sets.join(", ")}, updated_at = now() where ${id} = $${values.length + 1} ${softDelete ? "and deleted_at is null" : ""} returning *`,
				[...values, recordKey],
			);
			if (!result.rows[0]) throw notFound();
			if (afterUpdate) await afterUpdate(result.rows[0], prepared, req);
			await logAudit({
				req,
				module: resolveModuleFromTable(table),
				action: "update",
				recordId: result.rows[0]?.[id],
				oldRow,
				newRow: result.rows[0],
			});
			res.json({ data: result.rows[0] });
		} catch (error) {
			next(error);
		}
	}

	async function destroy(req, res, next) {
		try {
			const result = softDelete
				? await query(
						`update ${table} set deleted_at = now(), updated_at = now() where ${id} = $1 and deleted_at is null returning *`,
						[req.params[id] ?? req.params.id],
					)
				: await query(`delete from ${table} where ${id} = $1 returning *`, [
						req.params[id] ?? req.params.id,
					]);
			if (!result.rows[0]) throw notFound();
			await logAudit({
				req,
				module: resolveModuleFromTable(table),
				action: "delete",
				recordId: result.rows[0]?.[id],
				oldRow: result.rows[0],
			});
			res.json({ message: "Deleted", data: result.rows[0] });
		} catch (error) {
			next(error);
		}
	}

	async function restore(req, res, next) {
		try {
			const result = await query(
				`update ${table} set deleted_at = null, updated_at = now() where ${id} = $1 returning *`,
				[req.params.id],
			);
			if (!result.rows[0]) throw notFound();
			await logAudit({
				req,
				module: resolveModuleFromTable(table),
				action: "restore",
				recordId: result.rows[0]?.[id],
				newRow: result.rows[0],
			});
			res.json({ message: "Restored", data: result.rows[0] });
		} catch (error) {
			next(error);
		}
	}

	return { list, show, create, update, destroy, restore };
}

export async function syncTaskTechnicians(taskId, technicianIds = []) {
	await transaction(async (client) => {
		await client.query("delete from task_technician where task_id = $1", [
			taskId,
		]);
		for (const technicianId of technicianIds) {
			await client.query(
				"insert into task_technician (task_id, technician_id) values ($1, $2) on conflict do nothing",
				[taskId, technicianId],
			);
		}
	});
}

export const schemas = {
	user: z.object({
		name: z.string().min(1),
		lastName: z.string().optional().nullable(),
		email: z.string().email().optional().nullable(),
		phoneNumber: z.string().optional().nullable(),
		address: z.string().optional().nullable(),
		city: z.string().optional().nullable(),
		experience: z.string().optional().nullable(),
		roleId: optionalNullableNumber(),
		createdBy: optionalNullableNumber(),
		password: z.preprocess(
			(value) => (value === "" || value === null ? undefined : value),
			z.string().min(8).optional(),
		),
	}),
	client: z.object({
		clientCode: z.string().optional().nullable(),
		name: z.string().min(1),
		lastName: z.string().optional().nullable().default(""),
		email: z.preprocess(
			(value) => (value === "" || value === undefined ? null : value),
			z.string().email().nullable().optional(),
		),
		phoneNumber: z.string().trim().optional().nullable(),
		address: z.string().optional().nullable(),
		city: z.string().optional().nullable(),
		contactPerson: z.string().optional().nullable(),
		clientStatus: z.string().default("active"),
		notes: z.string().optional().nullable(),
		clientType: z.string().default("individual"),
		nipt: z.string().optional().nullable(),
		purchasesCount: optionalNullableNumber(),
		firstInvoiceDate: z.string().optional().nullable(),
		lastInvoiceDate: z.string().optional().nullable(),
		yearsAsClient: optionalNullableNumber(),
		maintenanceContract: z.string().optional().nullable(),
		productsBought: z.string().optional().nullable(),
		systemClasses: z.string().optional().nullable(),
		residentialCommercial: z.string().optional().nullable(),
		finalUse: z.string().optional().nullable(),
		totalSpent: optionalNullableNumber(),
		avgPurchase: optionalNullableNumber(),
		largestInvoice: optionalNullableNumber(),
		possibleReseller: z.string().optional().nullable(),
		latestWarrantyEnd: z.string().optional().nullable(),
		unitsInWarranty: optionalNullableNumber(),
		nextMaintenanceDue: z.string().optional().nullable(),
		nextMaintenanceTask: z.string().optional().nullable(),
		upcomingTasks12m: optionalNullableNumber(),
		serviceTicketsCount: optionalNullableNumber(),
		segmentTag: z.string().optional().nullable(),
		followupPriority: z.string().optional().nullable(),
		preferredTechnician: z.string().optional().nullable(),
		loyaltyPoints: optionalNullableNumber(),
		roleId: optionalNullableNumber(),
		createdBy: optionalNullableNumber(),
		mustChangePassword: z.coerce.boolean().optional(),
		password: z.preprocess(
			(value) => (value === "" || value === null ? undefined : value),
			z.string().min(8).optional(),
		),
	}),
	product: z.object({
		name: z.string().min(1),
		shortDescription: z.string().optional().nullable(),
		description: z.string().optional().nullable(),
		sku: z.string().min(1),
		model: z.string().optional().nullable(),
		categoryId: optionalNullableNumber(),
		mainCategoryId: optionalNullableNumber(),
		subcategoryId: optionalNullableNumber(),
		productType: z.string().optional().nullable(),
		power: z.string().optional().nullable(),
		productTrait: z.string().optional().nullable(),
		price: z.coerce.number().default(0),
		listPrice: optionalNullableNumber(),
		priceRange: z.string().optional().nullable(),
		stock: z.coerce.number().int().default(0),
		productCode: z.string().optional().nullable(),
		isFeatured: z.coerce.boolean().optional(),
		isVisible: z.coerce.boolean().optional(),
		isAccessory: z.coerce.boolean().optional(),
	}),
	category: z.object({
		name: z.string().min(1),
	}),
	mainCategory: z.object({
		name: z.string().min(1),
	}),
	subcategory: z.object({
		name: z.string().min(1),
		tagline: z.string().optional().nullable(),
		description: z.string().optional().nullable(),
		mainCategoryId: optionalNullableNumber(),
	}),
	sale: z.object({
		productId: z.coerce.number(),
		clientId: z.coerce.number(),
		quantity: z.coerce.number().int().default(1),
		unitPrice: z.coerce.number().default(0),
		discount: z.coerce.number().default(0),
		warranty: z.coerce.number().int().default(0),
		installation: z.coerce.boolean().default(false),
		mountingPrice: z.coerce.number().default(0),
		systemValue: z.coerce.number().default(0),
		prepayment: z.coerce.number().default(0),
		transportPrice: z.coerce.number().default(0),
		totalPrice: z.coerce.number(),
		paymentMethod: z.string().default("cash"),
		paymentStatus: z.string().default("unpaid"),
		statusId: optionalNullableNumber(),
		priorityId: optionalNullableNumber(),
		soldBy: optionalNullableNumber(),
		technicianId: optionalNullableNumber(),
		technicianNameCustom: z.string().optional().nullable(),
		orderSource: z.string().optional().nullable(),
		referralDetail: z.string().optional().nullable(),
		address: z.string().optional().nullable(),
		soldAt: z.string().optional().nullable(),
		installationDate: z.string().optional().nullable(),
		installationTime: z.string().optional().nullable(),
		fiscalInvoiceNumber: z.string().optional().nullable(),
		serialNumber: z.string().optional().nullable(),
		systemNotes: z.string().optional().nullable(),
		notes: z.string().optional().nullable(),
		items: z.array(z.any()).optional().nullable(),
		propertyType: z.string().optional().nullable(),
		clientTypeSnapshot: z.string().optional().nullable(),
		clientNipt: z.string().optional().nullable(),
		photos: z.array(z.string()).optional().nullable(),
		warrantyDocUrl: z.string().optional().nullable(),
	}),
	installation: z.object({
		orderDate: z.string().optional().nullable(),
		clientId: optionalNullableNumber(),
		productId: optionalNullableNumber(),
		installationAddress: z.string().optional().nullable(),
		orderSource: z.string().optional().nullable(),
		quantity: z.coerce.number().int().default(1),
		unitPrice: z.coerce.number().default(0),
		discount: z.coerce.number().default(0),
		totalPrice: z.coerce.number().default(0),
		orderStatus: z.string().default("pending"),
		paymentStatus: z.string().default("unpaid"),
		priority: z.string().optional().nullable(),
		soldBy: optionalNullableNumber(),
		technicianId: optionalNullableNumber(),
		installationDate: z.string().optional().nullable(),
		serialNumber: z.string().optional().nullable(),
		notes: z.string().optional().nullable(),
		warranty: z.coerce.number().int().default(0),
		photos: z.array(z.string()).optional().nullable(),
	}),
	task: z.object({
		title: z.string().min(1),
		description: z.string().optional().nullable(),
		saleId: optionalNullableNumber(),
		technicianJobId: optionalNullableNumber(),
		dueDate: z.string().optional().nullable(),
		statusId: optionalNullableNumber(),
		priorityId: optionalNullableNumber(),
		createdBy: optionalNullableNumber(),
		technicianIds: z.array(z.coerce.number()).optional(),
		photos: z.array(z.string()).optional().nullable(),
	}),
	inspection: z.object({
		taskId: z.coerce.number(),
		technicianId: optionalNullableNumber(),
		scheduledAt: z.string(),
		status: z.preprocess(
			(value) =>
				value === "" || value === null || value === undefined
					? "scheduled"
					: value,
			z.string(),
		),
		notes: z.string().optional().nullable(),
		photos: z.array(z.string()).optional().nullable(),
		videos: z.array(z.string()).optional().nullable(),
	}),
	news: z.object({
		title: z.string().min(1),
		content: z.string().min(1),
		type: optionalEnum(["blog", "discount"], "blog"),
		image: z.string().optional().nullable(),
		publishedAt: z.string().optional().nullable(),
		createdBy: optionalNullableNumber(),
	}),
	ticket: z.object({
		title: z.string().min(1),
		description: z.string().min(1),
		productId: optionalNullableNumber(),
		clientId: optionalNullableNumber(),
		status: optionalEnum(["new", "in_progress", "resolved"], "new"),
		openedBy: optionalNullableNumber(),
		assignedTo: optionalNullableNumber(),
		photos: z.array(z.string()).optional().nullable(),
		videos: z.array(z.string()).optional().nullable(),
		resolvedAt: z.string().optional().nullable(),
	}),
	complaint: z.object({
		title: z.string().min(1),
		description: z.string().optional().nullable(),
		clientName: z.string().optional().nullable(),
		clientPhone: z.string().optional().nullable(),
		clientEmail: z.string().optional().nullable(),
		location: z.string().optional().nullable(),
		clientId: optionalNullableNumber(),
		statusId: optionalNullableNumber(),
		priorityId: optionalNullableNumber(),
		creatorId: optionalNullableNumber(),
	}),
	project: z.object({
		description: z.string().optional().nullable(),
		environment: z.string().optional().nullable(),
		areaSqm: optionalNullableNumber(),
		rooms: optionalNullableNumber(),
		clientId: optionalNullableNumber(),
		status: optionalEnum(
			[
				"pending",
				"designing",
				"offer_ready",
				"approved",
				"installing",
				"completed",
			],
			"pending",
		),
		assignedTo: optionalNullableNumber(),
		notes: z.string().optional().nullable(),
		photos: z.array(z.string()).optional().nullable(),
	}),
	errorCode: z.object({
		code: z.string().min(1),
		name: z.string().min(1),
		description: z.string().optional().nullable(),
		causes: z.string().optional().nullable(),
		action: z.string().optional().nullable(),
		severity: optionalEnum(["high", "medium", "low"], "medium"),
		productId: optionalNullableNumber(),
	}),
};
