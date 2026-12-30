import { Router } from "express";
import { z } from "zod";
import { requireRoles } from "../auth.js";
import {
	findClientsForSeasonalMessage,
	removeToken,
	saveToken,
	sendPush,
	sendPushToAllClients,
} from "../push.js";
import {
	isWhatsAppConfigured,
	sendWhatsAppBulk,
	sendWhatsAppMessage,
} from "../whatsapp.js";
import { logAudit } from "../audit.js";
import { query } from "../db/pool.js";

const router = Router();

// ─── Save / update push token (called by the app after login) ────────────────
router.post("/push-token", async (req, res, next) => {
	try {
		const { token } = z.object({ token: z.string().min(1) }).parse(req.body);
		await saveToken(req.user.type, req.user.id, token);
		res.json({ message: "Token saved." });
	} catch (err) {
		next(err);
	}
});

// ─── Delete push token on logout ─────────────────────────────────────────────
router.delete("/push-token", async (req, res, next) => {
	try {
		await removeToken(req.user.type, req.user.id);
		res.json({ message: "Token removed." });
	} catch (err) {
		next(err);
	}
});

// ─── Send notification to one or more specific clients (staff/admin only) ────
router.post(
	"/notifications/send",
	requireRoles("admin", "menaxher", "shites", "teknik"),
	async (req, res, next) => {
		try {
			const schema = z.object({
				title: z.string().min(1),
				body: z.string().min(1),
				clientIds: z.array(z.coerce.number()).optional(),
				allClients: z.boolean().optional(),
				data: z.record(z.unknown()).optional(),
			});
			const payload = schema.parse(req.body);

			if (payload.allClients) {
				await sendPushToAllClients(
					payload.title,
					payload.body,
					payload.data ?? {},
				);
			} else {
				const ids = payload.clientIds ?? [];
				if (!ids.length)
					return res
						.status(422)
						.json({ message: "clientIds required when allClients is false." });
				await sendPush(
					ids.map((id) => ({ type: "client", id })),
					payload.title,
					payload.body,
					payload.data ?? {},
				);
			}
			await logAudit({
				req,
				module: "notifications",
				action: "send",
				recordLabel: payload.title,
				changes: {
					allClients: Boolean(payload.allClients),
					recipientCount: payload.allClients ? "all" : (payload.clientIds?.length ?? 0),
					body: payload.body,
				},
			});
			res.json({ message: "Notification sent." });
		} catch (err) {
			next(err);
		}
	},
);

// ─── List clients that have a registered push token (for dashboard UI) ────────
router.get(
	"/notifications/recipients",
	requireRoles("admin", "menaxher", "shites", "teknik"),
	async (_req, res, next) => {
		try {
			const result = await query(
				`select c.id, c.name, c.last_name, c.email, c.phone_number
         from client c
         inner join push_tokens pt on pt.user_type = 'client' and pt.user_id = c.id
         where c.deleted_at is null
         order by c.name`,
			);
			res.json({ data: result.rows });
		} catch (err) {
			next(err);
		}
	},
);

// ─── SEASONAL MAINTENANCE MESSAGES (ADMIN) ───────────────────────────────────

const seasonalSchema = z.object({
	group_name: z.string().trim().min(1),
	subcategory_id: z.preprocess(
		(v) => (v === "" || v === undefined ? null : v),
		z.coerce.number().nullable().optional(),
	),
	usage_note: z.string().optional().nullable(),
	summer_text: z.string().optional().nullable(),
	winter_text: z.string().optional().nullable(),
	operator_note: z.string().optional().nullable(),
	reference_source: z.string().optional().nullable(),
	summer_send_month: z.coerce.number().int().min(1).max(12).default(5),
	summer_send_day: z.coerce.number().int().min(1).max(31).default(15),
	winter_send_month: z.coerce.number().int().min(1).max(12).default(10),
	winter_send_day: z.coerce.number().int().min(1).max(31).default(15),
	is_active: z.coerce.boolean().default(true),
});

router.get(
	"/seasonal-messages",
	requireRoles("admin", "menaxher"),
	async (_req, res, next) => {
		try {
			const [msgs, subcats] = await Promise.all([
				query(
					`select sm.*, sc.name as subcategory_name, mc.name as main_category_name
					 from seasonal_maintenance_messages sm
					 left join subcategories sc on sc.id = sm.subcategory_id
					 left join main_categories mc on mc.id = sc.main_category_id
					 order by sm.id asc`,
				),
				query(
					`select sc.id, sc.name, mc.name as main_category_name
					 from subcategories sc
					 left join main_categories mc on mc.id = sc.main_category_id
					 order by mc.name asc, sc.name asc`,
				),
			]);
			res.json({
				data: msgs.rows,
				subcategories: subcats.rows,
				whatsapp_configured: isWhatsAppConfigured(),
			});
		} catch (err) {
			next(err);
		}
	},
);

