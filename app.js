"use strict";
// My ThinkCalc (my.thinkcalc.co.uk): sign in / create an account, link a calculator, balance and
// top-ups, each calculator's Deck passcode (see it, change it, its history), chats, revision notes and activity.
// Plain JavaScript; talks to the "web" edge function with the signed-in user's token.
// Looks: style.css (the store's design system). Pixel screens: lcd/lcd.js (the store's LCD engine).

const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.DECK_CONFIG;
const $ = id => document.getElementById(id);
const AI = "ChatGPT";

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
  if (!res.ok) throw new Error(json.msg || json.error_description || json.message || `Error ${res.status}`);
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
  async signIn(email, password) { saveSession(fromTokens(await authCall("POST", "/token?grant_type=password", { email, password }))); },
  async signUp(email, password) {
    const r = await authCall("POST", "/signup?redirect_to=" + encodeURIComponent(location.origin + "/"), { email, password });
    if (r.access_token) { saveSession(fromTokens(r)); return "in"; }
    // Email already registered: Supabase sends no email and returns a stand-in user with no identities.
    const ids = (r.user ?? r).identities;
    if (Array.isArray(ids) && ids.length === 0) return "exists";
    return "confirm";
  },
  async recover(email) { await authCall("POST", "/recover?redirect_to=" + encodeURIComponent(location.origin + "/"), { email }); },
  async setPassword(password) { await authCall("PUT", "/user", { password }, await accessToken()); },
  async signOut() { const t = session?.access_token; saveSession(null); if (t) authCall("POST", "/logout", null, t).catch(() => {}); },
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
  if (q.get("error")) throw new Error(q.get("error") === "access_denied" ? "Sign-in was cancelled." : "That sign-in didn't work. Try again.");
  if (!saved || !q.get("code") || q.get("state") !== saved.state) throw new Error("That sign-in link has expired. Try again.");
  const res = await fetch(SUPABASE_URL + "/functions/v1/shopify-login", {
    method: "POST", headers: { apikey: SUPABASE_ANON_KEY, "content-type": "application/json" },
    body: JSON.stringify({ code: q.get("code"), code_verifier: saved.verifier, nonce: saved.nonce }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(json.message || "That sign-in didn't work. Try again.");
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
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M10 10h4v4h-4zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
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
const when = s => s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";
const ago = secs => {
  const d = Date.now() / 1000 - secs;
  if (d < 60) return "just now";
  if (d < 3600) return Math.floor(d / 60) + "m ago";
  if (d < 86400) return Math.floor(d / 3600) + "h ago";
  if (d < 7 * 86400) return Math.floor(d / 86400) + "d ago";
  return new Date(secs * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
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
  if (!res.ok) throw new Error(json.message || `Error ${res.status}`);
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
const balanceScreen = micro => { const a = pounds(micro); return lcdScreen("credit", Math.max(112, a.length * 18 + 4), 44, { amount: a, label: "BALANCE" }, `Balance: ${a}`); };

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
function dialog({ title, text, ok = "OK", danger = false, input = null }) {
  return new Promise(resolve => {
    const dlg = $("dialog");
    const field = input ? h("input", { class: "input", id: "dialogInput", maxlength: String(input.max || 80), autocomplete: "off" }) : null;
    if (field) field.value = input.value || "";
    let result = input ? null : false;
    const okBtn = h("button", { class: "btn btn--sm" + (danger ? " btn--danger-solid" : ""), type: "submit" }, ok);
    const cancel = h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: () => dlg.close() }, "Cancel");
    const form = h("form", { class: "card" },
      h("h2", { class: "h3", id: "dialogTitle" }, title),
      text ? h("p", {}, text) : null,
      field ? h("div", { class: "field" }, h("label", { for: "dialogInput" }, input.label), field) : null,
      h("div", { class: "dialog__actions" }, cancel, okBtn));
    form.addEventListener("submit", e => {
      e.preventDefault();
      if (field && !field.value.trim()) return field.focus();
      result = field ? field.value.trim() : true;
      dlg.close();
    });
    dlg.setAttribute("aria-labelledby", "dialogTitle");
    dlg.replaceChildren(form);
    dlg.addEventListener("close", () => resolve(result), { once: true });
    dlg.showModal();
    (field || (danger ? cancel : okBtn)).focus();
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
// Signing in
// ---------------------------------------------------------------------------
let signUp = false;
function setTab(up) {
  signUp = up;
  $("tabIn").setAttribute("aria-selected", String(!up));
  $("tabUp").setAttribute("aria-selected", String(up));
  $("authTitle").textContent = up ? "Create your account" : "Welcome back";
  $("authSub").textContent = up ? "One account holds the balance, chats and passcode for every ThinkCalc you own."
                                : "Sign in with the email you used for your ThinkCalc.";
  $("authBtn").textContent = up ? "Create account" : "Sign in";
  $("password").autocomplete = up ? "new-password" : "current-password";
  $("pwHint").hidden = !up;
  $("forgot").classList.toggle("hidden", up);
  setMsg($("authMsg"), "");
}
$("shopBtn").onclick = async () => {
  busy($("shopBtn"), true);
  try { await shopSignIn(); } catch (err) { busy($("shopBtn"), false); setMsg($("shopMsg"), err.message, "err"); }
};
$("tabIn").onclick = () => setTab(false);
$("tabUp").onclick = () => setTab(true);
$("authForm").onsubmit = async e => {
  e.preventDefault();
  const email = $("email").value.trim(), password = $("password").value;
  if (!/^\S+@\S+\.\S+$/.test(email)) { $("email").focus(); return setMsg($("authMsg"), "Type your email address.", "err"); }
  if (password.length < (signUp ? 8 : 1)) { $("password").focus(); return setMsg($("authMsg"), signUp ? "Use at least 8 characters for your password." : "Type your password.", "err"); }
  busy($("authBtn"), true);
  try {
    if (signUp) {
      const r = await sb.signUp(email, password);
      if (r === "exists") {
        setTab(false); // switch to Sign in, keeping the email typed in
        setMsg($("authMsg"), "This email already has an account. Sign in instead, or use Forgot password?", "err");
      } else if (r === "confirm")
        setMsg($("authMsg"), "Check your email: click the link in it to confirm your account.", "ok");
    } else await sb.signIn(email, password);
    route();
  } catch (err) { setMsg($("authMsg"), err.message, "err"); }
  busy($("authBtn"), false);
};
$("forgot").onclick = async () => {
  const email = $("email").value.trim();
  if (!email) { $("email").focus(); return setMsg($("authMsg"), "Type your email first, then press Forgot password? again.", "err"); }
  try {
    await sb.recover(email);
    setMsg($("authMsg"), "Check your email for a link to choose a new password.", "ok");
  } catch (err) { setMsg($("authMsg"), err.message, "err"); }
};
$("resetForm").onsubmit = async e => {
  e.preventDefault();
  if ($("newPassword").value.length < 8) return setMsg($("resetMsg"), "Use at least 8 characters.", "err");
  try { await sb.setPassword($("newPassword").value); }
  catch (err) { return setMsg($("resetMsg"), err.message, "err"); }
  resetting = false;
  route();
};
for (const b of document.querySelectorAll("[data-signout]")) b.onclick = async () => { await sb.signOut(); history.replaceState(null, "", location.pathname); route(); };

let resetting = false;

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
const view = $("view");
let renderId = 0; // a newer page replaces an older one still loading

function showSection(id) {
  for (const s of ["authView", "resetView", "app"]) $(s).classList.toggle("hidden", s !== id);
  reveal($(id));
}
function setNav(page) {
  for (const a of document.querySelectorAll("[data-nav] a"))
    a.dataset.page === page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
}
function render(title, ...kids) {
  document.title = title ? `${title} · My ThinkCalc Dashboard` : "My ThinkCalc Dashboard";
  view.replaceChildren(...kids);
  reveal(view);
}
function loading() {
  view.replaceChildren(h("div", { class: "skeleton", "aria-label": "Loading", role: "status" }, h("div"), h("div")));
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
    h("h2", { class: "h3" }, "Something went wrong"),
    h("p", { class: "form-msg form-msg--err" }, e.message || String(e)),
    h("div", {}, h("button", { class: "btn btn--ghost btn--sm", type: "button", onclick: () => route() }, "Try again")));
}

function route() {
  unsaved = null;
  const inside = !!session && !resetting;
  for (const n of document.querySelectorAll("[data-nav]")) n.classList.toggle("hidden", !inside);
  document.body.classList.toggle("is-app", inside);
  $("who").classList.toggle("hidden", !inside);
  $("guest").classList.toggle("hidden", inside);
  if (resetting) { document.title = "New password · My ThinkCalc Dashboard"; return showSection("resetView"); }
  if (!session) {
    const code = pendingCode();
    $("codeNote").classList.toggle("hidden", !code);
    if (code) $("codeNote").replaceChildren(icon("link"),
      h("span", {}, "Sign in or create an account to link your calculator: ", h("b", {}, code)));
    document.title = "Sign in · My ThinkCalc Dashboard";
    return showSection("authView");
  }
  const email = session.user?.email ?? "";
  for (const e of document.querySelectorAll("[data-email]")) { e.textContent = email; e.title = email; }
  for (const e of document.querySelectorAll("[data-avatar]")) e.textContent = (email[0] || "?").toUpperCase();
  showSection("app");
  const [, page, arg] = (location.hash || "#/overview").split("/");
  const id = ++renderId;
  if (page === "chats" && arg) { setNav("chats"); return showChat(arg, id); }
  if (page === "chats") { setNav("chats"); return showChats(id); }
  if (page === "notes" && arg) { setNav("notes"); return showNote(arg, id); }
  if (page === "notes") { setNav("notes"); return showNotes(id); }
  if (page === "prompts") { setNav("prompts"); return showPrompts(id); }
  if (page === "models") { setNav("models"); return showModels(id); }
  if (page === "activity") { setNav("activity"); return showActivity(id); }
  setNav("overview");
  return showOverview(id);
}
// Leaving a note with unsaved changes asks first (the address has already changed: it is put back while asking).
let unsaved = null; // the open note's address while it has unsaved changes
addEventListener("hashchange", async () => {
  if (unsaved && location.hash !== unsaved) {
    const to = location.hash;
    history.replaceState(null, "", unsaved);
    const leave = await dialog({ title: "Leave without saving?", text: "Your changes to this note will be lost.", ok: "Leave", danger: true });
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
  try { s = await api("GET", "/summary"); } catch (e) { if (id === renderId) render("Overview", errorCard(e)); return; }
  if (id !== renderId) return;
  const n = s.devices.length;
  const tiles = [];
  if (topupResult) tiles.push(topupNote(topupResult));
  if (!n || pendingCode()) tiles.push(linkTile(!n));
  tiles.push(balanceTile(s), weekTile(s));
  for (const d of s.devices) tiles.push(deviceTile(d, n === 1));
  if (n && !pendingCode()) tiles.push(linkTile(false));
  render("Overview",
    pageHead("Overview", n ? "Your ThinkCalc" : "Welcome to ThinkCalc",
      n > 1 ? `${n} calculators on this account, sharing one balance.` : n ? "Your balance, chats and passcode, all in one place."
        : "Link your calculator to start asking. Your balance, chats and passcode all live here."),
    h("div", { class: "bento" }, ...tiles));
  // After paying, Stripe's confirmation can land a moment later: look again once.
  if (topupResult === "done") setTimeout(() => { if (id === renderId) route(); }, 4000);
  topupResult = null;
}

function topupNote(result) {
  const done = result === "done";
  return h("div", { class: "card tile tile--12", role: "status", "data-reveal": "" },
    h("div", { class: "tile__title" },
      h("span", { class: "tile__icon" }, icon(done ? "check" : "coin")),
      h("div", {}, h("h2", { class: "h4" }, done ? "Payment received. Thank you!" : "Top-up cancelled"),
        h("span", { class: "tile__sub" }, done ? "Your balance updates in a few seconds." : "You weren't charged."))));
}

function linkTile(first) {
  const input = h("input", { class: "input input--code", id: "linkCode", maxlength: "9", placeholder: "ABCD-2345", autocomplete: "off",
                             autocapitalize: "characters", spellcheck: "false", "aria-describedby": "linkMsg" });
  input.value = pendingCode();
  const msg = h("p", { class: "form-msg", id: "linkMsg", role: "status" });
  const btn = h("button", { class: "btn btn--block", type: "submit" }, icon("link"), "Link calculator");
  input.addEventListener("input", () => {
    const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    input.value = v.length > 4 ? v.slice(0, 4) + "-" + v.slice(4) : v;
  });
  const form = h("form", { class: "link-form" },
    h("label", { class: "label", for: "linkCode" }, "Link code"), input, btn, msg);
  form.onsubmit = async e => {
    e.preventDefault();
    if (input.value.replace("-", "").length !== 8) return setMsg(msg, "The code has 8 letters and numbers, like ABCD-2345.", "err");
    busy(btn, true);
    try {
      const r = await api("POST", "/link", { code: input.value });
      sessionStorage.removeItem("deck_code");
      setMsg(msg, `Linked ${r.device_id}.` + (r.starter_granted ? " £5 of welcome credit is on your balance." : ""), "ok");
      announce(msg.textContent);
      setTimeout(route, 1600);
    } catch (err) { setMsg(msg, err.message, "err"); busy(btn, false); }
  };
  const copy = h("div", { style: "display:grid;gap:20px" },
    h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon(first ? "spark" : "plus")),
      h("div", {}, h("h2", { class: "h3" }, first ? "Link your calculator" : "Link another calculator"),
        h("span", { class: "tile__sub" }, first ? "Takes about a minute." : "It shares this balance."))),
    first ? h("ol", { class: "steps" },
      h("li", {}, h("span", {}, "Switch the calculator on and connect it to Wi-Fi. It shows a link code and a QR code.")),
      h("li", {}, h("span", {}, "Scan the QR code with your phone, or type the code here.")),
      h("li", {}, h("span", {}, "Choose a Deck passcode on the calculator. Then ", h("span", { class: "keycap keycap--shift" }, "SHIFT"),
        h("span", { class: "keycap keycap--ok" }, "OK"), ` opens Ask ${AI}.`))) : null);
  return h("section", { class: "card tile tile--12", "data-reveal": "" }, h("div", { class: "link-grid" }, copy, form));
}

function balanceTile(s) {
  const msg = h("p", { class: "form-msg", role: "status" });
  const amounts = h("div", { class: "amounts" });
  for (const a of s.topup_amounts_gbp) {
    const label = "£" + (a % 1 ? a.toFixed(2) : String(a));
    const b = h("button", { class: "amount", type: "button", disabled: !s.payments, "aria-label": `Add ${label} to your balance` },
      h("b", {}, label), h("span", {}, "Add to balance"));
    b.onclick = async () => {
      b.classList.add("is-loading");
      setMsg(msg, "Opening secure checkout…");
      try { location.href = (await api("POST", "/topup", { amount_pence: Math.round(a * 100) })).url; }
      catch (e) { setMsg(msg, e.message, "err"); b.classList.remove("is-loading"); }
    };
    amounts.appendChild(b);
  }
  return h("section", { class: "card tile tile--7", "data-reveal": "" },
    h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("coin")),
      h("div", {}, h("h2", { class: "h3" }, "Balance"), h("span", { class: "tile__sub" }, `Pay as you go for Ask ${AI}. No subscription.`))),
    h("div", { class: "balance__screen" }, balanceScreen(s.balance_micro)),
    h("div", { class: "stat-row" },
      h("div", { class: "stat" }, h("span", {}, "Spent this month"), h("b", {}, money(s.spent_month_micro))),
      h("div", { class: "stat" }, h("span", {}, "Questions this month"), h("b", {}, String(s.questions_month)))),
    h("hr"),
    h("div", { style: "display:grid;gap:12px" },
      h("h3", { class: "h4" }, "Top up"),
      amounts,
      s.payments ? msg : h("p", { class: "form-msg muted" }, "Top-ups aren't switched on yet.")));
}

function weekTile(s) {
  const vals = s.week_micro.map(Number);
  const max = Math.max(...vals, 0), total = vals.reduce((a, b) => a + b, 0);
  const today = new Date();
  const cols = vals.map((v, i) => {
    const d = new Date(today); d.setDate(today.getDate() - (vals.length - 1 - i));
    const day = d.toLocaleDateString("en-GB", { weekday: "short" });
    const pct = max ? Math.max(3, Math.round(v / max * 100)) : 3;
    return h("div", { class: "chart__col" + (i === vals.length - 1 ? " is-today" : ""), title: `${day}: ${pence(v)}` },
      h("div", { class: "chart__track" }, h("div", { class: "chart__bar" + (v ? "" : " is-zero"), style: `height:${pct}%;--i:${i}` })),
      h("div", { class: "chart__day" }, day.slice(0, 2)));
  });
  return h("section", { class: "card tile tile--5 tile--week", "data-reveal": "" },
    h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("pulse")),
      h("div", {}, h("h2", { class: "h3" }, "Last 7 days"), h("span", { class: "tile__sub" }, "What your questions cost each day"))),
    h("div", { class: "chart", role: "img", "aria-label": `Spending over the last 7 days: ${vals.map(pence).join(", ")}` }, ...cols),
    h("div", { class: "stat-row" },
      h("div", { class: "stat" }, h("span", {}, "This week"), h("b", {}, total ? money(total) : "£0.00")),
      h("div", { class: "stat" }, h("span", {}, "Most in a day"), h("b", {}, max ? money(max) : "—"))));
}

function deviceTile(d, only) {
  const msg = h("p", { class: "form-msg", role: "status" });
  const digits = h("div", { class: "pass__digits" });
  let shown = false, data = null;
  const drawDigits = () => {
    if (shown && data && !data.current) { digits.className = "pass__digits pass__digits--empty"; digits.replaceChildren("Not set yet. Choose one on the calculator."); return; }
    digits.className = "pass__digits";
    const code = shown && data?.current ? data.current.passcode : "";
    digits.replaceChildren(...Array.from({ length: code ? code.length : 4 }, (_, i) =>
      code ? h("span", { class: "pass__digit" }, code[i]) : h("span", { class: "pass__digit pass__digit--dot" })));
    digits.setAttribute("aria-label", code ? `Passcode ${code.split("").join(" ")}` : "Passcode hidden");
  };
  drawDigits();
  const load = async () => (data = await api("GET", `/devices/${d.id}/passcode`));
  const showBtn = h("button", { class: "btn btn--ghost btn--xs", type: "button", "aria-pressed": "false" }, icon("eye"), "Show");
  showBtn.onclick = async () => {
    try {
      if (!shown) { busy(showBtn, true); await load(); }
      shown = !shown;
      showBtn.replaceChildren(icon(shown ? "eye-off" : "eye"), shown ? "Hide" : "Show");
      showBtn.setAttribute("aria-pressed", String(shown));
      drawDigits();
      announce(digits.getAttribute("aria-label") || "");
    } catch (e) { setMsg(msg, e.message, "err"); }
    busy(showBtn, false);
  };
  const newPass = h("input", { class: "input input--pin", inputmode: "numeric", maxlength: "8", placeholder: "New passcode", autocomplete: "off",
                               "aria-label": `New Deck passcode for ${d.id}` });
  newPass.addEventListener("input", () => { newPass.value = newPass.value.replace(/\D/g, "").slice(0, 8); });
  const saveBtn = h("button", { class: "btn btn--sm", type: "submit" }, "Change");
  const histBody = h("div", { style: "padding-top:6px" });
  const hist = h("details", { class: "acc" }, h("summary", {}, "Passcode history", icon("chevron-down")), histBody);
  async function renderHistory() {
    if (!data) await load();
    const rows = data.history.map(x => {
      const cell = h("span", { class: "mono" }, "••••");
      const b = h("button", { class: "btn btn--ghost btn--xs", type: "button" }, "Show");
      b.onclick = () => { const on = cell.textContent.startsWith("•"); cell.textContent = on ? x.passcode : "••••"; b.textContent = on ? "Hide" : "Show"; };
      return h("tr", {}, h("td", { class: "when" }, when(x.at)), h("td", {}, x.set_by === "website" ? "Website" : "Calculator"),
                         h("td", {}, cell), h("td", { class: "r" }, b));
    });
    histBody.replaceChildren(rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "table table--compact" },
      h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Changed on"), h("th", {}, "Passcode"), h("th", { class: "r" }, h("span", { class: "sr-only" }, "Show")))),
      h("tbody", {}, ...rows))) : h("p", { class: "muted small" }, "No passcode set yet."));
  }
  hist.addEventListener("toggle", () => { if (hist.open) renderHistory().catch(e => setMsg(msg, e.message, "err")); });
  const form = h("form", { class: "input-row" }, newPass, saveBtn);
  form.onsubmit = async e => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(newPass.value)) return setMsg(msg, "Use 4 to 8 digits.", "err");
    busy(saveBtn, true);
    try {
      await api("POST", `/devices/${d.id}/passcode`, { passcode: newPass.value });
      setMsg(msg, "Changed. The calculator picks it up next time it's online.", "ok");
      newPass.value = "";
      await load();
      drawDigits();
      if (hist.open) await renderHistory();
    } catch (err) { setMsg(msg, err.message, "err"); }
    busy(saveBtn, false);
  };
  const unlink = h("button", { class: "btn btn--danger btn--xs", type: "button" }, icon("unlink"), "Unlink");
  unlink.onclick = async () => {
    const yes = await dialog({ title: `Unlink ${d.id}?`, ok: "Unlink", danger: true,
      text: `It can't use Ask ${AI} until it's linked to an account again. Your chats and balance stay here.` });
    if (!yes) return;
    busy(unlink, true);
    try { await api("POST", "/unlink", { device_id: d.id }); route(); } catch (e) { setMsg(msg, e.message, "err"); busy(unlink, false); }
  };
  const recent = d.last_seen_at && Date.now() - new Date(d.last_seen_at) < 15 * 60e3;
  return h("section", { class: "card tile " + (only ? "tile--12" : "tile--6"), "data-reveal": "" },
    h("div", { class: "tile__top" },
      h("div", { class: "tile__title" }, h("span", { class: "tile__icon" }, icon("calc")),
        h("div", {}, h("h2", { class: "device__id" }, d.id), h("span", { class: "tile__sub" }, "Last online " + when(d.last_seen_at)))),
      h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
        h("span", { class: "chip" + (recent ? " chip--live" : "") }, h("i"), recent ? "Online" : "Offline"),
        d.firmware_version ? h("span", { class: "chip" }, "v" + d.firmware_version) : null)),
    h("div", { class: "pass" },
      h("div", { class: "pass__row" },
        h("div", { class: "pass__label" }, h("h3", { class: "h4" }, "Deck passcode"),
          h("span", { class: "tile__sub" }, d.passcode_at ? "Set " + when(d.passcode_at) : `Opens Ask ${AI} on the calculator`)),
        showBtn),
      digits, form, msg, hist),
    h("div", { class: "device__foot" },
      h("span", { class: "tile__sub" }, "Forgot the passcode on the calculator? It's always here."),
      unlink));
}

