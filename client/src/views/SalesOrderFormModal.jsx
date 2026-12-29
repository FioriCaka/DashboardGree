import React, { useEffect, useMemo, useState } from "react";
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right.js";
import Search from "lucide-react/dist/esm/icons/search.js";
import { resourceApi } from "../api.js";
import { useLang } from "../LangContext.jsx";

function toDateInput(val) {
	if (!val) return "";
	const str = String(val);
	return str.includes("T") ? str.slice(0, 10) : str.slice(0, 10);
}

const ORDER_SOURCES = [
	{ value: "whatsapp", label: "Whatsapp" },
	{ value: "facebook", label: "Facebook" },
	{ value: "instagram", label: "Instagram" },
	{ value: "showroom", label: "Showroom" },
	{ value: "referim", label: "Me referim" },
	{ value: "tjeter", label: "Tjetër" },
];

const CLIENT_TYPES = [
	{ value: "individual", label: "Individual" },
	{ value: "company", label: "Kompani / Biznes" },
	{ value: "partner", label: "Partner" },
	{ value: "distributor", label: "Distributor" },
];

function normalizeClientType(raw) {
	const v = String(raw || "individual").trim().toLowerCase();
	if (v === "biznes" || v === "company") return "company";
	if (v === "partner") return "partner";
	if (v === "distributor") return "distributor";
	return "individual";
}

function getProductListPrice(prod) {
	if (!prod) return 0;
	const lp = Number(prod.list_price);
	if (Number.isFinite(lp) && lp > 0) return lp;
	const pr = Number(prod.price);
	return Number.isFinite(pr) && pr > 0 ? pr : 0;
}

