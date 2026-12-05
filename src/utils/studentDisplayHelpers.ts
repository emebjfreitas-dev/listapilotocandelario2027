import { ClassGroup, Student } from '../types';
import { resolveGuardianRelationshipInfo } from './genderDictionary';
import { DetectedSibling, findStudentSiblings } from './siblingDetection';

export interface StudentParentDisplayItem {
  roleLabel: string;
  name: string;
}

const INVALID_VALUE_SET = new Set([
  '',
  '—',
  '-',
  '--',
  'não informado',
  'nao informado',
  'não consta',
  'nao consta',
  'sem declaração',
  'sem declaracao',
  'não declarado',
  'nao declarado',
  'desconhecido',
  'null',
  'undefined',
]);

const INVALID_SIBLING_TEXT_SET = new Set([
  '',
  '—',
  '-',
  'não',
  'nao',
  'não possui',
  'nao possui',
  'sem irmãos',
  'sem irmaos',
  'nenhum',
  'não tem',
  'nao tem',
  'não informado',
  'nao informado',
]);

function normalizeTextKey(val: string): string {
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isMeaningfulText(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return !INVALID_VALUE_SET.has(normalizeTextKey(trimmed));
}

/**
 * Retorna o nome exato da deficiência / necessidade especial do estudante,
 * sem substituir por "AEE".
 */
export function getStudentDisabilityDisplay(student: Student): string {
  const raw = (student.deficiencia || '').trim();
  if (!raw) return '';
  const normalized = normalizeTextKey(raw);
  if (
    INVALID_VALUE_SET.has(normalized) ||
    normalized === 'nao' ||
    normalized === 'não' ||
    normalized === 'nenhuma' ||
    normalized === 'sem deficiencia'
  ) {
    return '';
  }
  return raw;
}

/**
 * Retorna ambos os responsáveis (Mãe e Pai / Filiação 1 e Filiação 2) de forma limpa e deduplicada.
 */
export function getStudentParentsDisplay(student: Student): StudentParentDisplayItem[] {
  const results: StudentParentDisplayItem[] = [];
  const seenKeys = new Set<string>();

  const candidates: Array<{ raw?: string; field: 'filiacao1' | 'filiacao2' }> = [
    { raw: student.filiacao1 || student.guardianName, field: 'filiacao1' },
    { raw: student.filiacao2, field: 'filiacao2' },
  ];

  for (const candidate of candidates) {
    if (!isMeaningfulText(candidate.raw)) continue;
    const info = resolveGuardianRelationshipInfo(candidate.raw, candidate.field, student.notes);
    const clean = (info.cleanName || '').trim();
    if (!isMeaningfulText(clean)) continue;
    const key = normalizeTextKey(clean);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    results.push({
      roleLabel: info.shortRoleLabel || (candidate.field === 'filiacao1' ? 'Resp. 1' : 'Resp. 2'),
      name: clean,
    });
  }

  return results;
}

export interface StudentSiblingsDisplay {
  siblings: DetectedSibling[];
  hasSiblings: boolean;
  label: string;
  summaryText: string;
  fullTooltip: string;
}

/**
 * Formata os nomes e turmas dos irmãos detectados na escola (ou registrados no cadastro)
 * para exibição direta nos cards e linhas.
 */
export function getStudentSiblingsDisplay(
  student: Student,
  allClasses?: ClassGroup[]
): StudentSiblingsDisplay {
  const detected = findStudentSiblings(student, allClasses);

  if (detected.length > 0) {
    const formattedEntries = detected.map(
      (s) => `${s.student.name}${s.className ? ` (${s.className})` : ''}`
    );
    const visibleEntries = formattedEntries.slice(0, 2);
    const extraCount = formattedEntries.length - visibleEntries.length;
    const summaryText =
      extraCount > 0
        ? `${visibleEntries.join(' · ')} +${extraCount}`
        : visibleEntries.join(' · ');

    return {
      siblings: detected,
      hasSiblings: true,
      label: detected.length > 1 ? 'Irmãos' : 'Irmão(ã)',
      summaryText,
      fullTooltip: formattedEntries.join(' | '),
    };
  }

  const manualRaw = (student.irmaos || '').trim();
  const manualNorm = normalizeTextKey(manualRaw);
  if (manualRaw && !INVALID_SIBLING_TEXT_SET.has(manualNorm) && !INVALID_VALUE_SET.has(manualNorm)) {
    return {
      siblings: [],
      hasSiblings: true,
      label: 'Irmão(ã)',
      summaryText: manualRaw,
      fullTooltip: manualRaw,
    };
  }

  return {
    siblings: [],
    hasSiblings: false,
    label: 'Irmão(ã)',
    summaryText: '',
    fullTooltip: '',
  };
}

/**
 * Formata uma data no formato "14/10" ou "14/10/2027" para incluir o dia da semana abreviado: "14/10-ter"
 */
export function formatDateWithWeekday(dateStr: string): string {
  if (!dateStr) return '';
  const clean = dateStr.trim();
  if (/-[a-záéíóúçãõ]+$/i.test(clean)) return clean;
  const parts = clean.split('/');
  if (parts.length >= 2) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parts.length >= 3 && parts[2].length === 4 ? parseInt(parts[2], 10) : 2027;
    const d = new Date(year, month, day);
    if (!isNaN(d.getTime())) {
      const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
      const w = weekdays[d.getDay()];
      return `${clean.substring(0, 5)}-${w}`;
    }
  }
  return clean;
}

