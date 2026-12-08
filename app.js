"use strict";
// The Deck account website: sign in / create an account, link a calculator, balance and top-ups,
// each calculator's Deck passcode (see it, change it, its history), chats, and activity.
// Plain JavaScript; talks to the "web" edge function with the signed-in user's token.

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
const pounds = micro => "£" + (Number(micro) / 1e6).toFixed(2);
function pence(micro) {
  const p = Number(micro) / 1e4;
  if (p < 0.01) return "<0.01p";
  if (p < 10) return p.toFixed(2) + "p";
  if (p < 100) return p.toFixed(1) + "p";
  return pounds(micro);
}
const when = s => s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";
const ago = secs => {
  const d = Date.now() / 1000 - secs;
  if (d < 60) return "now";
  if (d < 3600) return Math.floor(d / 60) + "m";
  if (d < 86400) return Math.floor(d / 3600) + "h";
  if (d < 7 * 86400) return Math.floor(d / 86400) + "d";
  return new Date(secs * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
function setMsg(el, text, kind) { el.textContent = text || ""; el.className = "msg" + (kind ? " " + kind : ""); }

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

// A link code from the calculator's QR code (…/link?code=ABCD-2345) is kept until it's used.
(() => {
  const q = new URLSearchParams(location.search);
  // The calculator's QR code opens /L/ABCD2345 (hosts that send every path to this page).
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

// ---------------------------------------------------------------------------
// Signing in
// ---------------------------------------------------------------------------
let signUp = false;
function setTab(up) {
  signUp = up;
  $("tabIn").classList.toggle("on", !up);
  $("tabUp").classList.toggle("on", up);
  $("authBtn").textContent = up ? "Create account" : "Sign in";
  $("password").autocomplete = up ? "new-password" : "current-password";
  $("forgot").classList.toggle("hidden", up);
  setMsg($("authMsg"), "");
}
$("tabIn").onclick = () => setTab(false);
$("tabUp").onclick = () => setTab(true);
$("authForm").onsubmit = async e => {
  e.preventDefault();
  const email = $("email").value.trim(), password = $("password").value;
  $("authBtn").disabled = true;
  try {
    if (signUp) {
      const r = await sb.signUp(email, password);
      if (r === "exists") {
        setTab(false); // switch to Sign in, keeping the email typed in
        setMsg($("authMsg"), "This email already has an account. Sign in instead (or use Forgot password?).", "bad");
      } else if (r === "confirm")
        setMsg($("authMsg"), "Check your email: click the link in it to confirm your account.", "ok");
    } else await sb.signIn(email, password);
    route();
  } catch (err) { setMsg($("authMsg"), err.message, "bad"); }
  $("authBtn").disabled = false;
};
$("forgot").onclick = async e => {
  e.preventDefault();
  const email = $("email").value.trim();
  if (!email) return setMsg($("authMsg"), "Type your email first.", "bad");
  try {
    await sb.recover(email);
    setMsg($("authMsg"), "Check your email for a link to choose a new password.", "ok");
  } catch (err) { setMsg($("authMsg"), err.message, "bad"); }
};
$("resetForm").onsubmit = async e => {
  e.preventDefault();
  try { await sb.setPassword($("newPassword").value); }
  catch (err) { return setMsg($("resetMsg"), err.message, "bad"); }
  resetting = false;
  route();
};
$("signOut").onclick = async () => { await sb.signOut(); route(); };

let resetting = false;

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
function show(id) {
  for (const el of document.querySelectorAll(".page, #authView, #resetView")) el.classList.add("hidden");
  $(id).classList.remove("hidden");
  const page = id === "chat" ? "chats" : id;
  for (const a of document.querySelectorAll("#nav a")) a.classList.toggle("on", a.dataset.page === page);
}

function route() {
  const inside = !!session && !resetting;
  $("nav").classList.toggle("hidden", !inside);
  $("who").classList.toggle("hidden", !inside);
  if (resetting) return show("resetView");
  if (!session) {
    $("codeNote").textContent = pendingCode()
      ? `Sign in or create an account to link your calculator (code ${pendingCode()}).` : "";
    return show("authView");
  }
  $("whoEmail").textContent = session.user?.email ?? "";
  const [, page, arg] = (location.hash || "#/overview").split("/");
  if (page === "chats" && arg) return showChat(arg);
  if (page === "chats") return showChats();
  if (page === "activity") return showActivity();
  return showOverview();
}
window.addEventListener("hashchange", route);

function errorBox(target, e) {
  target.replaceChildren(h("div", { class: "card" }, h("p", { class: "msg bad" }, e.message || String(e))));
}

// ---- Overview: link, balance, calculators (with their Deck passcode) ----
async function showOverview() {
  const box = $("overview");
  show("overview");
  let s;
  try { s = await api("GET", "/summary"); } catch (e) { return errorBox(box, e); }
  const parts = [h("h1", {}, "Overview"), h("p", { class: "sub" }, "Your balance is shared by all your calculators.")];
  if (!s.devices.length || pendingCode()) parts.push(linkCard(!s.devices.length));
  parts.push(h("div", { class: "grid2" }, balanceCard(s), weekCard(s)));
  for (const d of s.devices) parts.push(deviceCard(d));
  if (s.devices.length && !pendingCode()) parts.push(linkCard(false));
  box.replaceChildren(...parts);
}

function linkCard(first) {
  const input = h("input", { class: "code", maxlength: "9", placeholder: "ABCD-2345", autocomplete: "off", spellcheck: "false" });
  input.value = pendingCode();
  const msg = h("div", { class: "msg" });
  const btn = h("button", {}, "Link");
  input.addEventListener("input", () => {
    const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    input.value = v.length > 4 ? v.slice(0, 4) + "-" + v.slice(4) : v;
  });
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const r = await api("POST", "/link", { code: input.value });
      sessionStorage.removeItem("deck_code");
      setMsg(msg, `Linked ${r.device_id}.` + (r.starter_granted ? " £5 of welcome credit added to your account." : ""), "ok");
      setTimeout(route, 1500);
    } catch (e) { setMsg(msg, e.message, "bad"); btn.disabled = false; }
  };
  return h("section", { class: "card" },
    h("h2", {}, first ? "Link your calculator" : "Link another calculator"),
    first ? h("ol", { class: "steps muted" },
      h("li", {}, "Switch the calculator on. It shows a code (and a QR code for your phone)."),
      h("li", {}, "Type the code here. Then set your Deck passcode on the calculator.")) : null,
    h("div", { class: "row", style: "margin-top:12px" }, input, btn), msg);
}

function balanceCard(s) {
  const msg = h("div", { class: "msg" });
  const amounts = h("div", { class: "amounts" });
  for (const a of s.topup_amounts_gbp) {
    const b = h("button", {}, "Add £" + a.toFixed(2));
    b.onclick = async () => {
      b.disabled = true;
      try { location.href = (await api("POST", "/topup", { amount_pence: Math.round(a * 100) })).url; }
      catch (e) { setMsg(msg, e.message, "bad"); b.disabled = false; }
    };
    if (!s.payments) b.disabled = true;
    amounts.appendChild(b);
  }
  return h("section", { class: "card" },
    h("h2", {}, "Balance"),
    h("div", { class: "balance" }, pounds(s.balance_micro)),
    h("div", { class: "muted" }, `This month: ${s.spent_month_micro < 1e6 ? pence(s.spent_month_micro) : pounds(s.spent_month_micro)} on ${s.questions_month} question${s.questions_month === 1 ? "" : "s"}`),
    amounts,
    s.payments ? msg : h("div", { class: "msg muted" }, "Top-ups aren't switched on yet."));
}

function weekCard(s) {
  const max = Math.max(...s.week_micro, 0);
  const days = [];
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today); d.setDate(today.getDate() - i);
    days.push(d.toLocaleDateString("en-GB", { weekday: "short" }).slice(0, 2));
  }
  return h("section", { class: "card" },
    h("h2", {}, "Last 7 days"),
    h("div", { class: "chart" }, ...s.week_micro.map(v =>
      h("div", { class: "bar" + (v ? "" : " zero"), title: pence(v), style: `height:${max ? Math.max(2, Math.round(v / max * 100)) : 2}%` }))),
    h("div", { class: "chart-days" }, ...days.map(d => h("div", {}, d))),
    h("div", { class: "muted", style: "margin-top:8px" }, max ? `Most in a day: ${pence(max)}` : "Nothing spent this week."));
}

