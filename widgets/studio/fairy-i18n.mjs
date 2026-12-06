const preference = "atolye.language";
const supported = (value) => value === "en" || value === "tr";
const explicit = new URLSearchParams(globalThis.location?.search).get("lang");
let saved;
if (!globalThis.YTApp) {
  try { saved = globalThis.localStorage?.getItem(preference); } catch {}
}

export let locale = supported(explicit) ? explicit : supported(saved) ? saved : "en";
export const t = (turkish, english) => locale === "tr" ? turkish : english;

export async function initYouTrackLanguage(host, app) {
  const accountId = app?.me?.id;
  const key = typeof accountId === "string" && accountId ? "atolye-v1:language:" + accountId : null;
  if (!supported(explicit)) {
    let stored;
    if (key && host?.storage) {
      let timer;
      try {
        stored = await Promise.race([
          host.storage.getItem(key),
          new Promise(resolve => { timer = setTimeout(resolve, 500); }),
        ]);
      } catch {
      } finally {
        clearTimeout(timer);
      }
    }
    const hostLocale = app?.locale?.toLowerCase().split(/[-_]/)[0];
    locale = supported(stored) ? stored : supported(hostLocale) ? hostLocale : "en";
  }
  initLanguage(async (next) => {
    const selector = document.getElementById("language");
    selector.disabled = true;
    try {
      if (key) await host?.storage?.setItem(key, next);
    } catch {
    } finally {
      selector.disabled = false;
      reloadLanguage(next);
    }
  });
}

export function reloadLanguage(next, params = {}) {
  const target = new URL(location.href);
  target.searchParams.set("lang", next);
  for (const [key, value] of Object.entries(params)) {
    if (value == null) target.searchParams.delete(key); else target.searchParams.set(key, value);
  }
  if (!globalThis.YTApp) {
    try { localStorage.setItem(preference, next); } catch {}
  }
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
