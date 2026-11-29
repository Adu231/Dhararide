import * as XLSX from 'xlsx';
import { ReportEntityType } from '../types/dharride';

export interface ExcelExportResult {
  exported: boolean;
  count: number;
  fileName?: string;
}

const REPORT_TITLES: Record<ReportEntityType, string> = {
  customers: 'Customers Report',
  drivers: 'Drivers Report (KYC Sanitized)',
  rides: 'Rides Report',
  payments: 'Payments & Transactions Report (0% Commission)',
  complaints: 'Complaints & Support Report',
  notifications: 'Admin Notifications Report',
  settings: 'App Settings & Configurations Report',
};

export function exportRowsToExcel(
  reportType: ReportEntityType,
  rows: Record<string, unknown>[],
  startDate?: string,
  endDate?: string
): ExcelExportResult {
  if (!rows || rows.length === 0) {
    return { exported: false, count: 0 };
  }

  const now = new Date();
  const isoDate = now.toISOString().slice(0, 10);
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Report Metadata
  const metadataRows = [
    { Field: 'Platform', Value: 'DharRide (Dharashiv Auto Network)' },
    { Field: 'Report Type', Value: REPORT_TITLES[reportType] },
    { Field: 'Export Date & Time', Value: now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST' },
    { Field: 'Date Range Filter', Value: startDate || endDate ? `${startDate || 'Start'} to ${endDate || 'Present'}` : 'All Dates' },
    { Field: 'Total Exported Records', Value: rows.length },
    { Field: 'Security Policy', Value: 'Aadhaar, OTPs, passwords, auth tokens, and private KYC document URLs are strictly excluded.' },
  ];
  const metaSheet = XLSX.utils.json_to_sheet(metadataRows);
  metaSheet['!cols'] = [{ wch: 26 }, { wch: 68 }];
  XLSX.utils.book_append_sheet(workbook, metaSheet, 'Report Metadata');

  // Sheet 2: Sanitized Data Rows
  const dataSheet = XLSX.utils.json_to_sheet(rows);
  const headers = Object.keys(rows[0]);
  dataSheet['!cols'] = headers.map((header) => {
    const maxLen = Math.max(
      header.length,
      ...rows.map((r) => String(r[header] ?? '').length)
    );
    return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
  });
  XLSX.utils.book_append_sheet(workbook, dataSheet, 'Data');

  const fileName = `dharride_${reportType}_report_${isoDate}.xlsx`;
  XLSX.writeFile(workbook, fileName);

  return { exported: true, count: rows.length, fileName };
}

