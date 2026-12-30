import React, { useEffect, useState } from "react";
import { resourceApi } from "../api.js";
import { staticOptions } from "../config.js";
import { useLang } from "../LangContext.jsx";
import SalesOrderFormModal from "./SalesOrderFormModal.jsx";

function fmtDate(val) {
	if (!val) return "—";
	const str = String(val);
	if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
		const d = new Date(str);
		if (!Number.isNaN(d.getTime())) return d.toLocaleDateString();
	}
	return str;
}

function toDateInput(val) {
	if (!val) return "";
	const str = String(val);
	return str.includes("T") ? str.slice(0, 10) : str.slice(0, 10);
}

function fmtMoney(val) {
	if (val === null || val === undefined || val === "") return "—";
	const n = Number(val);
	if (Number.isNaN(n)) return String(val);
	return `${n.toLocaleString()} ALL`;
}

function getInitials(name, lastName) {
	const parts = [name, lastName].filter(Boolean).join(" ").trim().split(/\s+/);
	if (!parts.length || !parts[0]) return "C";
	return parts
		.slice(0, 2)
		.map((p) => p[0])
		.join("")
		.toUpperCase();
}

function InfoField({ label, value, full = false, accent = false }) {
	const isEmpty = value === null || value === undefined || value === "";
	return (
		<div className={`cdField${full ? " cdFieldFull" : ""}`}>
			<span className="cdFieldLabel">{label}</span>
			<span
				className={`cdFieldValue${isEmpty ? " is-empty" : ""}${accent ? " is-accent" : ""}`}
			>
				{isEmpty ? "—" : String(value)}
			</span>
		</div>
	);
}

const SECTION_FIELDS = {
	identity: [
		{ key: "clientCode", db: "client_code", label: "Client ID", type: "text" },
		{ key: "name", db: "name", label: "Name", type: "text" },
		{ key: "lastName", db: "last_name", label: "Last Name", type: "text" },
		{ key: "phoneNumber", db: "phone_number", label: "Phone", type: "text" },
		{ key: "email", db: "email", label: "Email", type: "email" },
		{ key: "clientType", db: "client_type", label: "Client Type", options: staticOptions.clientType },
		{ key: "clientStatus", db: "client_status", label: "Status", options: staticOptions.clientStatus },
		{ key: "contactPerson", db: "contact_person", label: "Contact Person", type: "text" },
		{ key: "nipt", db: "nipt", label: "NIPT", type: "text" },
		{ key: "city", db: "city", label: "City", type: "text" },
		{ key: "address", db: "address", label: "Address", type: "text" },
		{ key: "preferredTechnician", db: "preferred_technician", label: "Preferred Technician", type: "text" },
		{ key: "loyaltyPoints", db: "loyalty_points", label: "Loyalty Points", type: "number" },
	],
	spend: [
		{ key: "purchasesCount", db: "purchases_count", label: "Purchases (#)", type: "number" },
		{ key: "firstInvoiceDate", db: "first_invoice_date", label: "First Invoice Date", type: "date" },
		{ key: "lastInvoiceDate", db: "last_invoice_date", label: "Last Invoice Date", type: "date" },
		{ key: "yearsAsClient", db: "years_as_client", label: "Years as Client", type: "number" },
		{ key: "totalSpent", db: "total_spent", label: "Total Spent (ALL)", type: "number" },
		{ key: "avgPurchase", db: "avg_purchase", label: "Avg Purchase (ALL)", type: "number" },
		{ key: "largestInvoice", db: "largest_invoice", label: "Largest Invoice (ALL)", type: "number" },
		{ key: "possibleReseller", db: "possible_reseller", label: "Possible Reseller / Agent", options: staticOptions.possibleReseller },
	],
	systems: [
		{ key: "productsBought", db: "products_bought", label: "Products Bought", type: "textarea" },
		{ key: "systemClasses", db: "system_classes", label: "System Classes", type: "textarea" },
		{ key: "residentialCommercial", db: "residential_commercial", label: "Residential / Commercial", options: staticOptions.residentialCommercial },
		{ key: "finalUse", db: "final_use", label: "Final Use", options: staticOptions.finalUse },
		{ key: "segmentTag", db: "segment_tag", label: "Segment Tag", type: "text" },
		{ key: "followupPriority", db: "followup_priority", label: "Priority for Follow-up", options: staticOptions.followupPriority },
	],
	notes: [{ key: "notes", db: "notes", label: "Notes", type: "textarea" }],
	salesSummary: [
		{ key: "purchasesCount", db: "purchases_count", label: "Purchases (#)", type: "number" },
		{ key: "totalSpent", db: "total_spent", label: "Total Spent (ALL)", type: "number" },
		{ key: "avgPurchase", db: "avg_purchase", label: "Avg Purchase (ALL)", type: "number" },
		{ key: "largestInvoice", db: "largest_invoice", label: "Largest Invoice (ALL)", type: "number" },
		{ key: "productsBought", db: "products_bought", label: "Products Bought", type: "textarea" },
	],
	maintenancePlan: [
		{ key: "maintenanceContract", db: "maintenance_contract", label: "Maintenance Contract", options: staticOptions.maintenanceContract },
		{ key: "latestWarrantyEnd", db: "latest_warranty_end", label: "Latest Warranty End", type: "date" },
		{ key: "unitsInWarranty", db: "units_in_warranty", label: "Units in Warranty (#)", type: "number" },
		{ key: "nextMaintenanceDue", db: "next_maintenance_due", label: "Next Maintenance Due", type: "date" },
		{ key: "nextMaintenanceTask", db: "next_maintenance_task", label: "Next Maintenance Task", type: "text" },
		{ key: "upcomingTasks12m", db: "upcoming_tasks_12m", label: "Upcoming Tasks (12m)", type: "number" },
		{ key: "preferredTechnician", db: "preferred_technician", label: "Preferred Technician", type: "text" },
	],
	serviceSummary: [
		{ key: "serviceTicketsCount", db: "service_tickets_count", label: "Service Tickets (#)", type: "number" },
		{ key: "followupPriority", db: "followup_priority", label: "Priority for Follow-up", options: staticOptions.followupPriority },
		{ key: "segmentTag", db: "segment_tag", label: "Segment Tag", type: "text" },
		{ key: "notes", db: "notes", label: "Service Notes", type: "textarea" },
	],
};

