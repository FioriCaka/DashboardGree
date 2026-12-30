import React, { useEffect, useRef, useState } from "react";
import Plus from "lucide-react/dist/esm/icons/plus.js";
import Search from "lucide-react/dist/esm/icons/search.js";
import Settings from "lucide-react/dist/esm/icons/settings.js";
import Camera from "lucide-react/dist/esm/icons/camera.js";
import ChevronLeft from "lucide-react/dist/esm/icons/chevron-left.js";
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right.js";
import { resourceApi } from "../api.js";
import { formFields, assetUrl } from "../config.js";
import { useLang } from "../LangContext.jsx";
import { formatLabel, formatValue } from "../utils.js";
import CategoryManagementModal from "./CategoryManagementModal.jsx";
import ProductDetailModal from "./ProductDetailModal.jsx";
import ClientDetailModal from "./ClientDetailModal.jsx";
import SalesOrderFormModal from "./SalesOrderFormModal.jsx";
import ResourceForm from "./ResourceForm.jsx";

export default function ResourcePage({ module, user }) {
	const { t } = useLang();
	const [rows, setRows] = useState([]);
	const [meta, setMeta] = useState({});
	const [lookups, setLookups] = useState({});
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(1);
	const [perPage, setPerPage] = useState(15);
	const [sortBy, setSortBy] = useState("");
	const [sortDir, setSortDir] = useState("asc");
	const [editing, setEditing] = useState(null);
	const [viewingProduct, setViewingProduct] = useState(null);
	const [viewingClient, setViewingClient] = useState(null);
	const [viewingPhotos, setViewingPhotos] = useState(null);
	const [managingCategories, setManagingCategories] = useState(false);
	const [loading, setLoading] = useState(false);
	const [importing, setImporting] = useState(false);
	const [importMessage, setImportMessage] = useState("");
	const [error, setError] = useState("");
	const excelInputRef = useRef(null);

	async function load(
		targetPage = page,
		targetPerPage = perPage,
		targetSortBy = sortBy,
		targetSortDir = sortDir,
	) {
		if (!module?.key) return;
		setError("");
		setLoading(true);
		try {
			const queryParams = {
				search,
				page: targetPage,
				per_page: targetPerPage,
			};
			if (targetSortBy) {
				queryParams.sort_by = targetSortBy;
				queryParams.sort_dir = targetSortDir;
			}
			const [list, lookupData] = await Promise.all([
				resourceApi.list(module.key, queryParams),
				module.key === "reports" ? Promise.resolve({}) : resourceApi.lookups(),
			]);
			setRows(list.data ?? []);
			setMeta(list.meta ?? {});
			setLookups(lookupData);
		} catch (err) {
			setError(err.message);
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		setPage(1);
		setSortBy("");
		setSortDir("asc");
		load(1, perPage, "", "asc");
	}, [module?.key]);

	useEffect(() => {
		load(page, perPage, sortBy, sortDir);
	}, [page, perPage, sortBy, sortDir]);

	function handleSearchSubmit() {
		setPage(1);
		load(1, perPage, sortBy, sortDir);
	}

	function handleSort(column) {
		if (sortBy === column) {
			setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
		} else {
			setSortBy(column);
			setSortDir("asc");
		}
		setPage(1);
	}

	const displayedRows = React.useMemo(() => {
		if (!sortBy) return rows;
		const copy = [...rows];
		copy.sort((a, b) => {
			const av = a?.[sortBy];
			const bv = b?.[sortBy];
			const aEmpty = av === null || av === undefined || av === "";
			const bEmpty = bv === null || bv === undefined || bv === "";
			if (aEmpty && bEmpty) return 0;
			if (aEmpty) return 1;
			if (bEmpty) return -1;
			const aNum = Number(av);
			const bNum = Number(bv);
			let cmp;
			if (
				typeof av !== "boolean" &&
				typeof bv !== "boolean" &&
				!Number.isNaN(aNum) &&
				!Number.isNaN(bNum) &&
				String(av).trim() !== "" &&
				String(bv).trim() !== ""
			) {
				cmp = aNum - bNum;
			} else {
				cmp = String(av).localeCompare(String(bv), undefined, {
					numeric: true,
					sensitivity: "base",
				});
			}
			return sortDir === "desc" ? -cmp : cmp;
		});
		return copy;
	}, [rows, sortBy, sortDir]);

	function rowResource(row) {
		if (module.key === "sales" && row?.row_origin === "orders") return "orders";
		return module.key;
	}

	async function remove(row) {
		const label = row.name ?? row.title ?? row.code ?? `#${row.id}`;
		if (!window.confirm(`${t("delete")} ${label}?`)) return;
		setError("");
		try {
			await resourceApi.remove(rowResource(row), row.id);
			load(page, perPage);
		} catch (err) {
			setError(err.message || "Failed to delete item.");
		}
	}

	async function handleClientsExcelUpload(event) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setError("");
		setImportMessage("");
		setImporting(true);
		try {
			const XLSX = await import("xlsx");
			const buffer = await file.arrayBuffer();
			const wb = XLSX.read(buffer, { type: "array", cellDates: false });
			const sheetName = wb.SheetNames.includes("Klientet")
				? "Klientet"
				: wb.SheetNames[0];
			const ws = wb.Sheets[sheetName];
			const rawRows = XLSX.utils.sheet_to_json(ws, {
				header: 1,
				defval: null,
				raw: true,
			});

			const formatCellDate = (val) => {
				if (val === null || val === undefined || val === "") return null;
				if (typeof val === "number" && val > 20000 && val < 80000) {
					const parsed = XLSX.SSF.parse_date_code(val);
					if (parsed?.y && parsed?.m && parsed?.d) {
						return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
					}
				}
				return String(val).trim();
			};

			// Detect header row (row 0 or row 1 when row 0 is a group banner)
			let startIdx = 1;
			if (
				rawRows.length > 1 &&
				String(rawRows[1]?.[0] ?? "")
					.toLowerCase()
					.includes("client id")
			) {
				startIdx = 2;
			}

			const parsedRows = [];
			for (let i = startIdx; i < rawRows.length; i++) {
				const r = rawRows[i];
				if (!r || (!r[0] && !r[1])) continue;
				parsedRows.push({
					clientCode: r[0],
					name: r[1],
					phoneNumber: r[2],
					clientType: r[3],
					purchasesCount: r[4],
					firstInvoiceDate: formatCellDate(r[5]),
					lastInvoiceDate: formatCellDate(r[6]),
					yearsAsClient: r[7],
					maintenanceContract: r[8],
					productsBought: r[9],
					systemClasses: r[10],
					residentialCommercial: r[11],
					finalUse: r[12],
					totalSpent: r[13],
					avgPurchase: r[14],
					largestInvoice: r[15],
					possibleReseller: r[16],
					latestWarrantyEnd: formatCellDate(r[17]),
					unitsInWarranty: r[18],
					nextMaintenanceDue: formatCellDate(r[19]),
					nextMaintenanceTask: r[20],
					upcomingTasks12m: r[21],
					serviceTicketsCount: r[22],
					segmentTag: r[23],
					followupPriority: r[24],
					email: r[25],
					address: r[26],
					preferredTechnician: r[27],
					loyaltyPoints: r[28],
					notes: r[29],
				});
			}

			if (!parsedRows.length) {
				throw new Error("No client rows found in the Excel file.");
			}

			const result = await resourceApi.importClientsExcel(parsedRows);
			setImportMessage(
				result.message ?? `Imported ${result.imported ?? parsedRows.length} clients.`,
			);
			setPage(1);
			await load(1, perPage);
		} catch (err) {
			setError(err.message || "Failed to import clients Excel.");
		} finally {
			setImporting(false);
		}
	}

	if (!module) return null;

	const total = meta.total ?? rows.length;
	const totalPages = Math.max(1, Math.ceil(total / perPage));

	function changePage(newPage) {
		if (newPage >= 1 && newPage <= totalPages && newPage !== page) {
			setPage(newPage);
		}
	}

	return (
		<section className="workspace">
			<div className="toolbar">
				<div className="search">
					<Search size={18} />
					<input
						value={search}
						onChange={(event) => setSearch(event.target.value)}
						onKeyDown={(event) => event.key === "Enter" && handleSearchSubmit()}
						placeholder={t("search")}
					/>
				</div>
				<button onClick={handleSearchSubmit}>{t("filter")}</button>
				{module.key === "products" && (
					<button onClick={() => setManagingCategories(true)}>
						<Settings size={18} />
						{t("categories")}
					</button>
				)}
				{module.key === "clients" && user?.role === "admin" && (
					<>
						<input
							ref={excelInputRef}
							type="file"
							accept=".xlsx,.xls,.csv"
							style={{ display: "none" }}
							onChange={handleClientsExcelUpload}
						/>
						<button
							type="button"
							disabled={importing}
							onClick={() => excelInputRef.current?.click()}
							style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}
						>
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
								<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
								<polyline points="17 8 12 3 7 8" />
								<line x1="12" y1="3" x2="12" y2="15" />
							</svg>
							{importing ? "Importing..." : "Upload Excel"}
						</button>
					</>
				)}
				{formFields[module.key] && (
					<button className="primary" onClick={() => setEditing({})}>
						<Plus size={18} />
						{module.key === "sales" ? "Fletë Porosi" : t("add")}
					</button>
				)}
			</div>

			{importMessage && <p className="success">{importMessage}</p>}
			{error && <p className="error">{error}</p>}

			<div className="tableWrap">
				<table>
					<thead>
						<tr>
							{module.columns.map((column) => {
								const isSorted = sortBy === column;
								return (
									<th
										key={column}
										className={`col-${column} sortableTh${isSorted ? " is-sorted" : ""}`}
										onClick={() => handleSort(column)}
										title="Click to sort"
									>
										<span className="thContent">
											<span>{t(column) !== column ? t(column) : formatLabel(column)}</span>
											<span className="sortIndicator" aria-hidden="true">
												{isSorted ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
											</span>
										</span>
									</th>
								);
							})}
							{formFields[module.key] && <th>{t("actions")}</th>}
						</tr>
					</thead>
					<tbody>
						{loading && rows.length === 0 ? (
							<tr>
								<td
									colSpan={module.columns.length + (formFields[module.key] ? 1 : 0)}
									className="emptyStateCell"
								>
									{t("loading")}
								</td>
							</tr>
						) : displayedRows.length === 0 ? (
							<tr>
								<td
									colSpan={module.columns.length + (formFields[module.key] ? 1 : 0)}
									className="emptyStateCell"
								>
									No records found.
								</td>
							</tr>
						) : displayedRows.map((row) => (
							<tr
								key={`${row.row_origin ?? module.key}-${row.id}`}
								className={
									module.key === "clients" ||
									(module.key === "sales" && row.row_origin !== "orders")
										? "clickableRow"
										: ""
								}
								onClick={
									module.key === "clients"
										? () => setViewingClient(row)
										: module.key === "sales" && row.row_origin !== "orders"
											? () => setEditing({ ...row, _resource: "sales" })
											: undefined
								}
							>
								{module.columns.map((column) => (
									<td key={column} className={`col-${column}`}>
										{column === "photos" ? (
											Array.isArray(row.photos) && row.photos.length > 0 ? (
												<div className="tablePhotosList" style={{ display: "flex", gap: "4px" }}>
													{row.photos.slice(0, 3).map((photo, idx) => (
														<img
															key={idx}
															src={assetUrl(photo)}
															alt="Preview"
															style={{ width: "28px", height: "28px", borderRadius: "4px", objectFit: "cover", cursor: "pointer" }}
															onClick={() => setViewingPhotos(row)}
														/>
													))}
													{row.photos.length > 3 && (
														<span style={{ fontSize: "11px", color: "var(--muted)", alignSelf: "center" }}>
															+{row.photos.length - 3}
														</span>
													)}
												</div>
											) : (
												<span className="muted">—</span>
											)
										) : column === "warranty_doc_url" ? (
											row.warranty_doc_url ? (
												<a
													href={assetUrl(row.warranty_doc_url)}
													target="_blank"
													rel="noreferrer"
													style={{
														display: "inline-flex",
														alignItems: "center",
														gap: "4px",
														padding: "4px 8px",
														borderRadius: "6px",
														background: "#eff6ff",
														color: "#2563eb",
														fontWeight: "600",
														fontSize: "12px",
														textDecoration: "none",
													}}
												>
													<span>📄</span>
													<span>Dokumenti</span>
												</a>
											) : (
												<span className="muted">—</span>
											)
										) : column === "severity" ? (
											<span className={`badge severity-${row.severity ?? "medium"}`}>
												{row.severity === "high" ? "High" : row.severity === "low" ? "Low" : "Medium"}
											</span>
										) : column === "payment_status" ? (
											row.payment_status ? (
												<span className={`badge payment-${row.payment_status}`}>
													{row.payment_status === "paid"
														? "Paguar"
														: row.payment_status === "partial"
															? "Pjesërisht"
															: "Pa paguar"}
												</span>
											) : (
												<span className="muted">—</span>
											)
										) : column === "product_name" &&
										  Array.isArray(row.items) &&
										  row.items.length > 1 ? (
											<span>
												{row.items
													.map((it) => `${it.quantity ?? 1}x ${it.name}`)
													.join(", ")}
											</span>
										) : column === "total_price" ? (
											row.total_price != null ? (
												<strong>{Number(row.total_price).toLocaleString()} ALL</strong>
											) : (
												<span className="muted">—</span>
											)
										) : column === "sold_at" || column === "installation_date" ? (
											row[column] ? (
												new Date(row[column]).toLocaleDateString()
											) : (
												<span className="muted">—</span>
											)
										) : column === "code" ? (
											<strong className="codeBadge">{row.code}</strong>
										) : (
											formatValue(row[column])
										)}
									</td>
								))}
								{formFields[module.key] && (
									<td
										className="actions"
										onClick={(e) => e.stopPropagation()}
									>
										{module.key === "clients" && (
											<button onClick={() => setViewingClient(row)}>
												{t("view")}
											</button>
										)}
										{module.key === "products" && (
											<button onClick={() => setViewingProduct(row)}>
												{t("view")}
											</button>
										)}
										{Array.isArray(row.photos) && row.photos.length > 0 && (
											<button
												type="button"
												onClick={() => setViewingPhotos(row)}
												style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
											>
												<Camera size={15} />
												{t("progressPhotos")} ({row.photos.length})
											</button>
										)}
										<button
											onClick={() =>
												setEditing({ ...row, _resource: rowResource(row) })
											}
										>
											{t("edit")}
										</button>
										<button className="danger" onClick={() => remove(row)}>
											{t("delete")}
										</button>
									</td>
								)}
							</tr>
						))}
					</tbody>
				</table>
			</div>

			<div className="paginationBar">
				<div className="paginationInfo">
					<span>
						{t("showingResults", {
							count: rows.length,
							total: total,
						})}
					</span>
					{total > 0 && (
						<span className="paginationRange">
							({(page - 1) * perPage + 1} – {Math.min(page * perPage, total)})
						</span>
					)}
				</div>

				<div className="paginationControls">
					<button
						type="button"
						className="pageBtnNav"
						disabled={page <= 1}
						onClick={() => changePage(page - 1)}
						title={t("previous") ?? "Previous"}
					>
						<ChevronLeft size={16} />
					</button>

					{getPageNumbers(page, totalPages).map((p, idx) =>
						p === "..." ? (
							<span key={`ellipsis-${idx}`} className="pageEllipsis">…</span>
						) : (
							<button
								key={`page-${p}`}
								type="button"
								className={`pageBtn ${page === p ? "active" : ""}`}
								onClick={() => changePage(p)}
							>
								{p}
							</button>
						)
					)}

					<button
						type="button"
						className="pageBtnNav"
						disabled={page >= totalPages}
						onClick={() => changePage(page + 1)}
						title={t("next") ?? "Next"}
					>
						<ChevronRight size={16} />
					</button>
				</div>

				<div className="paginationPerPage">
					<span>{t("perPage") ?? "Per page"}:</span>
					<select
						value={perPage}
						onChange={(e) => {
							const val = Number(e.target.value);
							setPerPage(val);
							setPage(1);
						}}
					>
						<option value={15}>15</option>
						<option value={25}>25</option>
						<option value={50}>50</option>
						<option value={100}>100</option>
					</select>
				</div>
			</div>

			{editing &&
				((editing?._resource ?? module.key) === "sales" ? (
					<SalesOrderFormModal
						row={editing}
						user={user}
						lookups={lookups}
						onClose={() => setEditing(null)}
						onSaved={() => {
							setEditing(null);
							load(page, perPage, sortBy, sortDir);
						}}
					/>
				) : (
					<ResourceForm
						resource={editing?._resource ?? module.key}
						row={editing}
						user={user}
						lookups={lookups}
						onClose={() => setEditing(null)}
						onSaved={() => {
							setEditing(null);
							load(page, perPage, sortBy, sortDir);
						}}
					/>
				))}
			{managingCategories && (
				<CategoryManagementModal
					onClose={() => setManagingCategories(false)}
					onChanged={load}
				/>
			)}
			{viewingProduct && (
				<ProductDetailModal
					row={viewingProduct}
					lookups={lookups}
					onClose={() => setViewingProduct(null)}
					onEdit={() => {
						setEditing(viewingProduct);
						setViewingProduct(null);
					}}
					onDeleted={() => {
						setViewingProduct(null);
						load();
					}}
				/>
			)}
			{viewingClient && (
				<ClientDetailModal
					row={viewingClient}
					user={user}
					lookups={lookups}
					onClose={() => setViewingClient(null)}
					onUpdated={() => load(page, perPage, sortBy, sortDir)}
				/>
			)}
			{viewingPhotos && (
				<PhotoGalleryModal
					row={viewingPhotos}
					onClose={() => setViewingPhotos(null)}
				/>
			)}
		</section>
	);
}