// ---- Chats ----
let chatQuery = "";
async function showChats(id) {
  const search = h("input", { class: "input input--pill", type: "search", placeholder: "Search chat titles", "aria-label": "Search chat titles" });
  search.value = chatQuery;
  const list = h("ul", { class: "chatlist", "aria-live": "polite" });
  const moreBtn = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, "Load more");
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
            c.pinned ? h("span", { class: "pin" }, icon("pin"), "Pinned") : null,
            h("span", {}, ago(c.updated)), c.spent_micro ? h("span", {}, "· " + pence(c.spent_micro)) : null),
          h("h2", { class: "chatrow__title" }, c.title),
          c.preview ? h("p", { class: "chatrow__preview" }, c.preview) : null,
          icon("chevron-right"))));
      if (!list.children.length) list.appendChild(h("li", {}, h("div", { class: "card empty" },
        h("span", { class: "tile__icon" }, icon(chatQuery ? "search" : "chat")),
        h("h2", { class: "h3" }, chatQuery ? "No chats with that in the title" : "No chats yet"),
        h("p", {}, chatQuery ? "Try another word." : `Ask ${AI} something on your calculator and it shows up here.`))));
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
  render("Chats",
    pageHead("Chats", "Your chats", `Everything you've asked ${AI} on your calculators.`),
    h("div", { class: "chats-tools", "data-reveal": "" }, h("div", { class: "search" }, icon("search"), search)),
    list, more, msg);
  load(true);
}