export default function SalesOrderFormModal({
	row,
	user,
	lookups,
	onClose,
	onSaved,
}) {
	const { t } = useLang();
	const isEdit = Boolean(row?.id);

	const sellerFullName =
		[user?.name, user?.last_name].filter(Boolean).join(" ").trim() ||
		user?.email ||
		"Shitës";

	const [products, setProducts] = useState([]);
	const [loadingProducts, setLoadingProducts] = useState(true);
	const [treeOpen, setTreeOpen] = useState(!isEdit);
	const [treeSearch, setTreeSearch] = useState("");
	const [expandedMains, setExpandedMains] = useState({});
	const [expandedSubs, setExpandedSubs] = useState({});

	const matchedClient = useMemo(() => {
		if (!row?.client_id) return null;
		return (lookups.clients ?? []).find(
			(c) => String(c.id) === String(row.client_id),
		);
	}, [row?.client_id, lookups.clients]);

	const [clientMode, setClientMode] = useState("existing");
	const [clientId, setClientId] = useState(
		row?.client_id ? String(row.client_id) : "",
	);
	const [clientSearch, setClientSearch] = useState("");
	const [clientFirstName, setClientFirstName] = useState(
		row?.client_name ?? matchedClient?.name ?? "",
	);
	const [clientLastName, setClientLastName] = useState(
		row?.client_last_name ?? matchedClient?.last_name ?? "",
	);
	const [clientPhone, setClientPhone] = useState(
		row?.client_phone ?? matchedClient?.phone_number ?? "",
	);
	const [address, setAddress] = useState(
		row?.address ?? matchedClient?.address ?? "",
	);
	const [clientType, setClientType] = useState(
		normalizeClientType(
			row?.client_type_snapshot ?? matchedClient?.client_type ?? "individual",
		),
	);
	const [clientNipt, setClientNipt] = useState(
		row?.client_nipt ?? matchedClient?.nipt ?? "",
	);
	const [propertyType, setPropertyType] = useState(() => {
		const raw = String(
			row?.property_type ?? matchedClient?.residential_commercial ?? "residential",
		).toLowerCase();
		return raw.includes("comm") || raw.includes("komerc")
			? "commercial"
			: "residential";
	});

	// Multi-product line items
	const [selectedItems, setSelectedItems] = useState(() => {
		if (Array.isArray(row?.items) && row.items.length > 0) {
			return row.items.map((it) => ({
				productId: Number(it.productId ?? it.product_id),
				name: it.name ?? it.product_name ?? "Produkt",
				mainCategory: it.mainCategory ?? it.main_category_name ?? "",
				subcategory: it.subcategory ?? it.subcategory_name ?? "",
				quantity: Math.max(1, Number(it.quantity) || 1),
				unitPrice: Number(it.unitPrice ?? it.unit_price) || 0,
			}));
		}
		if (row?.product_id) {
			return [
				{
					productId: Number(row.product_id),
					name: row.product_name ?? "Produkt",
					mainCategory: row.product_type ?? "",
					subcategory: "",
					quantity: Math.max(1, Number(row.quantity) || 1),
					unitPrice: Number(row.unit_price) || 0,
				},
			];
		}
		return [];
	});

	const [systemNotes, setSystemNotes] = useState(row?.system_notes ?? "");

	const [systemValue, setSystemValue] = useState(
		row?.system_value != null && Number(row.system_value) > 0
			? String(row.system_value)
			: row?.unit_price != null && Number(row.unit_price) > 0
				? String(Number(row.unit_price) * (Number(row?.quantity) || 1))
				: "",
	);
	const [systemValueManual, setSystemValueManual] = useState(isEdit);

	const [prepayment, setPrepayment] = useState(
		row?.prepayment != null && Number(row.prepayment) > 0
			? String(row.prepayment)
			: "",
	);
	const [paymentMethod, setPaymentMethod] = useState(
		row?.payment_method === "bank" ? "bank" : "cash",
	);
	const [mountingPrice, setMountingPrice] = useState(
		row?.mounting_price != null && Number(row.mounting_price) > 0
			? String(row.mounting_price)
			: "",
	);
	const [transportPrice, setTransportPrice] = useState(
		row?.transport_price != null && Number(row.transport_price) > 0
			? String(row.transport_price)
			: "",
	);
	const [totalPrice, setTotalPrice] = useState(
		row?.total_price != null ? String(row.total_price) : "",
	);
	const [totalManuallyEdited, setTotalManuallyEdited] = useState(isEdit);

	const [installationDate, setInstallationDate] = useState(
		toDateInput(row?.installation_date),
	);
	const [installationTime, setInstallationTime] = useState(
		row?.installation_time ?? "",
	);
	const [technicianId, setTechnicianId] = useState(
		row?.technician_id ? String(row.technician_id) : "",
	);
	const [technicianNameCustom, setTechnicianNameCustom] = useState(
		row?.technician_name_custom ?? "",
	);
	const [fiscalInvoiceNumber, setFiscalInvoiceNumber] = useState(
		row?.fiscal_invoice_number ?? "",
	);

	const [orderSource, setOrderSource] = useState(row?.order_source ?? "");
	const [referralDetail, setReferralDetail] = useState(
		row?.referral_detail ?? "",
	);
	const [notes, setNotes] = useState(row?.notes ?? "");
	const [soldAt, setSoldAt] = useState(
		toDateInput(row?.sold_at) || new Date().toISOString().slice(0, 10),
	);

	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");

	useEffect(() => {
		let cancelled = false;
		async function loadTreeProducts() {
			setLoadingProducts(true);
			try {
				const first = await resourceApi.list("products", {
					page: 1,
					per_page: 100,
					sort_by: "name",
					sort_dir: "asc",
				});
				let all = [...(first.data ?? [])];
				const total = first.meta?.total ?? all.length;
				const totalPages = Math.ceil(total / 100);
				if (totalPages > 1) {
					const rest = await Promise.all(
						Array.from({ length: totalPages - 1 }, (_, i) =>
							resourceApi.list("products", {
								page: i + 2,
								per_page: 100,
								sort_by: "name",
								sort_dir: "asc",
							}),
						),
					);
					for (const p of rest) all = all.concat(p.data ?? []);
				}
				if (!cancelled) setProducts(all);
			} catch {
				if (!cancelled) setProducts(lookups.products ?? []);
			} finally {
				if (!cancelled) setLoadingProducts(false);
			}
		}
		loadTreeProducts();
		return () => {
			cancelled = true;
		};
	}, []);

	// Recompute systemValue from selectedItems whenever items change (unless manually overridden)
	useEffect(() => {
		if (systemValueManual) return;
		const sum = selectedItems.reduce(
			(acc, it) => acc + (Number(it.quantity) || 1) * (Number(it.unitPrice) || 0),
			0,
		);
		setSystemValue(sum > 0 ? String(sum) : "");
	}, [selectedItems, systemValueManual]);

	// Recompute totalPrice from systemValue + mountingPrice + transportPrice
	useEffect(() => {
		if (totalManuallyEdited) return;
		const sum =
			(Number(systemValue) || 0) +
			(Number(mountingPrice) || 0) +
			(Number(transportPrice) || 0);
		setTotalPrice(sum > 0 ? String(sum) : "");
	}, [systemValue, mountingPrice, transportPrice, totalManuallyEdited]);

	const productTree = useMemo(() => {
		const q = treeSearch.trim().toLowerCase();
		const mainMap = new Map();
		for (const p of products) {
			const mainName = p.main_category_name || "Uncategorized";
			const subName = p.subcategory_name || "General";
			if (q) {
				const hay = [p.name, p.sku, p.product_code, mainName, subName]
					.filter(Boolean)
					.join(" ")
					.toLowerCase();
				if (!hay.includes(q)) continue;
			}
			if (!mainMap.has(mainName)) mainMap.set(mainName, new Map());
			const subMap = mainMap.get(mainName);
			if (!subMap.has(subName)) subMap.set(subName, []);
			subMap.get(subName).push(p);
		}
		return [...mainMap.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([mainName, subMap]) => ({
				name: mainName,
				subcategories: [...subMap.entries()]
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([subName, items]) => ({
						name: subName,
						key: `${mainName}|||${subName}`,
						items,
					})),
			}));
	}, [products, treeSearch]);

	const filteredClients = useMemo(() => {
		const list = lookups.clients ?? [];
		const q = clientSearch.trim().toLowerCase();
		if (!q) return list;
		return list.filter((c) =>
			[c.name, c.last_name, c.phone_number, c.email, c.address, c.nipt]
				.filter(Boolean)
				.join(" ")
				.toLowerCase()
				.includes(q),
		);
	}, [lookups.clients, clientSearch]);

	function handleClientModeChange(mode) {
		setClientMode(mode);
		if (mode === "new") {
			setClientId("");
			setClientSearch("");
			setClientFirstName("");
			setClientLastName("");
			setClientPhone("");
			setAddress("");
			setClientType("individual");
			setClientNipt("");
		}
	}

	function handleSelectExistingClient(id) {
		setClientId(id);
		if (!id) {
			setClientFirstName("");
			setClientLastName("");
			setClientPhone("");
			setAddress("");
			setClientType("individual");
			setClientNipt("");
			return;
		}
		const found = (lookups.clients ?? []).find(
			(c) => String(c.id) === String(id),
		);
		if (found) {
			setClientFirstName(found.name ?? "");
			setClientLastName(found.last_name ?? "");
			setClientPhone(found.phone_number ?? "");
			setAddress(found.address ?? "");
			setClientType(normalizeClientType(found.client_type));
			setClientNipt(found.nipt ?? "");
			if (found.residential_commercial) {
				const rc = String(found.residential_commercial).toLowerCase();
				setPropertyType(
					rc.includes("comm") || rc.includes("komerc")
						? "commercial"
						: "residential",
				);
			}
		}
	}

	function handleAddProductFromTree(prod) {
		setSystemValueManual(false);
		setTotalManuallyEdited(false);
		setSelectedItems((prev) => {
			const idx = prev.findIndex(
				(it) => String(it.productId) === String(prod.id),
			);
			if (idx >= 0) {
				return prev.map((it, i) =>
					i === idx ? { ...it, quantity: (Number(it.quantity) || 1) + 1 } : it,
				);
			}
			return [
				...prev,
				{
					productId: Number(prod.id),
					name: prod.name,
					mainCategory: prod.main_category_name || "",
					subcategory: prod.subcategory_name || "",
					quantity: 1,
					unitPrice: getProductListPrice(prod),
				},
			];
		});
	}

	function handleItemChange(idx, field, val) {
		setSystemValueManual(false);
		setTotalManuallyEdited(false);
		setSelectedItems((prev) =>
			prev.map((it, i) =>
				i === idx
					? {
							...it,
							[field]:
								field === "quantity"
									? Math.max(1, Number(val) || 1)
									: Number(val) || 0,
						}
					: it,
			),
		);
	}

	function handleRemoveItem(idx) {
		setSystemValueManual(false);
		setTotalManuallyEdited(false);
		setSelectedItems((prev) => prev.filter((_, i) => i !== idx));
	}

	async function handleSubmit(e) {
		e.preventDefault();
		setError("");

		if (selectedItems.length === 0) {
			setError("Ju lutem zgjidhni të paktën një produkt nga pema e produkteve.");
			return;
		}
		if (clientMode === "existing" && !clientId) {
			setError(
				"Ju lutem zgjidhni një klient ekzistues ose kaloni tek 'Klient i ri'.",
			);
			return;
		}
		if (clientMode === "new" && !clientFirstName.trim()) {
			setError("Ju lutem plotësoni emrin e klientit.");
			return;
		}

		setSaving(true);
		try {
			let resolvedClientId =
				clientMode === "existing" && clientId ? Number(clientId) : null;
			const resolvedNipt =
				clientType !== "individual" ? clientNipt.trim() || null : null;

			if (!resolvedClientId) {
				const createdClient = await resourceApi.create("clients", {
					name: clientFirstName.trim(),
					lastName: clientLastName.trim(),
					phoneNumber: clientPhone.trim() || null,
					address: address.trim() || null,
					clientType,
					nipt: resolvedNipt,
					residentialCommercial:
						propertyType === "commercial" ? "Commercial" : "Residential",
					clientStatus: "active",
				});
				resolvedClientId = createdClient?.data?.id;
			}

			const totalQty = selectedItems.reduce(
				(sum, it) => sum + Math.max(1, Number(it.quantity) || 1),
				0,
			);
			const sysVal = Number(systemValue) || 0;
			const mountVal = Number(mountingPrice) || 0;
			const transVal = Number(transportPrice) || 0;
			const prepVal = Number(prepayment) || 0;
			const totVal = Number(totalPrice) || sysVal + mountVal + transVal;

			const paymentStatus =
				prepVal >= totVal && totVal > 0
					? "paid"
					: prepVal > 0
						? "partial"
						: "unpaid";

			const payload = {
				productId: selectedItems[0].productId,
				clientId: resolvedClientId,
				quantity: totalQty,
				unitPrice:
					totalQty > 0 ? Math.round((sysVal / totalQty) * 100) / 100 : sysVal,
				systemValue: sysVal,
				prepayment: prepVal,
				mountingPrice: mountVal,
				transportPrice: transVal,
				installation: mountVal > 0 || Boolean(installationDate),
				totalPrice: totVal,
				paymentMethod,
				paymentStatus,
				soldBy: user.id,
				technicianId: technicianId ? Number(technicianId) : null,
				technicianNameCustom: technicianNameCustom.trim() || null,
				orderSource: orderSource || null,
				referralDetail:
					orderSource === "referim" ? referralDetail.trim() || null : null,
				address: address.trim() || null,
				soldAt: soldAt || null,
				installationDate: installationDate || null,
				installationTime: installationTime.trim() || null,
				fiscalInvoiceNumber: fiscalInvoiceNumber.trim() || null,
				systemNotes: systemNotes.trim() || null,
				notes: notes.trim() || null,
				items: selectedItems,
				propertyType,
				clientTypeSnapshot: clientType,
				clientNipt: resolvedNipt,
			};

			if (isEdit) {
				await resourceApi.update("sales", row.id, payload);
			} else {
				await resourceApi.create("sales", payload);
			}
			onSaved();
		} catch (err) {
			setError(err.message || "Dështoi ruajtja e fletë porosisë.");
		} finally {
			setSaving(false);
		}
	}

	const isTreeSearching = Boolean(treeSearch.trim());
	const numericTotal = Number(totalPrice) || 0;
	const numericPrepayment = Number(prepayment) || 0;
	const remainingBalance = Math.max(0, numericTotal - numericPrepayment);
	const showNipt = clientType !== "individual";

	function handlePrintFletePorosi() {
		const esc = (v) =>
			String(v ?? "")
				.replace(/&/g, "&amp;")
				.replace(/</g, "&lt;")
				.replace(/>/g, "&gt;")
				.replace(/"/g, "&quot;");

		const fmtMoneyPrint = (val) => {
			const n = Number(val);
			return Number.isFinite(n) && n > 0 ? n.toLocaleString("en-US") : "";
		};

		const fmtDatePrint = (val) => {
			if (!val) return "";
			const m = String(val).match(/^(\d{4})-(\d{2})-(\d{2})/);
			return m ? `${m[3]}/${m[2]}/${m[1]}` : String(val);
		};

		const catText = selectedItems
			.map((it) => [it.mainCategory, it.subcategory, it.name].filter(Boolean).join(" "))
			.join(" ")
			.toLowerCase();

		const isChecked = (keywords) =>
			keywords.some((kw) => catText.includes(kw));

		const cb = (checked) =>
			`<span class="cb${checked ? " checked" : ""}">${checked ? "✓" : ""}</span>`;

		const itemsSummary = selectedItems
			.map((it) => `${it.quantity}x ${it.name}`)
			.join(", ");
		const systemNoteParts = [itemsSummary, systemNotes.trim()].filter(Boolean);
		const combinedSystemNotes = systemNoteParts.join(" — ");

		const selectedTech = (lookups.technicians ?? []).find(
			(item) => String(item.id) === String(technicianId),
		);
		const techDisplay = technicianNameCustom.trim() || selectedTech?.name || "";
		const logoUrl = `${window.location.origin}${import.meta.env.BASE_URL}greeLogo.png`;

		const clientTypeLabel =
			CLIENT_TYPES.find((ct) => ct.value === clientType)?.label || "Individual";
		const propTypeLabel =
			propertyType === "commercial" ? "Komercial" : "Rezidencial";

		const noteLines = String(notes || "")
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		const nLine1 = noteLines[0] || "";
		const nLine2 = noteLines[1] || "";
		const nLine3 = noteLines.slice(2).join(" ") || "";

		const html = `<!doctype html>
<html lang="sq">
<head>
<meta charset="UTF-8" />
<title>Fletë Porosi - GREE Professional</title>
<style>
  @page { size: A4 portrait; margin: 10mm 13mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body { margin: 0; padding: 0; background: #fff; font-family: Arial, Helvetica, sans-serif; color: #222; font-size: 12px; }
  .sheet { width: 100%; max-width: 184mm; margin: 0 auto; }

  .top-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; padding: 0 4px; }
  .logo-wrap { margin-left: 18%; display: flex; align-items: center; }
  .logo-wrap img { height: 52px; width: auto; object-fit: contain; }
  .contacts { font-size: 10.5px; line-height: 1.55; color: #222; }
  .contacts div { display: flex; align-items: center; gap: 6px; }
  .contacts svg { width: 12px; height: 12px; flex-shrink: 0; }

  .banner { background: #cf2e44; color: #fff; text-align: center; font-size: 18px; font-weight: 700; letter-spacing: 0.08em; padding: 6px 10px; margin-bottom: 12px; }

  .box { border: 1.4px solid #2b4c8c; margin-bottom: 13px; page-break-inside: avoid; }
  .box-tab { display: inline-block; background: #4f67b0; color: #fff; font-size: 12px; font-weight: 600; padding: 3.5px 14px 3.5px 10px; min-width: 28%; }
  .box-tab.tab-sys { min-width: 42%; }
  .box-tab.tab-mid { min-width: 46%; }
  .box-body { padding: 8px 14px 12px; }

  .client-row { display: flex; align-items: flex-end; gap: 12px; margin-bottom: 7px; }
  .client-row .lbl { width: 105px; font-size: 12px; color: #222; }
  .client-row .val { flex: 1; border-bottom: 1px solid #333; min-height: 18px; padding: 0 8px 1px; font-weight: 700; font-size: 12.5px; color: #0f172a; text-align: center; }
  .client-meta-line { display: flex; align-items: center; gap: 20px; margin-top: 8px; font-size: 11.5px; color: #222; }

  .cb-row { display: flex; flex-wrap: nowrap; align-items: center; gap: 16px; margin-bottom: 7px; font-size: 10.5px; font-weight: 500; color: #222; }
  .cb-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
  .cb { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; border: 1.2px solid #444; font-size: 11px; font-weight: 900; line-height: 1; color: #1d4e9e; background: #fff; }

  .sys-lines { margin-top: 10px; }
  .dash-row { display: flex; align-items: flex-end; gap: 6px; margin-bottom: 7px; font-size: 12px; }
  .dash-row .lbl { white-space: nowrap; color: #222; }
  .dash-row .val { border-bottom: 1.2px dashed #444; width: 185px; min-height: 17px; padding: 0 6px 1px; font-weight: 700; font-size: 12.5px; color: #0f172a; }
  .dash-row.wide .val { width: 76%; }

  .pay-row { display: flex; align-items: center; gap: 22px; margin: 4px 0 8px; font-size: 11.5px; color: #222; }

  .source-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; font-size: 11.5px; color: #222; }
  .ref-line { display: inline-block; min-width: 125px; border-bottom: 1.2px dashed #444; padding: 0 4px; font-weight: 700; }

  .notes-dash-line { border-bottom: 1.2px dashed #444; min-height: 21px; padding: 2px 6px; font-size: 12.5px; font-weight: 600; color: #0f172a; }

  .sign-box { border: 1.4px solid #2b4c8c; padding: 12px 20px 22px; display: grid; grid-template-columns: 1fr 1.6fr 1fr; gap: 16px; min-height: 74px; page-break-inside: avoid; }
  .sign-col { text-align: center; }
  .sign-col.left { text-align: left; }
  .sign-col .s-lbl { font-size: 12px; color: #333; margin-bottom: 12px; }
  .sign-col .s-val { font-size: 13px; font-weight: 700; color: #0f172a; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="top-header">
      <div class="logo-wrap">
        <img src="${esc(logoUrl)}" alt="GREE Professional" />
      </div>
      <div class="contacts">
        <div>
          <svg viewBox="0 0 24 24" fill="none" stroke="#222" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
          <span>+355 682 075 148</span>
        </div>
        <div>
          <svg viewBox="0 0 24 24" fill="none" stroke="#222" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
          <span>greeprofesional.al</span>
        </div>
        <div>
          <svg viewBox="0 0 24 24" fill="none" stroke="#222" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><polyline points="22,6 12,13 2,6"/></svg>
          <span>info@greeprofesional.al</span>
        </div>
      </div>
    </div>

    <div class="banner">FLETË POROSI</div>

    <div class="box">
      <div class="box-tab">Të dhënat e klientit</div>
      <div class="box-body">
        <div class="client-row"><span class="lbl">Emër</span><span class="val">${esc(clientFirstName)}</span></div>
        <div class="client-row"><span class="lbl">Mbiemër</span><span class="val">${esc(clientLastName)}</span></div>
        <div class="client-row"><span class="lbl">Nr.kontakti</span><span class="val">${esc(clientPhone)}</span></div>
        <div class="client-row"><span class="lbl">Adresë</span><span class="val">${esc(address)}</span></div>
        ${showNipt ? `<div class="client-row"><span class="lbl">NIPT</span><span class="val">${esc(clientNipt)}</span></div>` : ""}
        <div class="client-meta-line">
          <span><strong>Tipi:</strong> ${esc(clientTypeLabel)}</span>
          <span class="cb-item">${cb(propertyType === "residential")} Rezidencial</span>
          <span class="cb-item">${cb(propertyType === "commercial")} Komercial</span>
        </div>
      </div>
    </div>

    <div class="box">
      <div class="box-tab tab-sys">Zgjedhja e sistemit të kondicionimit</div>
      <div class="box-body">
        <div class="cb-row">
          <span class="cb-item">${cb(isChecked(["split", "mural"]) && !isChecked(["multi", "tokesor", "tokësor"]))} MURAL-SPLIT</span>
          <span class="cb-item">${cb(isChecked(["tokesor", "tokësor", "console"]))} TOKËSOR</span>
          <span class="cb-item">${cb(isChecked(["u-match", "u - match", "umatch", "duct"]))} U-MATCH</span>
          <span class="cb-item">${cb(isChecked(["multi"]))} MULTI-SPLIT</span>
          <span class="cb-item">${cb(isChecked(["vrf", "gmv"]))} VRF</span>
          <span class="cb-item">${cb(isChecked(["chiller", "heat pump", "versati"]))} CHILLER</span>
        </div>
        <div class="cb-row">
          <span class="cb-item">${cb(isChecked(["uje", "ujë", "sanitar", "pishin", "hydro"]))} NGROHJA E UJIT</span>
          <span class="cb-item">${cb(isChecked(["recovery", "erv", "fresh air"]))} ENERGY RECOVERY VENTILATION</span>
          <span class="cb-item">${cb(isChecked(["special"]))} KONDICIONIM SPECIAL</span>
        </div>
        <div class="cb-row">
          <span class="cb-item">${cb(isChecked(["frigorifer", "industrial"]))} FRIGORIFER INDUSTRIAL</span>
          <span class="cb-item">${cb(isChecked(["trajtim", "lagësht", "lagesht"]))} TRAJTIM AJRI</span>
        </div>

        <div class="sys-lines">
          <div class="dash-row wide"><span class="lbl">Shënime</span><span class="val">${esc(combinedSystemNotes)}</span></div>
          <div class="dash-row"><span class="lbl">Vlera totale</span><span class="val">${esc(fmtMoneyPrint(totalPrice))}</span></div>
          <div class="dash-row"><span class="lbl">Vlera e sistemit</span><span class="val">${esc(fmtMoneyPrint(systemValue))}</span></div>
          <div class="dash-row"><span class="lbl">Vlera e parapagesës</span><span class="val">${esc(fmtMoneyPrint(prepayment))}</span></div>
          <div class="pay-row">
            <span class="cb-item">${cb(paymentMethod === "cash")} Cash</span>
            <span class="cb-item">${cb(paymentMethod === "bank")} Bankë</span>
          </div>
          <div class="dash-row"><span class="lbl">Vlera e montimit</span><span class="val">${esc(fmtMoneyPrint(mountingPrice))}</span></div>
          <div class="dash-row"><span class="lbl">Vlera e transportit</span><span class="val">${esc(fmtMoneyPrint(transportPrice))}</span></div>
          <div class="dash-row"><span class="lbl">Data e montimit</span><span class="val">${esc(fmtDatePrint(installationDate))}</span></div>
          <div class="dash-row"><span class="lbl">Orari i montimit</span><span class="val">${esc(installationTime)}</span></div>
          <div class="dash-row"><span class="lbl">Tekniku i montimit</span><span class="val">${esc(techDisplay)}</span></div>
          <div class="dash-row"><span class="lbl">Numër fature fiskal</span><span class="val">${esc(fiscalInvoiceNumber)}</span></div>
        </div>
      </div>
    </div>

    <div class="box">
      <div class="box-tab tab-mid">Burimi i porosisë</div>
      <div class="box-body">
        <div class="source-row" style="margin-bottom: 6px;">
          <span class="cb-item">${cb(orderSource === "whatsapp")} Whatsapp</span>
          <span class="cb-item">${cb(orderSource === "facebook")} Facebook</span>
          <span class="cb-item">${cb(orderSource === "instagram")} Instagram</span>
          <span class="cb-item">${cb(orderSource === "showroom")} Showroom</span>
          <span class="cb-item">${cb(orderSource === "referim")} Me referim <span class="ref-line">${esc(orderSource === "referim" ? referralDetail : "")}</span></span>
        </div>
        <div class="source-row">
          <span class="cb-item">${cb(orderSource === "tjeter")} Tjetër</span>
        </div>
      </div>
    </div>

    <div class="box">
      <div class="box-tab tab-mid">Shënime të tjera</div>
      <div class="box-body">
        <div class="notes-dash-line">${esc(nLine1)}</div>
        <div class="notes-dash-line">${esc(nLine2)}</div>
        <div class="notes-dash-line">${esc(nLine3)}</div>
      </div>
    </div>

    <div class="sign-box">
      <div class="sign-col left">
        <div class="s-lbl">Data:</div>
        <div class="s-val">${esc(fmtDatePrint(soldAt))}</div>
      </div>
      <div class="sign-col">
        <div class="s-lbl">Emër &amp; mbiemër i shitësit:</div>
        <div class="s-val">${esc(sellerFullName)}</div>
      </div>
      <div class="sign-col">
        <div class="s-lbl">Firmë:</div>
        <div class="s-val"></div>
      </div>
    </div>
  </div>
  <script>
    window.addEventListener("load", function () {
      setTimeout(function () { window.print(); }, 200);
    });
  </script>
</body>
</html>`;

		const printWin = window.open("", "_blank", "width=850,height=1100");
		if (!printWin) {
			alert("Ju lutem lejoni pop-up windows për të printuar Fletë Porosinë.");
			return;
		}
		printWin.document.open();
		printWin.document.write(html);
		printWin.document.close();
		printWin.focus();
	}

	return (
		<div className="modalBackdrop" onClick={onClose}>
			<form
				className="modal fletePorosiModal"
				onClick={(e) => e.stopPropagation()}
				onSubmit={handleSubmit}
			>
				{/* Modern Executive Header */}
				<div className="fpHeader">
					<div className="fpHeaderLeft">
						<span className="fpBadge">FLETË POROSI</span>
						<div>
							<h2>GREE Profesional</h2>
							<p>+355 682 075 148 · greeprofesional.al · info@greeprofesional.al</p>
						</div>
					</div>
					<div className="fpHeaderRight">
						<div className="fpHeaderTotal">
							<span>Vlera Totale</span>
							<strong>{numericTotal.toLocaleString()} ALL</strong>
						</div>
						<button type="button" className="fpCloseBtn" onClick={onClose}>
							×
						</button>
					</div>
				</div>

				<div className="fpBody">
					{/* 1. Klienti */}
					<section className="fpCard">
						<div className="fpCardHead">
							<h3>1. Të dhënat e klientit</h3>
							<div className="fpModeToggle">
								<button
									type="button"
									className={clientMode === "existing" ? "active" : ""}
									onClick={() => handleClientModeChange("existing")}
								>
									Klient ekzistues
								</button>
								<button
									type="button"
									className={clientMode === "new" ? "active" : ""}
									onClick={() => handleClientModeChange("new")}
								>
									Klient i ri
								</button>
							</div>
						</div>

						{clientMode === "existing" ? (
							<>
								<div className="fpGrid2">
									<div className="fpField">
										<label>Kërko klientin</label>
										<input
											value={clientSearch}
											onChange={(e) => setClientSearch(e.target.value)}
											placeholder="Emër, mbiemër, telefon ose NIPT..."
										/>
									</div>
									<div className="fpField">
										<label>Zgjidh nga lista ({filteredClients.length})</label>
										<select
											value={clientId}
											onChange={(e) => handleSelectExistingClient(e.target.value)}
										>
											<option value="">— Zgjidh një klient —</option>
											{filteredClients.map((c) => (
												<option key={c.id} value={c.id}>
													{c.name} {c.last_name ?? ""}
													{c.phone_number ? ` · ${c.phone_number}` : ""}
												</option>
											))}
										</select>
									</div>
								</div>

								{clientId && (
									<div className="fpSelectedClientCard">
										<div>
											<strong>
												{clientFirstName} {clientLastName}
											</strong>
											<span>{clientPhone || "Pa nr. telefoni"}</span>
										</div>
										<div className="fpField" style={{ minWidth: 220, flex: 1 }}>
											<label>Adresa e instalimit</label>
											<input
												value={address}
												onChange={(e) => setAddress(e.target.value)}
												placeholder="Qyteti / Adresa"
											/>
										</div>
									</div>
								)}
							</>
						) : (
							<div className="fpGrid2">
								<div className="fpField">
									<label>Emër *</label>
									<input
										value={clientFirstName}
										onChange={(e) => setClientFirstName(e.target.value)}
										placeholder="Emri i klientit"
									/>
								</div>
								<div className="fpField">
									<label>Mbiemër</label>
									<input
										value={clientLastName}
										onChange={(e) => setClientLastName(e.target.value)}
										placeholder="Mbiemri"
									/>
								</div>
								<div className="fpField">
									<label>Nr. kontakti</label>
									<input
										value={clientPhone}
										onChange={(e) => setClientPhone(e.target.value)}
										placeholder="06..."
									/>
								</div>
								<div className="fpField">
									<label>Adresë</label>
									<input
										value={address}
										onChange={(e) => setAddress(e.target.value)}
										placeholder="Qyteti / Adresa"
									/>
								</div>
							</div>
						)}

						{/* Client Type + Conditional NIPT + Residential/Commercial */}
						<div className="fpClientExtraRow">
							<div className="fpField">
								<label>Tipi i klientit</label>
								<select
									value={clientType}
									onChange={(e) => setClientType(e.target.value)}
								>
									{CLIENT_TYPES.map((ct) => (
										<option key={ct.value} value={ct.value}>
											{ct.label}
										</option>
									))}
								</select>
							</div>

							{showNipt && (
								<div className="fpField">
									<label>NIPT</label>
									<input
										value={clientNipt}
										onChange={(e) => setClientNipt(e.target.value)}
										placeholder="p.sh. L12345678A"
									/>
								</div>
							)}

							<div className="fpField">
								<label>Kategoria e ambientit</label>
								<div className="fpModeToggle" style={{ alignSelf: "flex-start" }}>
									<button
										type="button"
										className={propertyType === "residential" ? "active" : ""}
										onClick={() => setPropertyType("residential")}
									>
										Rezidencial
									</button>
									<button
										type="button"
										className={propertyType === "commercial" ? "active" : ""}
										onClick={() => setPropertyType("commercial")}
									>
										Komercial
									</button>
								</div>
							</div>
						</div>
					</section>

					{/* 2. Produktet & Sistemi (Multi-Product) */}
					<section className="fpCard">
						<div className="fpCardHead">
							<h3>
								2. Zgjedhja e sistemit të kondicionimit ({selectedItems.length})
							</h3>
							<button
								type="button"
								className="fpToggleTreeBtn"
								onClick={() => setTreeOpen((v) => !v)}
							>
								{treeOpen ? "Mbyll pemën" : "+ Shto produkt"}
							</button>
						</div>

						{/* Selected Products List */}
						{selectedItems.length > 0 && (
							<div className="fpItemsList">
								{selectedItems.map((it, idx) => (
									<div key={`${it.productId}-${idx}`} className="fpItemRow">
										<div className="fpItemInfo">
											<small>
												{[it.mainCategory, it.subcategory]
													.filter(Boolean)
													.join(" → ") || "Produkt"}
											</small>
											<strong>{it.name}</strong>
										</div>
										<div className="fpItemControls">
											<div className="fpItemMiniField">
												<span>Sasia</span>
												<input
													type="number"
													min="1"
													value={it.quantity}
													onChange={(e) =>
														handleItemChange(idx, "quantity", e.target.value)
													}
												/>
											</div>
											<div className="fpItemMiniField price">
												<span>Çmimi (ALL)</span>
												<input
													type="number"
													step="any"
													value={it.unitPrice}
													onChange={(e) =>
														handleItemChange(idx, "unitPrice", e.target.value)
													}
												/>
											</div>
											<div className="fpItemSubtotal">
												{(
													(Number(it.quantity) || 1) *
													(Number(it.unitPrice) || 0)
												).toLocaleString()}{" "}
												ALL
											</div>
											<button
												type="button"
												className="fpItemRemoveBtn"
												onClick={() => handleRemoveItem(idx)}
												title="Hiq produktin"
											>
												×
											</button>
										</div>
									</div>
								))}
							</div>
						)}

						{treeOpen && (
							<div className="fpInlineTree">
								<div className="fpTreeSearch">
									<Search size={15} />
									<input
										value={treeSearch}
										onChange={(e) => setTreeSearch(e.target.value)}
										placeholder="Kërko produkt për ta shtuar në porosi..."
									/>
								</div>
								<div className="fpTreeScroll">
									{loadingProducts ? (
										<p className="meta" style={{ padding: 12 }}>
											{t("loading")}
										</p>
									) : productTree.length === 0 ? (
										<p className="meta" style={{ padding: 12 }}>
											Nuk u gjet asnjë produkt.
										</p>
									) : (
										productTree.map((main) => {
											const mOpen =
												isTreeSearching || Boolean(expandedMains[main.name]);
											return (
												<div key={main.name}>
													<button
														type="button"
														className={`treeMainBtn${mOpen ? " is-open" : ""}`}
														onClick={() =>
															setExpandedMains((p) => ({
																...p,
																[main.name]: !p[main.name],
															}))
														}
													>
														<ChevronRight
															size={15}
															className={`treeChevron${mOpen ? " rotated" : ""}`}
														/>
														<span className="treeNodeTitle">{main.name}</span>
													</button>
													{mOpen && (
														<div className="treeSubList">
															{main.subcategories.map((sub) => {
																const sOpen =
																	isTreeSearching ||
																	Boolean(expandedSubs[sub.key]);
																return (
																	<div key={sub.key}>
																		<button
																			type="button"
																			className={`treeSubBtn${sOpen ? " is-open" : ""}`}
																			onClick={() =>
																				setExpandedSubs((p) => ({
																					...p,
																					[sub.key]: !p[sub.key],
																				}))
																			}
																		>
																			<ChevronRight
																				size={13}
																				className={`treeChevron${sOpen ? " rotated" : ""}`}
																			/>
																			<span className="treeNodeTitle">
																				{sub.name}
																			</span>
																			<span className="treeCountBadge subtle">
																				{sub.items.length}
																			</span>
																		</button>
																		{sOpen && (
																			<div className="treeProductList">
																				{sub.items.map((prod) => {
																					const isPicked = selectedItems.some(
																						(it) =>
																							String(it.productId) ===
																							String(prod.id),
																					);
																					return (
																						<button
																							key={prod.id}
																							type="button"
																							className={`treeProductBtn${isPicked ? " active" : ""}`}
																							onClick={() =>
																								handleAddProductFromTree(prod)
																							}
																						>
																							<span className="treeProductName">
																								{isPicked ? "✓ " : "+ "}
																								{prod.name}
																							</span>
																							<span className="treeProductMeta">
																								{getProductListPrice(
																									prod,
																								).toLocaleString()}{" "}
																								ALL
																							</span>
																						</button>
																					);
																				})}
																			</div>
																		)}
																	</div>
																);
															})}
														</div>
													)}
												</div>
											);
										})
									)}
								</div>
							</div>
						)}

						<div className="fpField" style={{ marginTop: 12 }}>
							<label>Shënime sistemi</label>
							<input
								value={systemNotes}
								onChange={(e) => setSystemNotes(e.target.value)}
								placeholder="p.sh. detaje shtesë për sistemin"
							/>
						</div>
					</section>

					{/* 3. Financat & Pagesa */}
					<section className="fpCard">
						<div className="fpCardHead">
							<h3>3. Vlerat &amp; Pagesa</h3>
							<div className="fpModeToggle">
								<button
									type="button"
									className={paymentMethod === "cash" ? "active" : ""}
									onClick={() => setPaymentMethod("cash")}
								>
									Cash
								</button>
								<button
									type="button"
									className={paymentMethod === "bank" ? "active" : ""}
									onClick={() => setPaymentMethod("bank")}
								>
									Bankë
								</button>
							</div>
						</div>

						<div className="fpGrid4">
							<div className="fpField">
								<label>Vlera e sistemit (ALL)</label>
								<input
									type="number"
									step="any"
									value={systemValue}
									onChange={(e) => {
										setSystemValue(e.target.value);
										setSystemValueManual(true);
										setTotalManuallyEdited(false);
									}}
									placeholder="0"
								/>
							</div>
							<div className="fpField">
								<label>Vlera e montimit (ALL)</label>
								<input
									type="number"
									step="any"
									value={mountingPrice}
									onChange={(e) => {
										setMountingPrice(e.target.value);
										setTotalManuallyEdited(false);
									}}
									placeholder="0"
								/>
							</div>
							<div className="fpField">
								<label>Vlera e transportit (ALL)</label>
								<input
									type="number"
									step="any"
									value={transportPrice}
									onChange={(e) => {
										setTransportPrice(e.target.value);
										setTotalManuallyEdited(false);
									}}
									placeholder="0"
								/>
							</div>
							<div className="fpField">
								<label>Vlera e parapagesës (ALL)</label>
								<input
									type="number"
									step="any"
									value={prepayment}
									onChange={(e) => setPrepayment(e.target.value)}
									placeholder="0"
								/>
							</div>
						</div>

						<div className="fpTotalsBar">
							<div className="fpField" style={{ maxWidth: 220 }}>
								<label>Vlera totale (ALL)</label>
								<input
									type="number"
									step="any"
									value={totalPrice}
									onChange={(e) => {
										setTotalPrice(e.target.value);
										setTotalManuallyEdited(true);
									}}
									placeholder="0"
								/>
							</div>
							<div className="fpBalanceStat">
								<span>Mbetja për pagesë</span>
								<strong>{remainingBalance.toLocaleString()} ALL</strong>
							</div>
						</div>
					</section>

					{/* 4. Montimi, Burimi & Shënime */}
					<section className="fpCard">
						<div className="fpCardHead">
							<h3>4. Montimi, Burimi &amp; Shënime</h3>
						</div>

						<div className="fpGrid4">
							<div className="fpField">
								<label>Data e montimit</label>
								<input
									type="date"
									value={installationDate}
									onChange={(e) => setInstallationDate(e.target.value)}
								/>
							</div>
							<div className="fpField">
								<label>Orari i montimit</label>
								<input
									type="time"
									value={installationTime}
									onChange={(e) => setInstallationTime(e.target.value)}
								/>
							</div>
							<div className="fpField">
								<label>Tekniku i montimit</label>
								<select
									value={technicianId}
									onChange={(e) => {
										setTechnicianId(e.target.value);
										const tech = (lookups.technicians ?? []).find(
											(tItem) => String(tItem.id) === e.target.value,
										);
										if (tech) setTechnicianNameCustom(tech.name);
									}}
								>
									<option value="">— Zgjidh teknikun —</option>
									{(lookups.technicians ?? []).map((tech) => (
										<option key={tech.id} value={tech.id}>
											{tech.name}
										</option>
									))}
								</select>
							</div>
							<div className="fpField">
								<label>Nr. fature fiskal</label>
								<input
									value={fiscalInvoiceNumber}
									onChange={(e) => setFiscalInvoiceNumber(e.target.value)}
									placeholder="Nr. fature"
								/>
							</div>
						</div>

						<div className="fpGrid2" style={{ marginTop: 12 }}>
							<div className="fpField">
								<label>Emri i teknikut (nëse jashtë listës)</label>
								<input
									value={technicianNameCustom}
									onChange={(e) => setTechnicianNameCustom(e.target.value)}
									placeholder="Emër mbiemër i teknikut"
								/>
							</div>
							<div className="fpField">
								<label>Data e porosisë</label>
								<input
									type="date"
									value={soldAt}
									onChange={(e) => setSoldAt(e.target.value)}
								/>
							</div>
						</div>

						<div className="fpField" style={{ marginTop: 14 }}>
							<label>Burimi i porosisë</label>
							<div className="fpSourcePills">
								{ORDER_SOURCES.map((src) => (
									<button
										key={src.value}
										type="button"
										className={`fpSourcePill${orderSource === src.value ? " active" : ""}`}
										onClick={() => setOrderSource(src.value)}
									>
										{src.label}
									</button>
								))}
							</div>
							{orderSource === "referim" && (
								<input
									style={{ marginTop: 8 }}
									value={referralDetail}
									onChange={(e) => setReferralDetail(e.target.value)}
									placeholder="Referuar nga (emri / burimi)..."
								/>
							)}
						</div>

						<div className="fpField" style={{ marginTop: 14 }}>
							<label>Shënime të tjera</label>
							<textarea
								value={notes}
								onChange={(e) => setNotes(e.target.value)}
								placeholder="Shënime shtesë (p.sh. kosto montimi, spostimi, etj.)"
								style={{ minHeight: 74 }}
							/>
						</div>
					</section>

					{error && <p className="error">{error}</p>}
				</div>

				{/* Clean Footer with Seller Info */}
				<footer className="fpFooterActions">
					<div className="fpSellerChip">
						<span>Shitësi:</span>
						<strong>{sellerFullName}</strong>
					</div>
					<div className="fpFooterBtns">
						<button type="button" onClick={handlePrintFletePorosi}>
							Printo
						</button>
						<button type="button" onClick={onClose} disabled={saving}>
							{t("cancel")}
						</button>
						<button type="submit" className="primary" disabled={saving}>
							{saving
								? t("loading")
								: isEdit
									? t("save")
									: "Ruaj Fletë Porosinë"}
						</button>
					</div>
				</footer>
			</form>
		</div>
	);
}
