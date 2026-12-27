"use strict";
// The dashboard in the chosen language. The English text is the key: t("Last online {time}", { time }).
// Translations: lang/<code>.json (English -> translation; anything missing shows in English), made by
// deck-cloud/languages/dashboard.mjs, which also finds every text in app.js, index.html and SERVER_TEXTS below.
// Which language: the account's once signed in (the Language page), else the one picked on the sign-in page, else the browser's.
const RTL = new Set(["ar", "ckb", "fa", "he", "ps", "sd", "ug", "ur", "yi"]);
let langCode = "en", dict = {};
function fill(s, vars) { return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s; }
const t = (key, vars) => fill(Object.hasOwn(dict, key) ? dict[key] : key, vars);
// The same with elements inside: tn("Press {key} to start.", { key: h("b", {}, "OK") }) -> a list for h().
const tn = (key, vars) => (Object.hasOwn(dict, key) ? dict[key] : key).split(/(\{\w+\})/).filter(Boolean)
  .map(p => { const m = p.match(/^\{(\w+)\}$/); return m && m[1] in vars ? vars[m[1]] : p; });
// For dates and numbers. (Ordinary digits everywhere, like the prices.)
const locale = () => (langCode === "en" ? "en-GB" : `${langCode}-u-nu-latn`);
function languageName(l) {
  if (langCode === "en") return l.name;
  try { const n = new Intl.DisplayNames([langCode], { type: "language", fallback: "none" }).of(l.code); if (n) return n[0].toLocaleUpperCase(langCode) + n.slice(1); } catch {}
  return l.name;
}

// What the server says (its texts are English): these are shown translated. {x}: anything.
const SERVER_TEXTS = [
  "Fast and cheap. Good for most questions.", "More careful. Strong at maths and science.", "Anthropic's most capable model.",
  "OpenAI's fast, cheap model.", "A good all-rounder.", "OpenAI's stronger everyday model.", "Google's cheapest model.",
  "Fast, with good reasoning.", "Google's strong all-rounder.",
  "Explain step by step", "Explain that step by step.", "Check my working", "Check my working: ", "Give me a similar question",
  "Give me a similar question to practise.", "Mark-scheme style", "Answer it mark-scheme style, showing where the marks go.",
  "Please sign in.", "Something went wrong. Try again.", "Server error. Try again.", "That sign-in didn't work. Try again.",
  "Your account has no confirmed email.",
  "That ThinkCalc is linked to another account. It has to be unlinked (or factory reset) first.",
  "That code isn't right or has expired. ThinkCalc shows a new one every 10 minutes.",
  "That ThinkCalc isn't linked to your account.", "A passcode is 4 to 8 digits.",
  "That chat doesn't exist any more.", "The title can't be empty.", "That photo isn't available.",
  "That note doesn't exist any more.", "That note is too long.", "Give the note a title.",
  "There isn't room on ThinkCalc for this note. Remove another note from it first.",
  "A note can be up to {n} characters.", "You can have up to {n} notes. Delete one first.",
  "You already have a folder with that name.", "You can have up to {n} folders. Delete one first.", "That folder doesn't exist any more.",
  "Keep at least one prompt.", "You can have up to {n} prompts.", "Give prompt {n} a name.", "Write the text for \"{name}\".",
  "\"{name}...\" is too long a name ({n} characters at most).", "The text for \"{name}\" is too long ({n} characters at most).",
  "That doesn't look like an API key.", "{name} didn't accept that key. Check you copied all of it.",
  "Couldn't reach {name} to check the key. Try again.", "Add your own {name} key to use {model}.",
  "Payments aren't set up yet.", "Pick one of the amounts.",
];
function serverText(s) {
  if (!s || langCode === "en") return s;
  if (Object.hasOwn(dict, s)) return dict[s];
  for (const key of SERVER_TEXTS) {
    if (!key.includes("{")) continue;
    const names = [], re = key.split(/(\{\w+\})/).map(p => { const m = p.match(/^\{(\w+)\}$/); if (m) { names.push(m[1]); return "(.+?)"; } return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("");
    const m = s.match(new RegExp(`^${re}$`));
    if (m) return t(key, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
  }
  return s;
}

// The page itself (index.html): every text and label in it, remembered in English.
const pageTexts = [];
(function find(node) {
  for (const n of node.childNodes) {
    if (n.nodeType === 3 && n.data.trim() && /\p{L}{2}/u.test(n.data)) pageTexts.push([n, null, n.data.replace(/\s+/g, " ")]);
    else if (n.nodeType === 1 && !n.matches("script, [translate=no]")) {
      for (const a of ["aria-label", "title", "placeholder"]) if (n.hasAttribute(a)) pageTexts.push([n, a, n.getAttribute(a)]);
      find(n);
    }
  }
})(document.body);
function drawPage() {
  document.documentElement.lang = langCode;
  document.documentElement.dir = RTL.has(langCode) ? "rtl" : "ltr";
  for (const [n, a, en] of pageTexts) {
    const [, x, k, y] = en.match(/^(\s*)([\s\S]*?)(\s*)$/);
    a ? n.setAttribute(a, t(en)) : (n.data = x + t(k) + y);
  }
}

// The browser's language as one of ours, or null (English, or one we don't have).
function toOurs(tag) {
  const codes = new Set(window.TC_LANGUAGES.map(l => l[0])), [a, ...rest] = tag.replace(/_/g, "-").split("-"), base = a.toLowerCase();
  const more = rest.map(x => x.toUpperCase());
  if (base === "en") return null;
  if (base === "zh") return more.includes("HANT") || (!more.includes("HANS") && more.some(x => ["TW", "HK", "MO"].includes(x))) ? "zh-Hant" : "zh-Hans";
  if (base === "pt") return more.includes("BR") || !more.length ? "pt-BR" : "pt-PT";
  if (base === "es") return more.length && more[0] !== "ES" ? "es-419" : "es";
  if (base === "sr") return more.includes("LATN") && codes.has("sr-Latn") ? "sr-Latn" : "sr-Cyrl";
  const c = { no: "nb", tl: "fil", iw: "he", ji: "yi", jw: "jv", in: "id", kmr: "ku", mo: "ro" }[base] ?? base;
  return codes.has(c) ? c : null;
}
function browserLanguage() {
  let picked = null;
  try { picked = localStorage.getItem("tc_language"); } catch {}
  if (picked) return picked === "en" ? null : picked;
  for (const l of navigator.languages ?? [navigator.language ?? "en"]) {
    if (/^en\b/i.test(l)) return null;
    const c = toOurs(l);
    if (c) return c;
  }
  return null;
}
// Changes the dashboard's language (null = English). The caller draws the page again.
async function useLanguage(code) {
  code = code && window.TC_LANGUAGES.some(l => l[0] === code) ? code : "en";
  if (code === langCode) return false;
  let d = {};
  if (code !== "en") {
    try { const r = await fetch(`/lang/${code}.json`); if (!r.ok) throw 0; d = await r.json(); } catch { return false; }
  }
  langCode = code; dict = d;
  drawPage();
  return true;
}