function SectionEditForm({ fields, draft, setDraft, saving, onSave, onCancel, t }) {
	return (
		<form
			className="sectionEditForm"
			onSubmit={(e) => {
				e.preventDefault();
				onSave();
			}}
		>
			<div className="sectionEditGrid">
				{fields.map((f) => (
					<label
						key={f.key}
						className={f.type === "textarea" ? "sectionEditSpanFull" : ""}
					>
						<span>{f.label}</span>
						{f.options ? (
							<select
								value={draft[f.key] ?? ""}
								onChange={(e) =>
									setDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
								}
							>
								<option value="">{t("select")}</option>
								{f.options.map((opt) => (
									<option key={opt.value} value={opt.value}>
										{opt.label}
									</option>
								))}
							</select>
						) : f.type === "textarea" ? (
							<textarea
								value={draft[f.key] ?? ""}
								onChange={(e) =>
									setDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
								}
							/>
						) : (
							<input
								type={f.type || "text"}
								step={f.type === "number" ? "any" : undefined}
								value={draft[f.key] ?? ""}
								onChange={(e) =>
									setDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
								}
							/>
						)}
					</label>
				))}
			</div>
			<div className="sectionEditActions">
				<button type="button" onClick={onCancel} disabled={saving}>
					{t("cancel")}
				</button>
				<button type="submit" className="primary" disabled={saving}>
					{saving ? t("loading") : t("save")}
				</button>
			</div>
		</form>
	);
}

