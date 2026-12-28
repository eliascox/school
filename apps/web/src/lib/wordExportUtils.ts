/**
 * Universal Official Microsoft Word (.doc) Export Engine for SchoolPro
 * - Zero external runtime dependencies
 * - Compatible with Microsoft Word (2010–365), LibreOffice Writer, WPS Office & Google Docs
 * - Auto-selects A4 Portrait (<=7 cols) or A4 Landscape (>7 cols) with proper MSO @page XML
 * - Bilingual (`bn` / `en`) institutional letterhead & XSS-safe HTML escaping
 */

import {
  getEnglishAddress,
  getEnglishSchoolName,
  settingsService,
  type SchoolSettings,
} from '@/services/settingsService';

export type WordDocLanguage = 'bn' | 'en';
export type WordDocOrientation = 'auto' | 'portrait' | 'landscape';

export interface WordTableSection {
  heading?: string;
  rows: Array<Record<string, unknown>>;
}

export interface BuildWordDocOptions {
  title: string;
  subtitle?: string;
  metaPairs?: Array<{ label: string; value: string | number }>;
  rows?: Array<Record<string, unknown>>;
  sections?: WordTableSection[];
  settings?: Partial<SchoolSettings> | null;
  lang?: WordDocLanguage;
  orientation?: WordDocOrientation;
  showSignatureFooter?: boolean;
}

export interface DownloadWordDocOptions extends BuildWordDocOptions {
  fileName: string;
}

export function escapeWordHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isShortCenteredColumn(header: string): boolean {
  const h = header.trim().toLowerCase();
  return (
    h === 'sl' ||
    h === 'ক্রমিক' ||
    h === 'ক্র.নং' ||
    h === 'roll' ||
    h === 'রোল' ||
    h === 'grade' ||
    h === 'গ্রেড' ||
    h === 'gpa' ||
    h === 'জিপিএ' ||
    h === 'merit' ||
    h === 'মেধাক্রম' ||
    h === 'শাখা' ||
    h === 'section' ||
    h === 'লিঙ্গ' ||
    h === 'gender' ||
    h === 'সেট' ||
    h === 'কক্ষ নং'
  );
}

