import React, { useEffect, useState } from "react";
import Search from "lucide-react/dist/esm/icons/search.js";
import ChevronLeft from "lucide-react/dist/esm/icons/chevron-left.js";
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right.js";
import { resourceApi } from "../api.js";
import { useLang } from "../LangContext.jsx";

const LOG_TABS = [
	{ key: "all", label: "Të gjitha" },
	{ key: "sales", label: "Shitjet" },
	{ key: "clients", label: "Klientët" },
	{ key: "products", label: "Produktet" },
	{ key: "installations", label: "Instalimet" },
	{ key: "tasks", label: "Servisi" },
	{ key: "maintenance", label: "Mirëmbajtje" },
	{ key: "projects", label: "Projektet" },
	{ key: "planner", label: "Planner" },
	{ key: "notifications", label: "Njoftimet" },
	{ key: "news", label: "Të reja" },
	{ key: "users", label: "Përdoruesit" },
	{ key: "error_codes", label: "Kodet e Gabimit" },
];

const ACTION_META = {
	create: { label: "Shtoi", cls: "log-create" },
	update: { label: "Ndryshoi", cls: "log-update" },
	delete: { label: "Fshiu", cls: "log-delete" },
	restore: { label: "Riktheu", cls: "log-create" },
	import: { label: "Importoi", cls: "log-import" },
	send: { label: "Dërgoi", cls: "log-import" },
};

function fmtVal(v) {
	if (v === null || v === undefined || v === "") return "bosh";
	if (typeof v === "boolean") return v ? "Po" : "Jo";
	if (typeof v === "object") {
		const s = JSON.stringify(v);
		return s.length > 60 ? `${s.slice(0, 57)}...` : s;
	}
	const s = String(v);
	return s.length > 70 ? `${s.slice(0, 67)}...` : s;
}

function fmtDateTime(val) {
	if (!val) return "—";
	const d = new Date(val);
	if (Number.isNaN(d.getTime())) return String(val);
	return d.toLocaleString();
}

function getInitials(name) {
	const parts = String(name || "U").trim().split(/\s+/);
	return parts
		.slice(0, 2)
		.map((p) => p[0])
		.join("")
		.toUpperCase();
}

function renderChanges(action, changes) {
	if (!changes || typeof changes !== "object") return null;

	// Update diff format: { field: { old, new } }
	if (action === "update" && !changes.created && !changes.deleted) {
		const entries = Object.entries(changes);
		if (!entries.length) return null;
		return (
			<div className="logDiffList">
				{entries.slice(0, 12).map(([field, val]) => {
					const isDiffObj =
						val && typeof val === "object" && ("old" in val || "new" in val);
					return (
						<div key={field} className="logDiffChip">
							<span className="logDiffField">{field}</span>
							{isDiffObj ? (
								<>
									<span className="logDiffOld">{fmtVal(val.old)}</span>
									<span className="logDiffArrow">→</span>
									<span className="logDiffNew">{fmtVal(val.new)}</span>
								</>
							) : (
								<span className="logDiffNew">{fmtVal(val)}</span>
							)}
						</div>
					);
				})}
				{entries.length > 12 && (
					<span className="logDiffMore">+{entries.length - 12} fusha të tjera</span>
				)}
			</div>
		);
	}

	// Create / delete / import / send summary
	const summaryObj = changes.created || changes.deleted || changes;
	const entries = Object.entries(summaryObj || {}).slice(0, 8);
	if (!entries.length) return null;

	return (
		<div className="logDiffList">
			{entries.map(([field, val]) => (
				<div key={field} className="logDiffChip">
					<span className="logDiffField">{field}:</span>
					<span className="logDiffNew">{fmtVal(val)}</span>
				</div>
			))}
		</div>
	);
}

