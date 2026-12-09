// Small CSV reader for the spreadsheet import. No dependencies on purpose.
// Handles a UTF-8 BOM, quoted fields (with "" for a quote and commas or line breaks inside),
// CRLF / LF / CR line endings, and skips completely blank rows.

export type CsvResult = { ok: true; rows: string[][] } | { ok: false; error: string };

export function parseCsv(input: string): CsvResult {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let touched = false; // has this row had any character or separator yet?

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    row = [];
    touched = false;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === "") {
      inQuotes = true;
      touched = true;
    } else if (c === ",") {
      endField();
      touched = true;
    } else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else {
      field += c;
      touched = true;
    }
  }
  if (inQuotes) return { ok: false, error: "A quoted value was never closed. Please check the file and try again." };
  if (touched || field !== "" || row.length > 0) endRow();
  return { ok: true, rows };
}

/** "Tenant Name " -> "tenant_name" so headers match even if a person retypes them. */
export function normalizeHeader(h: string): string {
  return h.normalize("NFKC").trim().toLowerCase().replace(/[\s\-]+/g, "_");
}

/** Turns rows into records keyed by header. Extra cells are ignored, missing cells are empty. */
export function toRecords(rows: string[][]): { headers: string[]; records: Record<string, string>[] } {
  const [head = [], ...rest] = rows;
  const headers = head.map(normalizeHeader);
  const records = rest.map((r) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) rec[h] = (r[i] ?? "").trim();
    });
    return rec;
  });
  return { headers, records };
}
