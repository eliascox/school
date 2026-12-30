import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..', 'src');
const DRY_RUN = process.argv.includes('--dry-run');

const EXCLUDE_DIR_RE = /[\\/](public|mobile-app|student-portal|teacher-portal)[\\/]/;
const PRINT_CANVAS_RE = /(AdmitCardSheetCanvas|OfficialAdmissionForm|OfficialCertificateDoc|OfficialMarksheetSheet|SSCTestimonialSheetCard|PrintViews?|PrintSheet|ContinuousPrintSheet|IdCardPreview)/;

function walkTsx(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsx(full, acc);
    } else if (entry.name.endsWith('.tsx')) {
      acc.push(full);
    }
  }
  return acc;
}

function fileSlug(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 6);
}

function findJsxTagEnd(src, startIdx) {
  let i = startIdx;
  let inQuote = null;
  let braceDepth = 0;
  while (i < src.length) {
    const ch = src[i];
    if (inQuote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === inQuote) inQuote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inQuote = ch;
      i += 1;
      continue;
    }
    if (ch === '{') {
      braceDepth += 1;
      i += 1;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      i += 1;
      continue;
    }
    if (ch === '>' && braceDepth === 0) {
      return i;
    }
    i += 1;
  }
  return -1;
}

function isInsideMapLoop(src, idx) {
  const windowStart = Math.max(0, idx - 2200);
  const before = src.slice(windowStart, idx);
  const mapIdx = before.lastIndexOf('.map(');
  if (mapIdx === -1) return false;
  const afterMap = before.slice(mapIdx);
  let depth = 0;
  for (let i = 0; i < afterMap.length; i++) {
    if (afterMap[i] === '(') depth += 1;
    else if (afterMap[i] === ')') depth -= 1;
  }
  return depth > 0;
}

const SKIP_TYPE_RE = /\btype\s*=\s*(?:"(?:checkbox|radio|range|file|color|hidden)"|'(?:checkbox|radio|range|file|color|hidden)')/;
const NON_TEXT_FOCUS_RE = /focus:ring|focus:border|focus-visible:|form-input|form-select|form-textarea/;
const BRAND_FOCUS_ADD =
  'focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20';

const targets = [
  ...walkTsx(path.join(SRC_DIR, 'app', 'dashboard')),
  ...walkTsx(path.join(SRC_DIR, 'components')),
].filter((f) => !EXCLUDE_DIR_RE.test(f) && !PRINT_CANVAS_RE.test(path.basename(f)));

let totalFilesChanged = 0;
let totalLabelsLinked = 0;
let totalFocusAdded = 0;
let totalIndigoFocusFixed = 0;
let totalTinyLabelsFixed = 0;
let totalInputModesAdded = 0;