async function showChat(chatId, id) {
  loading();
  let r;
  try { r = await api("GET", `/chats/${chatId}/messages`); } catch (e) { if (id === renderId) render("Chat", backLink(), errorCard(e)); return; }
  if (id !== renderId) return;
  const thread = h("div", { class: "thread" });
  const msg = h("p", { class: "form-msg thread-msg", role: "alert" });
  let first = r.messages[0]?.id;
  function bubble(m) {
    const user = m.role === "user";
    const b = h("div", { class: "bubble " + (user ? "bubble--user" : "bubble--ai") });
    const body = h("div");
    const meta = h("div", { class: "bubble__meta" }, when(m.at) + (m.cost_micro != null ? " · " + pence(m.cost_micro) : ""));
    // "(photo 2)" labels become buttons that show the photo.
    for (const p of m.text.split(/(\(photo(?: \d{1,2})?\))/)) {
      const mm = p.match(/^\((photo(?: \d{1,2})?)\)$/);
      if (!mm) { body.appendChild(document.createTextNode(p)); continue; }
      const link = h("button", { class: "photo-link", type: "button", title: "Show the photo" }, icon("camera"), mm[1].replace("photo", "Photo"));
      link.onclick = async () => {
        if (link.dataset.done) return;
        link.dataset.done = "1";
        busy(link, true);
        try {
          const ph = await api("GET", `/chats/${chatId}/photo?name=${encodeURIComponent(mm[1])}`);
          b.insertBefore(h("img", { class: "photo", alt: `${mm[1]} sent from the calculator`, src: "data:image/jpeg;base64," + ph.data }), meta);
        } catch (e) { b.insertBefore(h("div", { class: "bubble__meta" }, e.message), meta); link.dataset.done = ""; }
        busy(link, false);
      };
      body.appendChild(link);
    }
    b.append(h("div", { class: "bubble__who" }, user ? "You" : AI), body, meta);
    return b;
  }
  const olderBtn = h("button", { class: "btn btn--ghost btn--xs", type: "button" }, "Earlier messages");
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
  const rename = h("button", { class: "btn btn--ghost btn--xs", type: "button" }, icon("pencil"), "Rename");
  rename.onclick = async () => {
    const t = await dialog({ title: "Rename chat", ok: "Save", input: { label: "Name", value: title.textContent, max: 80 } });
    if (!t) return;
    try { const x = await api("POST", `/chats/${chatId}/title`, { title: t }); title.textContent = x.title; document.title = `${x.title} · My ThinkCalc Dashboard`; }
    catch (e) { setMsg(msg, e.message, "err"); }
  };
  const del = h("button", { class: "btn btn--danger btn--xs", type: "button" }, icon("trash"), "Delete");
  del.onclick = async () => {
    const yes = await dialog({ title: "Delete this chat?", text: "The chat and its photos are deleted for good. This can't be undone.", ok: "Delete", danger: true });
    if (!yes) return;
    try { await api("POST", `/chats/${chatId}/delete`, {}); location.hash = "#/chats"; } catch (e) { setMsg(msg, e.message, "err"); }
  };
  render(r.title,
    h("div", { class: "thread-head", "data-reveal": "" },
      h("div", { class: "thread-head__bar" }, backLink(), h("div", { class: "thread-head__actions" }, rename, del)),
      title,
      h("div", { class: "thread-head__meta" },
        h("span", { class: "chip" }, r.style === "detailed" ? "Detailed answers" : "Short answers"),
        h("span", { class: "chip" }, "Cost so far " + pence(r.spent_micro)))),
    thread, msg);
}
const backLink = () => h("a", { class: "link-arrow", href: "#/chats" }, icon("chevron-left"), "All chats");