function deviceCard(d) {
  const msg = h("div", { class: "msg" });
  const pass = h("div", { class: "pass" }, "••••");
  let shown = false, data = null;
  const showBtn = h("button", { class: "ghost small" }, "Show");
  const load = async () => (data = await api("GET", `/devices/${d.id}/passcode`));
  showBtn.onclick = async () => {
    try {
      if (!shown) {
        await load();
        pass.textContent = data.current ? data.current.passcode : "(not set yet)";
      } else pass.textContent = "••••";
      shown = !shown;
      showBtn.textContent = shown ? "Hide" : "Show";
    } catch (e) { setMsg(msg, e.message, "bad"); }
  };
  const newPass = h("input", { class: "pin", inputmode: "numeric", maxlength: "8", placeholder: "new", autocomplete: "off" });
  newPass.addEventListener("input", () => { newPass.value = newPass.value.replace(/\D/g, "").slice(0, 8); });
  const saveBtn = h("button", { class: "small" }, "Change");
  saveBtn.onclick = async () => {
    if (!/^\d{4,8}$/.test(newPass.value)) return setMsg(msg, "Use 4 to 8 digits.", "bad");
    saveBtn.disabled = true;
    try {
      await api("POST", `/devices/${d.id}/passcode`, { passcode: newPass.value });
      setMsg(msg, "Changed. The calculator picks it up next time it's online (the lock screen checks).", "ok");
      newPass.value = "";
      await load();
      if (shown) pass.textContent = data.current.passcode;
      renderHistory();
    } catch (e) { setMsg(msg, e.message, "bad"); }
    saveBtn.disabled = false;
  };
  const hist = h("details", {}, h("summary", { class: "muted" }, "Passcode history"));
  const histBody = h("div");
  hist.appendChild(histBody);
  async function renderHistory() {
    if (!data) await load();
    const rows = data.history.map(x => {
      const cell = h("span", { class: "mono" }, "••••");
      const b = h("button", { class: "ghost small" }, "Show");
      b.onclick = () => { const on = cell.textContent.startsWith("•"); cell.textContent = on ? x.passcode : "••••"; b.textContent = on ? "Hide" : "Show"; };
      return h("tr", {}, h("td", {}, when(x.at)), h("td", {}, x.set_by === "website" ? "Website" : "Calculator"),
                         h("td", {}, cell), h("td", { class: "r" }, b));
    });
    histBody.replaceChildren(rows.length ? h("table", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Changed on"),
      h("th", {}, "Passcode"), h("th", { class: "r" }, "")), ...rows) : h("p", { class: "muted" }, "No passcode set yet."));
  }
  hist.addEventListener("toggle", () => { if (hist.open) renderHistory().catch(e => setMsg(msg, e.message, "bad")); });
  const unlink = h("button", { class: "danger small" }, "Unlink");
  unlink.onclick = async () => {
    if (!confirm(`Unlink ${d.id}?\n\nIt can't be used until it's linked to an account again. Your chats and balance stay here.`)) return;
    try { await api("POST", "/unlink", { device_id: d.id }); route(); } catch (e) { setMsg(msg, e.message, "bad"); }
  };
  return h("section", { class: "card" },
    h("div", { class: "device-head" }, h("span", { class: "device-id" }, d.id),
      h("span", { class: "muted" }, "Last used " + when(d.last_seen_at) + (d.firmware_version ? " · v" + d.firmware_version : ""))),
    h("div", { class: "passbox" },
      h("div", { class: "muted" }, "Deck passcode" + (d.passcode_at ? " · set " + when(d.passcode_at) : "")),
      h("div", { class: "row", style: "justify-content:space-between" }, pass, showBtn),
      h("div", { class: "row", style: "margin-top:10px" }, newPass, saveBtn),
      hist),
    msg,
    h("div", { class: "row", style: "margin-top:14px" }, unlink));
}