for (const file of targets) {
  const original = fs.readFileSync(file, 'utf8');
  if (!/<(input|select|textarea)\b/.test(original)) continue;

  const rel = path.relative(SRC_DIR, file).replace(/\\/g, '/');
  const slug = fileSlug(rel);
  let code = original;
  let labelsLinked = 0;
  let focusAdded = 0;
  let indigoFixed = 0;
  let tinyLabels = 0;
  let inputModes = 0;

  // 1. Upgrade plain `<label>...</label>` immediately followed by `<input|select|textarea>` (not inside `.map(`)
  let pairCounter = 0;
  const edits = [];
  const labelRe = /<label\b/g;
  let match;
  while ((match = labelRe.exec(code)) !== null) {
    const labelStart = match.index;
    const labelOpenEnd = findJsxTagEnd(code, labelStart + 6);
    if (labelOpenEnd === -1) continue;
    const labelOpen = code.slice(labelStart, labelOpenEnd + 1);
    if (labelOpen.endsWith('/>')) continue;

    // Find closing </label>
    const labelCloseStart = code.indexOf('</label>', labelOpenEnd + 1);
    if (labelCloseStart === -1 || labelCloseStart - labelOpenEnd > 700) continue;
    const labelInner = code.slice(labelOpenEnd + 1, labelCloseStart);

    // Skip wrapping labels (e.g. file upload or checkbox labels containing input)
    if (/<(input|select|textarea)\b/.test(labelInner)) continue;

    // Upgrade tiny label text-[10px] -> text-[11px] font-bold
    if (/\btext-\[10px\]/.test(labelOpen)) {
      const upgradedOpen = labelOpen.replace(/\btext-\[10px\]/g, 'text-[11px]');
      edits.push({ start: labelStart, end: labelOpenEnd + 1, text: upgradedOpen, kind: 'tiny' });
    }

    if (/\bhtmlFor\s*=/.test(labelOpen)) continue;
    if (isInsideMapLoop(code, labelStart)) continue;

    // Look immediately after </label> (allowing whitespace and optional wrapper tags like <div className="relative">)
    const afterLabel = code.slice(labelCloseStart + 8, labelCloseStart + 280);
    const controlMatch = afterLabel.match(/^(\s*(?:<div[^>]*>\s*)?(?:<[A-Z]\w*[^>]*\/>\s*)?)<(input|select|textarea)\b/);
    if (!controlMatch) continue;

    const ctrlStart = labelCloseStart + 8 + controlMatch[1].length;
    const ctrlEnd = findJsxTagEnd(code, ctrlStart + 1 + controlMatch[2].length);
    if (ctrlEnd === -1) continue;
    const ctrlTag = code.slice(ctrlStart, ctrlEnd + 1);

    if (/\bid\s*=/.test(ctrlTag)) continue;
    if (/\btype\s*=\s*["']hidden["']/.test(ctrlTag)) continue;
    if (/\btype\s*=\s*["']file["']/.test(ctrlTag)) continue;

    pairCounter += 1;
    const uid = `df-${slug}-${pairCounter}`;

    // Combine with tiny-label upgrade if both apply to the same opening tag
    const existingLabelEditIdx = edits.findIndex((e) => e.start === labelStart && e.end === labelOpenEnd + 1);
    const baseLabelOpen = existingLabelEditIdx !== -1 ? edits[existingLabelEditIdx].text : labelOpen;
    const newLabelOpen = baseLabelOpen.replace(/^<label\b/, `<label htmlFor="${uid}"`);
    if (existingLabelEditIdx !== -1) {
      edits[existingLabelEditIdx] = { start: labelStart, end: labelOpenEnd + 1, text: newLabelOpen, kind: 'both' };
    } else {
      edits.push({ start: labelStart, end: labelOpenEnd + 1, text: newLabelOpen, kind: 'link' });
    }

    const newCtrlTag = ctrlTag.replace(/^<(input|select|textarea)\b/, `<$1 id="${uid}"`);
    edits.push({ start: ctrlStart, end: ctrlEnd + 1, text: newCtrlTag, kind: 'ctrl-id' });
    labelsLinked += 1;
  }

  // Apply non-overlapping edits right-to-left
  if (edits.length > 0) {
    edits.sort((a, b) => b.start - a.start);
    let lastStart = Infinity;
    for (const e of edits) {
      if (e.end > lastStart) continue;
      code = code.slice(0, e.start) + e.text + code.slice(e.end);
      lastStart = e.start;
      if (e.kind === 'tiny' || e.kind === 'both') tinyLabels += 1;
    }
  }

  // 2. Ensure every text/number/date/select/textarea control has visible brand focus ring & smart inputMode
  const ctrlRe = /<(input|select|textarea)\b/g;
  const ctrlEdits = [];
  let cm;
  while ((cm = ctrlRe.exec(code)) !== null) {
    const start = cm.index;
    const tagName = cm[1];
    const end = findJsxTagEnd(code, start + 1 + tagName.length);
    if (end === -1) continue;
    let tag = code.slice(start, end + 1);
    if (tagName === 'input' && SKIP_TYPE_RE.test(tag)) continue;

    let changed = false;

    // 2a. Align focus:ring-indigo-* / focus:border-indigo-* to school brand #0B5D3B / emerald-400
    if (/focus:(?:ring|border)-indigo-\d+/.test(tag)) {
      const hasDarkBorder = /\bdark:focus:border-/.test(tag);
      const hasDarkRing = /\bdark:focus:ring-/.test(tag);
      tag = tag
        .replace(
          /\bfocus:border-indigo-\d+(?:\/\d+)?/g,
          hasDarkBorder
            ? 'focus:border-[#0B5D3B]'
            : 'focus:border-[#0B5D3B] dark:focus:border-emerald-400'
        )
        .replace(
          /\bfocus:ring-indigo-\d+(?:\/\d+)?/g,
          hasDarkRing
            ? 'focus:ring-[#0B5D3B]/20'
            : 'focus:ring-[#0B5D3B]/20 dark:focus:ring-emerald-400/25'
        );
      indigoFixed += 1;
      changed = true;
    }

    // 2b. Add brand focus ring to plain className="..." controls lacking any focus styling
    if (!NON_TEXT_FOCUS_RE.test(tag)) {
      const classAttrRe = /\bclassName="([^"]*)"/;
      const ca = tag.match(classAttrRe);
      if (ca && ca[1].trim().length > 0 && !/\bhidden\b/.test(ca[1]) && !/\bbg-transparent\b/.test(ca[1])) {
        tag = tag.replace(classAttrRe, `className="${ca[1]} ${BRAND_FOCUS_ADD}"`);
        focusAdded += 1;
        changed = true;
      }
    }

    // 2c. Smart inputMode for unambiguous phone / email fields
    if (tagName === 'input' && !/\binputMode=/.test(tag)) {
      if (/\btype\s*=\s*["']tel["']/.test(tag)) {
        tag = tag.replace(/^<input\b/, '<input inputMode="tel"');
        inputModes += 1;
        changed = true;
      } else if (/\btype\s*=\s*["']email["']/.test(tag)) {
        tag = tag.replace(/^<input\b/, '<input inputMode="email"');
        inputModes += 1;
        changed = true;
      }
    }

    if (changed) {
      ctrlEdits.push({ start, end: end + 1, text: tag });
    }
  }

  if (ctrlEdits.length > 0) {
    ctrlEdits.sort((a, b) => b.start - a.start);
    let lastStart = Infinity;
    for (const e of ctrlEdits) {
      if (e.end > lastStart) continue;
      code = code.slice(0, e.start) + e.text + code.slice(e.end);
      lastStart = e.start;
    }
  }

  if (code !== original) {
    totalFilesChanged += 1;
    totalLabelsLinked += labelsLinked;
    totalFocusAdded += focusAdded;
    totalIndigoFocusFixed += indigoFixed;
    totalTinyLabelsFixed += tinyLabels;
    totalInputModesAdded += inputModes;
    if (!DRY_RUN) {
      fs.writeFileSync(file, code, 'utf8');
    }
  }
}

console.log(JSON.stringify({
  dryRun: DRY_RUN,
  filesChanged: totalFilesChanged,
  labelsLinked: totalLabelsLinked,
  focusAdded: totalFocusAdded,
  indigoFocusFixed: totalIndigoFocusFixed,
  tinyLabelsUpgraded: totalTinyLabelsFixed,
  inputModesAdded: totalInputModesAdded,
}, null, 2));