// ---- Revision notes (written here, read on the calculator: Deck > Revision notes) ----
const fmt = n => Number(n).toLocaleString("en-GB");
const notesBack = () => h("a", { class: "link-arrow", href: "#/notes" }, icon("chevron-left"), "All notes");
async function showNotes(id) {
  loading();
  let r;
  try { r = await api("GET", "/notes"); } catch (e) { if (id === renderId) render("Notes", errorCard(e)); return; }
  if (id !== renderId) return;
  const msg = h("p", { class: "form-msg", role: "alert" });
  const add = h("button", { class: "btn btn--sm", type: "button" }, icon("plus"), "New note");
  add.onclick = () => r.notes.length >= r.max_notes
    ? setMsg(msg, `You can have up to ${r.max_notes} notes. Delete one to add another.`, "err")
    : (location.hash = "#/notes/new");
  // Calculator memory: downloaded notes are kept on the calculator, to read without the internet.
  const mem = r.memory;
  const kb = sectors => sectors * mem.sector_bytes / 1024;
  const size = sectors => kb(sectors) >= 1000 ? `${(kb(sectors) / 1024).toFixed(1)} MB` : `${Math.round(kb(sectors))} KB`;
  const fill = h("span", { class: "membar__fill" });
  const memText = h("span", { class: "membar__text mono small" });
  const bar = h("div", { class: "membar", role: "meter", "aria-label": "Calculator memory used by downloaded notes",
                         "aria-valuemin": "0", "aria-valuemax": String(mem.cap_sectors) },
    h("div", { class: "membar__head" }, h("span", { class: "membar__label" }, icon("chip"), "Calculator memory"), memText),
    h("div", { class: "membar__track" }, fill),
    h("p", { class: "small muted membar__hint" },
      "Downloaded notes are kept on your calculator, so you can read them without the internet. It updates them next time it's online."));
  const showMem = () => {
    const n = r.notes.filter(x => x.download).length;
    fill.style.width = `${Math.min(100, (mem.used_sectors / mem.cap_sectors) * 100)}%`;
    bar.setAttribute("aria-valuenow", String(mem.used_sectors));
    memText.textContent = `${size(mem.used_sectors)} of ${size(mem.cap_sectors)} used · ${n} ${n === 1 ? "note" : "notes"} downloaded`;
  };
  const dlButton = n => {
    const b = h("button", { class: "note-dl", type: "button" });
    const show = () => {
      b.replaceChildren(icon(n.download ? "check" : "download"), n.download ? "On calculator" : "Download");
      b.classList.toggle("is-on", n.download);
      b.setAttribute("aria-pressed", String(n.download));
      b.title = n.download ? `Takes ${size(n.sectors)} of calculator memory. Click to remove it from the calculator.`
                           : `Keep it on the calculator (${size(n.sectors)})`;
    };
    b.onclick = async () => {
      busy(b, true);
      setMsg(msg, "");
      try {
        const x = await api("POST", `/notes/${n.id}/download`, { on: !n.download });
        n.download = x.download;
        mem.used_sectors = x.memory.used_sectors;
        announce(n.download ? `${n.title} downloaded` : `${n.title} removed from the calculator`);
      } catch (e) { setMsg(msg, e.message, "err"); }
      busy(b, false);
      show();
      showMem();
    };
    show();
    return b;
  };
  showMem();
  render("Notes",
    pageHead("Notes", "Revision notes", "Write notes here and read them on your calculator, under Deck > Revision notes.",
      h("div", { class: "head-side", "data-reveal": "" }, add)),
    ...(r.notes.length ? [h("div", { class: "card", "data-reveal": "" }, bar)] : []),
    msg,
    r.notes.length
      ? h("ul", { class: "chatlist" }, r.notes.map(n => h("li", { class: "noterow" }, h("a", { class: "chatrow", href: `#/notes/${n.id}` },
          h("div", { class: "chatrow__meta" }, h("span", {}, ago(n.updated)), h("span", {}, `· ${fmt(n.chars)} characters`)),
          h("h2", { class: "chatrow__title" }, n.title),
          n.preview ? h("p", { class: "chatrow__preview" }, n.preview) : null,
          icon("chevron-right")), dlButton(n))))
      : h("div", { class: "card empty", "data-reveal": "" },
          h("span", { class: "tile__icon" }, icon("note")),
          h("h2", { class: "h3" }, "No notes yet"),
          h("p", {}, "Write your first revision note. It shows up on your calculator under Deck > Revision notes."),
          h("a", { class: "btn btn--sm", href: "#/notes/new" }, icon("plus"), "New note")));
}

