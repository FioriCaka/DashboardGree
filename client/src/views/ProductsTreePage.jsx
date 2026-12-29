import React, { useEffect, useMemo, useState } from "react";
import Plus from "lucide-react/dist/esm/icons/plus.js";
import Search from "lucide-react/dist/esm/icons/search.js";
import Settings from "lucide-react/dist/esm/icons/settings.js";
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right.js";
import { resourceApi } from "../api.js";
import { useLang } from "../LangContext.jsx";
import CategoryManagementModal from "./CategoryManagementModal.jsx";
import ResourceForm from "./ResourceForm.jsx";

function safeParseJson(raw) {
	if (!raw) return null;
	if (typeof raw === "object") return raw;
	try {
		return JSON.parse(String(raw));
	} catch {
		return null;
	}
}

function TextRow({ label, value }) {
	if (value === null || value === undefined || value === "") return null;
	const display =
		typeof value === "boolean"
			? value
				? "Yes"
				: "No"
			: Array.isArray(value)
				? value.join(", ")
				: String(value);
	if (!display.trim()) return null;
	return (
		<div className="prodTextRow">
			<span className="prodTextLabel">{label}</span>
			<span className="prodTextValue">{display}</span>
		</div>
	);
}

export default function ProductsTreePage({ user }) {
	const { t } = useLang();
	const [products, setProducts] = useState([]);
	const [lookups, setLookups] = useState({});
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [search, setSearch] = useState("");

	const [expandedMains, setExpandedMains] = useState({});
	const [expandedSubs, setExpandedSubs] = useState({});

	const [selectedId, setSelectedId] = useState(null);
	const [selectedDetail, setSelectedDetail] = useState(null);
	const [loadingDetail, setLoadingDetail] = useState(false);

	const [editing, setEditing] = useState(null);
	const [managingCategories, setManagingCategories] = useState(false);

	async function loadAllProducts() {
		setLoading(true);
		setError("");
		try {
			const [firstPage, lookupData] = await Promise.all([
				resourceApi.list("products", { page: 1, per_page: 100, sort_by: "name", sort_dir: "asc" }),
				resourceApi.lookups(),
			]);
			let all = [...(firstPage.data ?? [])];
			const total = firstPage.meta?.total ?? all.length;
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
				for (const pageRes of rest) {
					all = all.concat(pageRes.data ?? []);
				}
			}
			setProducts(all);
			setLookups(lookupData);
		} catch (err) {
			setError(err.message || "Failed to load products.");
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		loadAllProducts();
	}, []);

	async function loadProductDetail(id) {
		setSelectedId(id);
		setLoadingDetail(true);
		try {
			const res = await resourceApi.show("products", id);
			setSelectedDetail(res.data ?? null);
		} catch (err) {
			setError(err.message || "Failed to load product details.");
		} finally {
			setLoadingDetail(false);
		}
	}

	const tree = useMemo(() => {
		const q = search.trim().toLowerCase();
		const mainMap = new Map();

		for (const p of products) {
			const mainName = p.main_category_name || "Uncategorized";
			const subName = p.subcategory_name || "General";

			if (q) {
				const haystack = [
					p.name,
					p.sku,
					p.model,
					p.product_code,
					mainName,
					subName,
				]
					.filter(Boolean)
					.join(" ")
					.toLowerCase();
				if (!haystack.includes(q)) continue;
			}

			if (!mainMap.has(mainName)) {
				mainMap.set(mainName, new Map());
			}
			const subMap = mainMap.get(mainName);
			if (!subMap.has(subName)) {
				subMap.set(subName, []);
			}
			subMap.get(subName).push(p);
		}

		return [...mainMap.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([mainName, subMap]) => {
				const subcategories = [...subMap.entries()]
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([subName, items]) => ({
						name: subName,
						key: `${mainName}|||${subName}`,
						items: [...items].sort((a, b) =>
							String(a.name || "").localeCompare(String(b.name || ""), undefined, {
								numeric: true,
								sensitivity: "base",
							}),
						),
					}));
				const count = subcategories.reduce((sum, s) => sum + s.items.length, 0);
				return { name: mainName, count, subcategories };
			});
	}, [products, search]);

	const isSearching = Boolean(search.trim());

	function toggleMain(name) {
		setExpandedMains((prev) => ({ ...prev, [name]: !prev[name] }));
	}

	function toggleSub(key) {
		setExpandedSubs((prev) => ({ ...prev, [key]: !prev[key] }));
	}

	function expandAll() {
		const m = {};
		const s = {};
		for (const main of tree) {
			m[main.name] = true;
			for (const sub of main.subcategories) {
				s[sub.key] = true;
			}
		}
		setExpandedMains(m);
		setExpandedSubs(s);
	}

	function collapseAll() {
		setExpandedMains({});
		setExpandedSubs({});
	}

	async function handleDelete(prod) {
		if (!window.confirm(`${t("delete")} ${prod.name}?`)) return;
		try {
			await resourceApi.remove("products", prod.id);
			if (selectedId === prod.id) {
				setSelectedId(null);
				setSelectedDetail(null);
			}
			await loadAllProducts();
		} catch (err) {
			setError(err.message || "Failed to delete product.");
		}
	}

	// Parse rich text-only sections on selected product
	const parsedFeatures = useMemo(() => {
		const raw = safeParseJson(selectedDetail?.features);
		if (!Array.isArray(raw)) return [];
		return raw
			.map((item) => {
				if (typeof item === "string") return { title: item.trim(), desc: "" };
				if (item && typeof item === "object") {
					return {
						title: String(item.label || item.title || item.name || "").trim(),
						desc: String(item.description || item.subtitle || "").trim(),
					};
				}
				return null;
			})
			.filter((x) => x && (x.title || x.desc));
	}, [selectedDetail]);

	const parsedStrongPoints = useMemo(() => {
		const raw = safeParseJson(selectedDetail?.strong_points);
		if (!Array.isArray(raw)) return [];
		return raw
			.map((item) => ({
				title: String(item?.title || "").trim(),
				subtitle: String(item?.subtitle || "").trim(),
			}))
			.filter((x) => x.title || x.subtitle);
	}, [selectedDetail]);

	const parsedCerts = useMemo(() => {
		const raw = safeParseJson(selectedDetail?.certifications);
		if (!Array.isArray(raw)) return [];
		return raw
			.map((item) => String(item?.name || item || "").trim())
			.filter(Boolean);
	}, [selectedDetail]);

	const parsedSpecs = useMemo(() => {
		const raw = safeParseJson(selectedDetail?.specs);
		if (!raw) return [];
		if (Array.isArray(raw)) {
			return raw
				.map((item) => {
					if (typeof item === "string") return { label: item, value: "" };
					return {
						label: String(item?.label || item?.name || item?.key || "").trim(),
						value: String(item?.value || "").trim(),
					};
				})
				.filter((x) => x.label || x.value);
		}
		if (typeof raw === "object") {
			return Object.entries(raw)
				.map(([k, v]) => ({ label: k, value: String(v ?? "").trim() }))
				.filter((x) => x.value);
		}
		return [];
	}, [selectedDetail]);

	const parsedDocs = useMemo(() => {
		const raw = safeParseJson(selectedDetail?.documents);
		if (!Array.isArray(raw)) return [];
		return raw.filter((d) => d && (d.title || d.url || d.enUrl || d.shortUrl));
	}, [selectedDetail]);

	return (
		<section className="workspace">
			<div className="toolbar">
				<div className="search">
					<Search size={18} />
					<input
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder={t("search")}
					/>
				</div>
				<button type="button" onClick={expandAll}>
					Expand All
				</button>
				<button type="button" onClick={collapseAll}>
					Collapse All
				</button>
				<button type="button" onClick={() => setManagingCategories(true)}>
					<Settings size={18} />
					{t("categories")}
				</button>
				<button
					type="button"
					className="primary"
					onClick={() => setEditing({})}
				>
					<Plus size={18} />
					{t("add")}
				</button>
			</div>

			{error && <p className="error">{error}</p>}

			<div className="productsTreeLayout">
				{/* Left: Main Category -> Subcategory -> Product Tree */}
				<div className="productsTreePane">
					<div className="productsTreeMeta">
						<span>
							{tree.length} categories · {products.length} products
						</span>
					</div>
					{loading ? (
						<div className="productsTreeEmpty">{t("loading")}</div>
					) : tree.length === 0 ? (
						<div className="productsTreeEmpty">No products found.</div>
					) : (
						<div className="treeList">
							{tree.map((main) => {
								const mainOpen = isSearching || Boolean(expandedMains[main.name]);
								return (
									<div key={main.name} className="treeMainNode">
										<button
											type="button"
											className={`treeMainBtn${mainOpen ? " is-open" : ""}`}
											onClick={() => toggleMain(main.name)}
										>
											<ChevronRight
												size={16}
												className={`treeChevron${mainOpen ? " rotated" : ""}`}
											/>
											<span className="treeNodeTitle">{main.name}</span>
											<span className="treeCountBadge">{main.count}</span>
										</button>

										{mainOpen && (
											<div className="treeSubList">
												{main.subcategories.map((sub) => {
													const subOpen =
														isSearching || Boolean(expandedSubs[sub.key]);
													return (
														<div key={sub.key} className="treeSubNode">
															<button
																type="button"
																className={`treeSubBtn${subOpen ? " is-open" : ""}`}
																onClick={() => toggleSub(sub.key)}
															>
																<ChevronRight
																	size={14}
																	className={`treeChevron${subOpen ? " rotated" : ""}`}
																/>
																<span className="treeNodeTitle">{sub.name}</span>
																<span className="treeCountBadge subtle">
																	{sub.items.length}
																</span>
															</button>

															{subOpen && (
																<div className="treeProductList">
																	{sub.items.map((prod) => (
																		<button
																			key={prod.id}
																			type="button"
																			className={`treeProductBtn${selectedId === prod.id ? " active" : ""}`}
																			onClick={() => loadProductDetail(prod.id)}
																		>
																			<span className="treeProductName">
																				{prod.name}
																			</span>
																			<span className="treeProductMeta">
																				{prod.model || prod.sku || `#${prod.id}`}
																			</span>
																		</button>
																	))}
																</div>
															)}
														</div>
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

				{/* Right: Text-Only Product Data Panel */}
				<div className="productsDetailPane">
					{!selectedId ? (
						<div className="productsDetailEmpty">
							<p>Select a product from the tree to view its data.</p>
						</div>
					) : loadingDetail ? (
						<div className="productsDetailEmpty">{t("loading")}</div>
					) : !selectedDetail ? (
						<div className="productsDetailEmpty">Product not found.</div>
					) : (
						<div className="prodTextCard">
							<header className="prodTextHeader">
								<div>
									<p className="prodTextBreadcrumb">
										{selectedDetail.category_path_label ||
											[
												selectedDetail.main_category_name,
												selectedDetail.subcategory_name,
											]
												.filter(Boolean)
												.join(" → ") ||
											"Uncategorized"}
									</p>
									<h2>{selectedDetail.name}</h2>
								</div>
								<div className="prodTextActions">
									<button
										type="button"
										onClick={() => setEditing(selectedDetail)}
									>
										{t("edit")}
									</button>
									<button
										type="button"
										className="danger"
										onClick={() => handleDelete(selectedDetail)}
									>
										{t("delete")}
									</button>
								</div>
							</header>

							<div className="prodTextBody">
								<section className="prodTextSection">
									<h3>General &amp; Pricing</h3>
									<div className="prodTextGrid">
										<TextRow label="ID" value={selectedDetail.id} />
										<TextRow label="SKU" value={selectedDetail.sku} />
										<TextRow
											label="Product Code"
											value={selectedDetail.product_code}
										/>
										<TextRow
											label="Product Type"
											value={selectedDetail.product_type}
										/>
										<TextRow label="Power" value={selectedDetail.power} />
										<TextRow
											label="Product Trait"
											value={selectedDetail.product_trait}
										/>
										<TextRow
											label="Price"
											value={
												selectedDetail.price != null
													? `${Number(selectedDetail.price).toLocaleString()} ALL`
													: null
											}
										/>
										<TextRow
											label="List Price"
											value={
												selectedDetail.list_price != null && Number(selectedDetail.list_price) > 0
													? `${Number(selectedDetail.list_price).toLocaleString()} ALL`
													: null
											}
										/>
										<TextRow
											label="Price Range"
											value={selectedDetail.price_range}
										/>
										<TextRow label="Stock" value={selectedDetail.stock} />
										<TextRow
											label="Featured"
											value={Boolean(selectedDetail.is_featured)}
										/>
										<TextRow
											label="Visible on Website"
											value={selectedDetail.is_visible !== false}
										/>
										<TextRow
											label="Accessory"
											value={Boolean(selectedDetail.is_accessory)}
										/>
									</div>
								</section>

								{(selectedDetail.short_description ||
									selectedDetail.description) && (
									<section className="prodTextSection">
										<h3>Description</h3>
										{selectedDetail.short_description && (
											<p className="prodTextParagraph">
												{selectedDetail.short_description}
											</p>
										)}
										{selectedDetail.description && (
											<p className="prodTextParagraph">
												{selectedDetail.description}
											</p>
										)}
									</section>
								)}

								{parsedSpecs.length > 0 && (
									<section className="prodTextSection">
										<h3>Detailed Specs</h3>
										<div className="prodTextGrid">
											{parsedSpecs.map((sp, i) => (
												<TextRow key={i} label={sp.label} value={sp.value} />
											))}
										</div>
									</section>
								)}

								{parsedFeatures.length > 0 && (
									<section className="prodTextSection">
										<h3>Functions / Features ({parsedFeatures.length})</h3>
										<ul className="prodTextList">
											{parsedFeatures.map((f, i) => (
												<li key={i}>
													<strong>{f.title}</strong>
													{f.desc ? ` — ${f.desc}` : ""}
												</li>
											))}
										</ul>
									</section>
								)}

								{parsedStrongPoints.length > 0 && (
									<section className="prodTextSection">
										<h3>Strong Points ({parsedStrongPoints.length})</h3>
										<ul className="prodTextList">
											{parsedStrongPoints.map((sp, i) => (
												<li key={i}>
													<strong>{sp.title}</strong>
													{sp.subtitle ? ` — ${sp.subtitle}` : ""}
												</li>
											))}
										</ul>
									</section>
								)}

								{parsedCerts.length > 0 && (
									<section className="prodTextSection">
										<h3>Certifications ({parsedCerts.length})</h3>
										<p className="prodTextParagraph">
											{parsedCerts.join(" · ")}
										</p>
									</section>
								)}

								{parsedDocs.length > 0 && (
									<section className="prodTextSection">
										<h3>Documents &amp; Manuals</h3>
										<ul className="prodTextList">
											{parsedDocs.map((doc, i) => (
												<li key={i}>
													<strong>{doc.title || `Document #${i + 1}`}</strong>
													{doc.url ? ` — Main/AL: ${doc.fileName || doc.url}` : ""}
													{doc.enUrl || doc.shortUrl
														? ` | EN/Short: ${doc.enFileName || doc.shortFileName || doc.enUrl || doc.shortUrl}`
														: ""}
												</li>
											))}
										</ul>
									</section>
								)}
							</div>
						</div>
					)}
				</div>
			</div>

			{editing && (
				<ResourceForm
					resource="products"
					row={editing}
					user={user}
					lookups={lookups}
					onClose={() => setEditing(null)}
					onSaved={async () => {
						const editedId = editing.id;
						setEditing(null);
						await loadAllProducts();
						if (editedId) await loadProductDetail(editedId);
					}}
				/>
			)}
			{managingCategories && (
				<CategoryManagementModal
					onClose={() => setManagingCategories(false)}
					onChanged={loadAllProducts}
				/>
			)}
		</section>
	);
}
