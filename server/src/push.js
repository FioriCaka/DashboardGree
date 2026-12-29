import { Expo } from "expo-server-sdk";
import { query } from "./db/pool.js";
import { isWhatsAppConfigured, sendWhatsAppBulk } from "./whatsapp.js";

const expo = new Expo();

async function ensureScheduledNotificationsTable() {
	await query(`
    create table if not exists scheduled_notifications (
      id bigserial primary key,
      target_type varchar(10) not null check (target_type in ('client', 'user')),
      target_id bigint not null,
      title varchar(255) not null,
      body text not null,
      data jsonb,
      send_at timestamptz not null,
      sent_at timestamptz,
      status varchar(20) not null default 'pending',
      error_message text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `);

	await query(
		"create index if not exists idx_scheduled_notifications_send_at on scheduled_notifications(status, send_at)",
	);
	await query(
		"create index if not exists idx_scheduled_notifications_target on scheduled_notifications(target_type, target_id)",
	);
}

/**
 * Upsert a push token for a user (client or staff).
 */
export async function saveToken(userType, userId, token) {
	await query(
		`insert into push_tokens (user_type, user_id, token, updated_at)
     values ($1, $2, $3, now())
     on conflict (user_type, user_id)
     do update set token = excluded.token, updated_at = now()`,
		[userType, userId, token],
	);
}

/**
 * Remove the push token for a user (e.g., on logout).
 */
export async function removeToken(userType, userId) {
	await query("delete from push_tokens where user_type = $1 and user_id = $2", [
		userType,
		userId,
	]);
}

/**
 * Send a push notification to one or more specific users.
 * @param {Array<{type: string, id: number}>} recipients  – array of {type, id}
 * @param {string} title
 * @param {string} body
 * @param {object} data  – extra payload for the app
 */
