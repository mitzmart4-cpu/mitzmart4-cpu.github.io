"use strict";
// My ThinkCalc (my.thinkcalc.co.uk): sign in / create an account, link a calculator, balance and
// top-ups, each calculator's Deck passcode (see it, change it, its history), chats, revision notes and activity.
// Plain JavaScript; talks to the "web" edge function with the signed-in user's token.
// Looks: style.css (the store's design system). Pixel screens: lcd/lcd.js (the store's LCD engine).

const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.DECK_CONFIG;
const $ = id => document.getElementById(id);

// ---- Sign-in (Supabase Auth's REST API directly; no third-party script) ----
const AUTH = SUPABASE_URL + "/auth/v1";
let session = null; // { access_token, refresh_token, expires_at (s), user: { id, email } }
function saveSession(s) {
  session = s;
  try { s ? localStorage.setItem("deck_session", JSON.stringify(s)) : localStorage.removeItem("deck_session"); } catch {}
}
async function authCall(method, path, body, token) {
  const res = await fetch(AUTH + path, {
    method, headers: { apikey: SUPABASE_ANON_KEY, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(serverText(json.msg || json.error_description || json.message) || t("Error {status}", { status: res.status }));
  return json;
}
function fromTokens(t) {
  return { access_token: t.access_token, refresh_token: t.refresh_token,
           expires_at: Math.floor(Date.now() / 1000) + Number(t.expires_in || 3600), user: t.user ? { id: t.user.id, email: t.user.email } : null };
}
async function accessToken() {
  if (!session) return "";
  if (session.expires_at - 60 < Date.now() / 1000) {
    try { saveSession(fromTokens(await authCall("POST", "/token?grant_type=refresh_token", { refresh_token: session.refresh_token }))); }
    catch { saveSession(null); route(); return ""; }
  }
  return session.access_token;
}
const sb = {
  async signOut() { const token = session?.access_token; saveSession(null); accountLanguage = undefined; if (token) authCall("POST", "/logout", null, token).catch(() => {}); },
};

// ---- "Sign in with an email code": the shop's own sign-in (Shopify customer accounts), one login for both ----
// PKCE: the page sends the person to Shopify with a challenge; Shopify returns a code to /auth/callback; the
// "shopify-login" function swaps it (with the verifier), checks Shopify's ID token and returns a session for the
// Dashboard account with that email (made if there's none).
const SHOP = window.DECK_CONFIG.SHOPIFY_LOGIN;
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomText = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
async function shopSignIn() {
  const verifier = randomText(48), state = randomText(16), nonce = randomText(16);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  sessionStorage.setItem("shop_login", JSON.stringify({ verifier, state, nonce }));
  const u = new URL(SHOP.AUTHORIZE_URL);
  for (const [k, v] of Object.entries({
    client_id: SHOP.CLIENT_ID, response_type: "code", scope: "openid email", redirect_uri: location.origin + "/auth/callback",
    state, nonce, code_challenge: challenge, code_challenge_method: "S256",
  })) u.searchParams.set(k, v);
  location.assign(u.toString());
}
async function shopFinish(q) {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem("shop_login") || "null"); } catch {}
  sessionStorage.removeItem("shop_login");
  if (q.get("error")) throw new Error(q.get("error") === "access_denied" ? t("Sign-in was cancelled.") : t("That sign-in didn't work. Try again."));
  if (!saved || !q.get("code") || q.get("state") !== saved.state) throw new Error(t("That sign-in link has expired. Try again."));
  const res = await fetch(SUPABASE_URL + "/functions/v1/shopify-login", {
    method: "POST", headers: { apikey: SUPABASE_ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({ code: q.get("code"), code_verifier: saved.verifier, nonce: saved.nonce }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(serverText(json.message) || t("That sign-in didn't work. Try again."));
  saveSession(fromTokens(json));
}

// ---- Small helpers ----
// Builds an element: h("div", {class: "x", onclick: f}, "text", child, ...). Text is never parsed as HTML.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false)
    el.appendChild(typeof kid === "string" || typeof kid === "number" ? document.createTextNode(String(kid)) : kid);
  return el;
}

// Line icons (the store's set: 24px grid, 1.75 stroke). Fixed strings only.
const ICONS = {
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7.5 7.5 5.5 7.5-5.5"/>',
  "arrow-right": '<path d="M5 12h14M13 6l6 6-6 6"/>',
  "arrow-left": '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  "chevron-left": '<path d="m15 6-6 6 6 6"/>',
  "chevron-right": '<path d="m9 6 6 6-6 6"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "chevron-up": '<path d="m6 15 6-6 6 6"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><rect x="8" y="6" width="8" height="4" rx=".8"/><path d="M8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 17h.01M12 17h.01M15.5 17h.01"/>',
  chat: '<path d="M5 5h14v10H10l-5 4V5Z"/><path d="M9 9h6M9 12h4"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 8.5a3 3 0 0 0-5 2.2V16h6M8.5 13h5"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1.5S9.5 9 12 9Zm0 0c2-4 6-4 6-1.5S14.5 9 12 9Z"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.8"/><rect x="13" y="4" width="7" height="7" rx="1.8"/><rect x="4" y="13" width="7" height="7" rx="1.8"/><rect x="13" y="13" width="7" height="7" rx="1.8"/>',
  pulse: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  pin: '<path d="M9 4h6l-1 5 3 3H7l3-3-1-5Z"/><path d="M12 15v5"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/>',
  pencil: '<path d="M4 20l4-1 11-11-3-3L5 16l-1 4Z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  "eye-off": '<path d="M3 3l18 18"/><path d="M10.6 6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.8M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.4-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  unlink: '<path d="M9 15l-2 2a3 3 0 0 1-4-4l3-3a3 3 0 0 1 4 0"/><path d="M15 9l2-2a3 3 0 0 1 4 4l-3 3a3 3 0 0 1-4 0"/><path d="M4 4l2 2M18 18l2 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h5"/>',
  folder: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.5l2 2.5H19A1.5 1.5 0 0 1 20.5 9.5V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17Z"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 10h4v4h-4zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.3 3.8 5.2 3.8 8.5s-1.2 6.2-3.8 8.5c-2.6-2.3-3.8-5.2-3.8-8.5S9.4 5.8 12 3.5Z"/>',
  sync: '<path d="M19.5 11A7.5 7.5 0 0 0 6 7.2L4 9.5M4 4.5v5h5M4.5 13A7.5 7.5 0 0 0 18 16.8l2-2.3M20 19.5v-5h-5"/>',
  wifi: '<path d="M3.5 9.5a12.5 12.5 0 0 1 17 0M6.5 13a8 8 0 0 1 11 0M9.5 16.3a3.8 3.8 0 0 1 5 0"/><path d="M12 19.5h.01"/>',
  book: '<path d="M12 6.5C10 5 7.5 4.5 4 4.5v13c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-13c-3.5 0-6 .5-8 2Z"/><path d="M12 6.5v13"/>',
  steps: '<path d="M10.5 6H20M10.5 12H20M10.5 18H20"/><path d="m3.5 6 1.4 1.4L7.5 4.8M3.5 12l1.4 1.4 2.6-2.6M3.5 18l1.4 1.4 2.6-2.6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/>',
};
function icon(name) {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="icon icon--${name}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ""}</svg>`;
  return t.content.firstChild;
}
for (const el of document.querySelectorAll("[data-icon]")) el.replaceWith(icon(el.dataset.icon));
$("year").textContent = new Date().getFullYear();

const pounds = micro => "£" + (Number(micro) / 1e6).toFixed(2);
function pence(micro) {
  const p = Number(micro) / 1e4;
  if (!p) return "0p";
  if (p < 0.01) return "<0.01p";
  if (p < 10) return p.toFixed(2) + "p";
  if (p < 100) return p.toFixed(1) + "p";
  return pounds(micro);
}
const money = micro => Number(micro) < 1e6 ? pence(micro) : pounds(micro);
const when = s => s ? new Date(s).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : t("never");
const ago = secs => {
  const d = Date.now() / 1000 - secs;
  if (d < 60) return t("just now");
  if (d < 3600) return t("{n} min ago", { n: Math.floor(d / 60) });
  if (d < 86400) return t("{n} h ago", { n: Math.floor(d / 3600) });
  if (d < 7 * 86400) return t("{n} d ago", { n: Math.floor(d / 86400) });
  return new Date(secs * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short" });
};
function setMsg(el, text, kind) { el.textContent = text || ""; el.className = "form-msg" + (kind ? " form-msg--" + kind : ""); }
function busy(btn, on) { btn.disabled = on; btn.classList.toggle("is-loading", on); }
function announce(t) { const a = $("announcer"); a.textContent = ""; requestAnimationFrame(() => { a.textContent = t; }); }

async function api(method, path, body) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/web${path}`, {
    method,
    headers: { "content-type": "application/json", apikey: SUPABASE_ANON_KEY,
               authorization: `Bearer ${await accessToken()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) { saveSession(null); route(); } // signed out on the server: back to the sign-in page
  if (!res.ok) throw new Error(serverText(json.message) || t("Error {status}", { status: res.status }));
  return json;
}

// A pixel screen, drawn by the store's LCD engine (lcd/lcd.js). scene: a named scene; data: its data-* values.
function lcdScreen(scene, w, hgt, data = {}, label = "") {
  const scr = h("tc-screen", { class: "lcd", scene, width: String(w), height: String(hgt), style: `aspect-ratio:${w}/${hgt}`,
                              role: label ? "img" : null, "aria-label": label || null, "aria-hidden": label ? null : "true" },
    h("canvas", { width: String(w), height: String(hgt) }));
  for (const [k, v] of Object.entries(data)) scr.setAttribute("data-" + k, v);
  return h("div", { class: "lcd-panel" }, h("div", { class: "lcd-panel__inner" }, scr));
}
// The balance as the calculator's big pixel digits (the store's "credit" screen), wide enough for the amount.
const balanceScreen = micro => { const a = pounds(micro); return lcdScreen("credit", Math.max(112, a.length * 18 + 4), 44, { amount: a, label: "BALANCE" }, t("Balance: {a}", { a })); };

// Fades sections in as they scroll into view (CSS skips it for reduced motion).
const io = "IntersectionObserver" in window
  ? new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } }, { threshold: 0.08 })
  : null;
function reveal(root = document) {
  root.querySelectorAll("[data-reveal]:not(.is-in)").forEach((el, i) => {
    if (!el.style.getPropertyValue("--d")) el.style.setProperty("--d", String(Math.min(i, 6)));
    io ? io.observe(el) : el.classList.add("is-in");
  });
}

// Header goes glassy once the page scrolls.
const header = $("header");
const stick = () => header.classList.toggle("is-stuck", scrollY > 4);
addEventListener("scroll", stick, { passive: true });
stick();

// ---- Dialogs (instead of the browser's confirm / prompt) ----
// pick: [{ value, label, hint }], a list to tick: gives the values ticked.
function dialog({ title, text, ok = "OK", danger = false, input = null, pick = null }) {
  return new Promise(resolve => {
    const dlg = $("dialog");
    const field = input ? h("input", { class: "input", id: "dialogInput", maxlength: String(input.max || 80), autocomplete: "off" }) : null;
    if (field) field.value = input.value || "";
    const boxes = pick?.map(p => h("input", { type: "checkbox", value: p.value }));
    let result = input || pick ? null : false;
    const okBtn = h("button", { class: "btn btn--sm" + (danger ? " btn--danger-solid" : ""), type: "submit" }, ok);
    const cancel = h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: () => dlg.close() }, t("Cancel"));
    const form = h("form", { class: "card" },
      h("h2", { class: "h3", id: "dialogTitle" }, title),
      text ? h("p", {}, text) : null,
      field ? h("div", { class: "field" }, h("label", { for: "dialogInput" }, input.label), field) : null,
      pick ? h("div", { class: "picklist" }, pick.map((p, i) => h("label", { class: "picklist__row" }, boxes[i],
        h("span", { class: "picklist__label", dir: "auto" }, p.label), p.hint ? h("span", { class: "small muted", dir: "auto" }, p.hint) : null))) : null,
      h("div", { class: "dialog__actions" }, cancel, okBtn));
    form.addEventListener("submit", e => {
      e.preventDefault();
      if (field && !field.value.trim()) return field.focus();
      if (pick && !boxes.some(b => b.checked)) return boxes[0].focus();
      result = field ? field.value.trim() : pick ? boxes.filter(b => b.checked).map(b => b.value) : true;
      dlg.close();
    });
    dlg.setAttribute("aria-labelledby", "dialogTitle");
    dlg.replaceChildren(form);
    dlg.addEventListener("close", () => resolve(result), { once: true });
    dlg.showModal();
    (field || boxes?.[0] || (danger ? cancel : okBtn)).focus();
    if (field) field.select();
  });
}