export function formatDatesWithWeekdays(dates: string[], separator = ', '): string {
  if (!dates || !Array.isArray(dates)) return '';
  return dates.map(formatDateWithWeekday).join(separator);
}

const WEEKDAY_NAMES_CAP = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function parseDateKey(dateStr: string): Date | null {
  if (!dateStr) return null;
  const clean = dateStr.trim().substring(0, 10);
  const parts = clean.split('/');
  if (parts.length >= 2) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parts.length >= 3 && parts[2].length === 4 ? parseInt(parts[2], 10) : 2027;
    const d = new Date(year, month, day);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function formatProfessionalDateRanges(dates: string[]): string {
  if (!dates || !Array.isArray(dates) || dates.length === 0) return '—';
  
  const parsed = dates
    .map((d) => ({ raw: d, date: parseDateKey(d) }))
    .filter((item): item is { raw: string; date: Date } => item.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  if (parsed.length === 0) return dates.join(', ');

  const groups: Array<typeof parsed> = [];
  let currentGroup: typeof parsed = [];

  for (const item of parsed) {
    if (currentGroup.length === 0) {
      currentGroup.push(item);
    } else {
      const prev = currentGroup[currentGroup.length - 1];
      const diffDays = Math.round((item.date.getTime() - prev.date.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays === 1 || (diffDays <= 3 && prev.date.getDay() === 5 && item.date.getDay() === 1)) {
        currentGroup.push(item);
      } else {
        groups.push(currentGroup);
        currentGroup = [item];
      }
    }
  }
  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  const formattedParts = groups.map((g) => {
    if (g.length === 1) {
      const d = g[0].date;
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const w = WEEKDAY_NAMES_CAP[d.getDay()];
      return `${dd}/${mm} (${w})`;
    } else {
      const start = g[0].date;
      const end = g[g.length - 1].date;
      const startDd = String(start.getDate()).padStart(2, '0');
      const startMm = String(start.getMonth() + 1).padStart(2, '0');
      const endDd = String(end.getDate()).padStart(2, '0');
      const endMm = String(end.getMonth() + 1).padStart(2, '0');
      const startW = WEEKDAY_NAMES_CAP[start.getDay()];
      const endW = WEEKDAY_NAMES_CAP[end.getDay()];
      const count = g.length;
      return `${startDd}/${startMm} a ${endDd}/${endMm} (${startW} a ${endW} · ${count} ${count === 1 ? 'dia' : 'dias'})`;
    }
  });

  return formattedParts.join(' · ');
}


