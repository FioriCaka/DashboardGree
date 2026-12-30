import { randomBytes } from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { query } from "../db/pool.js";
import {
	parsePagination,
	resourceRouter,
	schemas,
	syncTaskTechnicians,
} from "../http/crud.js";
import { notFound } from "../http/errors.js";
import { requireRoles } from "../auth.js";
import { config } from "../config.js";
import { logAudit } from "../audit.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsRoot = path.join(__dirname, "..", "..", config.uploadDir);

const productImageStorage = multer.diskStorage({
	destination: async (_req, _file, cb) => {
		const dir = path.join(uploadsRoot, "products");
		await fs.mkdir(dir, { recursive: true });
		cb(null, dir);
	},
	filename: (_req, file, cb) => {
		const ext = path.extname(file.originalname).toLowerCase();
		cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
	},
});

const uploadProductImage = multer({
	storage: productImageStorage,
	limits: { fileSize: 8 * 1024 * 1024 },
	fileFilter: (_req, file, cb) => {
		if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) cb(null, true);
		else cb(new Error("Only JPEG, PNG, WebP or GIF images are allowed"));
	},
}).single("image");

const warrantyDocStorage = multer.diskStorage({
	destination: async (_req, _file, cb) => {
		const dir = path.join(uploadsRoot, "warranties");
		await fs.mkdir(dir, { recursive: true });
		cb(null, dir);
	},
	filename: (_req, file, cb) => {
		const ext = path.extname(file.originalname).toLowerCase();
		cb(null, `warranty-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
	},
});

const uploadWarrantyDoc = multer({
	storage: warrantyDocStorage,
	limits: { fileSize: 15 * 1024 * 1024 },
	fileFilter: (_req, file, cb) => {
		if (
			/^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(file.mimetype) ||
			file.originalname.toLowerCase().endsWith(".pdf")
		) {
			cb(null, true);
		} else {
			cb(new Error("Only PDF documents and image files (JPEG, PNG, WebP) are allowed"));
		}
	},
}).single("file");

const router = Router();

const admin = requireRoles("admin");
const staff = requireRoles("admin", "menaxher", "shites");
const ops = requireRoles("admin", "menaxher", "teknik", "shites");
const manager = requireRoles("admin", "menaxher");

function mount(path, handlers, middlewares = []) {
	const readMiddlewares = Array.isArray(middlewares)
		? middlewares
		: (middlewares.read ?? []);
	const writeMiddlewares = Array.isArray(middlewares)
		? middlewares
		: (middlewares.write ?? readMiddlewares);

	router.get(path, readMiddlewares, handlers.list);
	router.post(path, writeMiddlewares, handlers.create);
	router.get(`${path}/:id`, readMiddlewares, handlers.show);
	router.put(`${path}/:id`, writeMiddlewares, handlers.update);
	router.delete(`${path}/:id`, writeMiddlewares, handlers.destroy);
	router.post(`${path}/:id/restore`, writeMiddlewares, handlers.restore);
}

async function lookupId(table, slug) {
	const result = await query(
		`select id from ${table} where slug = $1 limit 1`,
		[slug],
	);
	return result.rows[0]?.id ?? null;
}

const users = resourceRouter({
	table: "users",
	select:
		"users.id, users.name, users.last_name, users.email, users.phone_number, users.address, users.city, users.experience, users.role_id, roles.name as role, users.created_at, users.updated_at, users.deleted_at",
	listJoins: "left join roles on roles.id = users.role_id",
	searchColumns: [
		"users.name",
		"users.email",
		"users.phone_number",
		"roles.name",
	],
	writable: [
		"name",
		"lastName",
		"email",
		"phoneNumber",
		"address",
		"city",
		"experience",
		"roleId",
		"createdBy",
		"password",
	],
	schema: schemas.user,
	beforeCreate: async (payload) => ({
		...payload,
		password: await bcrypt.hash(
			payload.password ?? randomBytes(12).toString("base64url"),
			10,
		),
	}),
	beforeUpdate: async (payload) =>
		payload.password
			? { ...payload, password: await bcrypt.hash(payload.password, 10) }
			: payload,
});

const clients = resourceRouter({
	table: "client",
	select:
		`client.id, client.client_code, client.name, client.last_name, client.email, client.phone_number,
		 client.address, client.nipt, client.city, client.contact_person, client.client_status, client.notes,
		 client.client_type, client.purchases_count, client.first_invoice_date, client.last_invoice_date,
		 client.years_as_client, client.maintenance_contract, client.products_bought, client.system_classes,
		 client.residential_commercial, client.final_use, client.total_spent, client.avg_purchase,
		 client.largest_invoice, client.possible_reseller, client.latest_warranty_end, client.units_in_warranty,
		 client.next_maintenance_due, client.next_maintenance_task, client.upcoming_tasks_12m,
		 client.service_tickets_count, client.segment_tag, client.followup_priority, client.preferred_technician,
		 client.loyalty_points, client.must_change_password, client.role_id, roles.name as role,
		 client.created_by, client.created_at, client.updated_at, client.deleted_at`,
	listJoins: "left join roles on roles.id = client.role_id",
	searchColumns: [
		"client.client_code",
		"client.name",
		"client.last_name",
		"client.email",
		"client.phone_number",
		"client.nipt",
		"client.city",
		"client.contact_person",
		"client.products_bought",
		"client.system_classes",
		"client.segment_tag",
		"client.preferred_technician",
	],
	writable: [
		"clientCode",
		"name",
		"lastName",
		"email",
		"phoneNumber",
		"address",
		"city",
		"contactPerson",
		"clientStatus",
		"notes",
		"clientType",
		"nipt",
		"purchasesCount",
		"firstInvoiceDate",
		"lastInvoiceDate",
		"yearsAsClient",
		"maintenanceContract",
		"productsBought",
		"systemClasses",
		"residentialCommercial",
		"finalUse",
		"totalSpent",
		"avgPurchase",
		"largestInvoice",
		"possibleReseller",
		"latestWarrantyEnd",
		"unitsInWarranty",
		"nextMaintenanceDue",
		"nextMaintenanceTask",
		"upcomingTasks12m",
		"serviceTicketsCount",
		"segmentTag",
		"followupPriority",
		"preferredTechnician",
		"loyaltyPoints",
		"mustChangePassword",
		"roleId",
		"createdBy",
		"password",
	],
	schema: schemas.client,
	beforeCreate: async (payload, req) => {
		const clientRole = await query(
			"select id from roles where name = 'client' limit 1",
		);
		const roleId = payload.roleId ?? clientRole.rows[0]?.id ?? null;
		return {
			...payload,
			lastName: payload.lastName ?? "",
			roleId,
			createdBy: payload.createdBy ?? req.user.id,
			mustChangePassword: true,
			password: await bcrypt.hash(
				payload.password ?? randomBytes(12).toString("base64url"),
				10,
			),
		};
	},
	beforeUpdate: async (payload) =>
		payload.password
			? { ...payload, password: await bcrypt.hash(payload.password, 10) }
			: payload,
});

const products = resourceRouter({
	table: "products",
	select: `products.*,
    coalesce(products.main_image, products.image) as display_image,
    coalesce(mc.name, case when parent_cat.id is not null then parent_cat.name else direct_cat.name end) as main_category_name,
    coalesce(sc.name, case when parent_cat.id is not null then direct_cat.name else null end) as subcategory_name,
    case
      when mc.name is not null and sc.name is not null then mc.name || ' → ' || sc.name
      when mc.name is not null then mc.name
      when parent_cat.id is not null then parent_cat.name || ' → ' || direct_cat.name
      else direct_cat.name
    end as category_path_label,
    (products.product_code is not null) as imported`,
	listJoins: `left join categories direct_cat on direct_cat.id = products.category_id
    left join categories parent_cat on parent_cat.id = direct_cat.parent_id
    left join main_categories mc on mc.id = products.main_category_id
    left join subcategories sc on sc.id = products.subcategory_id`,
	searchColumns: [
		"products.name",
		"products.sku",
		"products.model",
		"products.description",
		"direct_cat.name",
		"parent_cat.name",
		"mc.name",
		"sc.name",
	],
	writable: [
		"name",
		"shortDescription",
		"description",
		"sku",
		"model",
		"categoryId",
		"mainCategoryId",
		"subcategoryId",
		"productType",
		"power",
		"productTrait",
		"price",
		"listPrice",
		"priceRange",
		"productCode",
		"stock",
		"isFeatured",
		"isVisible",
		"isAccessory",
	],
	schema: schemas.product,
});

// Custom show that returns images, prices, options, and feature_values
products.show = async (req, res, next) => {
	try {
		const id = req.params.id;
		const [base, images, prices, opts, features] = await Promise.all([
			query(
				`select products.*,
          coalesce(
            (select pi.image_path from product_images pi
             where pi.product_id = products.id and pi.is_main = true limit 1),
            (select pi.image_path from product_images pi
             where pi.product_id = products.id order by pi.position, pi.id limit 1),
            products.main_image,
            products.image
          ) as display_image,
          coalesce(mc.name, case when parent_cat.id is not null then parent_cat.name else direct_cat.name end) as main_category_name,
          coalesce(sc.name, case when parent_cat.id is not null then direct_cat.name else null end) as subcategory_name,
          case
            when mc.name is not null and sc.name is not null then mc.name || ' → ' || sc.name
            when mc.name is not null then mc.name
            when parent_cat.id is not null then parent_cat.name || ' → ' || direct_cat.name
            else direct_cat.name
          end as category_path_label,
          case
            when products.main_category_id is not null then json_build_array(products.main_category_id, products.subcategory_id)
            when parent_cat.id is not null then json_build_array(parent_cat.id, direct_cat.id)
            when direct_cat.id is not null then json_build_array(direct_cat.id)
            else '[]'::json
          end as category_path,
          (products.product_code is not null) as imported
        from products
        left join categories direct_cat on direct_cat.id = products.category_id
        left join categories parent_cat on parent_cat.id = direct_cat.parent_id
        left join main_categories mc on mc.id = products.main_category_id
        left join subcategories sc on sc.id = products.subcategory_id
        where products.id = $1 and products.deleted_at is null`,
				[id],
			),
			query(
				`select id, image_path, is_main, position, image_path as image
         from product_images where product_id = $1
         order by position asc, id asc`,
				[id],
			),
			query(
				`select pp.usergroup_id, pp.lower_limit, pp.price, ug.name as usergroup_name
         from product_prices pp
         left join user_groups ug on ug.id = pp.usergroup_id
         where pp.product_id = $1
         order by pp.lower_limit asc`,
				[id],
			),
			query(
				`select po.id, o.name as option_name, po.variant_id, ov.name as variant_name
         from product_options po
         join options o on o.id = po.option_id
         join option_variants ov on ov.id = po.variant_id
         where po.product_id = $1
         order by o.name, ov.name`,
				[id],
			),
			query(
				`select pfv.id, f.name as feature_name, pfv.variant_id, fv.name as variant_name
         from product_feature_values pfv
         join features f on f.id = pfv.feature_id
         join feature_variants fv on fv.id = pfv.variant_id
         where pfv.product_id = $1
         order by f.name, fv.name`,
				[id],
			),
		]);

		const row = base.rows[0];
		if (!row) throw notFound();
		res.json({
			data: {
				...row,
				images: images.rows,
				prices: prices.rows,
				options: opts.rows,
				feature_values: features.rows,
			},
		});
	} catch (error) {
		next(error);
	}
};

const categories = resourceRouter({
	table: "categories",
	searchColumns: ["categories.name"],
	writable: ["name"],
	schema: schemas.category,
	orderBy: "categories.name asc",
	softDelete: false,
});

const mainCategories = resourceRouter({
	table: "main_categories",
	searchColumns: ["main_categories.name"],
	writable: ["name"],
	schema: schemas.mainCategory,
	orderBy: "main_categories.name asc",
	softDelete: false,
});

const subcategories = resourceRouter({
	table: "subcategories",
	select: "subcategories.*, mc.name as main_category_name",
	listJoins:
		"left join main_categories mc on mc.id = subcategories.main_category_id",
	searchColumns: ["subcategories.name", "mc.name"],
	writable: ["name", "tagline", "description", "mainCategoryId"],
	schema: schemas.subcategory,
	orderBy: "mc.name asc, subcategories.name asc",
	softDelete: false,
});

const sales = resourceRouter({
	table: "sales",
	select:
		"sales.*, products.name as product_name, products.model as product_model, products.btu as product_btu, mc.name as product_type, client.name as client_name, client.last_name as client_last_name, u_seller.name as seller_name, statuses.slug as status_slug, statuses.label as status_label, priorities.label as priority_label, u_tech.name as technician_name",
	listJoins:
		"left join products on products.id = sales.product_id left join main_categories mc on mc.id = products.main_category_id left join client on client.id = sales.client_id left join users u_seller on u_seller.id = sales.sold_by left join users u_tech on u_tech.id = sales.technician_id left join statuses on statuses.id = sales.status_id left join priorities on priorities.id = sales.priority_id",
	searchColumns: [
		"products.name",
		"client.name",
		"client.last_name",
		"u_seller.name",
		"sales.payment_method",
		"sales.serial_number",
	],
	writable: [
		"productId",
		"clientId",
		"quantity",
		"unitPrice",
		"discount",
		"warranty",
		"installation",
		"mountingPrice",
		"systemValue",
		"prepayment",
		"transportPrice",
		"totalPrice",
		"paymentMethod",
		"paymentStatus",
		"statusId",
		"priorityId",
		"soldBy",
		"technicianId",
		"technicianNameCustom",
		"orderSource",
		"referralDetail",
		"address",
		"soldAt",
		"installationDate",
		"installationTime",
		"fiscalInvoiceNumber",
		"serialNumber",
		"systemNotes",
		"notes",
		"items",
		"propertyType",
		"clientTypeSnapshot",
		"clientNipt",
		"photos",
		"warrantyDocUrl",
	],
	schema: schemas.sale,
	beforeCreate: async (payload, req) => ({
		...payload,
		statusId: payload.statusId ?? (await lookupId("statuses", "pending")),
		soldBy: payload.soldBy ?? req.user.id,
	}),
});

sales.list = async (req, res, next) => {
	try {
		const { page, perPage, offset } = parsePagination(req);
		const params = [];
		const where = [];
		if (req.query.search) {
			params.push(`%${String(req.query.search).toLowerCase()}%`);
			where.push(
				`(
					lower(coalesce(merged.order_source::text, '')) like $${params.length}
					or lower(coalesce(merged.product_name::text, '')) like $${params.length}
					or lower(coalesce(merged.product_model::text, '')) like $${params.length}
					or lower(coalesce(merged.seller_name::text, '')) like $${params.length}
					or lower(coalesce(merged.serial_number::text, '')) like $${params.length}
					or lower(coalesce(merged.status_label::text, '')) like $${params.length}
				)`,
			);
		}
		if (req.query.status) {
			params.push(String(req.query.status));
			where.push(
				`lower(coalesce(merged.status_slug, '')) = lower($${params.length})`,
			);
		}
		const whereSql = where.length ? `where ${where.join(" and ")}` : "";

		const baseSelect = `
			from (
				select
					sales.id,
					'sales'::text as row_origin,
					sales.product_id,
					sales.client_id,
					sales.sold_by,
					sales.technician_id,
					sales.status_id,
					sales.priority_id,
					sales.address,
					sales.sold_at,
					sales.order_source,
					sales.referral_detail,
					null::text as order_number,
					products.name as product_name,
					products.model as product_model,
					products.btu as product_btu,
					mc.name as product_type,
					client.name as client_name,
					client.last_name as client_last_name,
					client.phone_number as client_phone,
					null::text as delivery_name,
					null::text as delivery_phone,
					null::text as delivery_address,
					null::text as delivery_city,
					sales.quantity,
					sales.unit_price,
					sales.discount,
					sales.system_value,
					sales.prepayment,
					sales.mounting_price,
					sales.transport_price,
					sales.total_price,
					sales.payment_method,
					statuses.slug as status_slug,
					statuses.label as status_label,
					sales.payment_status,
					priorities.label as priority_label,
					u_seller.name as seller_name,
					coalesce(u_tech.name, sales.technician_name_custom) as technician_name,
					sales.technician_name_custom,
					sales.installation_date,
					sales.installation_time,
					sales.fiscal_invoice_number,
					null::date as preferred_installation_date,
					sales.serial_number,
					sales.system_notes,
					sales.notes,
					sales.items,
					sales.property_type,
					sales.client_type_snapshot,
					sales.client_nipt,
					sales.warranty,
					sales.warranty_doc_url,
					sales.photos,
					sales.created_at
				from sales
				left join products on products.id = sales.product_id
				left join client on client.id = sales.client_id
				left join main_categories mc on mc.id = products.main_category_id
				left join users u_seller on u_seller.id = sales.sold_by
				left join users u_tech on u_tech.id = sales.technician_id
				left join statuses on statuses.id = sales.status_id
				left join priorities on priorities.id = sales.priority_id
				where sales.deleted_at is null

				union all

				select
					orders.id,
					'orders'::text as row_origin,
					null::bigint as product_id,
					orders.client_id,
					null::bigint as sold_by,
					null::bigint as technician_id,
					null::bigint as status_id,
					null::bigint as priority_id,
					orders.delivery_address as address,
					orders.created_at as sold_at,
					'app'::text as order_source,
					null::text as referral_detail,
					orders.order_number,
					coalesce(nullif(string_agg(distinct oi.product_name, ', '), ''), 'App order') as product_name,
					null::text as product_model,
					null::numeric as product_btu,
					null::text as product_type,
					null::text as client_name,
					null::text as client_last_name,
					null::text as client_phone,
					orders.delivery_name,
					orders.delivery_phone,
					orders.delivery_address,
					orders.delivery_city,
					coalesce(sum(oi.quantity), 0)::int as quantity,
					case
						when coalesce(sum(oi.quantity), 0) > 0
							then round(orders.subtotal / sum(oi.quantity)::numeric, 2)
						else null
					end as unit_price,
					orders.discount,
					orders.subtotal as system_value,
					0::numeric as prepayment,
					orders.installation_total as mounting_price,
					0::numeric as transport_price,
					orders.total as total_price,
					orders.payment_method,
					orders.status as status_slug,
					initcap(orders.status) as status_label,
					null::text as payment_status,
					null::text as priority_label,
					'App'::text as seller_name,
					null::text as technician_name,
					null::text as technician_name_custom,
					orders.preferred_installation_date::timestamptz as installation_date,
					null::text as installation_time,
					null::text as fiscal_invoice_number,
					orders.preferred_installation_date,
					null::text as serial_number,
					null::text as system_notes,
					orders.notes,
					null::jsonb as items,
					null::text as property_type,
					null::text as client_type_snapshot,
					null::text as client_nipt,
					null::int as warranty,
					null::text as warranty_doc_url,
					orders.photos,
					orders.created_at
				from orders
				left join order_items oi on oi.order_id = orders.id
				where orders.deleted_at is null
				group by orders.id
			) merged
		`;

		const allowedSalesSort = new Set([
			"id",
			"sold_at",
			"client_name",
			"client_phone",
			"address",
			"order_source",
			"product_name",
			"product_model",
			"product_btu",
			"product_type",
			"quantity",
			"unit_price",
			"system_value",
			"prepayment",
			"mounting_price",
			"transport_price",
			"discount",
			"total_price",
			"payment_method",
			"status_label",
			"payment_status",
			"priority_label",
			"seller_name",
			"technician_name",
			"installation_date",
			"installation_time",
			"fiscal_invoice_number",
			"serial_number",
			"warranty",
			"created_at",
		]);
		const rawSortBy = String(req.query.sort_by ?? req.query.sortBy ?? "");
		const sortDir =
			String(req.query.sort_dir ?? req.query.sortDir ?? "asc").toLowerCase() === "desc"
				? "desc"
				: "asc";
		const salesOrderSql = allowedSalesSort.has(rawSortBy)
			? `merged.${rawSortBy} ${sortDir} nulls last, merged.id desc`
			: "merged.created_at desc, merged.id desc";

		const totalResult = await query(
			`select count(*)::int as total ${baseSelect} ${whereSql}`,
			params,
		);
		const result = await query(
			`select merged.* ${baseSelect} ${whereSql}
			 order by ${salesOrderSql}
			 limit $${params.length + 1} offset $${params.length + 2}`,
			[...params, perPage, offset],
		);

		res.json({
			data: result.rows,
			meta: { page, per_page: perPage, total: totalResult.rows[0].total },
		});
	} catch (error) {
		next(error);
	}
};

const tasks = resourceRouter({
	table: "tasks",
	select: `tasks.*, statuses.slug as status_slug, statuses.label as status_label, priorities.slug as priority_slug,
    priorities.label as priority_label, sales.id as sale_number,
    coalesce(json_agg(distinct jsonb_build_object('id', tech.id, 'name', tech.name)) filter (where tech.id is not null), '[]') as technicians`,
	listJoins:
		"left join statuses on statuses.id = tasks.status_id left join priorities on priorities.id = tasks.priority_id left join sales on sales.id = tasks.sale_id left join task_technician tt on tt.task_id = tasks.id left join users tech on tech.id = tt.technician_id",
	searchColumns: [
		"tasks.title",
		"tasks.description",
		"statuses.label",
		"priorities.label",
	],
	groupBy:
		"group by tasks.id, statuses.slug, statuses.label, priorities.slug, priorities.label, sales.id",
	orderBy: "tasks.created_at desc, tasks.id desc",
	writable: [
		"title",
		"description",
		"saleId",
		"technicianJobId",
		"dueDate",
		"statusId",
		"priorityId",
		"createdBy",
		"photos",
	],
	schema: schemas.task,
	beforeCreate: async (payload, req) => ({
		...payload,
		statusId: payload.statusId ?? (await lookupId("statuses", "pending")),
		priorityId: payload.priorityId ?? (await lookupId("priorities", "medium")),
		createdBy: payload.createdBy ?? req.user.id,
	}),
	afterCreate: async (row, payload) =>
		syncTaskTechnicians(row.id, payload.technicianIds),
	afterUpdate: async (row, payload) => {
		if (payload.technicianIds)
			await syncTaskTechnicians(row.id, payload.technicianIds);
	},
});

const maintenance = resourceRouter({
	table: "inspections",
	select:
		"inspections.*, tasks.title as task_title, users.name as technician_name",
	listJoins:
		"left join tasks on tasks.id = inspections.task_id left join users on users.id = inspections.technician_id",
	searchColumns: [
		"tasks.title",
		"users.name",
		"inspections.status",
		"inspections.notes",
	],
	writable: [
		"taskId",
		"technicianId",
		"scheduledAt",
		"status",
		"notes",
		"photos",
		"videos",
	],
	schema: schemas.inspection,
});

const news = resourceRouter({
	table: "news",
	select: "news.*, users.name as creator_name",
	listJoins: "left join users on users.id = news.created_by",
	searchColumns: ["news.title", "news.content", "news.type"],
	writable: ["title", "content", "type", "image", "publishedAt", "createdBy"],
	schema: schemas.news,
	beforeCreate: (payload, req) => ({
		...payload,
		createdBy: payload.createdBy ?? req.user.id,
	}),
});

const tickets = resourceRouter({
	table: "tickets",
	select:
		"tickets.*, products.name as product_name, opener.name as opener_name, tech.name as technician_name, ticket_client.name as client_name, ticket_client.last_name as client_last_name",
	listJoins:
		"left join products on products.id = tickets.product_id left join users opener on opener.id = tickets.opened_by left join users tech on tech.id = tickets.assigned_to left join client ticket_client on ticket_client.id = tickets.client_id",
	searchColumns: [
		"tickets.title",
		"tickets.description",
		"tickets.status",
		"products.name",
		"opener.name",
		"tech.name",
		"ticket_client.name",
		"ticket_client.last_name",
	],
	writable: [
		"title",
		"description",
		"productId",
		"clientId",
		"status",
		"openedBy",
		"assignedTo",
		"photos",
		"videos",
		"resolvedAt",
	],
	schema: schemas.ticket,
	beforeCreate: (payload, req) => ({
		...payload,
		clientId: req.user.type === "client" ? req.user.id : payload.clientId,
		openedBy:
			req.user.type === "client" ? null : (payload.openedBy ?? req.user.id),
		status: payload.status ?? "new",
	}),
});

const complaints = resourceRouter({
	table: "complaints",
	select:
		"complaints.*, statuses.slug as status_slug, statuses.label as status_label, priorities.slug as priority_slug, priorities.label as priority_label, users.name as creator_name, complaint_client.name as account_client_name, complaint_client.last_name as account_client_last_name",
	listJoins:
		"left join statuses on statuses.id = complaints.status_id left join priorities on priorities.id = complaints.priority_id left join users on users.id = complaints.creator_id left join client complaint_client on complaint_client.id = complaints.client_id",
	searchColumns: [
		"complaints.title",
		"complaints.description",
		"complaints.client_name",
		"complaints.client_email",
		"complaints.client_phone",
		"complaint_client.name",
		"complaint_client.last_name",
	],
	writable: [
		"title",
		"description",
		"clientName",
		"clientPhone",
		"clientEmail",
		"location",
		"clientId",
		"statusId",
		"priorityId",
		"creatorId",
	],
	schema: schemas.complaint,
	beforeCreate: async (payload, req) => ({
		...payload,
		clientId: req.user.type === "client" ? req.user.id : payload.clientId,
		statusId: payload.statusId ?? (await lookupId("statuses", "pending")),
		priorityId: payload.priorityId ?? (await lookupId("priorities", "medium")),
		creatorId:
			req.user.type === "client" ? null : (payload.creatorId ?? req.user.id),
	}),
});

const projects = resourceRouter({
	table: "projects",
	select: `projects.*, client.name as client_name, client.last_name as client_last_name, users.name as assigned_to_name`,
	listJoins: `left join client on client.id = projects.client_id left join users on users.id = projects.assigned_to`,
	searchColumns: [
		"projects.description",
		"projects.status",
		"projects.environment",
		"client.name",
		"client.last_name",
	],
	writable: [
		"description",
		"environment",
		"areaSqm",
		"rooms",
		"clientId",
		"status",
		"assignedTo",
		"notes",
		"photos",
	],
	schema: schemas.project,
	beforeCreate: (payload, req) => ({
		...payload,
		clientId: req.user.type === "client" ? req.user.id : payload.clientId,
		status: payload.status ?? "pending",
	}),
});

const installations = resourceRouter({
	table: "installations",
	select: `installations.*,
    client.name as client_name, client.last_name as client_last_name,
    client.phone_number as client_phone, client.city as client_city,
    products.name as product_name, products.model as product_model,
    products.btu as product_btu, mc.name as product_type,
    u_seller.name as seller_name, u_tech.name as technician_name`,
	listJoins: `left join client on client.id = installations.client_id
    left join products on products.id = installations.product_id
    left join main_categories mc on mc.id = products.main_category_id
    left join users u_seller on u_seller.id = installations.sold_by
    left join users u_tech on u_tech.id = installations.technician_id`,
	searchColumns: [
		"client.name",
		"client.last_name",
		"client.phone_number",
		"products.name",
		"installations.serial_number",
		"installations.notes",
	],
	writable: [
		"orderDate",
		"clientId",
		"productId",
		"installationAddress",
		"orderSource",
		"quantity",
		"unitPrice",
		"discount",
		"totalPrice",
		"orderStatus",
		"paymentStatus",
		"priority",
		"soldBy",
		"technicianId",
		"installationDate",
		"serialNumber",
		"notes",
		"warranty",
		"photos",
	],
	schema: schemas.installation,
	beforeCreate: (payload, req) => ({
		...payload,
		soldBy: payload.soldBy ?? req.user.id,
		orderStatus: payload.orderStatus ?? "pending",
		paymentStatus: payload.paymentStatus ?? "unpaid",
	}),
});

router.get("/orders", staff, async (req, res, next) => {
	try {
		const { page, perPage, offset } = parsePagination(req);
		const params = [];
		const where = ["orders.deleted_at is null"];
		if (req.query.search) {
			params.push(`%${String(req.query.search).toLowerCase()}%`);
			where.push(
				`(lower(orders.order_number) like $${params.length} or lower(coalesce(c.name, '')) like $${params.length} or lower(coalesce(c.last_name, '')) like $${params.length} or lower(coalesce(orders.delivery_phone, '')) like $${params.length})`,
			);
		}
		if (req.query.status) {
			params.push(req.query.status);
			where.push(`orders.status = $${params.length}`);
		}
		const whereSql = `where ${where.join(" and ")}`;
		const totalResult = await query(
			`select count(*)::int as total
			 from orders
			 left join client c on c.id = orders.client_id
			 ${whereSql}`,
			params,
		);
		const result = await query(
			`select orders.*, c.name as client_name, c.last_name as client_last_name,
			        c.phone_number as client_phone,
			        count(oi.id)::int as items_count,
			        coalesce(sum(oi.quantity), 0)::int as total_quantity
			 from orders
			 left join client c on c.id = orders.client_id
			 left join order_items oi on oi.order_id = orders.id
			 ${whereSql}
			 group by orders.id, c.id
			 order by orders.created_at desc
			 limit $${params.length + 1} offset $${params.length + 2}`,
			[...params, perPage, offset],
		);
		res.json({
			data: result.rows,
			meta: { page, per_page: perPage, total: totalResult.rows[0].total },
		});
	} catch (error) {
		next(error);
	}
});

router.get("/orders/:id", staff, async (req, res, next) => {
	try {
		const orderResult = await query(
			`select orders.*, c.name as client_name, c.last_name as client_last_name,
			        c.phone_number as client_phone
			 from orders
			 left join client c on c.id = orders.client_id
			 where orders.id = $1 and orders.deleted_at is null`,
			[req.params.id],
		);
		const order = orderResult.rows[0];
		if (!order) throw notFound();
		const itemsResult = await query(
			"select * from order_items where order_id = $1 order by id",
			[order.id],
		);
		res.json({ data: { ...order, items: itemsResult.rows } });
	} catch (error) {
		next(error);
	}
});

router.put("/orders/:id", staff, async (req, res, next) => {
	try {
		const raw = req.body ?? {};
		const allowed = {
			deliveryName: "delivery_name",
			deliveryPhone: "delivery_phone",
			deliveryAddress: "delivery_address",
			deliveryCity: "delivery_city",
			paymentMethod: "payment_method",
			status: "status",
			preferredInstallationDate: "preferred_installation_date",
			notes: "notes",
			photos: "photos",
		};
		const entries = Object.entries(allowed)
			.filter(([key]) => raw[key] !== undefined)
			.map(([key, column]) => [column, raw[key]]);

		if (!entries.length) {
			return res.status(422).json({ message: "No writable fields supplied" });
		}

		const values = entries.map(([column, value]) => {
			if (column === "photos") return value ? JSON.stringify(value) : null;
			return value === "" ? null : value;
		});
		const sets = entries.map(([column], index) => `${column} = $${index + 1}`);
		const result = await query(
			`update orders
			 set ${sets.join(", ")}, updated_at = now()
			 where id = $${values.length + 1} and deleted_at is null
			 returning *`,
			[...values, req.params.id],
		);

		const row = result.rows[0];
		if (!row) throw notFound();
		res.json({ data: row });
	} catch (error) {
		next(error);
	}
});

router.delete("/orders/:id", staff, async (req, res, next) => {
	try {
		const result = await query(
			`update orders
			 set deleted_at = now(), updated_at = now()
			 where id = $1 and deleted_at is null
			 returning *`,
			[req.params.id],
		);
		const row = result.rows[0];
		if (!row) throw notFound();
		res.json({ message: "Deleted", data: row });
	} catch (error) {
		next(error);
	}
});

const errorCodes = resourceRouter({
	table: "error_codes",
	select:
		"error_codes.id, error_codes.code, error_codes.name, error_codes.description, error_codes.causes, error_codes.action, error_codes.severity, error_codes.product_id, products.name as product_name, error_codes.created_at, error_codes.updated_at",
	listJoins: "left join products on products.id = error_codes.product_id",
	searchColumns: [
		"error_codes.code",
		"error_codes.name",
		"error_codes.description",
		"error_codes.causes",
		"error_codes.action",
		"products.name",
	],
	writable: [
		"code",
		"name",
		"description",
		"causes",
		"action",
		"severity",
		"productId",
	],
	schema: schemas.errorCode,
});

mount("/users", users, [admin]);

router.get("/clients/:id/details", staff, async (req, res, next) => {
	try {
		const clientId = req.params.id;
		const clientRes = await query(
			`select client.*, roles.name as role
			 from client
			 left join roles on roles.id = client.role_id
			 where client.id = $1 and client.deleted_at is null`,
			[clientId],
		);
		const clientRow = clientRes.rows[0];
		if (!clientRow) throw notFound("Client not found");
		const { password, remember_token, ...safeClient } = clientRow;

		const safeQuery = (sql, params) =>
			query(sql, params)
				.then((r) => r.rows)
				.catch(() => []);

		const [salesRows, ordersRows, maintReqRows, inspectionRows, ticketRows, complaintRows] =
			await Promise.all([
				safeQuery(
					`select sales.*, products.name as product_name, products.model as product_model,
					        statuses.label as status_label, priorities.label as priority_label,
					        u_seller.name as seller_name, u_tech.name as technician_name
					 from sales
					 left join products on products.id = sales.product_id
					 left join statuses on statuses.id = sales.status_id
					 left join priorities on priorities.id = sales.priority_id
					 left join users u_seller on u_seller.id = sales.sold_by
					 left join users u_tech on u_tech.id = sales.technician_id
					 where sales.client_id = $1 and sales.deleted_at is null
					 order by coalesce(sales.sold_at, sales.created_at) desc`,
					[clientId],
				),
				safeQuery(
					`select orders.id, orders.order_number, orders.status as status_label,
					        orders.payment_method, orders.total as total_price, orders.discount,
					        orders.preferred_installation_date as installation_date, orders.notes,
					        orders.created_at,
					        coalesce(string_agg(distinct oi.product_name, ', '), 'App Order') as product_name,
					        coalesce(sum(oi.quantity), 0)::int as quantity
					 from orders
					 left join order_items oi on oi.order_id = orders.id
					 where orders.client_id = $1 and orders.deleted_at is null
					 group by orders.id
					 order by orders.created_at desc`,
					[clientId],
				),
				safeQuery(
					`select id, kind, product_name, product_location, preferred_date,
					        contact_name, contact_phone, notes, answers, status, created_at
					 from maintenance_requests
					 where client_id = $1
					 order by created_at desc`,
					[clientId],
				),
				safeQuery(
					`select inspections.id, inspections.scheduled_at, inspections.status, inspections.notes,
					        tasks.title as task_title, users.name as technician_name, inspections.created_at
					 from inspections
					 join tasks on tasks.id = inspections.task_id
					 join sales on sales.id = tasks.sale_id
					 left join users on users.id = inspections.technician_id
					 where sales.client_id = $1 and inspections.deleted_at is null
					 order by inspections.scheduled_at desc`,
					[clientId],
				),
				safeQuery(
					`select tickets.id, tickets.title, tickets.description, tickets.status,
					        tickets.created_at, tickets.resolved_at,
					        products.name as product_name, tech.name as technician_name
					 from tickets
					 left join products on products.id = tickets.product_id
					 left join users tech on tech.id = tickets.assigned_to
					 where tickets.client_id = $1 and tickets.deleted_at is null
					 order by tickets.created_at desc`,
					[clientId],
				),
				safeQuery(
					`select complaints.id, complaints.title, complaints.description, complaints.location,
					        complaints.created_at, statuses.label as status_label, priorities.label as priority_label
					 from complaints
					 left join statuses on statuses.id = complaints.status_id
					 left join priorities on priorities.id = complaints.priority_id
					 where complaints.client_id = $1 and complaints.deleted_at is null
					 order by complaints.created_at desc`,
					[clientId],
				),
			]);

		const maintenanceRequests = maintReqRows.filter((r) => r.kind !== "service");
		const serviceRequests = maintReqRows.filter((r) => r.kind === "service");

		res.json({
			data: {
				client: safeClient,
				sales: [
					...salesRows.map((s) => ({ ...s, source: "sale" })),
					...ordersRows.map((o) => ({ ...o, source: "app_order" })),
				],
				maintenance: {
					requests: maintenanceRequests,
					inspections: inspectionRows,
				},
				service: {
					tickets: ticketRows,
					requests: serviceRequests,
					complaints: complaintRows,
				},
			},
		});
	} catch (error) {
		next(error);
	}
});

mount("/clients", clients, [staff]);

const EXCEL_ERR_RE = /^#(NAME\?|REF!|VALUE!|N\/A|DIV\/0!|NUM!|NULL!)$/i;
function cleanExcelStr(val) {
	if (val === null || val === undefined) return null;
	const s = String(val).trim();
	return !s || EXCEL_ERR_RE.test(s) ? null : s;
}
function cleanExcelNum(val, fallback = null) {
	if (val === null || val === undefined || val === "") return fallback;
	if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
	const s = String(val).trim();
	if (!s || EXCEL_ERR_RE.test(s)) return fallback;
	const n = Number(s.replace(/,/g, ""));
	return Number.isFinite(n) ? n : fallback;
}
function cleanExcelDate(val) {
	const s = cleanExcelStr(val);
	if (!s) return null;
	if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
	const d = new Date(s);
	return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

router.post("/clients/import-excel", admin, async (req, res, next) => {
	try {
		const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
		if (!rows.length) {
			return res.status(422).json({ message: "No client rows provided." });
		}

		const roleRes = await query(
			"select id from roles where name = 'client' limit 1",
		);
		const clientRoleId = roleRes.rows[0]?.id ?? null;
		const defaultPasswordHash = await bcrypt.hash(
			randomBytes(12).toString("base64url"),
			10,
		);

		let imported = 0;
		let skipped = 0;
		let failed = 0;

		for (const row of rows) {
			const clientCode = cleanExcelStr(row.clientCode);
			const name = cleanExcelStr(row.name);
			if (!clientCode && !name) {
				skipped++;
				continue;
			}
			try {
				const rawType = cleanExcelStr(row.clientType);
				const clientType = rawType ? rawType.toLowerCase() : "individual";
				await query(
					`insert into client (
						client_code, name, last_name, phone_number, client_type,
						purchases_count, first_invoice_date, last_invoice_date, years_as_client,
						maintenance_contract, products_bought, system_classes, residential_commercial,
						final_use, total_spent, avg_purchase, largest_invoice, possible_reseller,
						latest_warranty_end, units_in_warranty, next_maintenance_due, next_maintenance_task,
						upcoming_tasks_12m, service_tickets_count, segment_tag, followup_priority,
						email, address, preferred_technician, loyalty_points, notes,
						role_id, created_by, password, must_change_password
					) values (
						$1, $2, '', $3, $4,
						$5, $6, $7, $8,
						$9, $10, $11, $12,
						$13, $14, $15, $16, $17,
						$18, $19, $20, $21,
						$22, $23, $24, $25,
						$26, $27, $28, $29, $30,
						$31, $32, $33, true
					)
					on conflict (client_code) where client_code is not null do update set
						name = excluded.name,
						phone_number = coalesce(excluded.phone_number, client.phone_number),
						client_type = excluded.client_type,
						purchases_count = excluded.purchases_count,
						first_invoice_date = excluded.first_invoice_date,
						last_invoice_date = excluded.last_invoice_date,
						years_as_client = excluded.years_as_client,
						maintenance_contract = excluded.maintenance_contract,
						products_bought = excluded.products_bought,
						system_classes = excluded.system_classes,
						residential_commercial = excluded.residential_commercial,
						final_use = excluded.final_use,
						total_spent = excluded.total_spent,
						avg_purchase = excluded.avg_purchase,
						largest_invoice = excluded.largest_invoice,
						possible_reseller = excluded.possible_reseller,
						latest_warranty_end = excluded.latest_warranty_end,
						units_in_warranty = excluded.units_in_warranty,
						next_maintenance_due = excluded.next_maintenance_due,
						next_maintenance_task = excluded.next_maintenance_task,
						upcoming_tasks_12m = excluded.upcoming_tasks_12m,
						service_tickets_count = excluded.service_tickets_count,
						segment_tag = excluded.segment_tag,
						followup_priority = excluded.followup_priority,
						email = coalesce(excluded.email, client.email),
						address = coalesce(excluded.address, client.address),
						preferred_technician = coalesce(excluded.preferred_technician, client.preferred_technician),
						loyalty_points = excluded.loyalty_points,
						notes = coalesce(excluded.notes, client.notes),
						deleted_at = null,
						updated_at = now()`,
					[
						clientCode,
						name ?? clientCode,
						cleanExcelStr(row.phoneNumber),
						clientType,
						Math.round(cleanExcelNum(row.purchasesCount, 0) ?? 0),
						cleanExcelDate(row.firstInvoiceDate),
						cleanExcelDate(row.lastInvoiceDate),
						cleanExcelNum(row.yearsAsClient, null),
						cleanExcelStr(row.maintenanceContract) ?? "No",
						cleanExcelStr(row.productsBought),
						cleanExcelStr(row.systemClasses),
						cleanExcelStr(row.residentialCommercial),
						cleanExcelStr(row.finalUse),
						cleanExcelNum(row.totalSpent, 0) ?? 0,
						cleanExcelNum(row.avgPurchase, 0) ?? 0,
						cleanExcelNum(row.largestInvoice, 0) ?? 0,
						cleanExcelStr(row.possibleReseller),
						cleanExcelDate(row.latestWarrantyEnd),
						Math.round(cleanExcelNum(row.unitsInWarranty, 0) ?? 0),
						cleanExcelDate(row.nextMaintenanceDue),
						cleanExcelStr(row.nextMaintenanceTask),
						Math.round(cleanExcelNum(row.upcomingTasks12m, 0) ?? 0),
						Math.round(cleanExcelNum(row.serviceTicketsCount, 0) ?? 0),
						cleanExcelStr(row.segmentTag),
						cleanExcelStr(row.followupPriority),
						cleanExcelStr(row.email),
						cleanExcelStr(row.address),
						cleanExcelStr(row.preferredTechnician),
						Math.round(cleanExcelNum(row.loyaltyPoints, 0) ?? 0),
						cleanExcelStr(row.notes),
						clientRoleId,
						req.user.id,
						defaultPasswordHash,
					],
				);
				imported++;
			} catch {
				failed++;
			}
		}

		res.json({
			message: `Imported ${imported} clients${skipped ? `, skipped ${skipped}` : ""}${failed ? `, failed ${failed}` : ""}.`,
			imported,
			skipped,
			failed,
		});
		await logAudit({
			req,
			module: "clients",
			action: "import",
			recordLabel: `Excel import (${imported} clients)`,
			changes: { imported, skipped, failed },
		});
	} catch (error) {
		next(error);
	}
});
mount("/categories", categories, [staff]);
mount("/main-categories", mainCategories, { read: [], write: [staff] });
mount("/subcategories", subcategories, { read: [], write: [staff] });
mount("/products", products, { read: [], write: [staff] });
mount("/sales", sales, [staff]);
mount("/installations", installations, [ops]);
mount("/tasks", tasks, [ops]);
mount("/maintenance", maintenance, [ops]);
mount("/news", news, { read: [], write: [manager] });
mount("/tickets", tickets, [ops]);
mount("/complaints", complaints, [ops]);
mount("/projects", projects, [ops]);
mount("/error-codes", errorCodes, { read: [], write: [admin] });
mount("/error_codes", errorCodes, { read: [], write: [admin] });

router.get("/audit-logs", admin, async (req, res, next) => {
	try {
		const { page, perPage, offset } = parsePagination(req);
		const params = [];
		const where = [];

		if (req.query.module && req.query.module !== "all") {
			params.push(String(req.query.module));
			where.push(`module = $${params.length}`);
		}
		if (req.query.action && req.query.action !== "all") {
			params.push(String(req.query.action));
			where.push(`action = $${params.length}`);
		}
		if (String(req.query.exclude_admins) === "true") {
			where.push(`coalesce(lower(user_role), '') <> 'admin'`);
		}
		if (req.query.search) {
			params.push(`%${String(req.query.search).toLowerCase()}%`);
			where.push(
				`(lower(coalesce(user_name, '')) like $${params.length}
				  or lower(coalesce(record_label, '')) like $${params.length}
				  or lower(coalesce(module, '')) like $${params.length}
				  or lower(coalesce(changes::text, '')) like $${params.length})`,
			);
		}

		const whereSql = where.length ? `where ${where.join(" and ")}` : "";
		const countFilterForTabs =
			String(req.query.exclude_admins) === "true"
				? `where coalesce(lower(user_role), '') <> 'admin'`
				: "";

		const [totalRes, rowsRes, tabCountsRes] = await Promise.all([
			query(`select count(*)::int as total from audit_logs ${whereSql}`, params),
			query(
				`select * from audit_logs ${whereSql}
				 order by created_at desc, id desc
				 limit $${params.length + 1} offset $${params.length + 2}`,
				[...params, perPage, offset],
			),
			query(
				`select module, count(*)::int as count
				 from audit_logs ${countFilterForTabs}
				 group by module`,
			),
		]);

		const tabCounts = Object.fromEntries(
			tabCountsRes.rows.map((r) => [r.module, r.count]),
		);

		res.json({
			data: rowsRes.rows,
			meta: { page, per_page: perPage, total: totalRes.rows[0].total },
			tab_counts: tabCounts,
		});
	} catch (error) {
		next(error);
	}
});

router.post("/upload-warranty", staff, (req, res, next) => {
	uploadWarrantyDoc(req, res, (err) => {
		if (err) return next(err);
		if (!req.file) return res.status(400).json({ message: "No file uploaded" });
		const fileUrl = `/uploads/warranties/${req.file.filename}`;
		res.json({
			url: fileUrl,
			filename: req.file.originalname,
			size: req.file.size,
		});
	});
});

router.get("/my/tickets", async (req, res, next) => {
	try {
		const { page, perPage, offset } = parsePagination(req);
		const ownerColumn =
			req.user.type === "client" ? "tickets.client_id" : "tickets.opened_by";
		const params = [req.user.id];
		const where = [`${ownerColumn} = $1`, "tickets.deleted_at is null"];
		if (req.query.search) {
			params.push(`%${String(req.query.search).toLowerCase()}%`);
			where.push(
				`(lower(tickets.title) like $${params.length} or lower(tickets.description) like $${params.length})`,
			);
		}
		const whereSql = `where ${where.join(" and ")}`;
		const totalResult = await query(
			`select count(*)::int as total from tickets ${whereSql}`,
			params,
		);
		const result = await query(
			`select tickets.*, products.name as product_name, users.name as technician_name, client.name as client_name, client.last_name as client_last_name
       from tickets
       left join products on products.id = tickets.product_id
       left join users on users.id = tickets.assigned_to
       left join client on client.id = tickets.client_id
       ${whereSql}
       order by tickets.created_at desc
       limit $${params.length + 1} offset $${params.length + 2}`,
			[...params, perPage, offset],
		);
		res.json({
			data: result.rows,
			meta: { page, per_page: perPage, total: totalResult.rows[0].total },
		});
	} catch (error) {
		next(error);
	}
});

router.post("/my/tickets", tickets.create);

router.get("/my/complaints", async (req, res, next) => {
	try {
		const { page, perPage, offset } = parsePagination(req);
		const ownerColumn =
			req.user.type === "client"
				? "complaints.client_id"
				: "complaints.creator_id";
		const params = [req.user.id];
		const where = [`${ownerColumn} = $1`, "complaints.deleted_at is null"];
		if (req.query.search) {
			params.push(`%${String(req.query.search).toLowerCase()}%`);
			where.push(
				`(lower(complaints.title) like $${params.length} or lower(coalesce(complaints.description, '')) like $${params.length})`,
			);
		}
		const whereSql = `where ${where.join(" and ")}`;
		const totalResult = await query(
			`select count(*)::int as total from complaints ${whereSql}`,
			params,
		);
		const result = await query(
			`select complaints.*, statuses.slug as status_slug, statuses.label as status_label, priorities.slug as priority_slug, priorities.label as priority_label
       from complaints
       left join statuses on statuses.id = complaints.status_id
       left join priorities on priorities.id = complaints.priority_id
       ${whereSql}
       order by complaints.created_at desc
       limit $${params.length + 1} offset $${params.length + 2}`,
			[...params, perPage, offset],
		);
		res.json({
			data: result.rows,
			meta: { page, per_page: perPage, total: totalResult.rows[0].total },
		});
	} catch (error) {
		next(error);
	}
});

router.post("/my/complaints", complaints.create);

router.get("/my/projects", async (req, res, next) => {
	try {
		const { page, perPage, offset } = parsePagination(req);
		const params = [req.user.id];
		const where = ["projects.client_id = $1", "projects.deleted_at is null"];
		if (req.query.search) {
			params.push(`%${String(req.query.search).toLowerCase()}%`);
			where.push(
				`(lower(coalesce(projects.description, '')) like $${params.length} or lower(coalesce(projects.environment, '')) like $${params.length})`,
			);
		}
		const whereSql = `where ${where.join(" and ")}`;
		const totalResult = await query(
			`select count(*)::int as total from projects ${whereSql}`,
			params,
		);
		const result = await query(
			`select projects.*, users.name as assigned_to_name
       from projects
       left join users on users.id = projects.assigned_to
       ${whereSql}
       order by projects.created_at desc
       limit $${params.length + 1} offset $${params.length + 2}`,
			[...params, perPage, offset],
		);
		res.json({
			data: result.rows,
			meta: { page, per_page: perPage, total: totalResult.rows[0].total },
		});
	} catch (error) {
		next(error);
	}
});

router.post("/my/projects", projects.create);

router.post("/tools/btu", (req, res) => {
	const area = Number(req.body.area || 0);
	const height = Number(req.body.height || 0);
	const occupants = Number(req.body.occupants || 0);
	const sun = req.body.sun || "medium";
	const insulation = req.body.insulation || "average";
	const ranges = [
		[9, 14, 7000],
		[15, 20, 9000],
		[28, 35, 12000],
		[36, 45, 24000],
	];

	let base = 0;
	for (const [min, max, value] of ranges) {
		if (area >= min && area <= max) {
			base = value;
			break;
		}
	}
	if (!base) base = Math.round(area * 600);

	const heightFt = height * 3.28084;
	let btu = base * (heightFt > 0 ? heightFt / 8 : 1);
	btu += occupants * 600;
	btu *= 1 + (sun === "high" ? 0.1 : sun === "low" ? -0.1 : 0);
	btu *= 1 + (insulation === "poor" ? 0.1 : insulation === "good" ? -0.1 : 0);

	res.json({ btu: Math.max(0, Math.round(btu / 100) * 100) });
});

router.get("/lookups", async (req, res, next) => {
	try {
		const [
			roles,
			statuses,
			priorities,
			categories,
			mainCategoriesRows,
			subcategoriesRows,
			technicianJobs,
			technicians,
			users,
			clients,
			products,
		] = await Promise.all([
			query("select * from roles order by name"),
			query("select * from statuses order by sort_order"),
			query("select * from priorities order by sort_order"),
			query("select * from categories order by name"),
			query("select * from main_categories order by name"),
			query(
				"select subcategories.*, mc.name as main_category_name from subcategories left join main_categories mc on mc.id = subcategories.main_category_id order by mc.name, subcategories.name",
			),
			query("select * from technician_jobs order by title"),
			query(
				"select users.id, users.name, users.email from users join roles on roles.id = users.role_id where roles.name = 'teknik' and users.deleted_at is null order by users.name",
			),
			query(
				"select id, name, email from users where deleted_at is null order by name",
			),
			query(
				"select id, name, last_name, email, phone_number, address, client_type, nipt, residential_commercial from client where deleted_at is null order by name",
			),
			query(
				"select id, name, sku, price, stock from products where deleted_at is null order by name",
			),
		]);
		const clientOnly = req.user.role === "client";
		res.json({
			roles: clientOnly ? [] : roles.rows,
			statuses: statuses.rows,
			priorities: priorities.rows,
			categories: categories.rows,
			main_categories: mainCategoriesRows.rows,
			subcategories: subcategoriesRows.rows,
			technician_jobs: technicianJobs.rows,
			technicians: clientOnly ? [] : technicians.rows,
			users: clientOnly ? [] : users.rows,
			clients: clientOnly ? [] : clients.rows,
			products: products.rows,
		});
	} catch (error) {
		next(error);
	}
});

router.patch("/tasks/:id/status", ops, async (req, res, next) => {
	try {
		const result = await query(
			"update tasks set status_id = $1, updated_at = now() where id = $2 and deleted_at is null returning *",
			[req.body.status_id, req.params.id],
		);
		res.json({ data: result.rows[0] });
	} catch (error) {
		next(error);
	}
});

router.post("/tasks/:id/comments", ops, async (req, res, next) => {
	try {
		const result = await query(
			"insert into comments (task_id, user_id, body) values ($1, $2, $3) returning *",
			[req.params.id, req.user.id, req.body.body],
		);
		res.status(201).json({ data: result.rows[0] });
	} catch (error) {
		next(error);
	}
});

router.get("/reports", ops, async (req, res, next) => {
	try {
		const result = await query(
			`select reports.*, tasks.title as task_title, tasks.due_date, statuses.label as status_label
       from reports
       join tasks on tasks.id = reports.task_id
       left join statuses on statuses.id = tasks.status_id
       order by reports.created_at desc`,
		);
		res.json({ data: result.rows, meta: { total: result.rowCount } });
	} catch (error) {
		next(error);
	}
});

// ── Product image gallery endpoints ──────────────────────────────────────────

router.post("/products/:id/images", staff, (req, res, next) => {
	uploadProductImage(req, res, async (err) => {
		if (err) return res.status(400).json({ message: err.message });
		if (!req.file)
			return res.status(400).json({ message: "No image file provided" });
		try {
			const productId = req.params.id;
			const imagePath = `/uploads/products/${req.file.filename}`;

			const existing = await query(
				"select id from product_images where product_id = $1 limit 1",
				[productId],
			);
			const isFirst = existing.rows.length === 0;

			const result = await query(
				`insert into product_images (product_id, image_path, is_main, position)
         values ($1, $2, $3, coalesce((select max(position)+1 from product_images where product_id = $1), 0))
         returning *`,
				[productId, imagePath, isFirst],
			);

			if (isFirst) {
				await query("update products set main_image = $1 where id = $2", [
					imagePath,
					productId,
				]);
			}

			res.status(201).json({ data: result.rows[0] });
		} catch (dbErr) {
			await fs
				.unlink(path.join(uploadsRoot, "products", req.file.filename))
				.catch(() => {});
			next(dbErr);
		}
	});
});

router.delete(
	"/products/:id/images/:imageId",
	staff,
	async (req, res, next) => {
		try {
			const { id: productId, imageId } = req.params;
			const found = await query(
				"select * from product_images where id = $1 and product_id = $2",
				[imageId, productId],
			);
			if (!found.rows[0]) throw notFound();

			const { image_path, is_main } = found.rows[0];

			await query("delete from product_images where id = $1", [imageId]);

			const filename = path.basename(image_path);
			await fs
				.unlink(path.join(uploadsRoot, "products", filename))
				.catch(() => {});

			if (is_main) {
				const next_ = await query(
					"select image_path from product_images where product_id = $1 order by position, id limit 1",
					[productId],
				);
				const newMain = next_.rows[0]?.image_path ?? null;
				await query("update products set main_image = $1 where id = $2", [
					newMain,
					productId,
				]);
				if (newMain) {
					await query(
						"update product_images set is_main = true where product_id = $1 and image_path = $2",
						[productId, newMain],
					);
				}
			}

			res.json({ message: "Deleted" });
		} catch (error) {
			next(error);
		}
	},
);

router.patch(
	"/products/:id/images/:imageId/set-main",
	staff,
	async (req, res, next) => {
		try {
			const { id: productId, imageId } = req.params;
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
			await query("update products set main_image = $1 where id = $2", [
				found.rows[0].image_path,
				productId,
			]);

			res.json({ data: { ...found.rows[0], is_main: true } });
		} catch (error) {
			next(error);
		}
	},
);

router.patch(
	"/products/:id/images/reorder",
	staff,
	async (req, res, next) => {
		try {
			const productId = req.params.id;
			const { order } = req.body;
			if (!Array.isArray(order) || order.length === 0) {
				return res.status(400).json({ message: "Invalid order array" });
			}

			for (let i = 0; i < order.length; i++) {
				const item = order[i];
				const isMain = i === 0;
				if (typeof item === "number" || (!isNaN(Number(item)) && String(item).trim() !== "")) {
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

			res.json({ message: "Images reordered", data: updated.rows });
		} catch (error) {
			next(error);
		}
	},
);

router.put(
	"/products/:id/images/reorder",
	staff,
	async (req, res, next) => {
		try {
			const productId = req.params.id;
			const { order } = req.body;
			if (!Array.isArray(order) || order.length === 0) {
				return res.status(400).json({ message: "Invalid order array" });
			}

			for (let i = 0; i < order.length; i++) {
				const item = order[i];
				const isMain = i === 0;
				if (typeof item === "number" || (!isNaN(Number(item)) && String(item).trim() !== "")) {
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

			res.json({ message: "Images reordered", data: updated.rows });
		} catch (error) {
			next(error);
		}
	},
);

export default router;
