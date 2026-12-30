import { query } from "./db/pool.js";

const REDACTED_KEYS = new Set([
	"password",
	"remember_token",
	"updated_at",
	"created_at",
]);

const TABLE_TO_MODULE = {
	client: "clients",
	products: "products",
	categories: "products",
	main_categories: "products",
	subcategories: "products",
	sales: "sales",
	orders: "sales",
	installations: "installations",
	tasks: "tasks",
	inspections: "maintenance",
	projects: "projects",
	news: "news",
	users: "users",
	error_codes: "error_codes",
	tickets: "tasks",
	complaints: "tasks",
};

export function resolveModuleFromTable(table) {
	return TABLE_TO_MODULE[table] || table;
}

export function extractRecordLabel(row, fallbackId = "") {
	if (!row || typeof row !== "object") return fallbackId ? `#${fallbackId}` : "";
	const fullName = [row.name, row.last_name].filter(Boolean).join(" ").trim();
	const candidate =
		row.title ||
		fullName ||
		row.group_name ||
		row.order_number ||
		row.code ||
		row.email ||
		row.sku ||
		"";
	if (candidate) return String(candidate).slice(0, 240);
	return row.id ? `#${row.id}` : fallbackId ? `#${fallbackId}` : "";
}

function normalizeVal(val) {
	if (val === undefined || val === "") return null;
	if (val instanceof Date) return val.toISOString();
	return val;
}

export function computeDiff(oldRow, newRow) {
	if (!oldRow || !newRow) return null;
	const diff = {};
	const keys = new Set([...Object.keys(oldRow), ...Object.keys(newRow)]);
	for (const key of keys) {
		if (REDACTED_KEYS.has(key)) continue;
		const a = normalizeVal(oldRow[key]);
		const b = normalizeVal(newRow[key]);
		if (JSON.stringify(a) !== JSON.stringify(b)) {
			diff[key] = { old: a, new: b };
		}
	}
	return Object.keys(diff).length ? diff : null;
}

function sanitizeSnapshot(row) {
	if (!row || typeof row !== "object") return null;
	const out = {};
	for (const [k, v] of Object.entries(row)) {
		if (REDACTED_KEYS.has(k)) continue;
		if (v !== null && v !== undefined && v !== "") {
			out[k] = v instanceof Date ? v.toISOString() : v;
		}
	}
	return out;
}

export async function logAudit({
	req,
	module,
	action,
	recordId = null,
	recordLabel = null,
	oldRow = null,
	newRow = null,
	changes = null,
}) {
	try {
		const user = req?.user;
		const userId = user?.type === "user" ? user.id : null;
		const userName =
			[user?.name, user?.last_name].filter(Boolean).join(" ").trim() ||
			user?.email ||
			user?.phone_number ||
			"System";
		const userRole = user?.role || user?.type || "unknown";

		let finalChanges = changes;
		if (!finalChanges) {
			if (action === "update" && oldRow && newRow) {
				finalChanges = computeDiff(oldRow, newRow);
				if (!finalChanges) return; // Nothing actually changed
			} else if (action === "create" && newRow) {
				finalChanges = { created: sanitizeSnapshot(newRow) };
			} else if (action === "delete" && oldRow) {
				finalChanges = { deleted: sanitizeSnapshot(oldRow) };
			}
		}

		const label =
			recordLabel ||
			extractRecordLabel(newRow || oldRow, recordId);

		await query(
			`insert into audit_logs (
				module, action, record_id, record_label,
				user_id, user_name, user_role, changes
			) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
			[
				String(module),
				String(action),
				recordId != null ? String(recordId) : null,
				label || null,
				userId,
				userName,
				userRole,
				finalChanges ? JSON.stringify(finalChanges) : null,
			],
		);
	} catch (err) {
		console.warn("Audit log write skipped:", err.message);
	}
}
