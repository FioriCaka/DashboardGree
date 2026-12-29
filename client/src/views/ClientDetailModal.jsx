import React, { useEffect, useState } from "react";
import { resourceApi } from "../api.js";
import { staticOptions } from "../config.js";
import { useLang } from "../LangContext.jsx";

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

function InfoField({ label, value }) {
	const display =
		value === null || value === undefined || value === "" ? "—" : String(value);
	return (
		<div className="prodTextRow">
			<span className="prodTextLabel">{label}</span>
			<span className="prodTextValue">{display}</span>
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
	notes: [
		{ key: "notes", db: "notes", label: "Notes", type: "textarea" },
	],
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

export default function ClientDetailModal({ row, onClose, onUpdated }) {
	const { t } = useLang();
	const [tab, setTab] = useState("data"); // 'data' | 'sales' | 'maintenance' | 'service'
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");
	const [editingSection, setEditingSection] = useState(null);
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
				f.type === "date" ? toDateInput(raw) : raw === null || raw === undefined ? "" : raw;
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

	function renderSectionHeader(title, sectionKey) {
		const isEditingThis = editingSection === sectionKey;
		return (
			<div className="sectionHeaderRow">
				<h3>{title}</h3>
				{!isEditingThis && (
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
		<div className="modalBackdrop" onClick={onClose}>
			<div
				className="modal clientDetailModal"
				onClick={(e) => e.stopPropagation()}
			>
				<header className="clientModalHeader">
					<div className="clientModalTitleBlock">
						<div className="clientModalBadges">
							{c.client_code && (
								<span className="codeBadge">{c.client_code}</span>
							)}
							{c.client_type && (
								<span className="rolePill">{c.client_type}</span>
							)}
							{c.client_status && (
								<span className="clientStatusPill">{c.client_status}</span>
							)}
						</div>
						<h2>
							{c.name} {c.last_name ?? ""}
						</h2>
						<p className="clientModalSubtitle">
							{[c.phone_number, c.email, c.city || c.address]
								.filter(Boolean)
								.join(" · ") || "No contact info"}
						</p>
					</div>
					<div className="prodTextActions">
						<button type="button" onClick={onClose}>
							{t("close")}
						</button>
					</div>
				</header>

				<div className="clientTabs">
					<button
						type="button"
						className={tab === "data" ? "active" : ""}
						onClick={() => switchTab("data")}
					>
						1. All Client Data
					</button>
					<button
						type="button"
						className={tab === "sales" ? "active" : ""}
						onClick={() => switchTab("sales")}
					>
						2. Sales ({salesList.length})
					</button>
					<button
						type="button"
						className={tab === "maintenance" ? "active" : ""}
						onClick={() => switchTab("maintenance")}
					>
						3. Maintenance ({maintTotal})
					</button>
					<button
						type="button"
						className={tab === "service" ? "active" : ""}
						onClick={() => switchTab("service")}
					>
						4. Service ({serviceTotal})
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

				<div className="clientModalBody">
					{loading ? (
						<div className="productsDetailEmpty">{t("loading")}</div>
					) : tab === "data" ? (
						<div className="clientSectionsStack">
							<section className="prodTextSection">
								{renderSectionHeader("Identity & Contact", "identity")}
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
									<div className="prodTextGrid">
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
										<InfoField label="Address" value={c.address} />
										<InfoField label="Preferred Technician" value={c.preferred_technician} />
										<InfoField label="Loyalty Points" value={c.loyalty_points} />
									</div>
								)}
							</section>

							<section className="prodTextSection">
								{renderSectionHeader("Purchases & Spend Summary", "spend")}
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
									<div className="prodTextGrid">
										<InfoField label="Purchases (#)" value={c.purchases_count} />
										<InfoField label="First Invoice Date" value={fmtDate(c.first_invoice_date)} />
										<InfoField label="Last Invoice Date" value={fmtDate(c.last_invoice_date)} />
										<InfoField label="Years as Client" value={c.years_as_client} />
										<InfoField label="Total Spent" value={fmtMoney(c.total_spent)} />
										<InfoField label="Avg Purchase" value={fmtMoney(c.avg_purchase)} />
										<InfoField label="Largest Invoice" value={fmtMoney(c.largest_invoice)} />
										<InfoField label="Possible Reseller / Agent" value={c.possible_reseller} />
									</div>
								)}
							</section>

							<section className="prodTextSection">
								{renderSectionHeader("Systems & Classification", "systems")}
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
									<div className="prodTextGrid">
										<InfoField label="Products Bought" value={c.products_bought} />
										<InfoField label="System Classes" value={c.system_classes} />
										<InfoField label="Residential / Commercial" value={c.residential_commercial} />
										<InfoField label="Final Use" value={c.final_use} />
										<InfoField label="Segment Tag" value={c.segment_tag} />
										<InfoField label="Priority for Follow-up" value={c.followup_priority} />
									</div>
								)}
							</section>

							<section className="prodTextSection">
								{renderSectionHeader("Notes", "notes")}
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
									<p className="prodTextParagraph">{c.notes || "No notes yet."}</p>
								)}
							</section>
						</div>
					) : tab === "sales" ? (
						<div className="clientSectionsStack">
							<section className="prodTextSection">
								{renderSectionHeader("Sales Summary", "salesSummary")}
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
										<div className="clientKpiStrip">
											<div className="clientKpiCard">
												<span>Purchases (#)</span>
												<strong>{c.purchases_count ?? salesList.length}</strong>
											</div>
											<div className="clientKpiCard">
												<span>Total Spent</span>
												<strong>{fmtMoney(c.total_spent)}</strong>
											</div>
											<div className="clientKpiCard">
												<span>Avg Purchase</span>
												<strong>{fmtMoney(c.avg_purchase)}</strong>
											</div>
											<div className="clientKpiCard">
												<span>Largest Invoice</span>
												<strong>{fmtMoney(c.largest_invoice)}</strong>
											</div>
										</div>
										{c.products_bought && (
											<p className="prodTextParagraph" style={{ marginTop: 12 }}>
												<strong>Products Bought:</strong> {c.products_bought}
											</p>
										)}
									</>
								)}
							</section>

							<section className="prodTextSection">
								<h3>Recorded Sales &amp; Orders ({salesList.length})</h3>
								{salesList.length === 0 ? (
									<p className="meta">No individual sale or order records linked yet.</p>
								) : (
									<div className="clientSubTableWrap">
										<table className="clientSubTable">
											<thead>
												<tr>
													<th>Date</th>
													<th>Source</th>
													<th>Product</th>
													<th>Qty</th>
													<th>Total</th>
													<th>Payment</th>
													<th>Status</th>
													<th>Technician</th>
													<th>Warranty</th>
												</tr>
											</thead>
											<tbody>
												{salesList.map((s) => (
													<tr key={`${s.source}-${s.id}`}>
														<td>{fmtDate(s.sold_at || s.created_at)}</td>
														<td>{s.source === "app_order" ? `App (${s.order_number || s.id})` : s.order_source || "Sale"}</td>
														<td>{s.product_name || "—"}</td>
														<td>{s.quantity ?? 1}</td>
														<td>{fmtMoney(s.total_price)}</td>
														<td>
															{[s.payment_method, s.payment_status].filter(Boolean).join(" / ") || "—"}
														</td>
														<td>{s.status_label || "—"}</td>
														<td>{s.technician_name || "—"}</td>
														<td>{s.warranty ? `${s.warranty} yrs` : "—"}</td>
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
							</section>
						</div>
					) : tab === "maintenance" ? (
						<div className="clientSectionsStack">
							<section className="prodTextSection">
								{renderSectionHeader("Maintenance & Warranty Plan", "maintenancePlan")}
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
										<div className="clientKpiStrip" style={{ marginBottom: 14 }}>
											<div className="clientKpiCard">
												<span>Maintenance Contract</span>
												<strong>{c.maintenance_contract || "No"}</strong>
											</div>
											<div className="clientKpiCard">
												<span>Latest Warranty End</span>
												<strong>{fmtDate(c.latest_warranty_end)}</strong>
											</div>
											<div className="clientKpiCard">
												<span>Units in Warranty</span>
												<strong>{c.units_in_warranty ?? 0}</strong>
											</div>
											<div className="clientKpiCard">
												<span>Next Maintenance Due</span>
												<strong>{fmtDate(c.next_maintenance_due)}</strong>
											</div>
										</div>
										<div className="prodTextGrid">
											<InfoField label="Next Maintenance Task" value={c.next_maintenance_task} />
											<InfoField label="Upcoming Tasks (12m)" value={c.upcoming_tasks_12m} />
											<InfoField label="Preferred Technician" value={c.preferred_technician} />
											<InfoField label="System Classes" value={c.system_classes} />
										</div>
									</>
								)}
							</section>

							<section className="prodTextSection">
								<h3>Maintenance Requests ({maintRequests.length})</h3>
								{maintRequests.length === 0 ? (
									<p className="meta">No maintenance requests recorded.</p>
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
														<td>{m.product_name || "—"}</td>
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

							<section className="prodTextSection">
								<h3>Scheduled Inspections ({inspections.length})</h3>
								{inspections.length === 0 ? (
									<p className="meta">No inspections recorded.</p>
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
														<td>{ins.task_title || "—"}</td>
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
						<div className="clientSectionsStack">
							<section className="prodTextSection">
								{renderSectionHeader("Service Summary", "serviceSummary")}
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
									<div className="clientKpiStrip">
										<div className="clientKpiCard">
											<span>Service Tickets (#)</span>
											<strong>{c.service_tickets_count ?? tickets.length}</strong>
										</div>
										<div className="clientKpiCard">
											<span>Active / Logged Tickets</span>
											<strong>{tickets.length}</strong>
										</div>
										<div className="clientKpiCard">
											<span>Service Requests</span>
											<strong>{serviceReqs.length}</strong>
										</div>
										<div className="clientKpiCard">
											<span>Complaints</span>
											<strong>{complaints.length}</strong>
										</div>
									</div>
								)}
							</section>

							<section className="prodTextSection">
								<h3>Service Tickets ({tickets.length})</h3>
								{tickets.length === 0 ? (
									<p className="meta">No service tickets recorded.</p>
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
														<td>{tk.title}</td>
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
								<section className="prodTextSection">
									<h3>App Service Requests ({serviceReqs.length})</h3>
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
														<td>{sr.product_name || "—"}</td>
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

							<section className="prodTextSection">
								<h3>Complaints ({complaints.length})</h3>
								{complaints.length === 0 ? (
									<p className="meta">No complaints recorded.</p>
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
														<td>{cp.title}</td>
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
	);
}