async function showNote(noteId, id) {
  let n = { title: "", body: "", max_chars: 20000 };
  if (noteId !== "new") {
    loading();
    try { n = await api("GET", `/notes/${noteId}`); } catch (e) { if (id === renderId) render("Note", notesBack(), errorCard(e)); return; }
    if (id !== renderId) return;
  }
  let savedId = noteId === "new" ? null : noteId;
  const max = n.max_chars || 20000;
  const clean = { title: n.title, body: n.body };
  const heading = h("h1", { class: "h2" }, n.title || "New note");
  const title = h("input", { class: "input", id: "noteTitle", maxlength: "60", autocomplete: "off", placeholder: "e.g. Circle theorems" });
  title.value = n.title;
  const body = h("textarea", { class: "input input--area", id: "noteBody", maxlength: String(max), placeholder: "Type or paste your notes here." });
  body.value = n.body;
  const count = h("span", { class: "mono small muted" });
  const msg = h("p", { class: "form-msg", role: "status" });
  const save = h("button", { class: "btn btn--xs", type: "submit", form: "noteForm" }, icon("check"), "Save");
  const del = h("button", { class: "btn btn--danger btn--xs" + (savedId ? "" : " hidden"), type: "button" }, icon("trash"), "Delete");
  const update = () => {
    count.textContent = `${fmt(body.value.length)} / ${fmt(max)} characters`;
    unsaved = title.value !== clean.title || body.value !== clean.body ? `#/notes/${savedId ?? "new"}` : null;
  };
  const form = h("form", { class: "note-editor", id: "noteForm", novalidate: true, "data-reveal": "" },
    h("div", { class: "field" }, h("label", { for: "noteTitle" }, "Title"), title),
    h("div", { class: "field" }, h("label", { for: "noteBody" }, "Note"), body),
    h("p", { class: "note-hint small" }, "Plain text. On the calculator, symbols like π, √ and ≤ show as pi, sqrt and <=."),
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
    if (!title.value.trim()) { title.focus(); return setMsg(msg, "Give the note a title.", "err"); }
    busy(save, true);
    try {
      const x = await api("POST", savedId ? `/notes/${savedId}` : "/notes", { title: title.value, body: body.value });
      title.value = x.title;
      clean.title = x.title;
      clean.body = body.value;
      if (!savedId) history.replaceState(null, "", `#/notes/${x.id}`);
      savedId = x.id;
      heading.textContent = x.title;
      document.title = `${x.title} · My ThinkCalc Dashboard`;
      del.classList.remove("hidden");
      setMsg(msg, x.taken_off
        ? "Saved. It's now too big to fit on the calculator with your other downloaded notes, so it was removed from the calculator."
        : "Saved. Your calculator shows it next time you open Revision notes.", x.taken_off ? "err" : "ok");
      announce("Note saved");
    } catch (err) { setMsg(msg, err.message, "err"); }
    busy(save, false);
    update();
  };
  del.onclick = async () => {
    const yes = await dialog({ title: "Delete this note?", text: "It's deleted for good, here and on your calculator. This can't be undone.", ok: "Delete", danger: true });
    if (!yes) return;
    try { await api("POST", `/notes/${savedId}/delete`, {}); unsaved = null; location.hash = "#/notes"; }
    catch (e) { setMsg(msg, e.message, "err"); }
  };
  update();
  render(n.title || "New note",
    h("div", { class: "thread-head", "data-reveal": "" },
      h("div", { class: "thread-head__bar" }, notesBack(), h("div", { class: "thread-head__actions" }, del, save)),
      heading),
    form);
  if (!savedId) title.focus();
}

