() => {
  const parse = (c) => { const srgb = c.startsWith("color("); const m = c.replace("srgb", "").match(/[\d.]+/g); if (!m) return null; let [r, g, b, a = 1] = m.map(Number); if (srgb) { r *= 255; g *= 255; b *= 255; } return { r, g, b, a }; };
  const lin = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  const L = (c) => .2126 * lin(c.r) + .7152 * lin(c.g) + .0722 * lin(c.b);
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== "none" && cs.backgroundImage.includes("gradient")) { const cols = (cs.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g) || []).map(parse).filter(Boolean); if (cols.length) { const avg = { r: cols.reduce((s, c) => s + c.r, 0) / cols.length, g: cols.reduce((s, c) => s + c.g, 0) / cols.length, b: cols.reduce((s, c) => s + c.b, 0) / cols.length, a: 1 }; return avg; } } const c = parse(cs.backgroundColor); if (c && c.a > .6) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const out = new Map();
  document.querySelectorAll("body *").forEach((el) => {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
    if (!own) return;
    const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return;
    const cs = getComputedStyle(el); if (cs.visibility === "hidden" || +cs.opacity < .3 || cs.display === "none") return;
    const fg = parse(cs.color); if (!fg) return; const bg = bgOf(el);
    const a = fg.a; const mixed = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
    const l1 = L(mixed), l2 = L(bg); const ratio = (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
    const size = parseFloat(cs.fontSize); const need = size >= 18 ? 3 : 3.2;
    if (ratio < need) { const k = (el.className || (el.parentElement && el.parentElement.className) || el.tagName) + "|" + own.slice(0, 24); if (!out.has(k)) out.set(k, ratio.toFixed(1) + " fg=" + cs.color + " bg=" + Math.round(bg.r) + "," + Math.round(bg.g) + "," + Math.round(bg.b)); }
  });
  return [...out.entries()].slice(0, 8).map(([k, v]) => k + " " + v);
}