function renderRowsTableHtml(
  rows: Array<Record<string, unknown>>,
  lang: WordDocLanguage,
): string {
  if (!rows || rows.length === 0) {
    const emptyMsg =
      lang === 'en' ? 'No records available to display.' : 'প্রদর্শনের জন্য কোনো তথ্য পাওয়া যায়নি।';
    return `<p style="text-align:center;color:#64748b;padding:14px 0;font-size:9.5pt;">${escapeWordHtml(emptyMsg)}</p>`;
  }

  const headers: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row || {})) {
      if (!seen.has(key)) {
        seen.add(key);
        headers.push(key);
      }
    }
  }

  const centeredFlags = headers.map(isShortCenteredColumn);

  const thead = headers
    .map(
      (h, idx) =>
        `<th style="background:#0B5D3B;color:#ffffff;border:1px solid #094a2f;padding:5px 6px;font-size:8.5pt;font-weight:700;text-align:${
          centeredFlags[idx] ? 'center' : 'left'
        };">${escapeWordHtml(h)}</th>`,
    )
    .join('');

  const tbody = rows
    .map((row, rIdx) => {
      const bg = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
      const tds = headers
        .map((h, cIdx) => {
          const rawVal = row[h];
          const text = rawVal === null || rawVal === undefined || rawVal === '' ? '—' : String(rawVal);
          const align = centeredFlags[cIdx] || typeof rawVal === 'number' ? 'center' : 'left';
          const weight = cIdx <= 1 ? '700' : '400';
          return `<td style="background:${bg};border:1px solid #cbd5e1;padding:4px 6px;font-size:8.5pt;color:#0f172a;text-align:${align};font-weight:${weight};">${escapeWordHtml(text)}</td>`;
        })
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');

  return `<table style="border-collapse:collapse;width:100%;margin-bottom:10px;">
    <thead><tr>${thead}</tr></thead>
    <tbody>${tbody}</tbody>
  </table>`;
}

export function buildOfficialWordDocHtml(options: BuildWordDocOptions): string {
  const lang: WordDocLanguage = options.lang || 'bn';
  const fallbackSettings =
    options.settings ||
    (typeof window !== 'undefined' ? settingsService.getSettings() : null);

  const schoolName =
    lang === 'en'
      ? getEnglishSchoolName(fallbackSettings as SchoolSettings)
      : fallbackSettings?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়';
  const address =
    lang === 'en'
      ? getEnglishAddress(fallbackSettings as SchoolSettings)
      : fallbackSettings?.address || 'বরইতলী, চকরিয়া, কক্সবাজার';
  const eiin = fallbackSettings?.eiin || '106184';

  const normalizedSections: WordTableSection[] =
    options.sections && options.sections.length > 0
      ? options.sections
      : [{ rows: options.rows || [] }];

  const maxColumns = normalizedSections.reduce((max, sec) => {
    const first = sec.rows?.[0];
    const colCount = first ? Object.keys(first).length : 0;
    return Math.max(max, colCount);
  }, 0);

  const isLandscape =
    options.orientation === 'landscape' ||
    (options.orientation !== 'portrait' && maxColumns > 7);

  const pageSizeCss = isLandscape ? '297mm 210mm' : '210mm 297mm';
  const msoPageOrientation = isLandscape ? 'landscape' : 'portrait';
  const totalCount = normalizedSections.reduce((sum, s) => sum + (s.rows?.length || 0), 0);

  const dateText =
    lang === 'en'
      ? new Date().toLocaleDateString('en-GB')
      : new Date().toLocaleDateString('bn-BD');

  const allMeta: Array<{ label: string; value: string | number }> = [
    ...(options.metaPairs || []),
    {
      label: lang === 'en' ? 'Total Records' : 'মোট রেকর্ড',
      value: totalCount,
    },
    {
      label: lang === 'en' ? 'Date' : 'তারিখ',
      value: dateText,
    },
  ];

  const metaHtml = allMeta
    .map(
      (m) =>
        `<span><strong>${escapeWordHtml(m.label)}:</strong> ${escapeWordHtml(m.value)}</span>`,
    )
    .join(' &nbsp;|&nbsp; ');

  const sectionsHtml = normalizedSections
    .map((sec) => {
      const headingHtml = sec.heading
        ? `<div style="font-size:10pt;font-weight:800;color:#0B5D3B;margin:10px 0 4px 0;">${escapeWordHtml(sec.heading)}</div>`
        : '';
      return `${headingHtml}${renderRowsTableHtml(sec.rows, lang)}`;
    })
    .join('');

  const signatureHtml =
    options.showSignatureFooter === false
      ? ''
      : `<table style="width:100%;margin-top:28px;border:none;">
          <tr>
            <td style="width:50%;border:none;text-align:left;font-size:8.5pt;color:#475569;">
              ${escapeWordHtml(lang === 'en' ? 'Prepared By / Office Assistant' : 'প্রস্তুতকারক / অফিস সহকারী')}
            </td>
            <td style="width:50%;border:none;text-align:right;font-size:8.5pt;font-weight:700;color:#0f172a;">
              ${escapeWordHtml(lang === 'en' ? 'Headmaster Signature & Seal' : 'প্রধান শিক্ষকের স্বাক্ষর ও সিল')}
            </td>
          </tr>
        </table>`;

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escapeWordHtml(options.title)}</title>
<!--[if gte mso 9]>
<xml>
  <w:WordDocument>
    <w:View>Print</w:View>
    <w:Zoom>100</w:Zoom>
    <w:DoNotOptimizeForBrowser/>
  </w:WordDocument>
</xml>
<![endif]-->
<style>
  @page WordSection1 {
    size: ${pageSizeCss};
    mso-page-orientation: ${msoPageOrientation};
    margin: 12mm 10mm 12mm 10mm;
  }
  div.WordSection1 { page: WordSection1; }
  body {
    font-family: 'Noto Sans Bengali', 'Hind Siliguri', 'Kalpurush', 'Segoe UI', Calibri, Arial, sans-serif;
    color: #0f172a;
    font-size: 9pt;
    margin: 0;
    padding: 0;
  }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style>
</head>
<body>
  <div class="WordSection1">
    <div style="text-align:center;border-bottom:2px solid #0B5D3B;padding-bottom:6px;margin-bottom:8px;">
      <div style="font-size:15pt;font-weight:800;color:#0f172a;">${escapeWordHtml(schoolName)}</div>
      <div style="font-size:8.5pt;color:#334155;margin-top:2px;">
        ${escapeWordHtml(address)} &nbsp;•&nbsp; EIIN: ${escapeWordHtml(eiin)}
      </div>
      <div style="margin-top:5px;font-size:10.5pt;font-weight:800;color:#0B5D3B;">
        ${escapeWordHtml(options.title)}
      </div>
      ${
        options.subtitle
          ? `<div style="font-size:8.5pt;font-weight:600;color:#475569;margin-top:1px;">${escapeWordHtml(options.subtitle)}</div>`
          : ''
      }
    </div>
    <div style="background:#f8fafc;border:1px solid #cbd5e1;padding:4px 8px;margin-bottom:8px;font-size:8pt;color:#1e293b;">
      ${metaHtml}
    </div>
    ${sectionsHtml}
    ${signatureHtml}
  </div>
</body>
</html>`;
}

export function sanitizeWordFileName(rawName: string): string {
  const cleaned = String(rawName || 'Report')
    .trim()
    .replace(/\.(docx?|xlsx?)$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_');
  return `${cleaned || 'Report'}.doc`;
}

export function downloadWordDocument(options: DownloadWordDocOptions): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const html = buildOfficialWordDocHtml(options);
  const blob = new Blob(['\ufeff', html], {
    type: 'application/msword;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = sanitizeWordFileName(options.fileName);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