// ---- Quick prompts (the calculator's "ideas" list: OK in an empty chat box) ----
async function showPrompts(id) {
  loading();
  let r;
  try { r = await api("GET", "/prompts"); } catch (e) { if (id === renderId) render("Prompts", errorCard(e)); return; }
  if (id !== renderId) return;
  let rows = r.prompts.map(p => ({ ...p }));
  let clean = JSON.stringify(rows);
  let custom = r.custom;
  const list = h("ol", { class: "prompts" });
  const preview = h("ol", { class: "prompt-preview__list" });
  const msg = h("p", { class: "form-msg", role: "status" });
  const status = h("span", { class: "chip" });
  const add = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, icon("plus"), "Add a prompt");
  const save = h("button", { class: "btn btn--sm", type: "submit", form: "promptsForm" }, icon("check"), "Save");
  const reset = h("button", { class: "text-btn", type: "button" }, "Go back to the standard prompts");
  const dirty = () => {
    unsaved = JSON.stringify(rows) !== clean ? "#/prompts" : null;
    status.textContent = unsaved ? "Not saved yet" : custom ? "Your own prompts" : "Standard prompts";
    status.classList.toggle("chip--warn", !!unsaved);
    add.disabled = rows.length >= r.max;
    add.title = add.disabled ? `Up to ${r.max} prompts` : "";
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
                                 placeholder: "e.g. Explain step by step" });
      label.value = p.label;
      const text = h("textarea", { class: "input prompt__text", id: `pt${i}`, maxlength: String(r.max_text), rows: "2",
                                   placeholder: "What goes into the chat box, e.g. Explain that step by step." });
      text.value = p.text;
      label.addEventListener("input", () => { p.label = label.value; setMsg(msg, ""); dirty(); });
      text.addEventListener("input", () => { p.text = text.value; setMsg(msg, ""); dirty(); });
      const move = (d) => { [rows[i], rows[i + d]] = [rows[i + d], rows[i]]; draw(`${d < 0 ? "up" : "down"}${i + d}`); dirty(); };
      const up = h("button", { class: "icon-btn", type: "button", "aria-label": `Move prompt ${i + 1} up`, id: `up${i}`, disabled: i === 0 }, icon("chevron-up"));
      const down = h("button", { class: "icon-btn", type: "button", "aria-label": `Move prompt ${i + 1} down`, id: `down${i}`, disabled: i === rows.length - 1 }, icon("chevron-down"));
      const del = h("button", { class: "icon-btn icon-btn--danger", type: "button", "aria-label": `Delete prompt ${i + 1}`, disabled: rows.length === 1 }, icon("trash"));
      up.onclick = () => move(-1);
      down.onclick = () => move(1);
      del.onclick = () => { rows.splice(i, 1); draw(); dirty(); announce("Prompt removed"); };
      return h("li", { class: "prompt" },
        h("span", { class: "prompt__num mono", "aria-hidden": "true" }, String(i + 1)),
        h("div", { class: "prompt__fields" },
          h("div", { class: "field" }, h("label", { for: `pl${i}` }, "Name in the list ", counter(label, r.max_label)), label),
          h("div", { class: "field" }, h("label", { for: `pt${i}` }, "Text it puts in the chat box ", counter(text, r.max_text)), text)),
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
    const yes = await dialog({ title: "Use the standard prompts?", text: "Your own prompts are replaced by the four standard ones.", ok: "Use standard" });
    if (!yes) return;
    try {
      const x = await api("POST", "/prompts/reset", {});
      rows = x.prompts.map(p => ({ ...p })); clean = JSON.stringify(rows); custom = false;
      draw(); dirty();
      setMsg(msg, "Back to the standard prompts. Your calculator picks them up next time you open Ask ChatGPT.", "ok");
    } catch (e) { setMsg(msg, e.message, "err"); }
  };
  const form = h("form", { class: "prompts-form", id: "promptsForm", novalidate: true },
    list,
    h("div", { class: "prompts-form__foot" }, add, reset),
    msg);
  form.onsubmit = async e => {
    e.preventDefault();
    const bad = rows.findIndex(p => !p.label.trim() || !p.text.trim());
    if (bad >= 0) { $(rows[bad].label.trim() ? `pt${bad}` : `pl${bad}`).focus(); return setMsg(msg, `Prompt ${bad + 1} needs a name and some text.`, "err"); }
    busy(save, true);
    try {
      const x = await api("POST", "/prompts", { prompts: rows });
      rows = x.prompts.map(p => ({ ...p })); clean = JSON.stringify(rows); custom = true;
      draw(); dirty();
      setMsg(msg, "Saved. Your calculator picks them up next time you open Ask ChatGPT.", "ok");
      announce("Prompts saved");
    } catch (err) { setMsg(msg, err.message, "err"); }
    busy(save, false);
  };
  const onKey = e => {
    if (!form.isConnected) return document.removeEventListener("keydown", onKey);
    if (e.key.toLowerCase() === "s" && (e.ctrlKey || e.metaKey) && !$("dialog").open) { e.preventDefault(); form.requestSubmit(); }
  };
  document.addEventListener("keydown", onKey);
  draw(); dirty();
  render("Prompts",
    pageHead("Prompts", "Quick prompts",
      "The ideas list on your calculator. In Ask ChatGPT, press OK in an empty chat box, then pick one to put its text in the box.",
      h("div", { class: "head-side head-side--row", "data-reveal": "" }, status, save)),
    h("div", { class: "prompts-layout" },
      h("div", { "data-reveal": "" }, form),
      h("aside", { class: "prompt-preview", "data-reveal": "", "aria-label": "How it looks on the calculator" },
        h("p", { class: "eyebrow" }, "On your calculator"),
        h("div", { class: "lcd-panel" }, h("div", { class: "lcd-panel__inner" },
          h("div", { class: "prompt-preview__screen" }, h("div", { class: "prompt-preview__title" }, "Quick prompts"), preview,
            h("div", { class: "prompt-preview__hint" }, "OK: put in the box  AC: close")))),
        h("p", { class: "small muted" }, `Up to ${r.max} prompts. Symbols like π and √ show as pi and sqrt on the calculator.`))));
}