export default function AuditLogsPage() {
	const { t } = useLang();
	const [activeTab, setActiveTab] = useState("all");
	const [actionFilter, setActionFilter] = useState("all");
	const [excludeAdmins, setExcludeAdmins] = useState(true);
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(1);
	const perPage = 25;

	const [rows, setRows] = useState([]);
	const [meta, setMeta] = useState({ total: 0 });
	const [tabCounts, setTabCounts] = useState({});
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");

	async function load(targetPage = page) {
		setLoading(true);
		setError("");
		try {
			const res = await resourceApi.auditLogs({
				module: activeTab,
				action: actionFilter,
				exclude_admins: String(excludeAdmins),
				search,
				page: targetPage,
				per_page: perPage,
			});
			setRows(res.data ?? []);
			setMeta(res.meta ?? { total: 0 });
			setTabCounts(res.tab_counts ?? {});
		} catch (err) {
			setError(err.message || "Failed to load activity logs.");
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		setPage(1);
		load(1);
	}, [activeTab, actionFilter, excludeAdmins]);

	useEffect(() => {
		load(page);
	}, [page]);

	const totalAllTabs = Object.values(tabCounts).reduce(
		(sum, n) => sum + (Number(n) || 0),
		0,
	);
	const total = meta.total ?? rows.length;
	const totalPages = Math.max(1, Math.ceil(total / perPage));

	return (
		<section className="workspace">
			{/* Per-Tab History Selector */}
			<div className="auditTabsBar">
				{LOG_TABS.map((tab) => {
					const count = tab.key === "all" ? totalAllTabs : (tabCounts[tab.key] ?? 0);
					return (
						<button
							key={tab.key}
							type="button"
							className={activeTab === tab.key ? "active" : ""}
							onClick={() => setActiveTab(tab.key)}
						>
							<span>{tab.label}</span>
							<span className="cdTabCount">{count}</span>
						</button>
					);
				})}
			</div>

			{/* Filter Toolbar */}
			<div className="toolbar">
				<div className="search">
					<Search size={18} />
					<input
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								setPage(1);
								load(1);
							}
						}}
						placeholder="Kërko sipas emrit të përdoruesit, rekordit ose fushës..."
					/>
				</div>
				<button
					type="button"
					onClick={() => {
						setPage(1);
						load(1);
					}}
				>
					{t("filter")}
				</button>

				<select
					value={actionFilter}
					onChange={(e) => setActionFilter(e.target.value)}
					style={{ width: "auto", minHeight: 40 }}
				>
					<option value="all">Të gjitha veprimet</option>
					<option value="create">Shtime</option>
					<option value="update">Ndryshime</option>
					<option value="delete">Fshirje</option>
					<option value="import">Importime</option>
					<option value="send">Dërgime</option>
				</select>

				<label className="checkbox" style={{ marginLeft: 4 }}>
					<input
						type="checkbox"
						checked={excludeAdmins}
						onChange={(e) => setExcludeAdmins(e.target.checked)}
					/>
					<span>Vetëm përdoruesit e tjerë (pa Admin)</span>
				</label>
			</div>

			{error && <p className="error">{error}</p>}

			{/* Activity Feed */}
			<div className="tableWrap auditFeedWrap">
				{loading && rows.length === 0 ? (
					<div className="productsDetailEmpty">{t("loading")}</div>
				) : rows.length === 0 ? (
					<div className="productsDetailEmpty">
						Nuk ka ndryshime të regjistruara për këtë tab ende.
					</div>
				) : (
					<div className="auditFeedList">
						{rows.map((log) => {
							const act = ACTION_META[log.action] || {
								label: log.action,
								cls: "log-update",
							};
							const tabLabel =
								LOG_TABS.find((tb) => tb.key === log.module)?.label || log.module;
							return (
								<div key={log.id} className="auditEntry">
									<div className="auditEntryHead">
										<div className="auditUserBlock">
											<span className="auditAvatar">
												{getInitials(log.user_name)}
											</span>
											<div>
												<div className="auditUserLine">
													<strong>{log.user_name || "Unknown"}</strong>
													<span className="rolePill">{log.user_role || "user"}</span>
													<span className={`badge ${act.cls}`}>{act.label}</span>
													<span className="auditModulePill">{tabLabel}</span>
												</div>
												<div className="auditRecordLine">
													<span>Rekordi:</span>{" "}
													<strong>
														{log.record_label || `#${log.record_id || log.id}`}
													</strong>
													{log.record_id && (
														<span className="muted"> (ID: {log.record_id})</span>
													)}
												</div>
											</div>
										</div>
										<span className="auditTimestamp">
											{fmtDateTime(log.created_at)}
										</span>
									</div>
									{renderChanges(log.action, log.changes)}
								</div>
							);
						})}
					</div>
				)}
			</div>

			{/* Pagination */}
			<div className="paginationBar">
				<div className="paginationInfo">
					<span>
						{t("showingResults", { count: rows.length, total })}
					</span>
				</div>
				<div className="paginationControls">
					<button
						type="button"
						className="pageBtnNav"
						disabled={page <= 1}
						onClick={() => setPage((p) => Math.max(1, p - 1))}
					>
						<ChevronLeft size={16} />
					</button>
					<span className="paginationRange" style={{ padding: "0 10px" }}>
						{page} / {totalPages}
					</span>
					<button
						type="button"
						className="pageBtnNav"
						disabled={page >= totalPages}
						onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
					>
						<ChevronRight size={16} />
					</button>
				</div>
			</div>
		</section>
	);
}
