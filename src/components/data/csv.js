// Spreadsheet programs run cells that start with these characters as formulas, and this data
// comes from public forms, so such cells are written as plain text.
const formula = /^[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20]/;

function csvCell(value) {
  const text = String(value ?? "");
  const safe = formula.test(text) && !/^-?\d+(?:\.\d+)?$/.test(text) ? "'" + text : text;
  return /[",\r\n]/.test(safe) || safe !== safe.trim() ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}

// The byte order mark makes Excel read the file as UTF-8.
export const toCsv = (columns, rows) => "\ufeff" + [columns, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";

const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
export const csvName = (kind, now = new Date()) => `portfolio-${kind}-${day.format(now)}.csv`;
