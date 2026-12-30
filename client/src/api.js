function resolveApiUrl() {
  const envUrl = String(import.meta.env.VITE_API_URL || "").trim();
  if (envUrl) return envUrl.replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    const { protocol, hostname, port } = window.location;
    const isLocal =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      /^192\.168\./.test(hostname) ||
      /^10\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname);
    if (isLocal && port && port !== "80" && port !== "443") {
      return `${protocol}//${hostname}:4000/api`;
    }
    return `${protocol}//${hostname}/api`;
  }
  return "http://localhost:4000/api";
}

export const API_URL = resolveApiUrl();

export function getToken() {
  return localStorage.getItem("gree_token");
}

export function setSession(session) {
  localStorage.setItem("gree_token", session.token);
  localStorage.setItem("gree_user", JSON.stringify(session.user));
}

export function clearSession() {
  localStorage.removeItem("gree_token");
  localStorage.removeItem("gree_user");
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem("gree_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    clearSession();
    return null;
  }
}

export async function api(path, options = {}) {
  const token = getToken();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !path.startsWith("/login") && !path.startsWith("/register")) {
    clearSession();
    window.dispatchEvent(new CustomEvent("gree:unauthorized"));
  }
  if (!response.ok) {
    const details = Array.isArray(data.details)
      ? `: ${data.details.map((issue) => `${issue.path?.join(".")}: ${issue.message}`).join(", ")}`
      : "";
    throw new Error(`${data.message ?? "Request failed"}${details}`);
  }
  return data;
}

export const apiFetch = api;

export const authApi = {
  login: (payload) =>
    api("/login", { method: "POST", body: JSON.stringify(payload) }),
  register: (payload) =>
    api("/register", { method: "POST", body: JSON.stringify(payload) }),
  profile: () => api("/profile"),
  updateProfile: (payload) =>
    api("/profile", { method: "PUT", body: JSON.stringify(payload) }),
  changePassword: (payload) =>
    api("/profile/change-password", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export const resourceApi = {
  list: (resource, params = {}) =>
    api(`/${resource}?${new URLSearchParams(params)}`),
  show: (resource, id) => api(`/${resource}/${id}`),
  create: (resource, payload) =>
    api(`/${resource}`, { method: "POST", body: JSON.stringify(payload) }),
  update: (resource, id, payload) =>
    api(`/${resource}/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
  remove: (resource, id) => api(`/${resource}/${id}`, { method: "DELETE" }),
  restore: (resource, id) =>
    api(`/${resource}/${id}/restore`, { method: "POST" }),
  lookups: () => api("/lookups"),
  clientDetails: (id) => api(`/clients/${id}/details`),
  importClientsExcel: (rows) =>
    api("/clients/import-excel", {
      method: "POST",
      body: JSON.stringify({ rows }),
    }),
  seasonalList: () => api("/seasonal-messages"),
  seasonalCreate: (payload) =>
    api("/seasonal-messages", { method: "POST", body: JSON.stringify(payload) }),
  seasonalUpdate: (id, payload) =>
    api(`/seasonal-messages/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  seasonalRemove: (id) => api(`/seasonal-messages/${id}`, { method: "DELETE" }),
  seasonalBulkDates: (payload) =>
    api("/seasonal-messages/bulk-dates", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  seasonalImportExcel: (rows) =>
    api("/seasonal-messages/import-excel", {
      method: "POST",
      body: JSON.stringify({ rows }),
    }),
  seasonalSendNow: (id, season) =>
    api(`/seasonal-messages/${id}/send-now`, {
      method: "POST",
      body: JSON.stringify({ season }),
    }),
  whatsappTest: (phone, text) =>
    api("/whatsapp/test", {
      method: "POST",
      body: JSON.stringify({ phone, text }),
    }),
  auditLogs: (params = {}) =>
    api(`/audit-logs?${new URLSearchParams(params)}`),
};

export const productImageApi = {
  upload: (productId, file) => {
    const token = getToken();
    const body = new FormData();
    body.append("image", file);
    return fetch(`${API_URL}/products/${productId}/images`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body,
    }).then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ?? "Upload failed");
      return data;
    });
  },
  remove: (productId, imageId) =>
    api(`/products/${productId}/images/${imageId}`, { method: "DELETE" }),
  setMain: (productId, imageId) =>
    api(`/products/${productId}/images/${imageId}/set-main`, { method: "PATCH" }),
  reorder: (productId, order) =>
    api(`/products/${productId}/images/reorder`, {
      method: "PATCH",
      body: JSON.stringify({ order }),
    }),
};

export async function uploadWarrantyDoc(file) {
  const token = getToken();
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`${API_URL}/upload-warranty`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? "Upload failed");
  return data;
}