// Back from the shop's sign-in (Shopify) at /auth/callback?code=…&state=…: kept for the start-up below, and the
// address cleaned first, so the calculator link-code reader underneath never takes Shopify's code for one.
const shopReturn = location.pathname === "/auth/callback" ? new URLSearchParams(location.search) : null;
if (shopReturn) history.replaceState(null, "", "/");

// A link code from the calculator's QR code (…/L/ABCD2345 or …/link?code=ABCD-2345) is kept until it's used.
(() => {
  const q = new URLSearchParams(location.search);
  const qr = location.pathname.match(/^\/L\/([A-Za-z0-9]{4})([A-Za-z0-9]{4})\/?$/i);
  if (qr) {
    sessionStorage.setItem("deck_code", (qr[1] + "-" + qr[2]).toUpperCase());
    history.replaceState(null, "", "/" + location.hash);
  }
  if (q.get("code")) {
    sessionStorage.setItem("deck_code", q.get("code"));
    history.replaceState(null, "", location.pathname + location.hash);
  }
})();
const pendingCode = () => sessionStorage.getItem("deck_code") || "";

// Back from Stripe Checkout: ?topup=done or ?topup=cancelled.
let topupResult = new URLSearchParams(location.search).get("topup");
if (topupResult) history.replaceState(null, "", location.pathname + location.hash);

// ---------------------------------------------------------------------------
// Synced or not: a sign beside every setting, and a bar at the top while changes wait for a calculator's Wi-Fi.
// GET /sync-status says, for each linked calculator, whether it has each setting: "synced", "waiting" (it takes it
// next time it's on Wi-Fi) or "needs_update" (its firmware can't do it yet).
// ---------------------------------------------------------------------------
let sync = null, syncTimer = 0;
let accountLanguage; // the account's chosen language (null = automatic), once known
const syncNames = () => ({ language: t("Language"), model: t("Default AI model"), prompts: t("Quick prompts"), notes: t("Notes on ThinkCalc"), passcode: t("Deck passcode") });
async function loadSync() {
  clearTimeout(syncTimer);
  if (!session) { sync = null; return paintSync(); }
  try { sync = await api("GET", "/sync-status"); } catch { /* the signs stay as they were; tried again below */ }
  // Changed on ThinkCalc, or in another tab: this dashboard follows (not while you're writing something).
  if (sync && sync.chosen !== accountLanguage && !unsaved && !$("dialog").open) {
    accountLanguage = sync.chosen;
    if (await useLanguage(accountLanguage ?? browserLanguage())) route();
  }
  paintSync();
  // While something is waiting, look again: the sign turns green by itself when the calculator has taken it.
  if (session) syncTimer = setTimeout(() => document.hidden ? (syncTimer = 0) : loadSync(), waitingNow().length ? 15e3 : 120e3);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && session && !syncTimer) loadSync(); });
const waitingNow = () => (sync?.devices ?? []).flatMap(d => Object.entries(d.states).filter(([, v]) => v === "waiting").map(([k]) => ({ setting: k, device: d.id })));
// The sign's state. what: a setting, "live" (the calculator reads it from the account each time, so it's never behind),
// or "note" with the note (its own change, if it's kept on the calculator).
function syncState(what, { device = null, note = null } = {}) {
  const ds = (sync?.devices ?? []).filter(d => !device || d.id === device);
  if (!ds.length) return null;
  if (what === "live") return { state: "synced", n: 0, of: ds.length };
  const of = ds.map(d => what === "note"
    ? (!note.download || (d.applied !== null ? note.settings_version <= d.applied : d.states.notes === "synced") ? "synced" : "waiting")
    : what === "folders" ? (d.applied !== null ? "synced" : "needs_update") // (firmware that says what it has also has folders)
    : d.states[what]);
  const behind = of.filter(x => x !== "synced");
  return { state: behind.includes("waiting") ? "waiting" : behind[0] ?? "synced", n: behind.length, of: ds.length };
}
const syncLook = () => ({
  synced: ["check", t("Synced"), t("ThinkCalc has this.")],
  waiting: ["wifi", t("Not synced yet"), t("Saved here. ThinkCalc takes it next time it's connected to Wi-Fi.")],
  needs_update: ["download", t("Needs an update"), t("Saved here. ThinkCalc needs its next update before it can use this.")],
});
function syncSign(what, opts) {
  const el = h("span", { class: "sync", "data-sync": "" });
  el.paint = () => {
    const s = syncState(what, opts);
    el.hidden = !s;
    if (!s) return;
    const [ic, text, tip] = syncLook()[s.state];
    el.className = `sync sync--${s.state}`;
    el.title = what === "live" ? t("Works straight away: ThinkCalc reads this from your account each time.") : tip;
    el.replaceChildren(icon(ic), s.n && s.of > 1 ? `${text} (${s.n}/${s.of})` : text);
  };
  el.paint();
  return el;
}
// Under the folders, until every linked ThinkCalc has the update that shows them (before it, they show one plain list).
function foldersNote() {
  const el = h("p", { class: "folders-note", "data-sync": "", hidden: "" }, icon("download"), t("Saved here. ThinkCalc needs its next update before it can use this."));
  el.paint = () => { el.hidden = syncState("folders")?.state !== "needs_update"; };
  el.paint();
  return el;
}
function paintSync() {
  for (const el of document.querySelectorAll("[data-sync]")) el.paint?.();
  const waiting = waitingNow(), bar = $("syncBar"), had = !bar.hidden && !bar.classList.contains("is-done");
  const names = [...new Set(waiting.map(w => syncNames()[w.setting]))];
  if (!waiting.length) {
    if (!had) { if (!bar.classList.contains("is-done")) bar.hidden = true; return; }
    bar.classList.add("is-done");
    bar.replaceChildren(h("div", { class: "page-width syncbar__in" }, icon("check"), h("p", {}, h("b", {}, t("All synced.")), " " + t("ThinkCalc has your changes."))));
    setTimeout(() => { if (bar.classList.contains("is-done")) { bar.hidden = true; bar.classList.remove("is-done"); } }, 6000);
    return;
  }
  bar.hidden = false;
  bar.classList.remove("is-done");
  bar.replaceChildren(h("div", { class: "page-width syncbar__in" }, icon("wifi"),
    h("p", {}, h("b", {}, t("Waiting to sync: {list}.", { list: names.join(", ") })), " ",
      t("Applied next time you connect ThinkCalc to Wi-Fi."),
      // (Calculators that say what they have also look every 5 minutes, and have Sync now.)
      waiting.some(w => sync.devices.find(d => d.id === w.device).applied !== null)
        ? " " + t("Already connected? It takes up to 5 minutes, or choose Deck > Settings > Sync now.") : null)));
}

// ---------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------
$("shopBtn").onclick = async () => {
  busy($("shopBtn"), true);
  try { await shopSignIn(); } catch (err) { busy($("shopBtn"), false); setMsg($("shopMsg"), err.message, "err"); }
};
for (const b of document.querySelectorAll("[data-signout]")) b.onclick = async () => { await sb.signOut(); await useLanguage(browserLanguage()); history.replaceState(null, "", location.pathname); route(); };

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
const view = $("view");
let renderId = 0; // a newer page replaces an older one still loading

function showSection(id) {
  for (const s of ["authView", "app"]) $(s).classList.toggle("hidden", s !== id);
  reveal($(id));
}
function setNav(page) {
  for (const a of document.querySelectorAll("[data-nav] a"))
    a.dataset.page === page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
}
function render(title, ...kids) {
  document.title = title ? `${title} · My ThinkCalc Dashboard` : "My ThinkCalc Dashboard";
  view.replaceChildren(...kids.filter(Boolean));
  reveal(view);
}
function loading() {
  view.replaceChildren(h("div", { class: "skeleton", "aria-label": t("Loading"), role: "status" }, h("div"), h("div")));
}
function pageHead(eyebrow, title, lede, side) {
  const text = h("div", { class: "page-head", style: "margin:0" },
    h("p", { class: "eyebrow", "data-reveal": "" }, eyebrow),
    h("h1", { class: "h1", "data-reveal": "" }, title),
    lede ? h("p", { class: "lede", "data-reveal": "" }, lede) : null);
  return side ? h("div", { class: "page-head page-head--row" }, text, side) : h("div", { class: "page-head" }, text);
}
function errorCard(e) {
  return h("div", { class: "card error-card", role: "alert" },
    h("h2", { class: "h3" }, t("Something went wrong")),
    h("p", { class: "form-msg form-msg--err" }, e.message || String(e)),
    h("div", {}, h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: () => route() }, t("Try again"))));
}