// ---- Chats ----
let chatQuery = "";
async function showChats() {
  const box = $("chats");
  show("chats");
  const search = h("input", { type: "search", placeholder: "Search titles", value: chatQuery });
  const list = h("ul", { class: "chatlist" });
  const more = h("button", { class: "ghost hidden", style: "margin-top:12px" }, "Load more");
  const msg = h("div", { class: "msg" });
  let next = null, timer = 0;
  async function load(reset) {
    const qs = new URLSearchParams({ limit: "20" });
    if (chatQuery) qs.set("q", chatQuery);
    if (!reset && next) qs.set("cursor", next);
    try {
      const r = await api("GET", "/chats?" + qs);
      if (reset) list.replaceChildren();
      for (const c of r.chats)
        list.appendChild(h("li", {}, h("a", { href: `#/chats/${c.id}` },
          h("div", { class: "t" }, h("span", {}, c.pinned ? h("span", { class: "pinmark", title: "Pinned" }, "📌") : null, c.title),
            h("span", { class: "when" }, ago(c.updated) + (c.spent_micro ? " · " + pence(c.spent_micro) : ""))),
          h("div", { class: "p" }, c.preview || " "))));
      if (!list.children.length) list.appendChild(h("li", { class: "muted", style: "padding:12px 4px" },
        chatQuery ? "No chats with that in the title." : "No chats yet. Ask ChatGPT something on the calculator."));
      next = r.next;
      more.classList.toggle("hidden", !r.more);
    } catch (e) { setMsg(msg, e.message, "bad"); }
  }
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { chatQuery = search.value.trim(); next = null; load(true); }, 300);
  });
  more.onclick = () => load(false);
  box.replaceChildren(h("h1", {}, "Chats"), h("p", { class: "sub" }, "Everything you've asked on your calculators."),
    h("div", { class: "card" }, search, list, more, msg));
  load(true);
}

