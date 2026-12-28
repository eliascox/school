import { describe, expect, it } from 'vitest';
import {
  buildOfficialWordDocHtml,
  escapeWordHtml,
  sanitizeWordFileName,
} from '@/lib/wordExportUtils';

describe('Universal Microsoft Word (.doc) Export Engine', () => {
  it('escapes special HTML characters and prevents XSS injection in headers and cell values', () => {
    expect(escapeWordHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );

    const html = buildOfficialWordDocHtml({
      title: 'শিক্ষার্থী তালিকা <2026>',
      rows: [
        {
          রোল: '০১',
          'শিক্ষার্থীর নাম': 'আয়েশা <img src=x onerror=alert(1)>',
          শ্রেণি: '৬ষ্ঠ',
        },
      ],
      settings: {
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        address: 'বরইতলী, চকরিয়া',
        eiin: '106184',
      },
      lang: 'bn',
    });

    expect(html).toContain('xmlns:w="urn:schemas-microsoft-com:office:word"');
    expect(html).toContain('বরইতলী উচ্চ বিদ্যালয়');
    expect(html).toContain('EIIN: 106184');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    // <= 7 columns defaults to A4 Portrait
    expect(html).toContain('size: 210mm 297mm;');
    expect(html).toContain('mso-page-orientation: portrait;');
  });

  it('auto-switches to A4 Landscape when columns exceed 7 and renders English school letterhead in EN mode', () => {
    const wideRow: Record<string, string | number> = {
      SL: 1,
      Roll: '01',
      UID: '2606001',
      Name: 'Towfika Najrin Safa',
      Class: 'Class 7',
      Section: 'A',
      Group: 'General',
      GPA: '4.57',
      Grade: 'A',
    };

    const html = buildOfficialWordDocHtml({
      title: 'Annual Examination 2026 — Merit List',
      sections: [
        { heading: 'Section A Summary', rows: [{ Total: 66, Passed: 52 }] },
        { heading: 'Detailed Merit Roster', rows: [wideRow] },
      ],
      settings: {
        schoolName: 'বরইতলী উচ্চ বিদ্যালয়',
        schoolNameEn: 'Baraitali High School',
        address: 'বরইতলী, চকরিয়া, কক্সবাজার',
        addressEn: "Baraitali, Chakaria, Cox's Bazar",
        eiin: '106184',
      },
      lang: 'en',
    });

    expect(html).toContain('Baraitali High School');
    expect(html).toContain("Baraitali, Chakaria, Cox&#39;s Bazar");
    expect(html).toContain('size: 297mm 210mm;');
    expect(html).toContain('mso-page-orientation: landscape;');
    expect(html).toContain('Section A Summary');
    expect(html).toContain('Detailed Merit Roster');
    expect(html).toContain('2606001');
  });

  it('normalizes filenames safely to .doc extension', () => {
    expect(sanitizeWordFileName('Student_List_6th.xlsx')).toBe('Student_List_6th.doc');
    expect(sanitizeWordFileName('Merit/List:2026?.docx')).toBe('Merit_List_2026_.doc');
    expect(sanitizeWordFileName('Attendance_2026-12-28')).toBe('Attendance_2026-12-28.doc');
  });
});