function route() {
  unsaved = null;
  const inside = !!session;
  for (const n of document.querySelectorAll("[data-nav]")) n.classList.toggle("hidden", !inside);
  document.body.classList.toggle("is-app", inside);
  $("who").classList.toggle("hidden", !inside);
  $("guest").classList.toggle("hidden", inside);
  drawPicker();
  if (!session) {
    const code = pendingCode();
    $("codeNote").classList.toggle("hidden", !code);
    if (code) $("codeNote").replaceChildren(icon("link"),
      h("span", {}, tn("Sign in or create an account to link your ThinkCalc: {code}", { code: h("b", {}, code) })));
    loadSync();
    document.title = t("Sign in") + " · My ThinkCalc Dashboard";
    return showSection("authView");
  }
  const email = session.user?.email ?? "";
  for (const e of document.querySelectorAll("[data-email]")) { e.textContent = email; e.title = email; }
  for (const e of document.querySelectorAll("[data-avatar]")) e.textContent = (email[0] || "?").toUpperCase();
  showSection("app");
  loadSync();
  const [, page, arg, arg2] = (location.hash || "#/overview").split("/");
  const id = ++renderId;
  if (page === "chats" && arg) { setNav("chats"); return showChat(arg, id); }
  if (page === "chats") { setNav("chats"); return showChats(id); }
  if (page === "notes" && arg === "folder") { setNav("notes"); return showNotes(id, arg2 || "?"); }
  if (page === "notes" && arg) { setNav("notes"); return showNote(arg, id, arg2); }
  if (page === "notes") { setNav("notes"); return showNotes(id); }
  if (page === "prompts") { setNav("prompts"); return showPrompts(id); }
  if (page === "models") { setNav("models"); return showModels(id); }
  if (page === "language") { setNav("language"); return showLanguage(id); }
  if (page === "activity") { setNav("activity"); return showActivity(id); }
  setNav("overview");
  return showOverview(id);
}
// The languages on the sign-in page (signed in, it's the Language page).
function drawPicker() {
  const p = $("langPick");
  p.classList.toggle("hidden", !!session);
  if (!p.options.length) {
    for (const [code, , native] of window.TC_LANGUAGES) p.appendChild(h("option", { value: code, lang: code }, native));
    p.onchange = async () => {
      try { localStorage.setItem("tc_language", p.value); } catch {}
      await useLanguage(p.value);
      route();
    };
  }
  p.setAttribute("aria-label", t("Language"));
  p.value = langCode;
}
// Leaving a note with unsaved changes asks first (the address has already changed: it is put back while asking).
let unsaved = null; // the open note's address while it has unsaved changes
addEventListener("hashchange", async () => {
  if (unsaved && location.hash !== unsaved) {
    const to = location.hash;
    history.replaceState(null, "", unsaved);
    const leave = await dialog({ title: t("Leave without saving?"), text: t("Your changes to this note will be lost."), ok: t("Leave"), danger: true });
    if (!leave) return;
    unsaved = null;
    location.hash = to;
    return;
  }
  route(); scrollTo({ top: 0 });
});
addEventListener("beforeunload", e => { if (unsaved) { e.preventDefault(); e.returnValue = ""; } });

// ---- Overview: link, balance, calculators (with their Deck passcode) ----
async function showOverview(id) {
  loading();
  let s;
  try { s = await api("GET", "/summary"); } catch (e) { if (id === renderId) render(t("Overview"), errorCard(e)); return; }
  if (id !== renderId) return;
  const n = s.devices.length;
  const tiles = [];
  if (!n) tiles.push(startTile());
  if (topupResult) tiles.push(topupNote(topupResult));
  if (!n || pendingCode()) tiles.push(linkTile(!n));
  tiles.push(balanceTile(s), weekTile(s));
  for (const d of s.devices) tiles.push(deviceTile(d, n === 1));
  if (n) tiles.push(languageTile());
  if (n && !pendingCode()) tiles.push(linkTile(false));
  tiles.push(...helpTiles(!n));
  render(t("Overview"),
    pageHead(t("Overview"), n ? t("Your ThinkCalc") : t("Welcome to ThinkCalc"),
      n > 1 ? t("{n} ThinkCalcs on this account, sharing one balance.", { n }) : n ? t("Your balance, chats and passcode, all in one place.")
        : t("Link your ThinkCalc to start asking. Your balance, chats and passcode all live here.")),
    h("div", { class: "bento" }, ...tiles));
  // After paying, Stripe's confirmation can land a moment later: look again once.
  if (topupResult === "done") setTimeout(() => { if (id === renderId) route(); }, 4000);
  topupResult = null;
}

// The store's own pages: the user manual and the setup guide.
function helpTiles(first) { // (before the first link, Getting started is at the top: see startTile)
  const pages = [["book", t("User manual"), "manual"], ["steps", t("Getting started"), "setup"]];
  return (first ? pages.slice(0, 1) : pages).map(([pic, name, page]) =>
    h("a", { class: `card tile tile--${first ? 12 : 6} help-tile`, href: "https://thinkcalc.co.uk/pages/" + page, "data-reveal": "" },
      h("span", { class: "tile__icon" }, icon(pic)), h("span", { class: "h4" }, name), icon("arrow-right")));
}
// Before the first ThinkCalc is linked, this comes first.
function startTile() {
  return h("section", { class: "card tile tile--12 start-tile", "data-reveal": "" },
    h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("steps")),
      h("div", {}, h("h2", { class: "h3" }, t("Getting started")), h("p", { class: "start-tile__text" }, t("From the box to your first answer in about two minutes. ThinkCalc guides you on its screen, step by step.")))),
    h("a", { class: "btn", href: "https://thinkcalc.co.uk/pages/setup#set-up-guide" }, t("Set-up guide"), icon("arrow-right")));
}

// (Phones have no Language button in the bottom bar: this is their way in.)
function languageTile() {
  return h("section", { class: "card tile tile--12", "data-reveal": "" },
    h("div", { class: "lang-tile" },
      h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("globe")),
        h("div", {}, h("h2", { class: "h3" }, t("Language")), h("span", { class: "tile__sub" }, t("ThinkCalc's menus, its answers and this dashboard, in over 100 languages.")))),
      h("div", { class: "sync-row" }, syncSign("language"),
        h("a", { class: "btn btn--ghost btn--sm", href: "#/language" }, t("Choose a language"), icon("arrow-right")))));
}

function topupNote(result) {
  const done = result === "done";
  return h("div", { class: "card tile tile--12", role: "status", "data-reveal": "" },
    h("div", { class: "tile__title" },
      h("span", { class: "tile__icon" }, icon(done ? "check" : "coin")),
      h("div", {}, h("h2", { class: "h4" }, done ? t("Payment received. Thank you!") : t("Top-up cancelled")),
        h("span", { class: "tile__sub" }, done ? t("Your balance updates in a few seconds.") : t("You weren't charged.")))));
}

function linkTile(first) {
  const input = h("input", { class: "input input--code", id: "linkCode", maxlength: "9", placeholder: t("ABCD-2345"), autocomplete: "off",
                             autocapitalize: "characters", spellcheck: "false", "aria-describedby": "linkMsg" });
  input.value = pendingCode();
  const msg = h("p", { class: "form-msg", id: "linkMsg", role: "status" });
  const btn = h("button", { class: "btn btn--block", type: "submit" }, icon("link"), t("Link ThinkCalc"));
  input.addEventListener("input", () => {
    const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    input.value = v.length > 4 ? v.slice(0, 4) + "-" + v.slice(4) : v;
  });
  const form = h("form", { class: "link-form" },
    h("label", { class: "label", for: "linkCode" }, t("Link code")), input, btn, msg);
  form.onsubmit = async e => {
    e.preventDefault();
    if (input.value.replace("-", "").length !== 8) return setMsg(msg, t("The code has 8 letters and numbers, like ABCD-2345."), "err");
    busy(btn, true);
    try {
      const r = await api("POST", "/link", { code: input.value, language: browserLanguage() });
      sessionStorage.removeItem("deck_code");
      setMsg(msg, t("Linked {id}.", { id: r.device_id }) + (r.starter_granted ? " " + t("£5 of welcome credit is on your balance.") : ""), "ok");
      announce(msg.textContent);
      setTimeout(route, 1600);
    } catch (err) { setMsg(msg, err.message, "err"); busy(btn, false); }
  };
  const copy = h("div", { style: "display:grid;gap:20px" },
    h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon(first ? "spark" : "plus")),
      h("div", {}, h("h2", { class: "h3" }, first ? t("Link your ThinkCalc") : t("Link another ThinkCalc")),
        h("span", { class: "tile__sub" }, first ? t("Takes about a minute.") : t("It shares this balance.")))),
    first ? h("ol", { class: "steps" },
      h("li", {}, h("span", {}, t("Switch ThinkCalc on and connect it to Wi-Fi. ThinkCalc shows a link code and a QR code."))),
      h("li", {}, h("span", {}, t("Scan the QR code with your phone, or type the code here."))),
      h("li", {}, h("span", {}, tn("Choose a Deck passcode on ThinkCalc. Then type it and press {key} to open Ask AI.",
        { key: h("span", { class: "keycap keycap--ok" }, "OK") })))) : null);
  return h("section", { class: "card tile tile--12", "data-reveal": "" }, h("div", { class: "link-grid" }, copy, form));
}

function balanceTile(s) {
  const msg = h("p", { class: "form-msg", role: "status" });
  const amounts = h("div", { class: "amounts" });
  for (const a of s.topup_amounts_gbp) {
    const label = "£" + (a % 1 ? a.toFixed(2) : String(a));
    const b = h("button", { class: "amount", type: "button", disabled: !s.payments, "aria-label": t("Add {label} to your balance", { label }) },
      h("b", {}, label), h("span", {}, t("Add to balance")));
    b.onclick = async () => {
      b.classList.add("is-loading");
      setMsg(msg, t("Opening secure checkout…"));
      try { location.href = (await api("POST", "/topup", { amount_pence: Math.round(a * 100) })).url; }
      catch (e) { setMsg(msg, e.message, "err"); b.classList.remove("is-loading"); }
    };
    amounts.appendChild(b);
  }
  return h("section", { class: "card tile tile--7", "data-reveal": "" },
    h("div", { class: "tile__top" }, h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("coin")),
      h("div", {}, h("h2", { class: "h3" }, t("Balance")), h("span", { class: "tile__sub" }, t("Pay as you go for Ask AI. No subscription.")))), syncSign("live")),
    h("div", { class: "balance__screen" }, balanceScreen(s.balance_micro)),
    h("div", { class: "stat-row" },
      h("div", { class: "stat" }, h("span", {}, t("Spent this month")), h("b", {}, money(s.spent_month_micro))),
      h("div", { class: "stat" }, h("span", {}, t("Questions this month")), h("b", {}, String(s.questions_month)))),
    h("hr"),
    h("div", { style: "display:grid;gap:12px" },
      h("h3", { class: "h4" }, t("Top up")),
      amounts,
      s.payments ? msg : h("p", { class: "form-msg muted" }, t("Top-ups aren't switched on yet."))));
}

// The days in two letters if that tells them apart (Mo, Tu), or as the language's calendars do it (Arabic's all start with "al-").
function dayLabels() {
  const cut = (s, n) => (Intl.Segmenter ? [...new Intl.Segmenter(locale()).segment(s)].map(x => x.segment) : [...s]).slice(0, n).join("");
  const short = d => d.toLocaleDateString(locale(), { weekday: "short" }), narrow = d => d.toLocaleDateString(locale(), { weekday: "narrow" });
  const week = [...Array(7)].map((_, i) => new Date(2026, 0, 4 + i));
  return [d => cut(short(d), 2), narrow, d => cut(short(d), 3)].find(f => new Set(week.map(f)).size === 7) ?? short;
}

