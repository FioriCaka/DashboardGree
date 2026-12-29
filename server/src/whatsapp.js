const API_VERSION = process.env.WHATSAPP_API_VERSION || "v21.0";
const DEFAULT_COUNTRY_CODE = (process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || "355").replace(/\D/g, "");

export function isWhatsAppConfigured() {
	return Boolean(
		String(process.env.WHATSAPP_ACCESS_TOKEN || "").trim() &&
			String(process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim(),
	);
}

/**
 * Normalize Albanian or international phone numbers to E.164 digits without '+'.
 * Examples:
 *  - "068 207 5148"   -> "355682075148"
 *  - "+355 682075148" -> "355682075148"
 *  - "682075148"      -> "355682075148"
 *  - "393925923561"   -> "393925923561"
 */
export function normalizeWhatsAppPhone(rawPhone) {
	if (!rawPhone) return null;
	let digits = String(rawPhone).replace(/\D/g, "");
	if (!digits) return null;

	if (digits.startsWith("00")) {
		digits = digits.slice(2);
	}
	// Local Albanian mobile (06X... -> 3556X...)
	if (digits.startsWith("0") && digits.length === 10) {
		digits = `${DEFAULT_COUNTRY_CODE}${digits.slice(1)}`;
	} else if (digits.length === 9 && digits.startsWith("6")) {
		digits = `${DEFAULT_COUNTRY_CODE}${digits}`;
	}

	if (digits.length < 9 || digits.length > 15) return null;
	return digits;
}

/**
 * Send a WhatsApp message using Meta WhatsApp Cloud API.
 * If WHATSAPP_TEMPLATE_NAME is set in .env, sends as an approved template
 * with the message text as body parameter {{1}}; otherwise sends as plain text.
 */
export async function sendWhatsAppMessage(rawPhone, text) {
	if (!isWhatsAppConfigured()) {
		return { ok: false, error: "WhatsApp API not configured in server/.env" };
	}

	const to = normalizeWhatsAppPhone(rawPhone);
	if (!to) {
		return { ok: false, skipped: true, error: "Invalid or missing phone number" };
	}

	const token = String(process.env.WHATSAPP_ACCESS_TOKEN).trim();
	const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID).trim();
	const templateName = String(process.env.WHATSAPP_TEMPLATE_NAME || "").trim();
	const templateLang = String(process.env.WHATSAPP_TEMPLATE_LANG || "sq").trim();

	const payload = templateName
		? {
				messaging_product: "whatsapp",
				to,
				type: "template",
				template: {
					name: templateName,
					language: { code: templateLang },
					components: [
						{
							type: "body",
							parameters: [{ type: "text", text: String(text || "").slice(0, 1024) }],
						},
					],
				},
			}
		: {
				messaging_product: "whatsapp",
				recipient_type: "individual",
				to,
				type: "text",
				text: {
					preview_url: false,
					body: String(text || "").slice(0, 4096),
				},
			};

	try {
		const res = await fetch(
			`https://graph.facebook.com/${API_VERSION}/${phoneNumberId}/messages`,
			{
				method: "POST",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(15000),
			},
		);
		const data = await res.json().catch(() => ({}));
		if (!res.ok) {
			return {
				ok: false,
				to,
				error: data?.error?.message || `WhatsApp HTTP ${res.status}`,
			};
		}
		return {
			ok: true,
			to,
			messageId: data?.messages?.[0]?.id ?? null,
		};
	} catch (err) {
		return { ok: false, to, error: err?.message || "Network error" };
	}
}

export async function sendWhatsAppBulk(clients, text) {
	if (!isWhatsAppConfigured()) {
		return {
			configured: false,
			sent: 0,
			failed: 0,
			skipped_no_phone: 0,
			errors: [],
		};
	}

	let sent = 0;
	let failed = 0;
	let skipped_no_phone = 0;
	const errors = [];

	for (const client of clients) {
		const phone = client?.phone_number;
		if (!normalizeWhatsAppPhone(phone)) {
			skipped_no_phone++;
			continue;
		}
		const result = await sendWhatsAppMessage(phone, text);
		if (result.ok) {
			sent++;
		} else {
			failed++;
			if (errors.length < 10) {
				errors.push({ client_id: client.id, phone, error: result.error });
			}
		}
	}

	return { configured: true, sent, failed, skipped_no_phone, errors };
}
