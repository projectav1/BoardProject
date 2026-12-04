const preference = "atolye.language";
const supported = (value) => value === "en" || value === "tr";
const explicit = new URLSearchParams(globalThis.location?.search).get("lang");
let saved;
try { saved = globalThis.localStorage?.getItem(preference); } catch {}

export const locale = supported(explicit) ? explicit : supported(saved) ? saved : "en";
export const t = (turkish, english) => locale === "tr" ? turkish : english;

export function reloadLanguage(next, params = {}) {
  const target = new URL(location.href);
  target.searchParams.set("lang", next);
  for (const [key, value] of Object.entries(params)) {
    if (value == null) target.searchParams.delete(key); else target.searchParams.set(key, value);
  }
  try { localStorage.setItem(preference, next); } catch {}
  location.replace(target);
}

export function initLanguage(onChange = reloadLanguage) {
  document.documentElement.lang = locale;
  if (locale === "tr") {
    for (const item of document.querySelectorAll("[data-tr]")) item.textContent = item.getAttribute("data-tr");
    for (const attribute of ["aria-label", "title", "placeholder", "content", "data-tip"]) {
      for (const item of document.querySelectorAll("[data-tr-" + attribute + "]")) {
        item.setAttribute(attribute, item.getAttribute("data-tr-" + attribute));
      }
    }
  }
  const selector = document.getElementById("language");
  if (!selector) return;
  selector.value = locale;
  selector.addEventListener("change", () => {
    const next = selector.value;
    if (supported(next) && next !== locale) onChange(next);
  });
}