export async function sendPush(recipients, title, body, data = {}) {
	if (!recipients.length) return;

	// Load tokens for all recipients in one query
	const placeholders = recipients
		.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`)
		.join(", ");
	const params = recipients.flatMap((r) => [r.type, r.id]);
	const result = await query(
		`select token from push_tokens where (user_type, user_id) in (${placeholders})`,
		params,
	);

	const messages = [];
	for (const row of result.rows) {
		if (!Expo.isExpoPushToken(row.token)) continue;
		messages.push({ to: row.token, sound: "default", title, body, data });
	}
	if (!messages.length) return;

	const chunks = expo.chunkPushNotifications(messages);
	for (const chunk of chunks) {
		try {
			await expo.sendPushNotificationsAsync(chunk);
		} catch (err) {
			console.error("Push send error:", err);
		}
	}
}

/**
 * Send a push notification to ALL clients.
 */
export async function sendPushToAllClients(title, body, data = {}) {
	const result = await query(
		"select token from push_tokens where user_type = 'client'",
	);
	const messages = result.rows
		.filter((r) => Expo.isExpoPushToken(r.token))
		.map((r) => ({ to: r.token, sound: "default", title, body, data }));
	if (!messages.length) return;

	const chunks = expo.chunkPushNotifications(messages);
	for (const chunk of chunks) {
		try {
			await expo.sendPushNotificationsAsync(chunk);
		} catch (err) {
			console.error("Push send error:", err);
		}
	}
}

export async function schedulePushNotification({
	targetType,
	targetId,
	title,
	body,
	data = {},
	sendAt,
}) {
	await query(
		`insert into scheduled_notifications
      (target_type, target_id, title, body, data, send_at, status, updated_at)
     values ($1, $2, $3, $4, $5, $6, 'pending', now())`,
		[targetType, targetId, title, body, JSON.stringify(data), sendAt],
	);
}

export async function dispatchDueScheduledNotifications() {
	const result = await query(
		`select id, target_type, target_id, title, body, data
     from scheduled_notifications
     where status = 'pending' and send_at <= now()
     order by send_at asc
     limit 25`,
	);

	for (const row of result.rows) {
		try {
			await sendPush(
				[{ type: row.target_type, id: row.target_id }],
				row.title,
				row.body,
				row.data ?? {},
			);
			await query(
				`update scheduled_notifications
         set status = 'sent', sent_at = now(), updated_at = now(), error_message = null
         where id = $1`,
				[row.id],
			);
		} catch (error) {
			await query(
				`update scheduled_notifications
         set status = 'failed', updated_at = now(), error_message = $2
         where id = $1`,
				[row.id, error?.message ?? "Failed to dispatch notification"],
			);
			console.error("Scheduled notification dispatch failed:", error);
		}
	}
}

export async function findClientsForSeasonalMessage(msg) {
	const searchTokens = new Set();
	if (msg.group_name) {
		const cleaned = String(msg.group_name)
			.replace(/[•\-–—]/g, " ")
			.replace(/\s+/g, " ")
			.trim();
		if (cleaned.length >= 3) searchTokens.add(cleaned.toLowerCase());
	}
	if (msg.subcategory_name) {
		const cleanedSub = String(msg.subcategory_name).trim().toLowerCase();
		if (cleanedSub.length >= 3) searchTokens.add(cleanedSub);
	}

	const params = [];
	const clauses = [];

	if (msg.subcategory_id) {
		params.push(msg.subcategory_id);
		clauses.push(
			`exists (
				select 1 from sales s
				join products p on p.id = s.product_id
				where s.client_id = c.id and s.deleted_at is null and p.subcategory_id = $${params.length}
			)`,
		);
		clauses.push(
			`exists (
				select 1 from orders o
				join order_items oi on oi.order_id = o.id
				join products p on p.id = oi.product_id
				where o.client_id = c.id and o.deleted_at is null and p.subcategory_id = $${params.length}
			)`,
		);
	}

	for (const token of searchTokens) {
		params.push(`%${token}%`);
		clauses.push(
			`(lower(coalesce(c.products_bought, '')) like $${params.length}
			  or lower(coalesce(c.system_classes, '')) like $${params.length})`,
		);
	}

	if (!clauses.length) return [];

	const result = await query(
		`select distinct c.id, c.name, c.last_name, c.phone_number, c.email
		 from client c
		 where c.deleted_at is null and (${clauses.join(" or ")})
		 order by c.name asc`,
		params,
	);
	return result.rows;
}

export async function dispatchDueSeasonalMessages() {
	const now = new Date();
	const month = now.getMonth() + 1;
	const day = now.getDate();
	const year = now.getFullYear();

	const res = await query(
		`select sm.*, sc.name as subcategory_name
		 from seasonal_maintenance_messages sm
		 left join subcategories sc on sc.id = sm.subcategory_id
		 where sm.is_active = true
		   and (
		     (sm.summer_send_month = $1 and sm.summer_send_day = $2 and nullif(trim(coalesce(sm.summer_text, '')), '') is not null)
		     or
		     (sm.winter_send_month = $1 and sm.winter_send_day = $2 and nullif(trim(coalesce(sm.winter_text, '')), '') is not null)
		   )`,
		[month, day],
	);

	for (const msg of res.rows) {
		const seasonsDue = [];
		if (msg.summer_send_month === month && msg.summer_send_day === day && msg.summer_text?.trim()) {
			seasonsDue.push({ season: "summer", title: `Këshillë para verës — ${msg.group_name}`, body: msg.summer_text.trim() });
		}
		if (msg.winter_send_month === month && msg.winter_send_day === day && msg.winter_text?.trim()) {
			seasonsDue.push({ season: "winter", title: `Këshillë para dimrit — ${msg.group_name}`, body: msg.winter_text.trim() });
		}
		if (!seasonsDue.length) continue;

		const clients = await findClientsForSeasonalMessage(msg);
		if (!clients.length) continue;

		for (const item of seasonsDue) {
			const sentRes = await query(
				`select client_id from seasonal_dispatch_log
				 where message_id = $1 and season = $2 and dispatch_year = $3`,
				[msg.id, item.season, year],
			);
			const alreadySent = new Set(sentRes.rows.map((r) => Number(r.client_id)));
			const pendingClients = clients.filter((c) => !alreadySent.has(Number(c.id)));
			if (!pendingClients.length) continue;

			await sendPush(
				pendingClients.map((c) => ({ type: "client", id: c.id })),
				item.title,
				item.body,
				{ screen: "mirembajtje", kind: `seasonal_${item.season}`, messageId: msg.id },
			);

			if (isWhatsAppConfigured()) {
				await sendWhatsAppBulk(pendingClients, item.body).catch((err) => {
					console.error("Seasonal WhatsApp send error:", err);
				});
			}

			for (const c of pendingClients) {
				await query(
					`insert into seasonal_dispatch_log (message_id, season, dispatch_year, client_id)
					 values ($1, $2, $3, $4)
					 on conflict do nothing`,
					[msg.id, item.season, year, c.id],
				);
			}
		}
	}
}

export function startScheduledNotificationDispatcher() {
	const run = () => {
		dispatchDueScheduledNotifications().catch((error) => {
			console.error("Notification dispatcher error:", error);
		});
	};
	const runSeasonal = () => {
		dispatchDueSeasonalMessages().catch((error) => {
			console.error("Seasonal dispatcher error:", error);
		});
	};

	ensureScheduledNotificationsTable()
		.then(() => {
			run();
			runSeasonal();
		})
		.catch((error) => {
			console.error("Notification dispatcher init error:", error);
		});
	setInterval(runSeasonal, 60 * 60 * 1000);
	return setInterval(run, 60 * 1000);
}