function weekTile(s) {
  const vals = s.week_micro.map(Number);
  const max = Math.max(...vals, 0), total = vals.reduce((a, b) => a + b, 0);
  const today = new Date();
  const label = dayLabels();
  const cols = vals.map((v, i) => {
    const d = new Date(today); d.setDate(today.getDate() - (vals.length - 1 - i));
    const day = d.toLocaleDateString(locale(), { weekday: "short" });
    const pct = max ? Math.max(3, Math.round(v / max * 100)) : 3;
    return h("div", { class: "chart__col" + (i === vals.length - 1 ? " is-today" : ""), title: `${day}: ${pence(v)}` },
      h("div", { class: "chart__track" }, h("div", { class: "chart__bar" + (v ? "" : " is-zero"), style: `height:${pct}%;--i:${i}` })),
      h("div", { class: "chart__day" }, label(d)));
  });
  return h("section", { class: "card tile tile--5 tile--week", "data-reveal": "" },
    h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("pulse")),
      h("div", {}, h("h2", { class: "h3" }, t("Last 7 days")), h("span", { class: "tile__sub" }, t("What your questions cost each day")))),
    h("div", { class: "chart", role: "img", "aria-label": t("Spending over the last 7 days: {list}", { list: vals.map(pence).join(", ") }) }, ...cols),
    h("div", { class: "stat-row" },
      h("div", { class: "stat" }, h("span", {}, t("This week")), h("b", {}, total ? money(total) : "£0.00")),
      h("div", { class: "stat" }, h("span", {}, t("Most in a day")), h("b", {}, max ? money(max) : "—"))));
}

function deviceTile(d, only) {
  const msg = h("p", { class: "form-msg", role: "status" });
  const digits = h("div", { class: "pass__digits" });
  let shown = false, data = null;
  const drawDigits = () => {
    if (shown && data && !data.current) { digits.className = "pass__digits pass__digits--empty"; digits.replaceChildren(t("Not set yet. Choose one on ThinkCalc.")); return; }
    digits.className = "pass__digits";
    const code = shown && data?.current ? data.current.passcode : "";
    digits.replaceChildren(...Array.from({ length: code ? code.length : 4 }, (_, i) =>
      code ? h("span", { class: "pass__digit" }, code[i]) : h("span", { class: "pass__digit pass__digit--dot" })));
    digits.setAttribute("aria-label", code ? t("Passcode {digits}", { digits: code.split("").join(" ") }) : t("Passcode hidden"));
  };
  drawDigits();
  const load = async () => (data = await api("GET", `/devices/${d.id}/passcode`));
  const showBtn = h("button", { class: "btn btn--ghost btn--xs", type: "button", "aria-pressed": "false" }, icon("eye"), t("Show"));
  showBtn.onclick = async () => {
    try {
      if (!shown) { busy(showBtn, true); await load(); }
      shown = !shown;
      showBtn.replaceChildren(icon(shown ? "eye-off" : "eye"), shown ? t("Hide") : t("Show"));
      showBtn.setAttribute("aria-pressed", String(shown));
      drawDigits();
      announce(digits.getAttribute("aria-label") || "");
    } catch (e) { setMsg(msg, e.message, "err"); }
    busy(showBtn, false);
  };
  const newPass = h("input", { class: "input input--pin", inputmode: "numeric", maxlength: "8", placeholder: t("New passcode"), autocomplete: "off",
                               "aria-label": t("New Deck passcode for {id}", { id: d.id }) });
  newPass.addEventListener("input", () => { newPass.value = newPass.value.replace(/\D/g, "").slice(0, 8); });
  const saveBtn = h("button", { class: "btn btn--sm", type: "submit" }, t("Change"));
  const histBody = h("div", { style: "padding-top:6px" });
  const hist = h("details", { class: "acc" }, h("summary", {}, t("Passcode history"), icon("chevron-down")), histBody);
  async function renderHistory() {
    if (!data) await load();
    const rows = data.history.map(x => {
      const cell = h("span", { class: "mono" }, "••••");
      const b = h("button", { class: "btn btn--ghost btn--xs", type: "button" }, t("Show"));
      b.onclick = () => { const on = cell.textContent.startsWith("•"); cell.textContent = on ? x.passcode : "••••"; b.textContent = on ? t("Hide") : t("Show"); };
      return h("tr", {}, h("td", { class: "when" }, when(x.at)), h("td", {}, x.set_by === "website" ? t("Website") : "ThinkCalc"),
                         h("td", {}, cell), h("td", { class: "r" }, b));
    });
    histBody.replaceChildren(rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "table table--compact" },
      h("thead", {}, h("tr", {}, h("th", {}, t("When")), h("th", {}, t("Changed on")), h("th", {}, t("Passcode")), h("th", { class: "r" }, h("span", { class: "sr-only" }, t("Show"))))),
      h("tbody", {}, ...rows))) : h("p", { class: "muted small" }, t("No passcode set yet.")));
  }
  hist.addEventListener("toggle", () => { if (hist.open) renderHistory().catch(e => setMsg(msg, e.message, "err")); });
  const form = h("form", { class: "input-row" }, newPass, saveBtn);
  form.onsubmit = async e => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(newPass.value)) return setMsg(msg, t("Use 4 to 8 digits."), "err");
    busy(saveBtn, true);
    try {
      await api("POST", `/devices/${d.id}/passcode`, { passcode: newPass.value });
      setMsg(msg, t("Changed. ThinkCalc takes it next time it's on Wi-Fi."), "ok");
      newPass.value = "";
      loadSync();
      await load();
      drawDigits();
      if (hist.open) await renderHistory();
    } catch (err) { setMsg(msg, err.message, "err"); }
    busy(saveBtn, false);
  };
  const unlink = h("button", { class: "btn btn--danger btn--xs", type: "button" }, icon("unlink"), t("Unlink"));
  unlink.onclick = async () => {
    const yes = await dialog({ title: t("Unlink {id}?", { id: d.id }), ok: t("Unlink"), danger: true,
      text: t("This ThinkCalc can't use Ask AI until it's linked to an account again. Your chats and balance stay here.") });
    if (!yes) return;
    busy(unlink, true);
    try { await api("POST", "/unlink", { device_id: d.id }); route(); } catch (e) { setMsg(msg, e.message, "err"); busy(unlink, false); }
  };
  const recent = d.last_seen_at && Date.now() - new Date(d.last_seen_at) < 15 * 60e3;
  return h("section", { class: "card tile " + (only ? "tile--12" : "tile--6"), "data-reveal": "" },
    h("div", { class: "tile__top" },
      h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("calc")),
        h("div", {}, h("h2", { class: "device__id" }, d.id), h("span", { class: "tile__sub" }, t("Last online {time}", { time: when(d.last_seen_at) })))),
      h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
        h("span", { class: "chip" + (recent ? " chip--live" : "") }, h("i"), recent ? t("Online") : t("Offline")),
        d.firmware_version ? h("span", { class: "chip" }, "v" + d.firmware_version) : null)),
    h("div", { class: "pass" },
      h("div", { class: "pass__row" },
        h("div", { class: "pass__label" }, h("h3", { class: "h4" }, t("Deck passcode")),
          h("span", { class: "tile__sub" }, d.passcode_at ? t("Set {time}", { time: when(d.passcode_at) }) : t("Opens Ask AI on ThinkCalc"))),
        h("div", { class: "sync-row" }, syncSign("passcode", { device: d.id }), showBtn)),
      digits, form, msg, hist),
    h("div", { class: "device__foot" },
      h("span", { class: "tile__sub" }, t("Forgot your ThinkCalc passcode? It's always here.")),
      unlink));
}

// ---- Chats ----
let chatQuery = "";
async function showChats(id) {
  const search = h("input", { class: "input input--pill", type: "search", placeholder: t("Search chat titles"), "aria-label": t("Search chat titles") });
  search.value = chatQuery;
  const list = h("ul", { class: "chatlist", "aria-live": "polite" });
  const moreBtn = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, t("Load more"));
  const more = h("div", { class: "more hidden" }, moreBtn);
  const msg = h("p", { class: "form-msg", role: "alert" });
  let next = null, timer = 0;
  async function load(reset) {
    const qs = new URLSearchParams({ limit: "20" });
    if (chatQuery) qs.set("q", chatQuery);
    if (!reset && next) qs.set("cursor", next);
    if (!reset) busy(moreBtn, true);
    try {
      const r = await api("GET", "/chats?" + qs);
      if (id !== renderId) return;
      if (reset) list.replaceChildren();
      for (const c of r.chats)
        list.appendChild(h("li", {}, h("a", { class: "chatrow", href: `#/chats/${c.id}` },
          h("div", { class: "chatrow__meta" },
            c.pinned ? h("span", { class: "pin" }, icon("pin"), t("Pinned")) : null,
            h("span", {}, ago(c.updated)), c.spent_micro ? h("span", {}, "· " + pence(c.spent_micro)) : null),
          h("h2", { class: "chatrow__title" }, c.title),
          c.preview ? h("p", { class: "chatrow__preview" }, c.preview) : null,
          icon("chevron-right"))));
      if (!list.children.length) list.appendChild(h("li", {}, h("div", { class: "card empty" },
        h("span", { class: "tile__icon" }, icon(chatQuery ? "search" : "chat")),
        h("h2", { class: "h3" }, chatQuery ? t("No chats with that in the title") : t("No chats yet")),
        h("p", {}, chatQuery ? t("Try another word.") : t("Ask the AI something on ThinkCalc and it shows up here.")))));
      next = r.next;
      more.classList.toggle("hidden", !r.more);
    } catch (e) { if (reset) list.replaceChildren(); setMsg(msg, e.message, "err"); }
    busy(moreBtn, false);
  }
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { chatQuery = search.value.trim(); next = null; load(true); }, 300);
  });
  moreBtn.onclick = () => load(false);
  list.appendChild(h("li", {}, h("div", { class: "skeleton" }, h("div", { style: "height:96px" }), h("div", { style: "height:96px" }))));
  render(t("Chats"),
    pageHead(t("Chats"), t("Your chats"), t("Everything you've asked the AI on ThinkCalc.")),
    h("div", { class: "chats-tools", "data-reveal": "" }, h("div", { class: "search" }, icon("search"), search)),
    list, more, msg);
  load(true);
}