// ---- AI models and your own API keys ----
const PROVIDER_SHORT = { anthropic: "Claude", openai: "ChatGPT", google: "Gemini" };
const KEY_WHERE = { anthropic: "your Anthropic Console account", openai: "your OpenAI platform account", google: "Google AI Studio" };
async function showModels(id) {
  loading();
  let r;
  try { r = await api("GET", "/ai"); } catch (e) { if (id === renderId) render("AI models", errorCard(e)); return; }
  if (id !== renderId) return;
  const msg = h("p", { class: "form-msg", role: "status" });
  const keyMsg = h("p", { class: "form-msg", role: "status" });
  const groups = h("div", { class: "models" });
  const keys = h("div", { class: "keys" });
  const current = () => r.model ?? r.standard;
  const priceText = m => m.own ? "Free with your key" : m.pence < 0.1 ? "under 0.1p an answer" : `about ${m.pence < 1 ? m.pence.toFixed(1) : Math.round(m.pence)}p an answer`;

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
              h("span", { class: "model__name" }, m.label, m.id === r.standard ? h("span", { class: "chip chip--sm" }, "Standard") : null),
              h("span", { class: "model__desc" }, m.desc),
              h("span", { class: "model__price mono" }, m.available ? priceText(m) : `Needs your own ${PROVIDER_SHORT[p.id]} key`)));
        }));
    }));
  };
  const choose = async m => {
    setMsg(msg, "Saving...");
    try {
      r = await api("POST", "/ai/model", { model: m.id === r.standard ? null : m.id });
      drawModels(); drawKeys();
      setMsg(msg, `${m.label} answers new chats from now on. Change it for one chat in the chat menu on the calculator (SETTINGS).`, "ok");
      announce(`${m.label} chosen`);
    } catch (e) { drawModels(); setMsg(msg, e.message, "err"); }
  };

  const drawKeys = () => {
    keys.replaceChildren(...r.providers.map(p => {
      if (p.key) {
        const remove = h("button", { class: "btn btn--ghost btn--sm", type: "button" }, icon("trash"), "Remove");
        remove.onclick = async () => {
          const yes = await dialog({ title: `Remove your ${PROVIDER_SHORT[p.id]} key?`, danger: true, ok: "Remove",
            text: p.company ? `${PROVIDER_SHORT[p.id]} answers will use your ThinkCalc credit again.`
                            : `${PROVIDER_SHORT[p.id]} models can't be used without a key. Chats using them switch to the standard model.` });
          if (!yes) return;
          busy(remove, true);
          try { r = await api("POST", "/ai/key/delete", { provider: p.id }); drawModels(); drawKeys(); setMsg(keyMsg, "Key removed.", "ok"); }
          catch (e) { busy(remove, false); setMsg(keyMsg, e.message, "err"); }
        };
        return h("div", { class: "key-card" },
          h("div", { class: "key-card__head" }, icon("key"), h("strong", {}, PROVIDER_SHORT[p.id]),
            h("span", { class: "chip chip--live" }, h("i"), "Your key")),
          h("p", { class: "mono key-card__val" }, "•••• " + p.key.last4),
          h("p", { class: "small muted" }, `Added ${new Date(p.key.added).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}. ${PROVIDER_SHORT[p.id]} answers are free here: ${p.name.split(" ")[0]} bills you.`),
          remove);
      }
      const input = h("input", { class: "input mono", type: "password", id: `k-${p.id}`, autocomplete: "off", spellcheck: "false",
                                 placeholder: "Paste your API key" });
      const addBtn = h("button", { class: "btn btn--sm", type: "submit" }, icon("check"), "Check and save");
      const form = h("form", { class: "key-card__form", novalidate: true },
        h("label", { class: "label", for: `k-${p.id}` }, `${p.name.split(" ")[0]} API key`), input, addBtn);
      form.onsubmit = async e => {
        e.preventDefault();
        if (!input.value.trim()) { input.focus(); return setMsg(keyMsg, "Paste the key first.", "err"); }
        busy(addBtn, true); setMsg(keyMsg, `Checking it with ${p.name.split(" ")[0]}...`);
        try {
          r = await api("POST", "/ai/key", { provider: p.id, key: input.value.trim() });
          input.value = "";
          drawModels(); drawKeys();
          setMsg(keyMsg, `Saved. ${PROVIDER_SHORT[p.id]} answers now use your key and cost nothing on ThinkCalc.`, "ok");
          announce("Key saved");
        } catch (err) { busy(addBtn, false); setMsg(keyMsg, err.message, "err"); }
      };
      return h("div", { class: "key-card" },
        h("div", { class: "key-card__head" }, icon("key"), h("strong", {}, PROVIDER_SHORT[p.id]),
          h("span", { class: "chip" }, p.company ? "Using ThinkCalc credit" : "Key needed")),
        h("p", { class: "small muted" }, `Create a key in ${KEY_WHERE[p.id]}, then paste it here.`),
        form);
    }));
  };
  drawModels(); drawKeys();
  render("AI models",
    pageHead("AI models", "AI models",
      "Choose which AI answers on your calculator. This is the default for new chats; you can switch one chat to another model in its menu on the calculator.",
      h("div", { class: "head-side", "data-reveal": "" }, h("span", { class: "chip" }, "Now: " + (r.models.find(m => m.id === current())?.label ?? "")))),
    h("section", { class: "models-section", "data-reveal": "", "aria-labelledby": "mh" },
      h("h2", { id: "mh", class: "section-title" }, "Default model"), groups, msg),
    h("section", { class: "models-section", "data-reveal": "", "aria-labelledby": "kh" },
      h("h2", { id: "kh", class: "section-title" }, "Your own API keys"),
      h("p", { class: "muted" }, "Have your own key? Answers with it are free on ThinkCalc: the AI company bills you directly. Keys are checked, stored encrypted, and never shown again (only the last 4 characters)."),
      keys, keyMsg));
}