router.post(
	"/seasonal-messages",
	requireRoles("admin"),
	async (req, res, next) => {
		try {
			const p = seasonalSchema.parse(req.body);
			const result = await query(
				`insert into seasonal_maintenance_messages (
					group_name, subcategory_id, usage_note, summer_text, winter_text,
					operator_note, reference_source,
					summer_send_month, summer_send_day, winter_send_month, winter_send_day,
					is_active
				) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
				returning *`,
				[
					p.group_name,
					p.subcategory_id ?? null,
					p.usage_note ?? null,
					p.summer_text ?? null,
					p.winter_text ?? null,
					p.operator_note ?? null,
					p.reference_source ?? null,
					p.summer_send_month,
					p.summer_send_day,
					p.winter_send_month,
					p.winter_send_day,
					p.is_active,
				],
			);
			res.status(201).json({ data: result.rows[0] });
		} catch (err) {
			next(err);
		}
	},
);

router.put(
	"/seasonal-messages/bulk-dates",
	requireRoles("admin"),
	async (req, res, next) => {
		try {
			const schema = z.object({
				summer_send_month: z.coerce.number().int().min(1).max(12),
				summer_send_day: z.coerce.number().int().min(1).max(31),
				winter_send_month: z.coerce.number().int().min(1).max(12),
				winter_send_day: z.coerce.number().int().min(1).max(31),
			});
			const d = schema.parse(req.body);
			await query(
				`update seasonal_maintenance_messages
				 set summer_send_month = $1,
				     summer_send_day = $2,
				     winter_send_month = $3,
				     winter_send_day = $4,
				     updated_at = now()`,
				[
					d.summer_send_month,
					d.summer_send_day,
					d.winter_send_month,
					d.winter_send_day,
				],
			);
			res.json({ message: "Seasonal send dates updated for all groups." });
		} catch (err) {
			next(err);
		}
	},
);

router.post(
	"/seasonal-messages/import-excel",
	requireRoles("admin"),
	async (req, res, next) => {
		try {
			const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
			if (!rows.length) {
				return res.status(422).json({ message: "No seasonal rows provided." });
			}
			const subcatsRes = await query("select id, name from subcategories");
			const subcats = subcatsRes.rows;

			const cleanDash = (v) => {
				const s = String(v ?? "").trim();
				return !s || s === "—" || s === "-" ? null : s;
			};

			let imported = 0;
			for (const r of rows) {
				const groupName = String(r.group_name ?? "").trim();
				if (!groupName) continue;
				const lowerGroup = groupName.toLowerCase();
				const matchedSub = subcats.find((sc) => {
					const sn = String(sc.name || "").trim().toLowerCase();
					return sn && (sn === lowerGroup || lowerGroup.includes(sn) || sn.includes(lowerGroup));
				});
				const summerText = cleanDash(r.summer_text);
				const winterText = cleanDash(r.winter_text);
				const isActive = Boolean(summerText || winterText);

				await query(
					`insert into seasonal_maintenance_messages (
						group_name, subcategory_id, usage_note, summer_text, winter_text,
						operator_note, reference_source, is_active
					) values ($1, $2, $3, $4, $5, $6, $7, $8)
					on conflict (group_name) do update set
						subcategory_id = coalesce(seasonal_maintenance_messages.subcategory_id, excluded.subcategory_id),
						usage_note = excluded.usage_note,
						summer_text = excluded.summer_text,
						winter_text = excluded.winter_text,
						operator_note = excluded.operator_note,
						reference_source = excluded.reference_source,
						is_active = excluded.is_active,
						updated_at = now()`,
					[
						groupName,
						matchedSub?.id ?? null,
						cleanDash(r.usage_note),
						summerText,
						winterText,
						cleanDash(r.operator_note),
						cleanDash(r.reference_source),
						isActive,
					],
				);
				imported++;
			}

			res.json({ message: `Imported ${imported} seasonal message groups.`, imported });
		} catch (err) {
			next(err);
		}
	},
);

