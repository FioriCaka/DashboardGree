import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import BarChart3 from "lucide-react/dist/esm/icons/bar-chart-3.js";
import Globe from "lucide-react/dist/esm/icons/globe.js";
import LogOut from "lucide-react/dist/esm/icons/log-out.js";
import Menu from "lucide-react/dist/esm/icons/menu.js";
import Settings from "lucide-react/dist/esm/icons/settings.js";
import { clearSession, getStoredUser } from "./api.js";
import { modules } from "./config.js";
import { LangProvider, useLang } from "./LangContext.jsx";
import "./styles.css";
import Login from "./views/Login.jsx";
import Profile from "./views/Profile.jsx";
import ResourcePage from "./views/ResourcePage.jsx";
import ProductsTreePage from "./views/ProductsTreePage.jsx";
import SendNotificationModal from "./views/SendNotificationModal.jsx";
import SeasonalMessagesPage from "./views/SeasonalMessagesPage.jsx";
import AuditLogsPage from "./views/AuditLogsPage.jsx";
import PlannerPage from "./views/PlannerPage.jsx";

function getUserInitials(user) {
  const parts = [user?.name, user?.last_name].filter(Boolean);
  if (!parts.length) return "G";
  return parts
    .map((p) => String(p).trim()[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function App() {
  const { t, lang, toggle } = useLang();
  const [user, setUser] = useState(getStoredUser());
  const availableModules = useMemo(
    () =>
      modules.filter(
        (item) =>
          user && (user.role === "admin" || item.roles.includes(user.role)),
      ),
    [user],
  );
  const [active, setActive] = useState("planner");
  const [sidebarOpen, setSidebarOpen] = useState(
    () => typeof window === "undefined" || window.innerWidth >= 1024,
  );

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener("gree:unauthorized", onUnauthorized);
    return () => window.removeEventListener("gree:unauthorized", onUnauthorized);
  }, []);

  useEffect(() => {
    if (!user) return;
    if (active === "profile") return;
    if (!availableModules.length) {
      setActive("profile");
      return;
    }
    if (!availableModules.some((item) => item.key === active)) {
      setActive(availableModules[0].key);
    }
  }, [availableModules, active, user]);

  if (!user) return <Login onLogin={setUser} />;

  const activeModule = availableModules.find((item) => item.key === active);
  const ActiveIcon = activeModule?.icon ?? BarChart3;

  function navigate(key) {
    setActive(key);
    if (window.innerWidth < 860) setSidebarOpen(false);
  }

  return (
    <div className={`app${sidebarOpen ? " sidebar-open" : ""}`}>
      {sidebarOpen && (
        <div
          className="sidebarBackdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`sidebar${sidebarOpen ? "" : " sidebar--closed"}`}>
        <div className="brand">
          <span className="brandMark">G</span>
          <span>
            <strong>Gree Profesional</strong>
            <small>{user.role}</small>
          </span>
        </div>

        <nav>
          {availableModules.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                className={active === item.key ? "active" : ""}
                onClick={() => navigate(item.key)}
                title={t(item.key)}
              >
                <Icon size={18} />
                <span>{t(item.key)}</span>
              </button>
            );
          })}
          <button
            onClick={() => navigate("profile")}
            className={active === "profile" ? "active" : ""}
          >
            <Settings size={18} />
            <span>{t("profile")}</span>
          </button>
        </nav>

        <div className="sidebarFooter">
          <div className="sidebarUserCard">
            <span className="userAvatar">{getUserInitials(user)}</span>
            <div className="sidebarUserMeta">
              <strong>
                {user.name} {user.last_name ?? ""}
              </strong>
              <small>{user.email || user.phone_number || user.role}</small>
            </div>
          </div>
          <div className="sidebarFooterActions">
            <button
              className="langToggle"
              onClick={toggle}
              title={t("switchLanguage")}
            >
              <Globe size={15} />
              <span>{lang.toUpperCase()}</span>
            </button>
            <button
              className="logout"
              onClick={() => {
                clearSession();
                setUser(null);
              }}
            >
              <LogOut size={15} />
              <span>{t("logout")}</span>
            </button>
          </div>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="menuToggle"
              onClick={() => setSidebarOpen((o) => !o)}
              title={t("toggleMenu")}
            >
              <Menu size={20} />
            </button>
            <div>
              <p>{t("dashboard")}</p>
              <h1>
                {active === "profile"
                  ? t("profile")
                  : t(activeModule?.key ?? "")}
              </h1>
            </div>
          </div>
          <div className="topbar-right">
            <div className="topbarBadge">
              <ActiveIcon size={18} />
              <span>{user.role}</span>
            </div>
            <button
              type="button"
              className="topbarAvatarBtn"
              onClick={() => navigate("profile")}
              title={t("profile")}
            >
              {getUserInitials(user)}
            </button>
          </div>
        </header>
        {active === "profile" ? (
          <Profile user={user} onUser={setUser} />
        ) : active === "planner" ? (
          <PlannerPage />
        ) : active === "products" ? (
          <ProductsTreePage user={user} />
        ) : active === "notifications" ? (
          <SendNotificationModal
            onClose={() => setActive(availableModules[0]?.key ?? "sales")}
          />
        ) : active === "seasonal_messages" ? (
          <SeasonalMessagesPage />
        ) : active === "audit_logs" ? (
          <AuditLogsPage />
        ) : (
          <ResourcePage module={activeModule} user={user} />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <LangProvider>
    <App />
  </LangProvider>,
);