// ---- Activity ----
async function showActivity(id) {
  loading();
  let a, s;
  try { [a, s] = await Promise.all([api("GET", "/activity"), api("GET", "/summary")]); }
  catch (e) { if (id === renderId) render("Activity", errorCard(e)); return; }
  if (id !== renderId) return;
  const rows = [
    ...a.usage.map(u => ({ at: u.at, kind: "ai", icon: u.photo ? "camera" : "chat",
                           what: (u.photo ? "Question with a photo" : "Question") + (u.model_label ? ` · ${u.model_label}` : ""),
                           who: u.device_id, amount: "−" + pence(u.charged_micro), plus: false })),
    ...a.topups.map(t => ({ at: t.at, kind: "plus", icon: "coin", what: "Top-up", who: "", amount: "+" + pounds(t.amount_micro), plus: true })),
    ...s.grants.map(g => ({ at: g.at, kind: "plus", icon: "gift", what: "Welcome credit", who: g.device_id, amount: "+" + pounds(g.amount_micro), plus: true })),
  ].sort((x, y) => new Date(y.at) - new Date(x.at));
  render("Activity",
    pageHead("Activity", "Activity", "Your last 100 questions, plus top-ups and credits.",
      h("div", { class: "head-side", "data-reveal": "" }, balanceScreen(s.balance_micro))),
    h("section", { class: "card", "data-reveal": "" }, rows.length
      ? h("div", { class: "table-wrap" }, h("table", { class: "table" },
          h("thead", {}, h("tr", {}, h("th", {}, "What"), h("th", { class: "hide-sm" }, "Calculator"), h("th", {}, "When"), h("th", { class: "r" }, "Amount"))),
          h("tbody", {}, ...rows.map(r => h("tr", {},
            h("td", {}, h("span", { class: "what" }, h("span", { class: "what__icon what__icon--" + r.kind }, icon(r.icon)), r.what)),
            h("td", { class: "hide-sm mono muted small" }, r.who || "—"),
            h("td", { class: "when" }, when(r.at)),
            h("td", { class: "r num" + (r.plus ? " plus" : "") }, r.amount))))))
      : h("div", { class: "empty" }, h("span", { class: "tile__icon" }, icon("pulse")), h("h2", { class: "h3" }, "Nothing yet"),
          h("p", {}, `Questions you ask ${AI} on your calculator, top-ups and credits show up here.`))));
}

// Start: a link from a sign-up / password email lands here with the tokens after "#".
(async () => {
  try { session = JSON.parse(localStorage.getItem("deck_session") || "null"); } catch { session = null; }
  const frag = new URLSearchParams(location.hash.startsWith("#access_token") ? location.hash.slice(1) : "");
  if (frag.get("access_token")) {
    const s = fromTokens({ access_token: frag.get("access_token"), refresh_token: frag.get("refresh_token"), expires_in: frag.get("expires_in") });
    try { const u = await authCall("GET", "/user", null, s.access_token); s.user = { id: u.id, email: u.email }; } catch {}
    saveSession(s);
    resetting = frag.get("type") === "recovery";
    history.replaceState(null, "", location.pathname + "#/overview");
  } else if (shopReturn) {
    route();
    busy($("shopBtn"), true);
    try { await shopFinish(shopReturn); }
    catch (err) { setMsg($("shopMsg"), err.message, "err"); }
    busy($("shopBtn"), false);
  } else if (location.hash.includes("error_description")) {
    const e = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname);
    setTimeout(() => setMsg($("authMsg"), e.get("error_description") || "That link didn't work.", "err"), 0);
  }
  route();
})();