async function showChat(chatId, id) {
  loading();
  let r;
  try { r = await api("GET", `/chats/${chatId}/messages`); } catch (e) { if (id === renderId) render(t("Chat"), backLink(), errorCard(e)); return; }
  if (id !== renderId) return;
  const thread = h("div", { class: "thread" });
  const msg = h("p", { class: "form-msg thread-msg", role: "alert" });
  let first = r.messages[0]?.id;
  function bubble(m) {
    const user = m.role === "user";
    const b = h("div", { class: "bubble " + (user ? "bubble--user" : "bubble--ai") });
    const body = h("div", { class: "bubble__text" });
    const meta = h("div", { class: "bubble__meta" }, when(m.at) + (m.cost_micro != null ? " · " + pence(m.cost_micro) : ""));
    // "(photo 2)" labels become buttons that show the photo.
    for (const p of m.text.split(/(\(photo(?: \d{1,2})?\))/)) {
      const mm = p.match(/^\((photo(?: \d{1,2})?)\)$/);
      if (!mm) { body.appendChild(document.createTextNode(p)); continue; }
      const link = h("button", { class: "photo-link", type: "button", title: t("Show the photo") }, icon("camera"), mm[1].replace("photo", "Photo"));
      link.onclick = async () => {
        if (link.dataset.done) return;
        link.dataset.done = "1";
        busy(link, true);
        try {
          const ph = await api("GET", `/chats/${chatId}/photo?name=${encodeURIComponent(mm[1])}`);
          b.insertBefore(h("img", { class: "photo", alt: `${mm[1]} sent from ThinkCalc`, src: "data:image/jpeg;base64," + ph.data }), meta);
        } catch (e) { b.insertBefore(h("div", { class: "bubble__meta" }, e.message), meta); link.dataset.done = ""; }
        busy(link, false);
      };
      body.appendChild(link);
    }
    b.append(h("div", { class: "bubble__who" }, user ? t("You") : t("AI")), body, meta);
    return b;
  }
  const olderBtn = h("button", { class: "btn btn--ghost btn--xs", type: "button" }, t("Earlier messages"));
  const older = h("div", { class: "older" + (r.older ? "" : " hidden") }, olderBtn);
  thread.append(older, ...r.messages.map(bubble));
  olderBtn.onclick = async () => {
    busy(olderBtn, true);
    try {
      const o = await api("GET", `/chats/${chatId}/messages?before=${first}`);
      older.after(...o.messages.map(bubble));
      first = o.messages[0]?.id;
      older.classList.toggle("hidden", !o.older);
    } catch (e) { setMsg(msg, e.message, "err"); }
    busy(olderBtn, false);
  };
  const title = h("h1", { class: "h2" }, r.title);
  const rename = h("button", { class: "btn btn--ghost btn--xs", type: "button" }, icon("pencil"), t("Rename"));
  rename.onclick = async () => {
    const name = await dialog({ title: t("Rename chat"), ok: t("Save"), input: { label: t("Name"), value: title.textContent, max: 80 } });
    if (!name) return;
    try { const x = await api("POST", `/chats/${chatId}/title`, { title: name }); title.textContent = x.title; document.title = `${x.title} · My ThinkCalc Dashboard`; }
    catch (e) { setMsg(msg, e.message, "err"); }
  };
  const del = h("button", { class: "btn btn--danger btn--xs", type: "button" }, icon("trash"), t("Delete"));
  del.onclick = async () => {
    const yes = await dialog({ title: t("Delete this chat?"), text: t("The chat and its photos are deleted for good. This can't be undone."), ok: t("Delete"), danger: true });
    if (!yes) return;
    try { await api("POST", `/chats/${chatId}/delete`, {}); location.hash = "#/chats"; } catch (e) { setMsg(msg, e.message, "err"); }
  };
  render(r.title,
    h("div", { class: "thread-head", "data-reveal": "" },
      h("div", { class: "thread-head__bar" }, backLink(), h("div", { class: "thread-head__actions" }, rename, del)),
      title,
      h("div", { class: "thread-head__meta" },
        h("span", { class: "chip" }, r.style === "detailed" ? t("Detailed answers") : t("Short answers")),
        h("span", { class: "chip" }, t("Cost so far {amount}", { amount: pence(r.spent_micro) })))),
    thread, msg);
}
const backLink = () => h("a", { class: "link-arrow", href: "#/chats" }, icon("chevron-left"), t("All chats"));

// ---- Revision notes (written here, read on the calculator: Deck > Revision notes) ----
const fmt = n => Number(n).toLocaleString(locale());
// Folders: { id, name }. A note is in one of them or in none, and ThinkCalc shows the same folders.
const folderHash = f => `#/notes/folder/${f.id}`;
const notesBack = folder => h("a", { class: "link-arrow", href: folder ? folderHash(folder) : "#/notes", dir: "auto" }, icon("chevron-left"), folder ? folder.name : t("All notes"));
const byName = (a, b) => a.name.localeCompare(b.name, locale(), { numeric: true, sensitivity: "base" });
// Asks for a name and makes the folder. Gives { id, name }, or null if they changed their mind.
async function newFolder(max) {
  const name = await dialog({ title: t("New folder"), ok: t("Save"), input: { label: t("Name"), max } });
  return name ? api("POST", "/notes/folders", { name }) : null;
}
// The list of folders to choose from. change(folder id or null) is called with the choice, which can be a folder made here and now.
function folderPicker({ folders, value, max, change, fail, ...attrs }) {
  const s = h("select", { "aria-label": t("Folder"), ...attrs });
  const fill = () => {
    s.replaceChildren(h("option", { value: "" }, t("No folder")), ...[...folders].sort(byName).map(f => h("option", { value: f.id }, f.name)), h("option", { value: "+" }, "+ " + t("New folder")));
    s.value = value ?? "";
  };
  s.onchange = async () => {
    let to = s.value || null;
    if (to === "+") {
      s.value = value ?? ""; // (until it's made)
      try {
        const f = await newFolder(max);
        if (!f) return;
        folders.push(f);
        to = f.id;
      } catch (e) { return fail(e); }
    }
    value = to;
    fill();
    change(to);
  };
  fill();
  return s;
}
// All notes: the folders, then the notes that are in none. Or one folder (folderId).
// again: the same page after a change on it, so without the loading screen and without losing your place.
async function showNotes(id, folderId = null, again = null) {
  if (!again) loading();
  let r;
  try { r = await api("GET", "/notes"); } catch (e) { if (id === renderId) render(t("Notes"), errorCard(e)); return; }
  if (id !== renderId) return;
  const folders = r.folders ? [...r.folders].sort(byName) : null; // (a server from before folders sends none)
  const here = folderId ? folders?.find(f => f.id === folderId) : null;
  if (folderId && !here) return render(t("Notes"), notesBack(), errorCard({ message: t("That folder doesn't exist any more.") }));
  const shown = r.notes.filter(n => (n.folder ?? null) === folderId || !folders);
  const msg = h("p", { class: "form-msg", role: "alert" });
  const failed = e => setMsg(msg, e.message, "err");
  const refresh = focus => { loadSync(); return showNotes(id, folderId, { focus }); };
  const move = async (ids, folder, focus) => {
    setMsg(msg, "");
    try { await api("POST", "/notes/move", { notes: ids, folder }); } catch (e) { return failed(e); }
    announce(t("Note saved"));
    return refresh(focus);
  };
  const add = h("button", { class: "btn btn--sm", type: "button" }, icon("plus"), t("New note"));
  add.onclick = () => r.notes.length >= r.max_notes
    ? setMsg(msg, t("You can have up to {max} notes. Delete one to add another.", { max: r.max_notes }), "err")
    : (location.hash = here ? `#/notes/new/${here.id}` : "#/notes/new");
  // Calculator memory: downloaded notes are kept on the calculator, to read without the internet.
  const mem = r.memory;
  const kb = sectors => sectors * mem.sector_bytes / 1024;
  const size = sectors => kb(sectors) >= 1000 ? `${(kb(sectors) / 1024).toFixed(1)} MB` : `${Math.round(kb(sectors))} KB`;
  const fill = h("span", { class: "membar__fill" });
  const memText = h("span", { class: "membar__text mono small" });
  const bar = h("div", { class: "membar", role: "meter", "aria-label": t("ThinkCalc memory used by downloaded notes"),
                         "aria-valuemin": "0", "aria-valuemax": String(mem.cap_sectors) },
    h("div", { class: "membar__head" }, h("span", { class: "membar__label" }, icon("chip"), t("ThinkCalc memory"), syncSign("notes")), memText),
    h("div", { class: "membar__track" }, fill),
    h("p", { class: "small muted membar__hint" },
      t("Downloaded notes are kept on ThinkCalc, so you can read them without the internet. It takes changes next time it's on Wi-Fi.")));
  const showMem = () => {
    const n = r.notes.filter(x => x.download).length;
    fill.style.width = `${Math.min(100, (mem.used_sectors / mem.cap_sectors) * 100)}%`;
    bar.setAttribute("aria-valuenow", String(mem.used_sectors));
    memText.textContent = t("{size} of {size2} used · Notes downloaded: {n}", { size: size(mem.used_sectors), size2: size(mem.cap_sectors), n });
  };
  const dlButton = n => {
    const b = h("button", { class: "note-dl", type: "button" });
    const show = () => {
      b.replaceChildren(icon(n.download ? "check" : "download"), n.download ? t("On ThinkCalc") : t("Download"));
      b.classList.toggle("is-on", n.download);
      b.setAttribute("aria-pressed", String(n.download));
      b.title = n.download ? t("Takes {size} of ThinkCalc's memory. Click to remove it from ThinkCalc.", { size: size(n.sectors) })
                           : t("Keep it on ThinkCalc ({size})", { size: size(n.sectors) });
    };
    b.onclick = async () => {
      busy(b, true);
      setMsg(msg, "");
      try {
        const x = await api("POST", `/notes/${n.id}/download`, { on: !n.download });
        n.download = x.download;
        n.settings_version = Infinity; // (until the list is read again: not on the calculator yet)
        api("GET", "/notes").then(y => { n.settings_version = y.notes.find(z => z.id === n.id)?.settings_version ?? 0; loadSync(); }).catch(() => {});
        mem.used_sectors = x.memory.used_sectors;
        announce(n.download ? t("{title} downloaded", { title: n.title }) : t("{title} removed from ThinkCalc", { title: n.title }));
      } catch (e) { setMsg(msg, e.message, "err"); }
      busy(b, false);
      show();
      showMem();
    };
    show();
    return b;
  };
  showMem();
  const small = (ic, text, onclick, kind = "btn--ghost") => h("button", { class: `btn ${kind} btn--sm`, type: "button", onclick }, icon(ic), text);
  const addFolder = folders && small("folder", t("New folder"), async () => {
    setMsg(msg, "");
    try { const f = await newFolder(r.max_folder_name); if (f) await refresh(`[data-folder="${f.id}"]`); } catch (e) { failed(e); }
  });
  // The folder's own page: put notes in it, rename it, delete it.
  const others = here ? r.notes.filter(n => n.folder !== here.id) : [];
  const addNotes = here && others.length ? small("folder", t("Add notes"), async () => {
    const ids = await dialog({ title: t("Add notes"), ok: t("Save"),
      pick: others.map(n => ({ value: n.id, label: n.title, hint: folders.find(f => f.id === n.folder)?.name })) });
    if (ids) await move(ids, here.id, "[data-add]");
  }) : null;
  addNotes?.setAttribute("data-add", "");
  const rename = here && small("pencil", t("Rename"), async () => {
    const name = await dialog({ title: t("Rename"), ok: t("Save"), input: { label: t("Name"), value: here.name, max: r.max_folder_name } });
    if (!name || name === here.name) return;
    setMsg(msg, "");
    try { await api("POST", `/notes/folders/${here.id}`, { name }); await refresh("[data-rename]"); } catch (e) { failed(e); }
  });
  rename?.setAttribute("data-rename", "");
  const del = here && small("trash", t("Delete"), async () => {
    if (shown.length && !await dialog({ title: t("Delete this folder?"), text: t("The notes in it aren't deleted."), ok: t("Delete"), danger: true })) return;
    try { await api("POST", `/notes/folders/${here.id}/delete`, {}); location.hash = "#/notes"; } catch (e) { failed(e); }
  }, "btn--danger");
  const y = scrollY;
  render(here ? here.name : t("Notes"),
    here ? h("div", { class: "folder-head" }, notesBack(),
             h("h1", { class: "h1", dir: "auto" }, here.name),
             h("div", { class: "folder-head__actions" }, add, addNotes, rename, del))
      : pageHead(t("Notes"), t("Revision notes"), t("Write notes here and read them on ThinkCalc, under Deck > Revision notes."),
          h("div", { class: "head-side head-side--row", "data-reveal": "" }, addFolder, add)),
    ...(r.notes.length ? [h("div", { class: "card", "data-reveal": "" }, bar)] : []),
    msg,
    !here && folders?.length
      ? h("ul", { class: "folders" }, folders.map(f => {
          const n = r.notes.filter(x => x.folder === f.id).length;
          return h("li", {}, h("a", { class: "folder", href: folderHash(f), "data-folder": f.id, "aria-label": `${f.name}. ${t("Notes")}: ${n}` },
            icon("folder"), h("span", { class: "folder__name", dir: "auto" }, f.name), h("span", { class: "folder__n mono" }, String(n))));
        }))
      : null,
    here || folders?.length ? foldersNote() : null,
    shown.length
      ? h("ul", { class: "chatlist" }, shown.map(n => h("li", { class: "noterow" }, h("a", { class: "chatrow", href: `#/notes/${n.id}` },
          h("div", { class: "chatrow__meta" }, h("span", {}, ago(n.updated)), h("span", {}, "· " + t("{n} characters", { n: fmt(n.chars) })), syncSign("note", { note: n })),
          h("h2", { class: "chatrow__title" }, n.title),
          n.preview ? h("p", { class: "chatrow__preview" }, n.preview) : null,
          icon("chevron-right")),
          h("div", { class: "note-tools" }, dlButton(n), folders && h("span", { class: "note-folder" }, icon("folder"),
            folderPicker({ folders, value: n.folder, max: r.max_folder_name, fail: failed, "data-note": n.id, "aria-label": `${t("Folder")}: ${n.title}`,
                           change: to => move([n.id], to, `[data-note="${n.id}"]`) }))))))
      : here
      ? h("div", { class: "card empty", "data-reveal": "" },
          h("span", { class: "tile__icon" }, icon("folder")),
          h("h2", { class: "h3" }, t("No notes yet")),
          h("p", {}, t("A folder shows on ThinkCalc once there's a note in it.")))
      : r.notes.length || folders?.length ? null
      : h("div", { class: "card empty", "data-reveal": "" },
          h("span", { class: "tile__icon" }, icon("note")),
          h("h2", { class: "h3" }, t("No notes yet")),
          h("p", {}, t("Write your first revision note. It shows up on ThinkCalc under Deck > Revision notes.")),
          h("a", { class: "btn btn--sm", href: "#/notes/new" }, icon("plus"), t("New note"))));
  if (again) {
    scrollTo({ top: y, behavior: "instant" });
    // (A note that has moved out of sight: on to the first thing that's left.)
    (view.querySelector(again.focus) ?? view.querySelector(".note-folder select") ?? view.querySelector(".btn"))?.focus({ preventScroll: true });
  }
}