router.put(
	"/seasonal-messages/:id",
	requireRoles("admin"),
	async (req, res, next) => {
		try {
			const p = seasonalSchema.partial().parse(req.body);
			const result = await query(
				`update seasonal_maintenance_messages
				 set group_name = coalesce($1, group_name),
				     subcategory_id = $2,
				     usage_note = $3,
				     summer_text = $4,
				     winter_text = $5,
				     operator_note = $6,
				     reference_source = $7,
				     summer_send_month = coalesce($8, summer_send_month),
				     summer_send_day = coalesce($9, summer_send_day),
				     winter_send_month = coalesce($10, winter_send_month),
				     winter_send_day = coalesce($11, winter_send_day),
				     is_active = coalesce($12, is_active),
				     updated_at = now()
				 where id = $13
				 returning *`,
				[
					p.group_name ?? null,
					p.subcategory_id === undefined ? null : p.subcategory_id,
					p.usage_note ?? null,
					p.summer_text ?? null,
					p.winter_text ?? null,
					p.operator_note ?? null,
					p.reference_source ?? null,
					p.summer_send_month ?? null,
					p.summer_send_day ?? null,
					p.winter_send_month ?? null,
					p.winter_send_day ?? null,
					p.is_active ?? null,
					req.params.id,
				],
			);
			if (!result.rows[0]) {
				return res.status(404).json({ message: "Seasonal message not found." });
			}
			res.json({ data: result.rows[0] });
		} catch (err) {
			next(err);
		}
	},
);

router.delete(
	"/seasonal-messages/:id",
	requireRoles("admin"),
	async (req, res, next) => {
		try {
			await query("delete from seasonal_maintenance_messages where id = $1", [
				req.params.id,
			]);
			res.json({ message: "Deleted." });
		} catch (err) {
			next(err);
		}
	},
);

router.post(
	"/seasonal-messages/:id/send-now",
	requireRoles("admin"),
	async (req, res, next) => {
		try {
			const { season } = z
				.object({ season: z.enum(["summer", "winter"]) })
				.parse(req.body);
			const msgRes = await query(
				`select sm.*, sc.name as subcategory_name
				 from seasonal_maintenance_messages sm
				 left join subcategories sc on sc.id = sm.subcategory_id
				 where sm.id = $1`,
				[req.params.id],
			);
			const msg = msgRes.rows[0];
			if (!msg) return res.status(404).json({ message: "Not found." });

			const body = (season === "summer" ? msg.summer_text : msg.winter_text)?.trim();
			if (!body) {
				return res
					.status(422)
					.json({ message: `No ${season} message text configured for this group.` });
			}

			const clients = await findClientsForSeasonalMessage(msg);
			let waResult = { configured: isWhatsAppConfigured(), sent: 0, failed: 0, skipped_no_phone: 0 };
			if (clients.length) {
				const title =
					season === "summer"
						? `Këshillë para verës — ${msg.group_name}`
						: `Këshillë para dimrit — ${msg.group_name}`;
				await sendPush(
					clients.map((c) => ({ type: "client", id: c.id })),
					title,
					body,
					{ screen: "mirembajtje", kind: `seasonal_${season}`, messageId: msg.id },
				);
				if (isWhatsAppConfigured()) {
					waResult = await sendWhatsAppBulk(clients, body);
				}
			}

			res.json({
				message: waResult.configured
					? `Matched ${clients.length} client(s) — WhatsApp sent: ${waResult.sent}, skipped (no phone): ${waResult.skipped_no_phone}, failed: ${waResult.failed}.`
					: `Matched ${clients.length} client(s) (Push sent; WhatsApp API not configured in server/.env yet).`,
				matched_count: clients.length,
				whatsapp: waResult,
				clients,
			});
		} catch (err) {
			next(err);
		}
	},
);

router.post(
	"/whatsapp/test",
	requireRoles("admin"),
	async (req, res, next) => {
		try {
			const { phone, text } = z
				.object({
					phone: z.string().trim().min(6),
					text: z.string().trim().min(1),
				})
				.parse(req.body);
			const result = await sendWhatsAppMessage(phone, text);
			if (!result.ok) {
				return res.status(400).json({ message: result.error || "WhatsApp test failed." });
			}
			res.json({
				message: `WhatsApp test sent to +${result.to} (ID: ${result.messageId || "ok"}).`,
				...result,
			});
		} catch (err) {
			next(err);
		}
	},
);

export default router;