async function showChat(id) {
  const box = $("chat");
  show("chat");
  box.replaceChildren(h("p", { class: "muted" }, "Loading..."));
  let r;
  try { r = await api("GET", `/chats/${id}/messages`); } catch (e) { return errorBox(box, e); }
  const thread = h("div", { class: "thread" });
  const msg = h("div", { class: "msg" });
  let older = r.older, first = r.messages[0]?.id;
  const olderBtn = h("button", { class: "ghost small" + (older ? "" : " hidden") }, "Earlier messages");
  function bubble(m) {
    const b = h("div", { class: "bubble " + (m.role === "user" ? "user" : "ai") });
    // "(photo 2)" labels become links that show the photo.
    const parts = m.text.split(/(\(photo(?: \d{1,2})?\))/);
    for (const p of parts) {
      const mm = p.match(/^\((photo(?: \d{1,2})?)\)$/);
      if (!mm) { b.appendChild(document.createTextNode(p)); continue; }
      const link = h("span", { class: "photo-link" }, p);
      link.onclick = async () => {
        if (link.dataset.done) return;
        link.dataset.done = "1";
        try {
          const ph = await api("GET", `/chats/${id}/photo?name=${encodeURIComponent(mm[1])}`);
          b.appendChild(h("img", { class: "photo", alt: mm[1], src: "data:image/jpeg;base64," + ph.data }));
        } catch (e) { b.appendChild(h("div", { class: "meta" }, e.message)); }
      };
      b.appendChild(link);
    }
    b.appendChild(h("div", { class: "meta" }, when(m.at) + (m.cost_micro != null ? " · " + pence(m.cost_micro) : "")));
    return b;
  }
  thread.append(...r.messages.map(bubble));
  olderBtn.onclick = async () => {
    try {
      const o = await api("GET", `/chats/${id}/messages?before=${first}`);
      thread.prepend(...o.messages.map(bubble));
      first = o.messages[0]?.id;
      olderBtn.classList.toggle("hidden", !o.older);
    } catch (e) { setMsg(msg, e.message, "bad"); }
  };
  const rename = h("button", { class: "ghost small" }, "Rename");
  rename.onclick = async () => {
    const t = prompt("Name for this chat:", r.title);
    if (!t) return;
    try { const x = await api("POST", `/chats/${id}/title`, { title: t }); title.textContent = x.title; } catch (e) { setMsg(msg, e.message, "bad"); }
  };
  const del = h("button", { class: "danger small" }, "Delete");
  del.onclick = async () => {
    if (!confirm("Delete this chat and its photos? This can't be undone.")) return;
    try { await api("POST", `/chats/${id}/delete`, {}); location.hash = "#/chats"; } catch (e) { setMsg(msg, e.message, "bad"); }
  };
  const title = h("h1", {}, r.title);
  box.replaceChildren(
    h("p", {}, h("a", { href: "#/chats" }, "← All chats")),
    title,
    h("p", { class: "sub" }, `${r.style === "detailed" ? "Detailed" : "Short"} answers · cost so far ${pence(r.spent_micro)}`),
    h("div", { class: "row", style: "margin-bottom:14px" }, olderBtn, rename, del),
    thread, msg);
}

// ---- Activity ----
async function showActivity() {
  const box = $("activity");
  show("activity");
  let a, s;
  try { [a, s] = await Promise.all([api("GET", "/activity"), api("GET", "/summary")]); } catch (e) { return errorBox(box, e); }
  const rows = [
    ...a.usage.map(u => ({ at: u.at, what: (u.photo ? "Question with a photo" : "Question") +
                            (/sonnet|opus/.test(u.model) ? " (Smart)" : ""), who: u.device_id, amount: "−" + pence(u.charged_micro) })),
    ...a.topups.map(t => ({ at: t.at, what: "Top-up", who: "", amount: "+" + pounds(t.amount_micro) })),
    ...s.grants.map(g => ({ at: g.at, what: "Welcome credit", who: g.device_id, amount: "+" + pounds(g.amount_micro) })),
  ].sort((x, y) => new Date(y.at) - new Date(x.at));
  box.replaceChildren(h("h1", {}, "Activity"), h("p", { class: "sub" }, "The last 100 questions, plus top-ups and credits."),
    h("div", { class: "card" }, rows.length ? h("table", {},
      h("tr", {}, h("th", {}, "When"), h("th", {}, "What"), h("th", {}, "Calculator"), h("th", { class: "r" }, "Amount")),
      ...rows.map(r => h("tr", {}, h("td", {}, when(r.at)), h("td", {}, r.what), h("td", { class: "mono muted" }, r.who || ""),
                                   h("td", { class: "r" }, r.amount))))
      : h("p", { class: "muted" }, "Nothing yet.")));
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
  } else if (location.hash.includes("error_description")) {
    const e = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname);
    setTimeout(() => setMsg($("authMsg"), e.get("error_description") || "That link didn't work.", "bad"), 0);
  }
  route();
})();