async function showNote(noteId, id, folderId = null) { // folderId: the folder a new note is written in
  let n = { title: "", body: "", max_chars: 20000 };
  loading();
  try {
    if (noteId !== "new") n = await api("GET", `/notes/${noteId}`);
    else {
      const { folders, max_folder_name } = await api("GET", "/notes");
      n = { ...n, folders, max_folder_name, folder: folders?.some(f => f.id === folderId) ? folderId : null };
    }
  } catch (e) { if (id === renderId) render(t("Note"), notesBack(), errorCard(e)); return; }
  if (id !== renderId) return;
  let savedId = noteId === "new" ? null : noteId;
  const max = n.max_chars || 20000;
  const clean = { title: n.title, body: n.body, folder: n.folder ?? null };
  let folder = clean.folder;
  const newHash = location.hash; // (#/notes/new, or with the folder)
  const back = h("span");
  const showBack = () => back.replaceChildren(notesBack(n.folders?.find(f => f.id === clean.folder)));
  showBack();
  const heading = h("h1", { class: "h2" }, n.title || t("New note"));
  const title = h("input", { class: "input", id: "noteTitle", maxlength: "60", autocomplete: "off", placeholder: t("e.g. Circle theorems") });
  title.value = n.title;
  const body = h("textarea", { class: "input input--area", id: "noteBody", maxlength: String(max), placeholder: t("Type or paste your notes here.") });
  body.value = n.body;
  const count = h("span", { class: "mono small muted" });
  const msg = h("p", { class: "form-msg", role: "status" });
  const save = h("button", { class: "btn btn--xs", type: "submit", form: "noteForm" }, icon("check"), t("Save"));
  const del = h("button", { class: "btn btn--danger btn--xs" + (savedId ? "" : " hidden"), type: "button" }, icon("trash"), t("Delete"));
  const update = () => {
    count.textContent = t("{n} / {n2} characters", { n: fmt(body.value.length), n2: fmt(max) });
    unsaved = title.value !== clean.title || body.value !== clean.body || folder !== clean.folder ? (savedId ? `#/notes/${savedId}` : newHash) : null;
  };
  const form = h("form", { class: "note-editor", id: "noteForm", novalidate: true, "data-reveal": "" },
    h("div", { class: "field" }, h("label", { for: "noteTitle" }, t("Title")), title),
    n.folders ? h("div", { class: "field" }, h("label", { for: "noteFolder" }, t("Folder")),
      folderPicker({ folders: n.folders, value: folder, max: n.max_folder_name, id: "noteFolder", class: "input input--select", "aria-label": null,
                     change: to => { folder = to; setMsg(msg, ""); update(); }, fail: e => setMsg(msg, e.message, "err") })) : null,
    h("div", { class: "field" }, h("label", { for: "noteBody" }, t("Note")), body),
    h("p", { class: "note-hint small" }, t("Plain text. On ThinkCalc, symbols like π, √ and ≤ show as pi, sqrt and <=.")),
    h("div", { class: "note-foot" }, count),
    msg);
  for (const el of [title, body]) el.addEventListener("input", () => { setMsg(msg, ""); update(); });
  // Ctrl+S / Cmd+S saves while the note is open.
  const onKey = e => {
    if (!form.isConnected) return document.removeEventListener("keydown", onKey);
    if (e.key.toLowerCase() === "s" && (e.ctrlKey || e.metaKey) && !$("dialog").open) { e.preventDefault(); form.requestSubmit(); }
  };
  document.addEventListener("keydown", onKey);
  form.onsubmit = async e => {
    e.preventDefault();
    if (!title.value.trim()) { title.focus(); return setMsg(msg, t("Give the note a title."), "err"); }
    busy(save, true);
    try {
      const x = await api("POST", savedId ? `/notes/${savedId}` : "/notes", { title: title.value, body: body.value, ...(n.folders ? { folder } : {}) });
      title.value = x.title;
      clean.title = x.title;
      clean.folder = folder;
      showBack();
      clean.body = body.value;
      if (!savedId) history.replaceState(null, "", `#/notes/${x.id}`);
      savedId = x.id;
      heading.textContent = x.title;
      document.title = `${x.title} · My ThinkCalc Dashboard`;
      del.classList.remove("hidden");
      setMsg(msg, x.taken_off
        ? t("Saved. It's now too big to fit on ThinkCalc with your other downloaded notes, so it was removed from ThinkCalc.")
        : n.download ? t("Saved. ThinkCalc takes it next time it's on Wi-Fi.") : t("Saved. ThinkCalc shows it next time you open Revision notes."), x.taken_off ? "err" : "ok");
      if (x.taken_off) n.download = false;
      loadSync();
      announce(t("Note saved"));
    } catch (err) { setMsg(msg, err.message, "err"); }
    busy(save, false);
    update();
  };
  del.onclick = async () => {
    const yes = await dialog({ title: t("Delete this note?"), text: t("It's deleted for good, here and on ThinkCalc. This can't be undone."), ok: t("Delete"), danger: true });
    if (!yes) return;
    try { await api("POST", `/notes/${savedId}/delete`, {}); unsaved = null; location.hash = clean.folder ? `#/notes/folder/${clean.folder}` : "#/notes"; }
    catch (e) { setMsg(msg, e.message, "err"); }
  };
  update();
  render(n.title || t("New note"),
    h("div", { class: "thread-head", "data-reveal": "" },
      h("div", { class: "thread-head__bar" }, back, h("div", { class: "thread-head__actions" }, syncSign(n.download ? "notes" : "live"), del, save)),
      heading),
    form);
  if (!savedId) title.focus();
}