export default function ClientDetailModal({
	row,
	user,
	lookups = {},
	onClose,
	onUpdated,
}) {
	const { t } = useLang();
	const [tab, setTab] = useState("data");
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");
	const [editingSection, setEditingSection] = useState(null);
	const [editingSale, setEditingSale] = useState(null);
	const [draft, setDraft] = useState({});
	const [saving, setSaving] = useState(false);
	const [details, setDetails] = useState({
		client: row,
		sales: [],
		maintenance: { requests: [], inspections: [] },
		service: { tickets: [], requests: [], complaints: [] },
	});

	async function loadDetails() {
		setLoading(true);
		setError("");
		try {
			const res = await resourceApi.clientDetails(row.id);
			if (res?.data) setDetails(res.data);
		} catch (err) {
			setError(err.message || "Failed to load client details.");
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		loadDetails();
	}, [row.id]);

	const c = details.client || row;
	const salesList = details.sales ?? [];
	const maintRequests = details.maintenance?.requests ?? [];
	const inspections = details.maintenance?.inspections ?? [];
	const maintTotal = maintRequests.length + inspections.length;

	const tickets = details.service?.tickets ?? [];
	const serviceReqs = details.service?.requests ?? [];
	const complaints = details.service?.complaints ?? [];
	const serviceTotal = tickets.length + serviceReqs.length + complaints.length;

	function startSectionEdit(sectionKey) {
		setError("");
		setSuccess("");
		const fields = SECTION_FIELDS[sectionKey] || [];
		const initial = {};
		for (const f of fields) {
			const raw = c[f.db];
			initial[f.key] =
				f.type === "date"
					? toDateInput(raw)
					: raw === null || raw === undefined
						? ""
						: raw;
		}
		setDraft(initial);
		setEditingSection(sectionKey);
	}

	async function saveSectionEdit() {
		if (!editingSection) return;
		setSaving(true);
		setError("");
		setSuccess("");
		try {
			const fields = SECTION_FIELDS[editingSection] || [];
			const payload = {};
			for (const f of fields) {
				const val = draft[f.key];
				payload[f.key] = val === "" ? null : val;
			}
			const updated = await resourceApi.update("clients", c.id, payload);
			const nextClient = { ...c, ...(updated?.data ?? {}) };
			setDetails((prev) => ({ ...prev, client: nextClient }));
			setEditingSection(null);
			setSuccess(t("saved"));
			if (onUpdated) onUpdated();
		} catch (err) {
			setError(err.message || "Failed to save section.");
		} finally {
			setSaving(false);
		}
	}

	function switchTab(nextTab) {
		setTab(nextTab);
		setEditingSection(null);
		setSuccess("");
		setError("");
	}

	function renderCardHead(title, sectionKey) {
		const isEditingThis = editingSection === sectionKey;
		return (
			<div className="cdCardHead">
				<h3>{title}</h3>
				{sectionKey && !isEditingThis && (
					<button
						type="button"
						className="sectionEditBtn"
						onClick={() => startSectionEdit(sectionKey)}
					>
						{t("edit")}
					</button>
				)}
			</div>
		);
	}

	return (
		<>
		<div className="modalBackdrop" onClick={onClose}>
			<div
				className="modal clientDetailModal"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Executive Dark Navy Header */}
				<header className="cdHeader">
					<div className="cdHeaderLeft">
						<div className="cdAvatar">{getInitials(c.name, c.last_name)}</div>
						<div className="cdTitleWrap">
							<div className="cdBadgeRow">
								{c.client_code && (
									<span className="cdCodeBadge">{c.client_code}</span>
								)}
								{c.client_type && (
									<span className="cdTagPill">{c.client_type}</span>
								)}
								{c.client_status && (
									<span className="cdStatusBadge">{c.client_status}</span>
								)}
								{c.followup_priority && (
									<span
										className={`cdPriorityBadge prio-${String(c.followup_priority).toLowerCase()}`}
									>
										{c.followup_priority}
									</span>
								)}
							</div>
							<h2>
								{c.name} {c.last_name ?? ""}
							</h2>
							<div className="cdContactRow">
								{c.phone_number && (
									<a href={`tel:${c.phone_number}`}>{c.phone_number}</a>
								)}
								{c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}
								{(c.city || c.address) && (
									<span>{[c.city, c.address].filter(Boolean).join(" · ")}</span>
								)}
							</div>
						</div>
					</div>

					<div className="cdHeaderRight">
						<div className="cdHeaderStat">
							<span>Total Spent</span>
							<strong>{fmtMoney(c.total_spent)}</strong>
						</div>
						<div className="cdHeaderStat">
							<span>Purchases</span>
							<strong>{c.purchases_count ?? salesList.length}</strong>
						</div>
						<button
							type="button"
							className="fpCloseBtn"
							onClick={onClose}
							title={t("close")}
						>
							×
						</button>
					</div>
				</header>

				{/* Pill Navigation Tabs */}
				<div className="cdTabsBar">
					<button
						type="button"
						className={tab === "data" ? "active" : ""}
						onClick={() => switchTab("data")}
					>
						<span>All Client Data</span>
					</button>
					<button
						type="button"
						className={tab === "sales" ? "active" : ""}
						onClick={() => switchTab("sales")}
					>
						<span>Sales</span>
						<span className="cdTabCount">{salesList.length}</span>
					</button>
					<button
						type="button"
						className={tab === "maintenance" ? "active" : ""}
						onClick={() => switchTab("maintenance")}
					>
						<span>Maintenance</span>
						<span className="cdTabCount">{maintTotal}</span>
					</button>
					<button
						type="button"
						className={tab === "service" ? "active" : ""}
						onClick={() => switchTab("service")}
					>
						<span>Service</span>
						<span className="cdTabCount">{serviceTotal}</span>
					</button>
				</div>

				{error && (
					<p className="error" style={{ margin: "12px 24px 0" }}>
						{error}
					</p>
				)}
				{success && (
					<p className="success" style={{ margin: "12px 24px 0" }}>
						{success}
					</p>
				)}

				{/* Scrollable Body on Soft Slate Canvas */}
				<div className="cdBody">
					{loading ? (
						<div className="productsDetailEmpty">{t("loading")}</div>
					) : tab === "data" ? (
						<div className="cdStack">
							<section className="cdCard">
								{renderCardHead("Identity & Contact", "identity")}
								{editingSection === "identity" ? (
									<SectionEditForm
										fields={SECTION_FIELDS.identity}
										draft={draft}
										setDraft={setDraft}
										saving={saving}
										onSave={saveSectionEdit}
										onCancel={() => setEditingSection(null)}
										t={t}
									/>
								) : (
									<div className="cdFieldGrid">
										<InfoField label="Client ID" value={c.client_code} />
										<InfoField label="Name" value={c.name} />
										<InfoField label="Last Name" value={c.last_name} />
										<InfoField label="Phone" value={c.phone_number} />
										<InfoField label="Email" value={c.email} />
										<InfoField label="Client Type" value={c.client_type} />
										<InfoField label="Status" value={c.client_status} />
										<InfoField label="Contact Person" value={c.contact_person} />
										<InfoField label="NIPT" value={c.nipt} />
										<InfoField label="City" value={c.city} />
										<InfoField label="Preferred Technician" value={c.preferred_technician} />
										<InfoField label="Loyalty Points" value={c.loyalty_points} accent />
										<InfoField label="Address" value={c.address} full />
									</div>
								)}
							</section>

							<section className="cdCard">
								{renderCardHead("Purchases & Spend Summary", "spend")}
								{editingSection === "spend" ? (
									<SectionEditForm
										fields={SECTION_FIELDS.spend}
										draft={draft}
										setDraft={setDraft}
										saving={saving}
										onSave={saveSectionEdit}
										onCancel={() => setEditingSection(null)}
										t={t}
									/>
								) : (
									<div className="cdFieldGrid">
										<InfoField label="Purchases (#)" value={c.purchases_count} accent />
										<InfoField label="First Invoice Date" value={fmtDate(c.first_invoice_date)} />
										<InfoField label="Last Invoice Date" value={fmtDate(c.last_invoice_date)} />
										<InfoField label="Years as Client" value={c.years_as_client} />
										<InfoField label="Total Spent" value={fmtMoney(c.total_spent)} accent />
										<InfoField label="Avg Purchase" value={fmtMoney(c.avg_purchase)} />
										<InfoField label="Largest Invoice" value={fmtMoney(c.largest_invoice)} />
										<InfoField label="Possible Reseller / Agent" value={c.possible_reseller} />
									</div>
								)}
							</section>

							<section className="cdCard">
								{renderCardHead("Systems & Classification", "systems")}
								{editingSection === "systems" ? (
									<SectionEditForm
										fields={SECTION_FIELDS.systems}
										draft={draft}
										setDraft={setDraft}
										saving={saving}
										onSave={saveSectionEdit}
										onCancel={() => setEditingSection(null)}
										t={t}
									/>
								) : (
									<div className="cdFieldGrid">
										<InfoField label="Residential / Commercial" value={c.residential_commercial} />
										<InfoField label="Final Use" value={c.final_use} />
										<InfoField label="Priority for Follow-up" value={c.followup_priority} />
										<InfoField label="Segment Tag" value={c.segment_tag} full />
										<InfoField label="Products Bought" value={c.products_bought} full />
										<InfoField label="System Classes" value={c.system_classes} full />
									</div>
								)}
							</section>

							<section className="cdCard">
								{renderCardHead("Notes", "notes")}
								{editingSection === "notes" ? (
									<SectionEditForm
										fields={SECTION_FIELDS.notes}
										draft={draft}
										setDraft={setDraft}
										saving={saving}
										onSave={saveSectionEdit}
										onCancel={() => setEditingSection(null)}
										t={t}
									/>
								) : (
									<p className="cdNotesText">
										{c.notes || "No notes recorded for this client yet."}
									</p>
								)}
							</section>
						</div>
					) : tab === "sales" ? (
						<div className="cdStack">
							<section className="cdCard">
								{renderCardHead("Sales Summary", "salesSummary")}
								{editingSection === "salesSummary" ? (
									<SectionEditForm
										fields={SECTION_FIELDS.salesSummary}
										draft={draft}
										setDraft={setDraft}
										saving={saving}
										onSave={saveSectionEdit}
										onCancel={() => setEditingSection(null)}
										t={t}
									/>
								) : (
									<>
										<div className="cdKpiGrid">
											<div className="cdKpi blue">
												<span>Purchases (#)</span>
												<strong>{c.purchases_count ?? salesList.length}</strong>
											</div>
											<div className="cdKpi emerald">
												<span>Total Spent</span>
												<strong>{fmtMoney(c.total_spent)}</strong>
											</div>
											<div className="cdKpi slate">
												<span>Avg Purchase</span>
												<strong>{fmtMoney(c.avg_purchase)}</strong>
											</div>
											<div className="cdKpi indigo">
												<span>Largest Invoice</span>
												<strong>{fmtMoney(c.largest_invoice)}</strong>
											</div>
										</div>
										{c.products_bought && (
											<div className="cdHighlightNote">
												<span>Products Bought</span>
												<p>{c.products_bought}</p>
											</div>
										)}
									</>
								)}
							</section>

							<section className="cdCard">
								<div className="cdCardHead">
									<h3>Recorded Sales &amp; Orders ({salesList.length})</h3>
									{user && (
										<button
											type="button"
											className="primary sectionEditBtn"
											onClick={() =>
												setEditingSale({
													client_id: c.id,
													client_name: c.name,
													client_last_name: c.last_name,
													client_phone: c.phone_number,
													address: c.address,
													client_type_snapshot: c.client_type,
													client_nipt: c.nipt,
													property_type: c.residential_commercial,
												})
											}
										>
											+ Fletë Porosi
										</button>
									)}
								</div>
								{salesList.length === 0 ? (
									<div className="cdEmptyBox">
										No individual sale or order records linked to this client yet.
									</div>
								) : (
									<div className="cdSalesCards">
										{salesList.map((s) => {
											const productLabel =
												Array.isArray(s.items) && s.items.length > 0
													? s.items
															.map((it) => `${it.quantity ?? 1}x ${it.name}`)
															.join(", ")
													: `${s.quantity ?? 1}x ${s.product_name || "Produkt"}`;
											const payStatus = s.payment_status || "unpaid";
											return (
												<div key={`${s.source}-${s.id}`} className="cdSaleCard">
													<div className="cdSaleCardTop">
														<div>
															<div className="cdSaleMetaLine">
																<span className="cdSaleDate">
																	{fmtDate(s.sold_at || s.created_at)}
																</span>
																<span className="cdSaleSourceBadge">
																	{s.source === "app_order"
																		? `App #${s.order_number || s.id}`
																		: s.order_source || "Fletë Porosi"}
																</span>
																{s.payment_status && (
																	<span className={`badge payment-${payStatus}`}>
																		{payStatus === "paid"
																			? "Paguar"
																			: payStatus === "partial"
																				? "Pjesërisht"
																				: "Pa paguar"}
																	</span>
																)}
															</div>
															<strong className="cdSaleProducts">
																{productLabel}
															</strong>
														</div>
														<div className="cdSaleRight">
															<strong className="cdSaleTotal">
																{fmtMoney(s.total_price)}
															</strong>
															{s.source === "sale" && user && (
																<button
																	type="button"
																	className="sectionEditBtn"
																	onClick={() => setEditingSale(s)}
																>
																	{t("edit")}
																</button>
															)}
														</div>
													</div>
													<div className="cdSaleDetailsGrid">
														<div>
															<span>Pagesa:</span>{" "}
															<strong>{s.payment_method || "—"}</strong>
														</div>
														<div>
															<span>Parapagesa:</span>{" "}
															<strong>{fmtMoney(s.prepayment)}</strong>
														</div>
														<div>
															<span>Montimi:</span>{" "}
															<strong>
																{fmtDate(s.installation_date)}
																{s.installation_time ? ` · ${s.installation_time}` : ""}
															</strong>
														</div>
														<div>
															<span>Tekniku:</span>{" "}
															<strong>
																{s.technician_name || s.technician_name_custom || "—"}
															</strong>
														</div>
														<div>
															<span>Shitësi:</span>{" "}
															<strong>{s.seller_name || "—"}</strong>
														</div>
														{s.fiscal_invoice_number && (
															<div>
																<span>Fatura:</span>{" "}
																<strong>{s.fiscal_invoice_number}</strong>
															</div>
														)}
													</div>
													{s.notes && (
														<p className="cdSaleNotes">{s.notes}</p>
													)}
												</div>
											);
										})}
									</div>
								)}
							</section>
						</div>
					) : tab === "maintenance" ? (
						<div className="cdStack">
							<section className="cdCard">
								{renderCardHead("Maintenance & Warranty Plan", "maintenancePlan")}
								{editingSection === "maintenancePlan" ? (
									<SectionEditForm
										fields={SECTION_FIELDS.maintenancePlan}
										draft={draft}
										setDraft={setDraft}
										saving={saving}
										onSave={saveSectionEdit}
										onCancel={() => setEditingSection(null)}
										t={t}
									/>
								) : (
									<>
										<div className="cdKpiGrid" style={{ marginBottom: 14 }}>
											<div className="cdKpi emerald">
												<span>Maintenance Contract</span>
												<strong>{c.maintenance_contract || "No"}</strong>
											</div>
											<div className="cdKpi blue">
												<span>Latest Warranty End</span>
												<strong>{fmtDate(c.latest_warranty_end)}</strong>
											</div>
											<div className="cdKpi indigo">
												<span>Units in Warranty</span>
												<strong>{c.units_in_warranty ?? 0}</strong>
											</div>
											<div className="cdKpi amber">
												<span>Next Maintenance Due</span>
												<strong>{fmtDate(c.next_maintenance_due)}</strong>
											</div>
										</div>
										<div className="cdFieldGrid">
											<InfoField label="Upcoming Tasks (12m)" value={c.upcoming_tasks_12m} />
											<InfoField label="Preferred Technician" value={c.preferred_technician} />
											<InfoField label="Next Maintenance Task" value={c.next_maintenance_task} full />
											<InfoField label="System Classes" value={c.system_classes} full />
										</div>
									</>
								)}
							</section>

							<section className="cdCard">
								{renderCardHead(`Maintenance Requests (${maintRequests.length})`)}
								{maintRequests.length === 0 ? (
									<div className="cdEmptyBox">No maintenance requests recorded.</div>
								) : (
									<div className="clientSubTableWrap">
										<table className="clientSubTable">
											<thead>
												<tr>
													<th>Date</th>
													<th>Type</th>
													<th>Product</th>
													<th>Location</th>
													<th>Preferred Date</th>
													<th>Status</th>
													<th>Notes</th>
												</tr>
											</thead>
											<tbody>
												{maintRequests.map((m) => (
													<tr key={m.id}>
														<td>{fmtDate(m.created_at)}</td>
														<td>{m.kind || "—"}</td>
														<td><strong>{m.product_name || "—"}</strong></td>
														<td>{m.product_location || "—"}</td>
														<td>{fmtDate(m.preferred_date)}</td>
														<td>{m.status || "—"}</td>
														<td>{m.notes || "—"}</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
							</section>

							<section className="cdCard">
								{renderCardHead(`Scheduled Inspections (${inspections.length})`)}
								{inspections.length === 0 ? (
									<div className="cdEmptyBox">No inspections recorded.</div>
								) : (
									<div className="clientSubTableWrap">
										<table className="clientSubTable">
											<thead>
												<tr>
													<th>Scheduled At</th>
													<th>Task</th>
													<th>Technician</th>
													<th>Status</th>
													<th>Notes</th>
												</tr>
											</thead>
											<tbody>
												{inspections.map((ins) => (
													<tr key={ins.id}>
														<td>{fmtDate(ins.scheduled_at)}</td>
														<td><strong>{ins.task_title || "—"}</strong></td>
														<td>{ins.technician_name || "—"}</td>
														<td>{ins.status || "—"}</td>
														<td>{ins.notes || "—"}</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
							</section>
						</div>
					) : (
						<div className="cdStack">
							<section className="cdCard">
								{renderCardHead("Service Summary", "serviceSummary")}
								{editingSection === "serviceSummary" ? (
									<SectionEditForm
										fields={SECTION_FIELDS.serviceSummary}
										draft={draft}
										setDraft={setDraft}
										saving={saving}
										onSave={saveSectionEdit}
										onCancel={() => setEditingSection(null)}
										t={t}
									/>
								) : (
									<div className="cdKpiGrid">
										<div className="cdKpi blue">
											<span>Service Tickets (#)</span>
											<strong>{c.service_tickets_count ?? tickets.length}</strong>
										</div>
										<div className="cdKpi indigo">
											<span>Logged Tickets</span>
											<strong>{tickets.length}</strong>
										</div>
										<div className="cdKpi amber">
											<span>Service Requests</span>
											<strong>{serviceReqs.length}</strong>
										</div>
										<div className="cdKpi slate">
											<span>Complaints</span>
											<strong>{complaints.length}</strong>
										</div>
									</div>
								)}
							</section>

							<section className="cdCard">
								{renderCardHead(`Service Tickets (${tickets.length})`)}
								{tickets.length === 0 ? (
									<div className="cdEmptyBox">No service tickets recorded.</div>
								) : (
									<div className="clientSubTableWrap">
										<table className="clientSubTable">
											<thead>
												<tr>
													<th>Date</th>
													<th>Title</th>
													<th>Product</th>
													<th>Technician</th>
													<th>Status</th>
													<th>Resolved</th>
													<th>Description</th>
												</tr>
											</thead>
											<tbody>
												{tickets.map((tk) => (
													<tr key={tk.id}>
														<td>{fmtDate(tk.created_at)}</td>
														<td><strong>{tk.title}</strong></td>
														<td>{tk.product_name || "—"}</td>
														<td>{tk.technician_name || "—"}</td>
														<td>{tk.status || "—"}</td>
														<td>{fmtDate(tk.resolved_at)}</td>
														<td>{tk.description || "—"}</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
							</section>

							{serviceReqs.length > 0 && (
								<section className="cdCard">
									{renderCardHead(`App Service Requests (${serviceReqs.length})`)}
									<div className="clientSubTableWrap">
										<table className="clientSubTable">
											<thead>
												<tr>
													<th>Date</th>
													<th>Product</th>
													<th>Issue</th>
													<th>Error Code</th>
													<th>Status</th>
													<th>Notes</th>
												</tr>
											</thead>
											<tbody>
												{serviceReqs.map((sr) => (
													<tr key={sr.id}>
														<td>{fmtDate(sr.created_at)}</td>
														<td><strong>{sr.product_name || "—"}</strong></td>
														<td>{sr.answers?.issue_type || "Servis"}</td>
														<td>{sr.answers?.error_code || "—"}</td>
														<td>{sr.status || "—"}</td>
														<td>{sr.notes || "—"}</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								</section>
							)}

							<section className="cdCard">
								{renderCardHead(`Complaints (${complaints.length})`)}
								{complaints.length === 0 ? (
									<div className="cdEmptyBox">No complaints recorded.</div>
								) : (
									<div className="clientSubTableWrap">
										<table className="clientSubTable">
											<thead>
												<tr>
													<th>Date</th>
													<th>Title</th>
													<th>Location</th>
													<th>Priority</th>
													<th>Status</th>
													<th>Description</th>
												</tr>
											</thead>
											<tbody>
												{complaints.map((cp) => (
													<tr key={cp.id}>
														<td>{fmtDate(cp.created_at)}</td>
														<td><strong>{cp.title}</strong></td>
														<td>{cp.location || "—"}</td>
														<td>{cp.priority_label || "—"}</td>
														<td>{cp.status_label || "—"}</td>
														<td>{cp.description || "—"}</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
							</section>
						</div>
					)}
				</div>
			</div>
		</div>

		{editingSale && user && (
			<SalesOrderFormModal
				row={editingSale}
				user={user}
				lookups={lookups}
				onClose={() => setEditingSale(null)}
				onSaved={async () => {
					setEditingSale(null);
					await loadDetails();
					if (onUpdated) onUpdated();
				}}
			/>
		)}
		</>
	);
}
