/**
 * RFC 4180 CSV: every cell is quoted, embedded quotes are doubled, rows end in CRLF (none after the last).
 * Quoting every cell keeps output stable regardless of content.
 */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<string | number>>): string {
  return rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n");
}