// ---- Quick prompts (the calculator's "ideas" list: OK in an empty chat box) ----
async function showPrompts(id) {
  loading();
  let r;
  try { r = await api("GET", "/prompts"); } catch (e) { if (id === renderId) render(t("Prompts"), errorCard(e)); return; }
  if (id !== renderId) return;
  const own = x => x.prompts.map(p => x.custom ? { ...p } : { label: t(p.label).slice(0, x.max_label), text: t(p.text) }); // (the standard ones, in your language)
  let rows = own(r);
  let clean = JSON.stringify(rows);
  let custom = r.custom;
  const list = h("ol", { class: "prompts" });
  const preview = h("ol", { class: "prompt-preview__list" });
  const msg = h("p", { class: "form-msg", role: "status" });
  const status = h("span", { class: "chip" });
  const add = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, icon("plus"), t("Add a prompt"));
  const save = h("button", { class: "btn btn--sm", type: "submit", form: "promptsForm" }, icon("check"), t("Save"));
  const reset = h("button", { class: "text-btn", type: "button" }, t("Go back to the standard prompts"));
  const dirty = () => {
    unsaved = JSON.stringify(rows) !== clean ? "#/prompts" : null;
    status.textContent = unsaved ? t("Not saved yet") : custom ? t("Your own prompts") : t("Standard prompts");
    status.classList.toggle("chip--warn", !!unsaved);
    add.disabled = rows.length >= r.max;
    add.title = add.disabled ? t("Up to {max} prompts", { max: r.max }) : "";
    preview.replaceChildren(...rows.map((p, i) => h("li", { class: i === 0 ? "is-sel" : "" }, `${i + 1} ${p.label || "..."}`)));
  };
  const counter = (el, max) => {
    const c = h("span", { class: "prompt__count mono" });
    const upd = () => { c.textContent = `${el.value.length}/${max}`; };
    el.addEventListener("input", upd); upd();
    return c;
  };
  const draw = (focus) => {
    list.replaceChildren(...rows.map((p, i) => {
      const label = h("input", { class: "input", id: `pl${i}`, maxlength: String(r.max_label), autocomplete: "off",
                                 placeholder: t("e.g. Explain step by step") });
      label.value = p.label;
      const text = h("textarea", { class: "input prompt__text", id: `pt${i}`, maxlength: String(r.max_text), rows: "2",
                                   placeholder: t("What goes into the chat box, e.g. Explain that step by step.") });
      text.value = p.text;
      label.addEventListener("input", () => { p.label = label.value; setMsg(msg, ""); dirty(); });
      text.addEventListener("input", () => { p.text = text.value; setMsg(msg, ""); dirty(); });
      const move = (d) => { [rows[i], rows[i + d]] = [rows[i + d], rows[i]]; draw(`${d < 0 ? "up" : "down"}${i + d}`); dirty(); };
      const up = h("button", { class: "icon-btn", type: "button", "aria-label": t("Move prompt {n} up", { n: i + 1 }), id: `up${i}`, disabled: i === 0 }, icon("chevron-up"));
      const down = h("button", { class: "icon-btn", type: "button", "aria-label": t("Move prompt {n} down", { n: i + 1 }), id: `down${i}`, disabled: i === rows.length - 1 }, icon("chevron-down"));
      const del = h("button", { class: "icon-btn icon-btn--danger", type: "button", "aria-label": t("Delete prompt {n}", { n: i + 1 }), disabled: rows.length === 1 }, icon("trash"));
      up.onclick = () => move(-1);
      down.onclick = () => move(1);
      del.onclick = () => { rows.splice(i, 1); draw(); dirty(); announce(t("Prompt removed")); };
      return h("li", { class: "prompt" },
        h("span", { class: "prompt__num mono", "aria-hidden": "true" }, String(i + 1)),
        h("div", { class: "prompt__fields" },
          h("div", { class: "field" }, h("label", { for: `pl${i}` }, t("Name in the list") + " ", counter(label, r.max_label)), label),
          h("div", { class: "field" }, h("label", { for: `pt${i}` }, t("Text it puts in the chat box") + " ", counter(text, r.max_text)), text)),
        h("div", { class: "prompt__tools" }, up, down, del));
    }));
    if (focus) $(focus)?.focus();
  };
  add.onclick = () => {
    if (rows.length >= r.max) return;
    rows.push({ label: "", text: "" });
    draw(`pl${rows.length - 1}`); dirty();
  };
  reset.onclick = async () => {
    const yes = await dialog({ title: t("Use the standard prompts?"), text: t("Your own prompts are replaced by the four standard ones."), ok: t("Use standard") });
    if (!yes) return;
    try {
      const x = await api("POST", "/prompts/reset", {});
      rows = own(x); clean = JSON.stringify(rows); custom = false;
      draw(); dirty(); loadSync();
      setMsg(msg, t("Back to the standard prompts. ThinkCalc takes them next time it's on Wi-Fi."), "ok");
    } catch (e) { setMsg(msg, e.message, "err"); }
  };
  const form = h("form", { class: "prompts-form", id: "promptsForm", novalidate: true },
    list,
    h("div", { class: "prompts-form__foot" }, add, reset),
    msg);
  form.onsubmit = async e => {
    e.preventDefault();
    const bad = rows.findIndex(p => !p.label.trim() || !p.text.trim());
    if (bad >= 0) { $(rows[bad].label.trim() ? `pt${bad}` : `pl${bad}`).focus(); return setMsg(msg, t("Prompt {n} needs a name and some text.", { n: bad + 1 }), "err"); }
    busy(save, true);
    try {
      const x = await api("POST", "/prompts", { prompts: rows });
      rows = x.prompts.map(p => ({ ...p })); clean = JSON.stringify(rows); custom = true;
      draw(); dirty();
      setMsg(msg, t("Saved. ThinkCalc takes them next time it's on Wi-Fi."), "ok");
      loadSync();
      announce(t("Prompts saved"));
    } catch (err) { setMsg(msg, err.message, "err"); }
    busy(save, false);
  };
  const onKey = e => {
    if (!form.isConnected) return document.removeEventListener("keydown", onKey);
    if (e.key.toLowerCase() === "s" && (e.ctrlKey || e.metaKey) && !$("dialog").open) { e.preventDefault(); form.requestSubmit(); }
  };
  document.addEventListener("keydown", onKey);
  draw(); dirty();
  render(t("Prompts"),
    pageHead(t("Prompts"), t("Quick prompts"),
      t("The ideas list on ThinkCalc. In Ask AI, press OK in an empty chat box, then pick one to put its text in the box."),
      h("div", { class: "head-side head-side--row", "data-reveal": "" }, syncSign("prompts"), status, save)),
    h("div", { class: "prompts-layout" },
      h("div", { "data-reveal": "" }, form),
      h("aside", { class: "prompt-preview", "data-reveal": "", "aria-label": t("How it looks on ThinkCalc") },
        h("p", { class: "eyebrow" }, t("On ThinkCalc")),
        h("div", { class: "lcd-panel" }, h("div", { class: "lcd-panel__inner" },
          h("div", { class: "prompt-preview__screen" }, h("div", { class: "prompt-preview__title" }, t("Quick prompts")), preview,
            h("div", { class: "prompt-preview__hint" }, t("OK: put in the box  AC: close"))))),
        h("p", { class: "small muted" }, t("Up to {max} prompts. Symbols like π and √ show as pi and sqrt on ThinkCalc.", { max: r.max })))));
}

// ---- Language: ThinkCalc's menus, its answers, and this dashboard ----
// Each language comes with how its letters look on ThinkCalc as sold ("old") and with the update that adds letters and
// translated menus ("updated"): full = every letter, plain = some accents left off, spelt / roman = in English letters,
// none = not until the update. "firmware" is that update's number once it's out.
const plainText = s => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
async function showLanguage(id) {
  loading();
  let r;
  try { [r] = await Promise.all([api("GET", "/language"), sync ? null : loadSync()]); } catch (e) { if (id === renderId) render(t("Language"), errorCard(e)); return; }
  if (id !== renderId) return;
  // A calculator that has never asked for its settings doesn't have the update.
  const waitsForUpdate = !sync?.devices.length || sync.devices.some(d => d.applied === null);
  const looks = l => { const x = waitsForUpdate ? l.old : l.updated; return x === "spelt" ? "roman" : x; };
  const GROUPS = [
    ["full", t("Every letter"), t("Shown exactly as written.")],
    ["plain", t("Without some accents"), t("A few accented letters show without their accent (ł as l, č as c). ThinkCalc gets every letter with its next update.")],
    ["roman", t("In English letters"), t("ThinkCalc spells the words out in English letters, like “privet” for “привет”.")],
    ["none", t("After the update"), t("Their letters arrive with ThinkCalc's next update. Until your ThinkCalc has it, answers stay in English.")],
  ];
  const note = l => waitsForUpdate && l.old !== "none" && l.old !== "full" && l.updated === "full" ? t("Every letter after the update") : "";
  const msg = h("p", { class: "form-msg", role: "status" });
  const now = h("span", { class: "chip" });
  const list = h("div", { class: "lang-groups" });
  const search = h("input", { class: "input input--pill", type: "search", placeholder: t("Search languages"), "aria-label": t("Search languages"), autocomplete: "off" });
  const nameOf = code => { const l = r.languages.find(x => x.code === code); return l ? languageName(l) : t("Automatic"); };

  const option = (code, name, native, sub) => {
    const radio = h("input", { type: "radio", name: "language", value: code ?? "", id: `l-${code ?? "auto"}` });
    radio.checked = r.language === code;
    radio.onchange = () => choose(code);
    return h("label", { class: "model lang", for: `l-${code ?? "auto"}` }, radio,
      h("span", { class: "model__body" },
        h("span", { class: "model__name" }, name),
        native && native !== name ? h("span", { class: "model__desc", lang: code, dir: "auto" }, native) : null,
        sub ? h("span", { class: "model__price" }, sub) : null));
  };
  const draw = () => {
    now.textContent = t("Now: {name}", { name: nameOf(r.language) });
    const q = plainText(search.value.trim());
    const hit = l => !q || [l.name, l.native, languageName(l)].some(x => plainText(x).includes(q)) || l.code.toLowerCase() === q;
    const parts = [];
    if (!q) parts.push(h("div", { class: "lang-list" },
      option(null, t("Automatic"), null, t("Menus in English. Answers in British English, or usually the language you ask in."))));
    for (const [look, title, text] of GROUPS) {
      const ls = r.languages.filter(l => looks(l) === look && hit(l)).sort((a, b) => languageName(a).localeCompare(languageName(b), locale()));
      if (ls.length) parts.push(h("fieldset", { class: "lang-group" },
        h("legend", { class: "section-title" }, title, h("span", { class: "muted small" }, ` · ${ls.length}`)),
        h("p", { class: "muted small" }, text),
        h("div", { class: "lang-list" }, ...ls.map(l => option(l.code, languageName(l), l.native, note(l))))));
    }
    if (!parts.length) parts.push(h("p", { class: "muted" }, t("No language by that name. Contact us and we'll see if we can add it.")));
    list.replaceChildren(...parts);
  };
  const choose = async code => {
    setMsg(msg, t("Saving..."));
    try {
      const saved = await api("POST", "/language", { language: code });
      r = { ...r, language: saved.language };
      accountLanguage = r.language;
      await useLanguage(r.language ?? browserLanguage()); // this dashboard changes too...
      languageMsg = r.language ? t("Saved. Your answers change from your next question, and ThinkCalc's menus next time it's on Wi-Fi.")
                               : t("Saved. ThinkCalc goes back to choosing the language itself.");
      return route(); // ...so the page is drawn again
    } catch (e) { setMsg(msg, e.message, "err"); }
    draw();
    $(`l-${code ?? "auto"}`)?.focus({ preventScroll: true });
  };
  search.addEventListener("input", draw);
  draw();
  render(t("Language"),
    pageHead(t("Language"), t("Language"),
      t("One choice for everything: ThinkCalc's menus, its answers, and this dashboard. You can also change it on ThinkCalc, under Deck > Settings > Language."),
      h("div", { class: "head-side head-side--row", "data-reveal": "" }, syncSign("language"), now)),
    waitsForUpdate ? h("p", { class: "muted small", "data-reveal": "" }, r.firmware ? t("ThinkCalc's own menus change once it has update {version}: on ThinkCalc, choose Deck > Settings > Check for updates. Answers and this dashboard change straight away.", { version: r.firmware })
      : t("ThinkCalc's own menus change with its next update. Answers and this dashboard change straight away.")) : null,
    h("div", { class: "lang-bar", "data-reveal": "" }, h("div", { class: "search" }, icon("search"), search), msg),
    h("div", { "data-reveal": "" }, list),
    h("p", { class: "muted small lang-foot" }, t("The AI knows widely spoken languages best. In smaller ones, check important answers more carefully.")));
  if (languageMsg) { setMsg(msg, languageMsg, "ok"); announce(languageMsg); languageMsg = ""; $(`l-${r.language ?? "auto"}`)?.focus({ preventScroll: true }); }
}
let languageMsg = "";