function PhotoGalleryModal({ row, onClose }) {
	const { t } = useLang();
	const photos = Array.isArray(row.photos) ? row.photos : [];
	const [activePhoto, setActivePhoto] = useState(photos[0] ?? null);

	return (
		<div className="modalBackdrop">
			<div className="modal photoGalleryModal">
				<header>
					<h2>
						{t("progressPhotos")} — {row.client_name ?? row.title ?? `Task #${row.id}`}
					</h2>
					<button type="button" onClick={onClose}>
						{t("close")}
					</button>
				</header>
				<div className="photoGalleryBody">
					{activePhoto && (
						<div className="activePhotoWrapper">
							<img src={assetUrl(activePhoto)} alt="Active Progress" className="activePhoto" />
						</div>
					)}
					<div className="photosList">
						{photos.map((photo, index) => (
							<button
								key={index}
								type="button"
								className={`photoThumbBtn ${activePhoto === photo ? "active" : ""}`}
								onClick={() => setActivePhoto(photo)}
							>
								<img src={assetUrl(photo)} alt={`Thumb ${index}`} />
							</button>
						))}
					</div>
				</div>
				<footer>
					<button type="button" onClick={onClose}>
						{t("close")}
					</button>
				</footer>
			</div>
		</div>
	);
}

function getPageNumbers(current, total) {
	if (total <= 7) {
		return Array.from({ length: total }, (_, i) => i + 1);
	}
	if (current <= 4) {
		return [1, 2, 3, 4, 5, "...", total];
	}
	if (current >= total - 3) {
		return [1, "...", total - 4, total - 3, total - 2, total - 1, total];
	}
	return [1, "...", current - 1, current, current + 1, "...", total];
}
