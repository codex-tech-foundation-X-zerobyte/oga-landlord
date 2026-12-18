import { buildPdf, Page, PAGE, pdfSafe, wrap } from "../app/lib/pdf";

export interface DetailPdf {
  heading: string;      // e.g. "PLAN PAYMENT RECEIPT"
  reference: string;    // shown top right
  amount: string;
  rows: [string, string][];
  issuedOn: string;
}

/** A one-page admin copy of a payment: a dark band, the amount, then one ruled row per detail. */
export function buildDetailPdf(d: DetailPdf): Uint8Array<ArrayBuffer> {
  const p = new Page();
  const M = 48;
  const W = PAGE.w - M * 2;
  p.rect(0, PAGE.h - 128, PAGE.w, 128, "#201b3b");
  p.logo(M, PAGE.h - 96, 64);
  p.text(M + 80, PAGE.h - 62, pdfSafe(d.heading), { size: 20, bold: true, color: "#eeecfb" });
  p.text(M + 80, PAGE.h - 84, "Oga Landlord admin copy", { size: 11, color: "#c9c6d9" });
  p.text(PAGE.w - M, PAGE.h - 66, pdfSafe(d.reference), { size: 13, bold: true, color: "#9283d9", align: "right" });
  p.text(PAGE.w - M, PAGE.h - 86, `Printed ${d.issuedOn}`, { size: 10, color: "#c9c6d9", align: "right" });

  let y = PAGE.h - 190;
  p.text(M, y + 30, "AMOUNT", { size: 9, bold: true, color: "#5a576a" });
  p.text(M, y, pdfSafe(d.amount), { size: 34, bold: true, color: "#201b3b" });
  y -= 22;
  p.line(M, y, M + W, y, "#d5d2e2", 1);
  for (const [label, value] of d.rows) {
    y -= 26;
    p.text(M, y, pdfSafe(label).toUpperCase(), { size: 8.5, bold: true, color: "#5a576a" });
    const lines = wrap(pdfSafe(value), 12, W - 170);
    lines.forEach((line, i) => p.text(M + 170, y - i * 15, line, { size: 12, color: "#100e17" }));
    y -= (lines.length - 1) * 15 + 8;
    p.line(M, y, M + W, y, "#dedaef", 0.6);
  }
  p.text(M, 56, "Confidential: for Oga Landlord administrators. Not a tax invoice.", { size: 9, color: "#79758a" });
  return buildPdf(p, `${d.heading} - ${d.reference}`);
}
