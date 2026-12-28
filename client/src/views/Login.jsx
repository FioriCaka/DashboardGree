import React, { useState } from "react";
import { authApi, setSession } from "../api.js";
import { useLang } from "../LangContext.jsx";
import Input from "../components/Input.jsx";

export default function Login({ onLogin }) {
	const { t } = useLang();
	const [mode, setMode] = useState("login");
	const [form, setForm] = useState({
		name: "",
		last_name: "",
		identifier: "",
		email: "",
		phone_number: "",
		password: "",
	});
	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState("");

	async function submit(event) {
		event.preventDefault();
		setError("");
		setSubmitting(true);
		try {
			let response;
			if (mode === "login") {
				const rawId = form.identifier.trim();
				const payload = rawId.includes("@")
					? { email: rawId, password: form.password }
					: { phone_number: rawId, password: form.password };
				response = await authApi.login(payload);
			} else {
				response = await authApi.register({
					name: form.name.trim(),
					last_name: form.last_name.trim(),
					email: form.email.trim(),
					phone_number: form.phone_number.trim(),
					password: form.password,
				});
			}
			setSession(response);
			onLogin(response.user);
		} catch (err) {
			setError(err.message);
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<div className="authScreen">
			<div className="authShell">
				<div className="authAside">
					<div className="brand large">
						<span className="brandMark">G</span>
						<span>
							<strong>Gree Profesional</strong>
							<small>{t("dashboard")}</small>
						</span>
					</div>
					<div className="authHero">
						<h2>Operations, Sales &amp; Service Control Center</h2>
						<p>
							Manage products, installations, technician schedules, warranties,
							and customer service from one unified workspace.
						</p>
						<div className="authStats">
							<div>
								<strong>Live Sync</strong>
								<span>Sales &amp; App Orders</span>
							</div>
							<div>
								<strong>Planner</strong>
								<span>Team Boards</span>
							</div>
						</div>
					</div>
				</div>

				<form className="authPanel" onSubmit={submit}>
					<div className="authHeader">
						<h3>{mode === "login" ? t("login") : t("register")}</h3>
						<p className="muted">
							{mode === "login"
								? "Sign in with your phone number or email."
								: "Create a client account to get started."}
						</p>
					</div>

					<div className="segmented">
						<button
							type="button"
							className={mode === "login" ? "selected" : ""}
							onClick={() => {
								setMode("login");
								setError("");
							}}
						>
							{t("login")}
						</button>
						<button
							type="button"
							className={mode === "register" ? "selected" : ""}
							onClick={() => {
								setMode("register");
								setError("");
							}}
						>
							{t("register")}
						</button>
					</div>

					{mode === "login" ? (
						<Input
							label={`${t("phoneNumber")} / ${t("email")}`}
							value={form.identifier}
							onChange={(value) => setForm({ ...form, identifier: value })}
						/>
					) : (
						<>
							<div className="authRow">
								<Input
									label={t("name")}
									value={form.name}
									onChange={(value) => setForm({ ...form, name: value })}
								/>
								<Input
									label={t("lastName")}
									value={form.last_name}
									onChange={(value) => setForm({ ...form, last_name: value })}
								/>
							</div>
							<Input
								label={t("phoneNumber")}
								value={form.phone_number}
								onChange={(value) => setForm({ ...form, phone_number: value })}
							/>
							<Input
								label={t("email")}
								type="email"
								value={form.email}
								onChange={(value) => setForm({ ...form, email: value })}
							/>
						</>
					)}

					<Input
						label={t("password")}
						type="password"
						value={form.password}
						onChange={(value) => setForm({ ...form, password: value })}
					/>

					{error && <p className="error">{error}</p>}
					<button className="primary authSubmit" disabled={submitting}>
						{submitting
							? t("loading")
							: mode === "login"
								? t("login")
								: t("register")}
					</button>
				</form>
			</div>
		</div>
	);
}
