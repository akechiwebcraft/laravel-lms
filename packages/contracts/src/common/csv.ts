/**
 * RFC 4180 CSV writing, shared by every export in the product.
 *
 * It lives here because it was about to be written a second time (notes in E9.6, the audit log
 * in E4), and quoting is exactly the sort of thing that gets *nearly* right independently: the
 * second copy handles commas but forgets embedded quotes, and the bug only shows up in the one
 * row a customer cares about.
 */

/** Quote when the value contains a comma, quote, or newline; double any inner quotes. */
export function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * A header row plus data rows, CRLF-terminated.
 *
 * CRLF because that is what spreadsheet software expects, and a trailing newline because POSIX
 * tools expect files to end with one.
 */
export function toCsv(header: string[], rows: string[][]): string {
  const lines = [header.map(csvField).join(',')];
  for (const row of rows) lines.push(row.map(csvField).join(','));
  return lines.join('\r\n') + '\r\n';
}
