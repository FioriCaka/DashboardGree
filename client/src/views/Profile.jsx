import React, { useState } from "react";
import { authApi } from "../api.js";
import { useLang } from "../LangContext.jsx";
import Input from "../components/Input.jsx";

export default function Profile({ user, onUser }) {
  const { t } = useLang();
  const [form, setForm] = useState(user);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [pwdForm, setPwdForm] = useState({
    current_password: "",
    password: "",
    confirm_password: "",
  });
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdMessage, setPwdMessage] = useState("");
  const [pwdError, setPwdError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setMessage("");
    setError("");
    setSaving(true);
    try {
      const response = await authApi.updateProfile(form);
      localStorage.setItem("gree_user", JSON.stringify(response.user));
      onUser(response.user);
      setMessage(t("saved"));
    } catch (err) {
      setError(err.message || "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  }

  async function submitPassword(event) {
    event.preventDefault();
    setPwdMessage("");
    setPwdError("");
    if (pwdForm.password.length < 8) {
      setPwdError("Password must be at least 8 characters.");
      return;
    }
    if (pwdForm.password !== pwdForm.confirm_password) {
      setPwdError("Passwords do not match.");
      return;
    }
    setPwdSaving(true);
    try {
      await authApi.changePassword({
        current_password: pwdForm.current_password,
        password: pwdForm.password,
      });
      setPwdForm({ current_password: "", password: "", confirm_password: "" });
      setPwdMessage(t("saved"));
    } catch (err) {
      setPwdError(err.message || "Failed to update password.");
    } finally {
      setPwdSaving(false);
    }
  }

  return (
    <section className="workspace profileGrid">
      <form className="profile cardPanel" onSubmit={submit}>
        <div className="panelHeader">
          <h3>{t("profile")}</h3>
          <span className="rolePill">{user.role}</span>
        </div>
        <Input
          label={t("name")}
          value={form.name ?? ""}
          onChange={(value) => setForm({ ...form, name: value })}
        />
        <Input
          label={t("lastName")}
          value={form.last_name ?? ""}
          onChange={(value) => setForm({ ...form, last_name: value })}
        />
        <Input
          label={t("email")}
          value={form.email ?? ""}
          onChange={(value) => setForm({ ...form, email: value })}
        />
        <Input
          label={t("phoneNumber")}
          value={form.phone_number ?? ""}
          onChange={(value) => setForm({ ...form, phone_number: value })}
        />
        <Input
          label={t("address")}
          value={form.address ?? ""}
          onChange={(value) => setForm({ ...form, address: value })}
        />
        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
        <button className="primary" disabled={saving}>
          {saving ? t("loading") : t("save")}
        </button>
      </form>

      <form className="profile cardPanel" onSubmit={submitPassword}>
        <div className="panelHeader">
          <h3>{t("password")}</h3>
        </div>
        <Input
          label="Current Password"
          type="password"
          value={pwdForm.current_password}
          onChange={(value) => setPwdForm({ ...pwdForm, current_password: value })}
        />
        <Input
          label="New Password"
          type="password"
          value={pwdForm.password}
          onChange={(value) => setPwdForm({ ...pwdForm, password: value })}
        />
        <Input
          label="Confirm New Password"
          type="password"
          value={pwdForm.confirm_password}
          onChange={(value) => setPwdForm({ ...pwdForm, confirm_password: value })}
        />
        {pwdError && <p className="error">{pwdError}</p>}
        {pwdMessage && <p className="success">{pwdMessage}</p>}
        <button className="primary" disabled={pwdSaving}>
          {pwdSaving ? t("loading") : t("update")}
        </button>
      </form>
    </section>
  );
}