// ---- AI models and your own API keys ----
const PROVIDER_SHORT = { anthropic: "Claude", openai: "ChatGPT", google: "Gemini" };
const KEY_WHERE = { anthropic: "Anthropic Console", openai: "OpenAI Platform", google: "Google AI Studio" };
async function showModels(id) {
  loading();
  let r;
  try { r = await api("GET", "/ai"); } catch (e) { if (id === renderId) render(t("AI models"), errorCard(e)); return; }
  if (id !== renderId) return;
  const msg = h("p", { class: "form-msg", role: "status" });
  const keyMsg = h("p", { class: "form-msg", role: "status" });
  const groups = h("div", { class: "models" });
  const keys = h("div", { class: "keys" });
  const current = () => r.model ?? r.standard;
  const priceText = m => m.own ? t("Free with your key") : m.pence < 0.1 ? t("under 0.1p an answer") : t("about {n}p an answer", { n: m.pence < 1 ? m.pence.toFixed(1) : Math.round(m.pence) });

  const drawModels = () => {
    groups.replaceChildren(...r.providers.map(p => {
      const ms = r.models.filter(m => m.provider === p.id);
      return h("fieldset", { class: "model-group" },
        h("legend", {}, PROVIDER_SHORT[p.id], h("span", { class: "muted small" }, " · " + p.name.replace(/ \(.*\)$/, ""))),
        ...ms.map(m => {
          const radio = h("input", { type: "radio", name: "model", value: m.id, id: `m-${m.id}`, disabled: !m.available });
          radio.checked = current() === m.id;
          radio.onchange = () => choose(m);
          return h("label", { class: "model" + (m.available ? "" : " is-off"), for: `m-${m.id}` }, radio,
            h("span", { class: "model__body" },
              h("span", { class: "model__name" }, m.label, m.id === r.standard ? h("span", { class: "chip chip--sm" }, t("Standard")) : null),
              h("span", { class: "model__desc" }, serverText(m.desc)),
              h("span", { class: "model__price mono" }, m.available ? priceText(m) : t("Needs your own {name} key", { name: PROVIDER_SHORT[p.id] }))));
        }));
    }));
  };
  const choose = async m => {
    setMsg(msg, t("Saving..."));
    try {
      r = await api("POST", "/ai/model", { model: m.id === r.standard ? null : m.id });
      drawModels(); drawKeys(); loadSync();
      setMsg(msg, t("{label} answers new chats from now on. Change it for one chat in the chat menu on ThinkCalc (SETTINGS).", { label: m.label }), "ok");
      announce(t("{label} chosen", { label: m.label }));
    } catch (e) { drawModels(); setMsg(msg, e.message, "err"); }
  };

  const drawKeys = () => {
    keys.replaceChildren(...r.providers.map(p => {
      if (p.key) {
        const remove = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, icon("trash"), t("Remove"));
        remove.onclick = async () => {
          const yes = await dialog({ title: t("Remove your {name} key?", { name: PROVIDER_SHORT[p.id] }), danger: true, ok: t("Remove"),
            text: p.company ? t("{name} answers will use your ThinkCalc credit again.", { name: PROVIDER_SHORT[p.id] })
                            : t("{name} models can't be used without a key. Chats using them switch to the standard model.", { name: PROVIDER_SHORT[p.id] }) });
          if (!yes) return;
          busy(remove, true);
          try { r = await api("POST", "/ai/key/delete", { provider: p.id }); drawModels(); drawKeys(); setMsg(keyMsg, t("Key removed."), "ok"); }
          catch (e) { busy(remove, false); setMsg(keyMsg, e.message, "err"); }
        };
        return h("div", { class: "key-card" },
          h("div", { class: "key-card__head" }, icon("key"), h("strong", {}, PROVIDER_SHORT[p.id]),
            h("span", { class: "chip chip--live" }, h("i"), t("Your key"))),
          h("p", { class: "mono key-card__val" }, "•••• " + p.key.last4),
          h("p", { class: "small muted" }, t("Added {date}. {name} answers are free here: {name2} bills you.", { date: new Date(p.key.added).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" }), name: PROVIDER_SHORT[p.id], name2: p.name.split(" ")[0] })),
          remove);
      }
      const input = h("input", { class: "input mono", type: "password", id: `k-${p.id}`, autocomplete: "off", spellcheck: "false",
                                 placeholder: t("Paste your API key") });
      const addBtn = h("button", { class: "btn btn--sm", type: "submit" }, icon("check"), t("Check and save"));
      const form = h("form", { class: "key-card__form", novalidate: true },
        h("label", { class: "label", for: `k-${p.id}` }, t("{name} API key", { name: p.name.split(" ")[0] })), input, addBtn);
      form.onsubmit = async e => {
        e.preventDefault();
        if (!input.value.trim()) { input.focus(); return setMsg(keyMsg, t("Paste the key first."), "err"); }
        busy(addBtn, true); setMsg(keyMsg, t("Checking it with {name}...", { name: p.name.split(" ")[0] }));
        try {
          r = await api("POST", "/ai/key", { provider: p.id, key: input.value.trim() });
          input.value = "";
          drawModels(); drawKeys();
          setMsg(keyMsg, t("Saved. {name} answers now use your key and cost nothing on ThinkCalc.", { name: PROVIDER_SHORT[p.id] }), "ok");
          announce(t("Key saved"));
        } catch (err) { busy(addBtn, false); setMsg(keyMsg, err.message, "err"); }
      };
      return h("div", { class: "key-card" },
        h("div", { class: "key-card__head" }, icon("key"), h("strong", {}, PROVIDER_SHORT[p.id]),
          h("span", { class: "chip" }, p.company ? t("Using ThinkCalc credit") : t("Key needed"))),
        h("p", { class: "small muted" }, t("Create a key in your {name} account, then paste it here.", { name: KEY_WHERE[p.id] })),
        form);
    }));
  };
  drawModels(); drawKeys();
  render(t("AI models"),
    pageHead(t("AI models"), t("AI models"),
      t("Choose which AI answers on ThinkCalc. This is the default for new chats; you can switch one chat to another model in its menu on ThinkCalc."),
      h("div", { class: "head-side", "data-reveal": "" }, h("span", { class: "chip" }, t("Now: {name}", { name: r.models.find(m => m.id === current())?.label ?? "" })))),
    h("section", { class: "models-section", "data-reveal": "", "aria-labelledby": "mh" },
      h("h2", { id: "mh", class: "section-title sync-row" }, t("Default model"), syncSign("model")), groups, msg),
    h("section", { class: "models-section", "data-reveal": "", "aria-labelledby": "kh" },
      h("h2", { id: "kh", class: "section-title sync-row" }, t("Your own API keys"), syncSign("live")),
      h("p", { class: "muted" }, t("Have your own key? Answers with it are free on ThinkCalc: the AI company bills you directly. Keys are checked, stored encrypted, and never shown again (only the last 4 characters).")),
      keys, keyMsg));
}

// ---- Activity ----
async function showActivity(id) {
  loading();
  let a, s;
  try { [a, s] = await Promise.all([api("GET", "/activity"), api("GET", "/summary")]); }
  catch (e) { if (id === renderId) render(t("Activity"), errorCard(e)); return; }
  if (id !== renderId) return;
  const rows = [
    ...a.usage.map(u => ({ at: u.at, kind: "ai", icon: u.photo ? "camera" : "chat",
                           what: (u.photo ? t("Question with a photo") : t("Question")) + (u.model_label ? ` · ${u.model_label}` : ""),
                           who: u.device_id, amount: "−" + pence(u.charged_micro), plus: false })),
    ...a.topups.map(x => ({ at: x.at, kind: "plus", icon: "coin", what: t("Top-up"), who: "", amount: "+" + pounds(x.amount_micro), plus: true })),
    ...s.grants.map(g => ({ at: g.at, kind: "plus", icon: "gift", what: t("Welcome credit"), who: g.device_id, amount: "+" + pounds(g.amount_micro), plus: true })),
  ].sort((x, y) => new Date(y.at) - new Date(x.at));
  render(t("Activity"),
    pageHead(t("Activity"), t("Activity"), t("Your last 100 questions, plus top-ups and credits."),
      h("div", { class: "head-side", "data-reveal": "" }, balanceScreen(s.balance_micro))),
    h("section", { class: "card", "data-reveal": "" }, rows.length
      ? h("div", { class: "table-wrap" }, h("table", { class: "table" },
          h("thead", {}, h("tr", {}, h("th", {}, t("What")), h("th", { class: "hide-sm" }, "ThinkCalc"), h("th", {}, t("When")), h("th", { class: "r" }, t("Amount")))),
          h("tbody", {}, ...rows.map(r => h("tr", {},
            h("td", {}, h("span", { class: "what" }, h("span", { class: "what__icon what__icon--" + r.kind }, icon(r.icon)), r.what)),
            h("td", { class: "hide-sm mono muted small" }, r.who || "—"),
            h("td", { class: "when" }, when(r.at)),
            h("td", { class: "r num" + (r.plus ? " plus" : "") }, r.amount))))))
      : h("div", { class: "empty" }, h("span", { class: "tile__icon" }, icon("pulse")), h("h2", { class: "h3" }, t("Nothing yet")),
          h("p", {}, t("Questions you ask the AI on ThinkCalc, top-ups and credits show up here.")))));
}

// Start. Sign-in details in the address ("#access_token=…", from old Supabase emails) are never used: a link like that
// could sign someone in to an account that isn't theirs. The address is just cleaned.
(async () => {
  try { session = JSON.parse(localStorage.getItem("deck_session") || "null"); } catch { session = null; }
  // The language first, so nothing shows in English and then changes. (Not for long: a slow connection gets the page anyway.)
  const asked = session ? api("GET", "/sync-status").then(s => { sync = s; accountLanguage = s.chosen; }).catch(() => { accountLanguage = null; }) : null;
  await Promise.race([asked, new Promise(r => setTimeout(r, 2500))]);
  await useLanguage((session && accountLanguage) || browserLanguage());
  if (/access_token=/.test(location.hash)) history.replaceState(null, "", location.pathname);
  if (shopReturn) {
    route();
    busy($("shopBtn"), true);
    try { await shopFinish(shopReturn); }
    catch (err) { setMsg($("shopMsg"), err.message, "err"); }
    busy($("shopBtn"), false);
  } else if (location.hash.includes("error_description")) {
    const e = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname);
    setTimeout(() => setMsg($("shopMsg"), e.get("error_description") || t("That link didn't work."), "err"), 0);
  }
  route();
})();
