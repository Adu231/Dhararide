import * as XLSX from 'xlsx';
import { ReportEntityType } from '../types/dharride';

export interface ExcelExportResult {
  exported: boolean;
  count: number;
  fileName?: string;
}

export type SpreadsheetCellValue = string | number | boolean;

const REPORT_TITLES: Record<ReportEntityType, string> = {
  customers: 'Customers Report',
  drivers: 'Drivers Report (KYC Sanitized)',
  rides: 'Rides Report',
  payments: 'Payments & Transactions Report (0% Commission)',
  complaints: 'Complaints & Support Report',
  notifications: 'Admin Notifications Report',
  settings: 'App Settings & Configurations Report',
};

// Strips invisible C0/DEL control bytes (excluding \t, \r, \n) that some
// spreadsheet parsers discard before evaluating formulas.
const INVISIBLE_CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const LEADING_CONTROL_WHITESPACE_REGEX = /^[\s\u00A0\uFEFF]+/;
const LEGITIMATE_NEGATIVE_NUMBER_REGEX = /^-\d+(\.\d+)?$/;
const DANGEROUS_FIRST_CHAR_REGEX = /^[=+\-@]/;
const LEADING_CONTROL_PREFIX_REGEX = /^[\t\r\n]/;

/**
 * Neutralizes spreadsheet formula-injection payloads in untrusted strings so
 * Excel, LibreOffice Calc, and Google Sheets always treat them as plain text.
 *
 * Preserves Unicode/Marathi text, legitimate negative numeric strings
 * (e.g. "-42", "-15.50"), normal dates, commas, quotes, and already-escaped
 * values starting with "'".
 */
export function sanitizeSpreadsheetString(raw: string): string {
  const cleaned = raw.replace(INVISIBLE_CONTROL_CHARS_REGEX, '');
  if (cleaned.length === 0) return '';

  if (LEGITIMATE_NEGATIVE_NUMBER_REGEX.test(cleaned)) {
    return cleaned;
  }

  const trimmedLeading = cleaned.replace(LEADING_CONTROL_WHITESPACE_REGEX, '');
  const startsWithControlChar = LEADING_CONTROL_PREFIX_REGEX.test(cleaned);
  const startsWithFormulaTrigger =
    trimmedLeading.length > 0 && DANGEROUS_FIRST_CHAR_REGEX.test(trimmedLeading);

  if (startsWithControlChar || startsWithFormulaTrigger) {
    return `'${cleaned}`;
  }

  return cleaned;
}

/**
 * Normalizes any exported cell value into a spreadsheet-safe primitive without
 * mutating trusted finite numbers, booleans, or ISO dates.
 */
export function sanitizeSpreadsheetCell(value: unknown): SpreadsheetCellValue {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }

  if (typeof value === 'string') {
    return sanitizeSpreadsheetString(value);
  }

  try {
    return sanitizeSpreadsheetString(JSON.stringify(value));
  } catch {
    return sanitizeSpreadsheetString(String(value));
  }
}

/**
 * Sanitizes all keys (headers) and values in a collection of report rows.
 */
export function sanitizeSpreadsheetRows(
  rows: Record<string, unknown>[]
): Record<string, SpreadsheetCellValue>[] {
  return rows.map((row) => {
    const safeRow: Record<string, SpreadsheetCellValue> = {};
    for (const [key, val] of Object.entries(row)) {
      const safeKey = sanitizeSpreadsheetString(key);
      safeRow[safeKey] = sanitizeSpreadsheetCell(val);
    }
    return safeRow;
  });
}

/**
 * Formats a single cell for RFC-4180 CSV export AFTER applying formula-injection
 * neutralization. Never relies on CSV quote-wrapping alone for security.
 */
export function formatCsvCell(value: unknown): string {
  const safeValue = sanitizeSpreadsheetCell(value);
  const text = String(safeValue);
  if (
    text.includes('"') ||
    text.includes(',') ||
    text.includes('\n') ||
    text.includes('\r') ||
    text.startsWith(' ') ||
    text.endsWith(' ')
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Converts sanitized report rows into a formula-safe CSV string with UTF-8 BOM.
 */
export function exportRowsToCsv(rows: Record<string, unknown>[]): string {
  if (!rows || rows.length === 0) return '';
  const sanitizedRows = sanitizeSpreadsheetRows(rows);
  const headers = Object.keys(sanitizedRows[0]);
  const headerLine = headers.map((h) => formatCsvCell(h)).join(',');
  const dataLines = sanitizedRows.map((row) =>
    headers.map((header) => formatCsvCell(row[header])).join(',')
  );
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

function enforcePlainTextCells(sheet: XLSX.WorkSheet): void {
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue;
    const cell = sheet[key] as XLSX.CellObject | undefined;
    if (!cell) continue;

    // Never allow embedded formula expressions in exported cells.
    if ('f' in cell) {
      delete cell.f;
    }

    if (typeof cell.v === 'string') {
      const safe = sanitizeSpreadsheetString(cell.v);
      cell.v = safe;
      cell.t = 's';
      if (safe.startsWith("'")) {
        cell.z = '@';
      }
    }
  }
}

export function buildExportWorkbook(
  reportType: ReportEntityType,
  rows: Record<string, unknown>[],
  startDate?: string,
  endDate?: string
): XLSX.WorkBook {
  const now = new Date();
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Report Metadata (sanitized)
  const metadataRows = sanitizeSpreadsheetRows([
    { Field: 'Platform', Value: 'DharRide (Dharashiv Auto Network)' },
    { Field: 'Report Type', Value: REPORT_TITLES[reportType] },
    {
      Field: 'Export Date & Time',
      Value: now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST',
    },
    {
      Field: 'Date Range Filter',
      Value:
        startDate || endDate
          ? `${startDate || 'Start'} to ${endDate || 'Present'}`
          : 'All Dates',
    },
    { Field: 'Total Exported Records', Value: rows.length },
    {
      Field: 'Security Policy',
      Value:
        'Aadhaar, OTPs, passwords, auth tokens, and private KYC document URLs are strictly excluded. Spreadsheet formula neutralization is enforced.',
    },
  ]);
  const metaSheet = XLSX.utils.json_to_sheet(metadataRows);
  enforcePlainTextCells(metaSheet);
  metaSheet['!cols'] = [{ wch: 26 }, { wch: 68 }];
  XLSX.utils.book_append_sheet(workbook, metaSheet, 'Report Metadata');

  // Sheet 2: Sanitized Data Rows
  const sanitizedRows = sanitizeSpreadsheetRows(rows);
  const dataSheet = XLSX.utils.json_to_sheet(sanitizedRows);
  enforcePlainTextCells(dataSheet);
  const headers = sanitizedRows.length > 0 ? Object.keys(sanitizedRows[0]) : [];
  dataSheet['!cols'] = headers.map((header) => {
    const maxLen = Math.max(
      header.length,
      ...sanitizedRows.map((r) => String(r[header] ?? '').length)
    );
    return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
  });
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Data');

  return workbook;
}

export function exportRowsToExcel(
  reportType: ReportEntityType,
  rows: Record<string, unknown>[],
  startDate?: string,
  endDate?: string
): ExcelExportResult {
  if (!rows || rows.length === 0) {
    return { exported: false, count: 0 };
  }

  const isoDate = new Date().toISOString().slice(0, 10);
  const workbook = buildExportWorkbook(reportType, rows, startDate, endDate);
  const fileName = `dharride_${reportType}_report_${isoDate}.xlsx`;
  XLSX.writeFile(workbook, fileName);

  return { exported: true, count: rows.length, fileName };
}

