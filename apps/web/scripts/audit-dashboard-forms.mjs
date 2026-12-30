import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..', 'src');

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

const EXCLUDE_RE = /[\\/](public|mobile-app|student-portal|teacher-portal)[\\/]/;
const targets = [
  ...walkTsx(path.join(SRC_DIR, 'app', 'dashboard')),
  ...walkTsx(path.join(SRC_DIR, 'components')),
].filter((f) => !EXCLUDE_RE.test(f));

const stats = {
  filesWithControls: 0,
  totalInputs: 0,
  totalSelects: 0,
  totalTextareas: 0,
  totalLabels: 0,
  totalHtmlFor: 0,
  totalAriaLabel: 0,
  totalSharedPrimitives: 0,
  filesWithZeroFocus: [],
  filesWithZeroLabelBinding: [],
  filesWithZeroDark: [],
};

for (const file of targets) {
  const src = fs.readFileSync(file, 'utf8');
  const inputs = (src.match(/<input\b/g) || []).length;
  const selects = (src.match(/<select\b/g) || []).length;
  const textareas = (src.match(/<textarea\b/g) || []).length;
  const primitives = (src.match(/<(FormInput|FormSelect|FormTextarea)\b/g) || []).length;
  const total = inputs + selects + textareas;
  if (total === 0 && primitives === 0) continue;

  const rel = path.relative(SRC_DIR, file).replace(/\\/g, '/');
  stats.filesWithControls += 1;
  stats.totalInputs += inputs;
  stats.totalSelects += selects;
  stats.totalTextareas += textareas;
  stats.totalSharedPrimitives += primitives;

  const labels = (src.match(/<label\b/g) || []).length;
  const htmlFor = (src.match(/htmlFor=/g) || []).length;
  const ariaLabel = (src.match(/aria-label=/g) || []).length;
  stats.totalLabels += labels;
  stats.totalHtmlFor += htmlFor;
  stats.totalAriaLabel += ariaLabel;

  const hasFocus = /focus:ring|focus:border|focus-visible:|form-input|form-select|form-textarea|FormInput|FormSelect|FormTextarea/.test(src);
  if (!hasFocus) stats.filesWithZeroFocus.push({ rel, total });

  if (labels > 0 && htmlFor === 0 && ariaLabel === 0 && primitives === 0) {
    stats.filesWithZeroLabelBinding.push({ rel, labels, total });
  }
  if (!/dark:bg-/.test(src) && !/bg-slate-900|bg-slate-950/.test(src)) {
    stats.filesWithZeroDark.push({ rel, total });
  }
}

console.log(JSON.stringify({
  filesWithControls: stats.filesWithControls,
  totalControls: stats.totalInputs + stats.totalSelects + stats.totalTextareas,
  inputs: stats.totalInputs,
  selects: stats.totalSelects,
  textareas: stats.totalTextareas,
  sharedPrimitives: stats.totalSharedPrimitives,
  labels: stats.totalLabels,
  htmlFor: stats.totalHtmlFor,
  htmlForPct: stats.totalLabels ? Math.round((stats.totalHtmlFor / stats.totalLabels) * 1000) / 10 : 100,
  ariaLabel: stats.totalAriaLabel,
  zeroFocusCount: stats.filesWithZeroFocus.length,
  zeroLabelBindingCount: stats.filesWithZeroLabelBinding.length,
  zeroDarkLightSurfaceCount: stats.filesWithZeroDark.length,
  topZeroLabelBinding: stats.filesWithZeroLabelBinding.sort((a, b) => b.labels - a.labels).slice(0, 15),
  topZeroFocus: stats.filesWithZeroFocus.sort((a, b) => b.total - a.total).slice(0, 15),
}, null, 2));
