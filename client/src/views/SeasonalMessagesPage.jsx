import React, { useEffect, useMemo, useRef, useState } from "react";
import Plus from "lucide-react/dist/esm/icons/plus.js";
import Search from "lucide-react/dist/esm/icons/search.js";
import { resourceApi } from "../api.js";
import { useLang } from "../LangContext.jsx";

const MONTHS = [
	{ value: 1, label: "Janar" },
	{ value: 2, label: "Shkurt" },
	{ value: 3, label: "Mars" },
	{ value: 4, label: "Prill" },
	{ value: 5, label: "Maj" },
	{ value: 6, label: "Qershor" },
	{ value: 7, label: "Korrik" },
	{ value: 8, label: "Gusht" },
	{ value: 9, label: "Shtator" },
	{ value: 10, label: "Tetor" },
	{ value: 11, label: "Nëntor" },
	{ value: 12, label: "Dhjetor" },
];

export default function SeasonalMessagesPage() {
	const { t } = useLang();
	const [rows, setRows] = useState([]);
	const [subcategories, setSubcategories] = useState([]);
	const [loading, setLoading] = useState(true);
	const [search, setSearch] = useState("");
	const [selectedId, setSelectedId] = useState(null);
	const [draft, setDraft] = useState(null);
	const [creatingNew, setCreatingNew] = useState(false);

	const [bulkDates, setBulkDates] = useState({
		summer_send_month: 5,
		summer_send_day: 15,
		winter_send_month: 10,
		winter_send_day: 15,
	});

	const [saving, setSaving] = useState(false);
	const [importing, setImporting] = useState(false);
	const [sendingSeason, setSendingSeason] = useState("");
	const [whatsappConfigured, setWhatsappConfigured] = useState(false);
	const [message, setMessage] = useState("");
	const [error, setError] = useState("");
	const fileInputRef = useRef(null);

	async function load(keepSelectedId = selectedId) {
		setLoading(true);
		setError("");
		try {
			const res = await resourceApi.seasonalList();
			const list = res.data ?? [];
			setRows(list);
			setSubcategories(res.subcategories ?? []);
			setWhatsappConfigured(Boolean(res.whatsapp_configured));
			if (list.length > 0) {
				setBulkDates({
					summer_send_month: list[0].summer_send_month ?? 5,
					summer_send_day: list[0].summer_send_day ?? 15,
					winter_send_month: list[0].winter_send_month ?? 10,
					winter_send_day: list[0].winter_send_day ?? 15,
				});
				const found = list.find((r) => r.id === keepSelectedId) ?? list[0];
				setSelectedId(found.id);
				setDraft({ ...found });
				setCreatingNew(false);
			}
		} catch (err) {
			setError(err.message || "Failed to load seasonal messages.");
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		load();
	}, []);

	const filteredRows = useMemo(() => {
		const q = search.trim().toLowerCase();
		if (!q) return rows;
		return rows.filter((r) =>
			[r.group_name, r.subcategory_name, r.main_category_name, r.usage_note]
				.filter(Boolean)
				.join(" ")
				.toLowerCase()
				.includes(q),
		);
	}, [rows, search]);

	function selectRow(row) {
		setCreatingNew(false);
		setSelectedId(row.id);
		setDraft({ ...row });
		setMessage("");
		setError("");
	}

	function startNew() {
		setCreatingNew(true);
		setSelectedId(null);
		setDraft({
			group_name: "",
			subcategory_id: "",
			usage_note: "",
			summer_text: "",
			winter_text: "",
			operator_note: "",
			reference_source: "GREE",
			summer_send_month: bulkDates.summer_send_month,
			summer_send_day: bulkDates.summer_send_day,
			winter_send_month: bulkDates.winter_send_month,
			winter_send_day: bulkDates.winter_send_day,
			is_active: true,
		});
		setMessage("");
		setError("");
	}

	async function handleSave(e) {
		e.preventDefault();
		if (!draft?.group_name?.trim()) {
			setError("Emri i grupit / nënkategorisë është i detyrueshëm.");
			return;
		}
		setSaving(true);
		setError("");
		setMessage("");
		try {
			const payload = {
				group_name: draft.group_name.trim(),
				subcategory_id: draft.subcategory_id ? Number(draft.subcategory_id) : null,
				usage_note: draft.usage_note || null,
				summer_text: draft.summer_text || null,
				winter_text: draft.winter_text || null,
				operator_note: draft.operator_note || null,
				reference_source: draft.reference_source || null,
				summer_send_month: Number(draft.summer_send_month) || 5,
				summer_send_day: Number(draft.summer_send_day) || 15,
				winter_send_month: Number(draft.winter_send_month) || 10,
				winter_send_day: Number(draft.winter_send_day) || 15,
				is_active: Boolean(draft.is_active),
			};
			if (creatingNew) {
				const res = await resourceApi.seasonalCreate(payload);
				setMessage("Grupi sezonal u shtua me sukses.");
				await load(res.data?.id);
			} else {
				await resourceApi.seasonalUpdate(draft.id, payload);
				setMessage("Ndryshimet u ruajtën me sukses.");
				await load(draft.id);
			}
		} catch (err) {
			setError(err.message || "Dështoi ruajtja.");
		} finally {
			setSaving(false);
		}
	}

	async function handleDelete() {
		if (!draft?.id) return;
		if (!window.confirm(`Fshi "${draft.group_name}"?`)) return;
		try {
			await resourceApi.seasonalRemove(draft.id);
			setSelectedId(null);
			setDraft(null);
			setMessage("U fshi me sukses.");
			await load(null);
		} catch (err) {
			setError(err.message || "Dështoi fshirja.");
		}
	}

	async function handleApplyBulkDates() {
		setSaving(true);
		setError("");
		setMessage("");
		try {
			const res = await resourceApi.seasonalBulkDates(bulkDates);
			setMessage(res.message || "Datat sezonale u përditësuan për të gjitha grupet.");
			await load(selectedId);
		} catch (err) {
			setError(err.message || "Dështoi përditësimi i datave.");
		} finally {
			setSaving(false);
		}
	}

	async function handleSendNow(season) {
		if (!draft?.id) return;
		const label = season === "summer" ? "para verës" : "para dimrit";
		if (
			!window.confirm(
				`Dërgo tani mesazhin ${label} për klientët me "${draft.group_name}"?`,
			)
		) {
			return;
		}
		setSendingSeason(season);
		setError("");
		setMessage("");
		try {
			const res = await resourceApi.seasonalSendNow(draft.id, season);
			setMessage(res.message || "Mesazhi u dërgua.");
		} catch (err) {
			setError(err.message || "Dështoi dërgimi.");
		} finally {
			setSendingSeason("");
		}
	}

	async function handleTestWhatsApp() {
		const phone = window.prompt(
			"Shkruani numrin e WhatsApp për testim (p.sh. 0682075148 ose +355682075148):",
		);
		if (!phone?.trim()) return;
		const text =
			draft?.summer_text?.trim() ||
			draft?.winter_text?.trim() ||
			"Përshëndetje! Ky është një mesazh testues nga GREE Professional.";
		setError("");
		setMessage("");
		try {
			const res = await resourceApi.whatsappTest(phone.trim(), text);
			setMessage(res.message || "Mesazhi testues u dërgua në WhatsApp.");
		} catch (err) {
			setError(err.message || "Testi i WhatsApp dështoi.");
		}
	}

	async function handleExcelUpload(event) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setImporting(true);
		setError("");
		setMessage("");
		try {
			const XLSX = await import("xlsx");
			const buffer = await file.arrayBuffer();
			const wb = XLSX.read(buffer, { type: "array" });
			const sheetName = wb.SheetNames.includes("Këshilla sezonale")
				? "Këshilla sezonale"
				: wb.SheetNames[0];
			const ws = wb.Sheets[sheetName];
			const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });

			// Find the main table header row ("Produkti" at row index 7 or 0)
			let startIdx = 1;
			for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
				if (
					String(rawRows[i]?.[0] ?? "").trim().toLowerCase() === "produkti" &&
					i >= 5
				) {
					startIdx = i + 1;
					break;
				}
			}

			const parsed = [];
			for (let i = startIdx; i < rawRows.length; i++) {
				const r = rawRows[i];
				if (!r || !String(r[0] ?? "").trim()) continue;
				parsed.push({
					group_name: String(r[0]).trim(),
					usage_note: r[1] ? String(r[1]).trim() : null,
					summer_text: r[2] ? String(r[2]).trim() : null,
					winter_text: r[3] ? String(r[3]).trim() : null,
					operator_note: r[4] ? String(r[4]).trim() : null,
					reference_source: r[5] ? String(r[5]).trim() : null,
				});
			}

			if (!parsed.length) {
				throw new Error("Nuk u gjetën rreshta në skedarin Excel.");
			}

			const res = await resourceApi.seasonalImportExcel(parsed);
			setMessage(res.message || `U importuan ${parsed.length} grupe sezonale.`);
			await load();
		} catch (err) {
			setError(err.message || "Dështoi importimi i Excel.");
		} finally {
			setImporting(false);
		}
	}

	return (
		<section className="workspace">
			<div className="toolbar">
				<div className="search">
					<Search size={18} />
					<input
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Kërko nënkategorinë ose produktin..."
					/>
				</div>

				<div className="seasonalGlobalDates">
					<span className="seasonalDateLabel">Para verës:</span>
					<select
						value={bulkDates.summer_send_month}
						onChange={(e) =>
							setBulkDates((p) => ({ ...p, summer_send_month: Number(e.target.value) }))
						}
					>
						{MONTHS.map((m) => (
							<option key={m.value} value={m.value}>
								{m.label}
							</option>
						))}
					</select>
					<input
						type="number"
						min="1"
						max="31"
						value={bulkDates.summer_send_day}
						onChange={(e) =>
							setBulkDates((p) => ({ ...p, summer_send_day: Number(e.target.value) }))
						}
					/>

					<span className="seasonalDateLabel">Para dimrit:</span>
					<select
						value={bulkDates.winter_send_month}
						onChange={(e) =>
							setBulkDates((p) => ({ ...p, winter_send_month: Number(e.target.value) }))
						}
					>
						{MONTHS.map((m) => (
							<option key={m.value} value={m.value}>
								{m.label}
							</option>
						))}
					</select>
					<input
						type="number"
						min="1"
						max="31"
						value={bulkDates.winter_send_day}
						onChange={(e) =>
							setBulkDates((p) => ({ ...p, winter_send_day: Number(e.target.value) }))
						}
					/>
					<button type="button" onClick={handleApplyBulkDates} disabled={saving}>
						Apliko për të gjitha
					</button>
				</div>

				<input
					ref={fileInputRef}
					type="file"
					accept=".xlsx,.xls,.csv"
					style={{ display: "none" }}
					onChange={handleExcelUpload}
				/>
				<button
					type="button"
					disabled={importing}
					onClick={() => fileInputRef.current?.click()}
				>
					{importing ? "Duke importuar..." : "Upload Excel"}
				</button>

				<button
					type="button"
					onClick={handleTestWhatsApp}
					title={
						whatsappConfigured
							? "WhatsApp Cloud API është aktiv"
							: "Vendosni WHATSAPP_ACCESS_TOKEN dhe WHATSAPP_PHONE_NUMBER_ID në server/.env"
					}
					className={whatsappConfigured ? "badge payment-paid" : "badge payment-partial"}
					style={{ padding: "8px 12px", borderRadius: "8px" }}
				>
					{whatsappConfigured ? "WhatsApp: Aktiv (Testo)" : "WhatsApp: Jo aktiv"}
				</button>

				<button type="button" className="primary" onClick={startNew}>
					<Plus size={18} />
					{t("add")}
				</button>
			</div>

			{message && <p className="success">{message}</p>}
			{error && <p className="error">{error}</p>}

			<div className="productsTreeLayout">
				{/* Left: Subcategory / Group List */}
				<div className="productsTreePane">
					<div className="productsTreeMeta">
						<span>{filteredRows.length} grupe sezonale</span>
					</div>
					{loading ? (
						<div className="productsTreeEmpty">{t("loading")}</div>
					) : filteredRows.length === 0 ? (
						<div className="productsTreeEmpty">
							Nuk ka grupe sezonale. Klikoni <strong>Upload Excel</strong> për të
							ngarkuar kalendarin e këshillave.
						</div>
					) : (
						<div className="treeList">
							{filteredRows.map((r) => {
								const hasMsgs = Boolean(r.summer_text || r.winter_text);
								return (
									<button
										key={r.id}
										type="button"
										className={`treeProductBtn${selectedId === r.id ? " active" : ""}`}
										onClick={() => selectRow(r)}
									>
										<span className="treeProductName">{r.group_name}</span>
										<span className="treeProductMeta">
											{r.subcategory_name
												? `Nënkategoria: ${r.subcategory_name}`
												: "Pa nënkategori të lidhur"}{" "}
											· {hasMsgs ? (r.is_active ? "Aktiv" : "Joaktiv") : "Pa tekst"}
										</span>
									</button>
								);
							})}
						</div>
					)}
				</div>

				{/* Right: Editor Card */}
				<div className="productsDetailPane">
					{!draft ? (
						<div className="productsDetailEmpty">
							Zgjidhni një grup nga lista ose ngarkoni skedarin Excel.
						</div>
					) : (
						<form className="prodTextCard" onSubmit={handleSave}>
							<header className="prodTextHeader">
								<div>
									<p className="prodTextBreadcrumb">
										Këshilla Sezonale · Para Verës &amp; Para Dimrit
									</p>
									<h2>{creatingNew ? "Grup i ri sezonal" : draft.group_name}</h2>
								</div>
								<div className="prodTextActions">
									{!creatingNew && (
										<button
											type="button"
											className="danger"
											onClick={handleDelete}
										>
											{t("delete")}
										</button>
									)}
									<button type="submit" className="primary" disabled={saving}>
										{saving ? t("loading") : t("save")}
									</button>
								</div>
							</header>

							<div className="prodTextBody">
								<div className="fpGrid2">
									<div className="fpField">
										<label>Emri i grupit / produktit *</label>
										<input
											value={draft.group_name ?? ""}
											onChange={(e) =>
												setDraft((p) => ({ ...p, group_name: e.target.value }))
											}
										/>
									</div>
									<div className="fpField">
										<label>Lidhur me nënkategorinë</label>
										<select
											value={draft.subcategory_id ?? ""}
											onChange={(e) =>
												setDraft((p) => ({
													...p,
													subcategory_id: e.target.value,
												}))
											}
										>
											<option value="">— Përputhje automatike me emrin —</option>
											{subcategories.map((sc) => (
												<option key={sc.id} value={sc.id}>
													{sc.main_category_name
														? `${sc.main_category_name} → ${sc.name}`
														: sc.name}
												</option>
											))}
										</select>
									</div>
								</div>

								<label className="checkbox" style={{ marginTop: 2 }}>
									<input
										type="checkbox"
										checked={Boolean(draft.is_active)}
										onChange={(e) =>
											setDraft((p) => ({ ...p, is_active: e.target.checked }))
										}
									/>
									<span>Dërgim automatik aktiv në datat sezonale</span>
								</label>

								{/* Before Summer */}
								<section className="seasonalMsgCard summer">
									<div className="seasonalMsgHead">
										<div>
											<h3>☀️ Para verës — Teksti për klientin</h3>
											<div className="seasonalInlineDate">
												<span>Data e dërgimit:</span>
												<select
													value={draft.summer_send_month ?? 5}
													onChange={(e) =>
														setDraft((p) => ({
															...p,
															summer_send_month: Number(e.target.value),
														}))
													}
												>
													{MONTHS.map((m) => (
														<option key={m.value} value={m.value}>
															{m.label}
														</option>
													))}
												</select>
												<input
													type="number"
													min="1"
													max="31"
													value={draft.summer_send_day ?? 15}
													onChange={(e) =>
														setDraft((p) => ({
															...p,
															summer_send_day: Number(e.target.value),
														}))
													}
												/>
											</div>
										</div>
										{!creatingNew && (
											<button
												type="button"
												disabled={sendingSeason === "summer" || !draft.summer_text?.trim()}
												onClick={() => handleSendNow("summer")}
											>
												{sendingSeason === "summer"
													? "Duke dërguar..."
													: "Dërgo tani (Verë)"}
											</button>
										)}
									</div>
									<textarea
										value={draft.summer_text ?? ""}
										onChange={(e) =>
											setDraft((p) => ({ ...p, summer_text: e.target.value }))
										}
										placeholder="Lëreni bosh nëse nuk ka mesazh para verës..."
									/>
								</section>

								{/* Before Winter */}
								<section className="seasonalMsgCard winter">
									<div className="seasonalMsgHead">
										<div>
											<h3>❄️ Para dimrit — Teksti për klientin</h3>
											<div className="seasonalInlineDate">
												<span>Data e dërgimit:</span>
												<select
													value={draft.winter_send_month ?? 10}
													onChange={(e) =>
														setDraft((p) => ({
															...p,
															winter_send_month: Number(e.target.value),
														}))
													}
												>
													{MONTHS.map((m) => (
														<option key={m.value} value={m.value}>
															{m.label}
														</option>
													))}
												</select>
												<input
													type="number"
													min="1"
													max="31"
													value={draft.winter_send_day ?? 15}
													onChange={(e) =>
														setDraft((p) => ({
															...p,
															winter_send_day: Number(e.target.value),
														}))
													}
												/>
											</div>
										</div>
										{!creatingNew && (
											<button
												type="button"
												disabled={sendingSeason === "winter" || !draft.winter_text?.trim()}
												onClick={() => handleSendNow("winter")}
											>
												{sendingSeason === "winter"
													? "Duke dërguar..."
													: "Dërgo tani (Dimër)"}
											</button>
										)}
									</div>
									<textarea
										value={draft.winter_text ?? ""}
										onChange={(e) =>
											setDraft((p) => ({ ...p, winter_text: e.target.value }))
										}
										placeholder="Lëreni bosh nëse nuk ka mesazh para dimrit..."
									/>
								</section>

								<div className="fpGrid2">
									<div className="fpField">
										<label>Kur përdoret</label>
										<input
											value={draft.usage_note ?? ""}
											onChange={(e) =>
												setDraft((p) => ({ ...p, usage_note: e.target.value }))
											}
										/>
									</div>
									<div className="fpField">
										<label>Shënim për operatorin</label>
										<input
											value={draft.operator_note ?? ""}
											onChange={(e) =>
												setDraft((p) => ({
													...p,
													operator_note: e.target.value,
												}))
											}
										/>
									</div>
								</div>
							</div>
						</form>
					)}
				</div>
			</div>
		</section>
	);
}
