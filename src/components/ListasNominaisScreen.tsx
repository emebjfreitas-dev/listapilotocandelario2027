import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ClassGroup, Student, UserRole } from '../types';
import {
  BimesterId2027,
  getStudentBimesterReport,
  OFFICIAL_BIMESTERS_2027,
  StudentBimesterReportRow,
} from '../utils/attendanceRules';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  FileText,
  Folder,
  LayoutDashboard,
  LayoutGrid,
  List,
  Lock,
  MessageCircle,
  PanelsTopLeft,
  Printer,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { getStoredLgpdConfig, maskSensitiveText, addSecurityAuditLog } from '../services/db';
import { StudentAvatar } from './StudentAvatar';
import { ModalPortal } from './ui/ModalPortal';
import { PaginationBar } from './ui/PaginationBar';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { CustomSelect } from './CustomSelect';
import { exportUniversalReport } from '../utils/universalExport';
import { buildBolsaFamiliaNominalReport } from '../utils/reportBuilders';
import { buildWhatsAppLinksFromPhoneString } from './VisualizarPdfNominalModal';
import {
  getStudentDisabilityDisplay,
  getStudentParentsDisplay,
  getStudentSiblingsDisplay,
} from '../utils/studentDisplayHelpers';
import {
  formatDL,
  formatFaltas,
  formatAtestados,
  formatFreqPercent,
} from '../utils/attendanceAbbreviations';
import {
  MatchedBeneficiaryItem,
  parseAndMatchBeneficiariesList,
} from '../utils/bolsaFamiliaMatcher';

const STORAGE_KEY_PASTED_BENEFICIARIES = 'emeb_candelario_bolsa_familia_pasted_v1';

interface ListasNominaisScreenProps {
  classes: ClassGroup[];
  userRole: UserRole;
  onUpdateStudentField: (classId: string, updatedStudent: Student) => void;
  onOpenStudentGrid: (
    student: Student,
    classId: string,
    className: string,
    diasLetivos: number
  ) => void;
  onOpenPhotoModal: (student: Student, className: string) => void;
  onOpenStudentPdf: (student: Student, className: string) => void;
}

interface EvaluatedRow {
  student: Student;
  cls: ClassGroup;
  rep: StudentBimesterReportRow;
  hasAtestado: boolean;
  isBelowTarget: boolean;
  worstMonthPercent: number;
  worstMonthName: string;
  matchedBy?: MatchedBeneficiaryItem['matchedBy'];
}

export type SchoolGroupId = 'all' | 'infantil' | 'anos1e2' | 'anos3a5' | 'manha' | 'tarde';

interface SchoolGroupMeta {
  id: SchoolGroupId;
  label: string;
  shortLabel: string;
  description: string;
}

const SCHOOL_GROUPS: SchoolGroupMeta[] = [
  { id: 'all', label: 'Todas as Turmas (40)', shortLabel: 'Todas as Turmas (40)', description: 'Todas as 40 turmas da escola' },
  { id: 'infantil', label: 'Educação Infantil · Grupo 04 e Grupo 05 (16)', shortLabel: 'Educação Infantil (16)', description: 'Grupo 04 e Grupo 05 (Manhã e Tarde)' },
  { id: 'anos1e2', label: '1º e 2º Anos · Alfabetização (8)', shortLabel: '1º e 2º Anos (8)', description: 'Ciclo de Alfabetização' },
  { id: 'anos3a5', label: '3º ao 5º Ano · Ensino Fundamental (12)', shortLabel: '3º ao 5º Ano (12)', description: 'Anos Iniciais do Ensino Fundamental' },
  { id: 'manha', label: 'Turno Manhã (20)', shortLabel: 'Manhã (20)', description: 'Turmas do período matutino' },
  { id: 'tarde', label: 'Turno Tarde (20)', shortLabel: 'Tarde (20)', description: 'Turmas do período vespertino' },
];

const isClassInSchoolGroup = (cls: ClassGroup, group: SchoolGroupId): boolean => {
  if (group === 'all') return true;
  const isInfantil =
    cls.name.toUpperCase().startsWith('GRUPO') ||
    cls.grade.toUpperCase().includes('INFANTIL');
  if (group === 'infantil') return isInfantil;
  if (group === 'anos1e2') {
    return (
      !isInfantil &&
      (cls.name.toUpperCase().startsWith('1º') || cls.name.toUpperCase().startsWith('2º'))
    );
  }
  if (group === 'anos3a5') {
    return (
      !isInfantil &&
      (cls.name.toUpperCase().startsWith('3º') ||
        cls.name.toUpperCase().startsWith('4º') ||
        cls.name.toUpperCase().startsWith('5º'))
    );
  }
  if (group === 'manha') return cls.shift === 'Turno Manhã';
  if (group === 'tarde') return cls.shift === 'Turno Tarde';
  return true;
};

export const ListasNominaisScreen: React.FC<ListasNominaisScreenProps> = ({
  classes,
  userRole,
  onOpenStudentGrid,
  onOpenPhotoModal,
  onOpenStudentPdf,
}) => {
  const [selectedBimesterId, setSelectedBimesterId] = useState<BimesterId2027>('5bim');
  const [selectedSchoolGroup, setSelectedSchoolGroup] = useState<SchoolGroupId>('all');
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('all');
  const [selectedAtestadoFilter, setSelectedAtestadoFilter] = useState<
    'all' | 'com_atestado' | 'sem_atestado'
  >('all');
  const [onlyBelowTarget, setOnlyBelowTarget] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'grid' | 'compact'>('grid');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [pastedListText, setPastedListText] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_PASTED_BENEFICIARIES) || '';
    } catch {
      return '';
    }
  });
  const [computedRawList, setComputedRawList] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_PASTED_BENEFICIARIES) || '';
    } catch {
      return '';
    }
  });
  const [sourceScope, setSourceScope] = useState<'all_school' | 'pasted_beneficiaries'>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PASTED_BENEFICIARIES) || '';
      return saved.trim().length > 0 ? 'pasted_beneficiaries' : 'all_school';
    } catch {
      return 'all_school';
    }
  });
  const [isPastePanelOpen, setIsPastePanelOpen] = useState<boolean>(true);
  const [showUnmatchedDetails, setShowUnmatchedDetails] = useState<boolean>(false);
  const [copiedComputedSummary, setCopiedComputedSummary] = useState<boolean>(false);

  const tabsRowRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3500);
  };

  const currentBimester = useMemo(
    () =>
      OFFICIAL_BIMESTERS_2027.find((b) => b.id === selectedBimesterId) ||
      OFFICIAL_BIMESTERS_2027[4],
    [selectedBimesterId]
  );

  // Cruzamento da lista colada de beneficiários pelo Admin
  const pastedMatchResult = useMemo(
    () => parseAndMatchBeneficiariesList(computedRawList, classes),
    [computedRawList, classes]
  );

  const pastedEvaluatedRows = useMemo<EvaluatedRow[]>(() => {
    return pastedMatchResult.matchedItems
      .map((item) => {
        const rep = getStudentBimesterReport(item.student, item.cls, selectedBimesterId);
        const hasAtestado = rep.totalAtestadosBimestre > 0;
        const isBelowTarget =
          rep.isBelowLegalThresholdBimestre || rep.hasAnyMonthBelowThreshold;

        let worstMonthPercent = 100;
        let worstMonthName = rep.monthsBreakdown[0]?.monthName || 'Outubro';
        rep.monthsBreakdown.forEach((mb) => {
          if (mb.frequenciaPercent <= worstMonthPercent) {
            worstMonthPercent = mb.frequenciaPercent;
            worstMonthName = mb.monthName;
          }
        });

        return {
          student: item.student,
          cls: item.cls,
          rep,
          hasAtestado,
          isBelowTarget,
          worstMonthPercent,
          worstMonthName,
          matchedBy: item.matchedBy,
        };
      })
      .sort((a, b) =>
        a.student.name.localeCompare(b.student.name, 'pt-BR', { sensitivity: 'base' })
      );
  }, [pastedMatchResult.matchedItems, selectedBimesterId]);

  // Avalia todos os estudantes ativos nas turmas em relação ao bimestre selecionado
  const allSchoolEvaluatedRows = useMemo<EvaluatedRow[]>(() => {
    const list: EvaluatedRow[] = [];

    classes.forEach((cls) => {
      cls.students.forEach((student) => {
        const sit = (student.situacao || 'ATIVO').toUpperCase().trim();
        if (sit.includes('BXTR') || sit.includes('TRANSF') || sit.includes('REMAN')) {
          return;
        }

        const rep = getStudentBimesterReport(student, cls, selectedBimesterId);
        const hasAtestado = rep.totalAtestadosBimestre > 0;
        const isBelowTarget =
          rep.isBelowLegalThresholdBimestre || rep.hasAnyMonthBelowThreshold;

        let worstMonthPercent = 100;
        let worstMonthName = rep.monthsBreakdown[0]?.monthName || 'Outubro';
        rep.monthsBreakdown.forEach((mb) => {
          if (mb.frequenciaPercent <= worstMonthPercent) {
            worstMonthPercent = mb.frequenciaPercent;
            worstMonthName = mb.monthName;
          }
        });

        list.push({
          student,
          cls,
          rep,
          hasAtestado,
          isBelowTarget,
          worstMonthPercent,
          worstMonthName,
        });
      });
    });

    return list.sort((a, b) =>
      a.student.name.localeCompare(b.student.name, 'pt-BR', { sensitivity: 'base' })
    );
  }, [classes, selectedBimesterId]);

  const activeBaseRows = useMemo(
    () =>
      sourceScope === 'pasted_beneficiaries' ? pastedEvaluatedRows : allSchoolEvaluatedRows,
    [sourceScope, pastedEvaluatedRows, allSchoolEvaluatedRows]
  );

  const pastedSummaryStats = useMemo(() => {
    let totalFaltas = 0;
    let totalAtestados = 0;
    let totalSemAtestado = 0;
    let belowTarget = 0;

    pastedEvaluatedRows.forEach((r) => {
      totalFaltas += r.rep.totalFaltasBimestre;
      totalAtestados += r.rep.totalAtestadosBimestre;
      totalSemAtestado += r.rep.totalSemAtestadoBimestre;
      if (r.isBelowTarget) belowTarget += 1;
    });

    return {
      totalFaltas,
      totalAtestados,
      totalSemAtestado,
      belowTarget,
    };
  }, [pastedEvaluatedRows]);

  const handleComputePastedList = () => {
    const trimmed = pastedListText.trim();
    if (!trimmed) {
      showToast('Cole ao menos um nome, NIS ou RA de beneficiário para computar.');
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY_PASTED_BENEFICIARIES, trimmed);
    } catch {
      // ignore storage quota errors
    }
    const result = parseAndMatchBeneficiariesList(trimmed, classes);
    setComputedRawList(trimmed);
    setSourceScope('pasted_beneficiaries');
    setOnlyBelowTarget(false);
    setSelectedClassFilter('all');
    setSelectedSchoolGroup('all');
    setSelectedAtestadoFilter('all');
    setSearchQuery('');
    setShowUnmatchedDetails(result.unmatchedLines.length > 0);
    showToast(
      `Lista computada: ${result.matchedItems.length} beneficiário(s) localizado(s) no ${currentBimester.shortLabel}.`
    );
  };

  const handleClearPastedList = () => {
    setPastedListText('');
    setComputedRawList('');
    setSourceScope('all_school');
    setShowUnmatchedDetails(false);
    try {
      localStorage.removeItem(STORAGE_KEY_PASTED_BENEFICIARIES);
    } catch {
      // ignore
    }
    showToast('Lista colada limpa. Exibindo base completa da escola.');
  };

  const handleCopyComputedList = async () => {
    if (pastedEvaluatedRows.length === 0) {
      showToast('Nenhum beneficiário computado para copiar.');
      return;
    }
    const header = `BOLSA FAMÍLIA — ${currentBimester.label.toUpperCase()} (${pastedEvaluatedRows.length} ESTUDANTES | TOTAL: ${pastedSummaryStats.totalFaltas} FALTAS)`;
    const lines = pastedEvaluatedRows.map((r, i) => {
      const idx = String(i + 1).padStart(2, '0');
      const monthsStr = r.rep.monthsBreakdown
        .map((mb) => `${mb.monthName.slice(0, 3)}: ${mb.faltas}F (${mb.frequenciaPercent}%)`)
        .join(' | ');
      return `${idx}. ${r.student.name} — ${r.cls.name} | Bimestre: ${r.rep.totalFaltasBimestre}F (${r.rep.totalSemAtestadoBimestre} s/at., ${r.rep.totalAtestadosBimestre} at.) · ${r.rep.frequenciaBimestrePercent}% | ${monthsStr}`;
    });
    const text = [header, ...lines].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedComputedSummary(true);
      showToast('Resumo bimestral dos beneficiários copiado!');
      window.setTimeout(() => setCopiedComputedSummary(false), 2500);
    } catch {
      showToast('Não foi possível acessar a área de transferência.');
    }
  };

  // Estatísticas em tempo real por turma para exibição direta nas abas
  const classStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { total: number; belowTarget: number; withAtestado: number }
    >();
    classes.forEach((c) => {
      map.set(c.id, { total: 0, belowTarget: 0, withAtestado: 0 });
    });
    activeBaseRows.forEach((row) => {
      const cur = map.get(row.cls.id) || { total: 0, belowTarget: 0, withAtestado: 0 };
      cur.total += 1;
      if (row.isBelowTarget) cur.belowTarget += 1;
      if (row.hasAtestado) cur.withAtestado += 1;
      map.set(row.cls.id, cur);
    });
    return map;
  }, [classes, activeBaseRows]);

  // Turmas visíveis na barra de abas de acordo com o Grupo Escolar selecionado
  const visibleTabClasses = useMemo(() => {
    return classes.filter((c) => isClassInSchoolGroup(c, selectedSchoolGroup));
  }, [classes, selectedSchoolGroup]);

  // Total de alertas somados dentro do grupo visível
  const totalBelowInVisibleGroup = useMemo(() => {
    let sum = 0;
    visibleTabClasses.forEach((c) => {
      const stats = classStatsMap.get(c.id);
      if (stats) sum += stats.belowTarget;
    });
    return sum;
  }, [visibleTabClasses, classStatsMap]);

  // Turma atualmente selecionada em detalhe (quando não é 'all')
  const activeSelectedClass = useMemo(() => {
    if (selectedClassFilter === 'all') return null;
    return classes.find((c) => c.id === selectedClassFilter) || null;
  }, [classes, selectedClassFilter]);

  // Índice da turma ativa no grupo visível para navegação Anterior / Próxima
  const currentClassIndex = useMemo(() => {
    if (selectedClassFilter === 'all') return -1;
    return visibleTabClasses.findIndex((c) => c.id === selectedClassFilter);
  }, [selectedClassFilter, visibleTabClasses]);

  const handlePrevClass = () => {
    if (visibleTabClasses.length === 0) return;
    if (currentClassIndex <= 0) {
      setSelectedClassFilter(visibleTabClasses[visibleTabClasses.length - 1].id);
    } else {
      setSelectedClassFilter(visibleTabClasses[currentClassIndex - 1].id);
    }
  };

  const handleNextClass = () => {
    if (visibleTabClasses.length === 0) return;
    if (currentClassIndex === -1 || currentClassIndex >= visibleTabClasses.length - 1) {
      setSelectedClassFilter(visibleTabClasses[0].id);
    } else {
      setSelectedClassFilter(visibleTabClasses[currentClassIndex + 1].id);
    }
  };

  const counts = useMemo(() => {
    const belowTarget = activeBaseRows.filter((r) => r.isBelowTarget).length;
    return {
      totalEvaluated: activeBaseRows.length,
      belowTarget,
    };
  }, [activeBaseRows]);

  // Filtra estudantes mantendo suporte à aba ativa, grupo escolar, busca e atestados
  const filteredRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return activeBaseRows.filter((row) => {
      if (onlyBelowTarget && !row.isBelowTarget) return false;

      // Filtro de aba por turma individual ou por grupo escolar
      if (selectedClassFilter !== 'all') {
        if (row.cls.id !== selectedClassFilter) return false;
      } else if (selectedSchoolGroup !== 'all') {
        if (!isClassInSchoolGroup(row.cls, selectedSchoolGroup)) return false;
      }

      if (selectedAtestadoFilter === 'com_atestado' && !row.hasAtestado) {
        return false;
      }
      if (selectedAtestadoFilter === 'sem_atestado' && row.hasAtestado) {
        return false;
      }

      if (q !== '') {
        const guardian = `${row.student.filiacao1 || ''} ${row.student.filiacao2 || ''} ${row.student.guardianName || ''}`.toLowerCase();
        const def = (row.student.deficiencia || '').toLowerCase();
        const match =
          row.student.name.toLowerCase().includes(q) ||
          row.cls.name.toLowerCase().includes(q) ||
          (row.student.ra && row.student.ra.toLowerCase().includes(q)) ||
          (row.student.nis && row.student.nis.toLowerCase().includes(q)) ||
          guardian.includes(q) ||
          def.includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [
    activeBaseRows,
    onlyBelowTarget,
    selectedClassFilter,
    selectedSchoolGroup,
    selectedAtestadoFilter,
    searchQuery,
  ]);

  const [currentPage, setCurrentPage] = useState(1);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const PAGE_SIZE = 20;

  useEffect(() => {
    setCurrentPage(1);
  }, [
    selectedBimesterId,
    sourceScope,
    onlyBelowTarget,
    selectedClassFilter,
    selectedSchoolGroup,
    selectedAtestadoFilter,
    searchQuery,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  // Agrupamento completo para exportação XLS e agrupamento paginado para exibição sem scroll gigante
  const groupedByClass = useMemo(() => {
    const classOrderMap = new Map<string, number>();
    classes.forEach((c, idx) => classOrderMap.set(c.id, idx));

    const groupsMap = new Map<string, { cls: ClassGroup; rows: EvaluatedRow[] }>();

    filteredRows.forEach((row) => {
      const existing = groupsMap.get(row.cls.id);
      if (existing) {
        existing.rows.push(row);
      } else {
        groupsMap.set(row.cls.id, { cls: row.cls, rows: [row] });
      }
    });

    return Array.from(groupsMap.values()).sort((a, b) => {
      const idxA = classOrderMap.get(a.cls.id) ?? 999;
      const idxB = classOrderMap.get(b.cls.id) ?? 999;
      if (idxA !== idxB) return idxA - idxB;
      return a.cls.name.localeCompare(b.cls.name, 'pt-BR', { numeric: true });
    });
  }, [classes, filteredRows]);

  const orderedFilteredRows = useMemo(
    () => groupedByClass.flatMap((g) => g.rows),
    [groupedByClass]
  );

  const paginatedGroupedByClass = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    const pageRows = orderedFilteredRows.slice(start, start + PAGE_SIZE);
    const groupsMap = new Map<string, { cls: ClassGroup; rows: EvaluatedRow[] }>();
    pageRows.forEach((row) => {
      const existing = groupsMap.get(row.cls.id);
      if (existing) {
        existing.rows.push(row);
      } else {
        groupsMap.set(row.cls.id, { cls: row.cls, rows: [row] });
      }
    });
    return Array.from(groupsMap.values());
  }, [orderedFilteredRows, safePage]);

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    if (listTopRef.current) {
      listTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleExportXLS = async () => {
    if (groupedByClass.length === 0) {
      showToast('Nenhum estudante listado no filtro atual para exportar.');
      return;
    }

    const anonymize = Boolean(getStoredLgpdConfig().anonymizeExportedSpreadsheets);
    const orderedRows: EvaluatedRow[] = groupedByClass.flatMap((g) => g.rows);
    const exportObjects = orderedRows.map((r, index) => {
      const monthCols: Record<string, string | number> = {};
      r.rep.monthsBreakdown.forEach((mb) => {
        const shortM = mb.monthName.slice(0, 3).toUpperCase();
        monthCols[`${shortM} (% PRESENÇA)`] = `${mb.frequenciaPercent}%`;
        monthCols[`${shortM} (FALTAS / ATEST.)`] = `${mb.faltas}F / ${mb.atestados}A`;
      });

      const rawNis = r.student.nis || '';
      const rawPhone = r.student.telefones || r.student.guardianPhone || '';
      const safeNis = anonymize && rawNis ? maskSensitiveText(rawNis, 'nis') : (rawNis || '—');
      const safePhone = anonymize && rawPhone ? maskSensitiveText(rawPhone, 'phone') : (rawPhone || '—');

      const obj = {
        'ORDEM': index + 1,
        'TURMA': r.cls.name,
        'ESTUDANTE (A-Z)': r.student.name,
        'PERÍODO': r.cls.shift.replace('Turno ', '').toUpperCase(),
        'ETAPA DE ENSINO': r.rep.isEducacaoInfantil
          ? 'EDUCAÇÃO INFANTIL'
          : 'ENSINO FUNDAMENTAL',
        'META MÍNIMA LEGAL': `≥${r.rep.minLegalPresencePercent}%`,
        'BIMESTRE DE REFERÊNCIA': currentBimester.shortLabel,
        ...monthCols,
        'FALTAS NO BIMESTRE': r.rep.totalFaltasBimestre,
        'ATESTADOS NO BIMESTRE': r.rep.totalAtestadosBimestre,
        'POSSUI ATESTADO?': r.hasAtestado
          ? `SIM (${r.rep.totalAtestadosBimestre} atestado(s))`
          : 'NÃO (Sem atestado)',
        '% PRESENÇA BIMESTRE': `${r.rep.frequenciaBimestrePercent}%`,
        'PIOR MÊS NO BIMESTRE': `${r.worstMonthName} (${r.worstMonthPercent}%)`,
        'STATUS META': r.isBelowTarget
          ? `ABAIXO DA META (<${r.rep.minLegalPresencePercent}%)`
          : `DENTRO DA META (≥${r.rep.minLegalPresencePercent}%)`,
        'RA': `${r.student.ra}-${r.student.digRa}`,
        'NIS (BOLSA FAMÍLIA)': safeNis,
        'RESPONSÁVEL / TELEFONE': `${getStudentParentsDisplay(r.student).map((p) => `${p.roleLabel}: ${p.name}`).join(' / ') || '—'} (${safePhone})`,
      };

      const sanitizedObj: Record<string, any> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) {
          sanitizedObj[k] = `'${v}`;
        } else {
          sanitizedObj[k] = v;
        }
      }
      return sanitizedObj;
    });

    addSecurityAuditLog({
      userEmail: 'emebjfreitas@jundiai.sp.gov.br',
      userName: 'Equipe Administrativa',
      userRole: 'admin',
      eventType: 'STUDENT_DATA_EXPORTED',
      actionTitle: 'Exportação Nominal Bolsa Família (.XLS)',
      details: `Exportadas listas nominais (${exportObjects.length} registros) do bimestre ${currentBimester.shortLabel}. Anônimo LGPD: ${anonymize}.`,
      targetResource: 'Listas Nominais Bolsa Família',
      severity: 'info',
    });

    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportObjects);
    const safeSheetName = `Bolsa_${currentBimester.id.toUpperCase()}`.slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
    const fileName = `Listas_Nominais_Bolsa_Familia_${currentBimester.id}_2027.xls`;
    XLSX.writeFile(wb, fileName, { bookType: 'biff8' });
    showToast(`Arquivo ${fileName} exportado com sucesso (${exportObjects.length} estudantes).`);
  };

  if (userRole !== 'admin') {
    return (
      <div className="max-w-lg mx-auto my-12 p-8 glass-surface-strong rounded-3xl text-center space-y-3">
        <Lock className="w-9 h-9 text-[var(--status-absent-fg)] mx-auto" />
        <h2 className="font-display text-lg font-bold text-[var(--text-primary)] tracking-tight">
          Acesso Restrito à Equipe Administrativa
        </h2>
        <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
          O acompanhamento nominal do Bolsa Família e condicionalidades LDB é exclusivo da Equipe Administrativa.
        </p>
      </div>
    );
  }

  const hasActiveFilters =
    selectedClassFilter !== 'all' ||
    selectedSchoolGroup !== 'all' ||
    selectedAtestadoFilter !== 'all' ||
    !onlyBelowTarget ||
    searchQuery.trim() !== '';

  return (
    <div className="flex flex-col w-full min-w-0 max-w-6xl mx-auto space-y-5 pb-16 animate-gentle-fade text-[var(--text-primary)]">
      {toastMsg && (
        <ModalPortal>
          <div className="fixed bottom-20 lg:bottom-6 left-4 right-4 z-[var(--z-status)] max-w-md mx-auto animate-in fade-in duration-100 pointer-events-none">
            <div className="glass-surface-strong text-[var(--text-primary)] px-4 py-3 rounded-2xl shadow-[var(--shadow-elevated)] flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-[19px] h-[19px] text-[var(--status-present-fg)] shrink-0" />
              <p className="text-sm font-medium leading-snug break-words min-w-0">{toastMsg}</p>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* CABEÇALHO DA TELA BOLSA FAMÍLIA */}
      <header className="glass-surface-strong rounded-3xl p-3.5 sm:p-7 space-y-2.5 min-w-0">
        <div className="flex items-center justify-between gap-3 flex-wrap min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight leading-tight break-words">
                  Estudantes Beneficiados do Bolsa Família
                </h1>
                <span
                  data-status="warning"
                  className="px-2.5 py-0.5 rounded-full bg-[var(--status-justified-solid)] text-[var(--text-on-primary)] text-xs font-semibold uppercase"
                >
                  Admin · MEC / LDB 2027
                </span>
              </div>
              <p className="mt-0.5 text-xs sm:text-[13px] font-normal text-[var(--text-muted)] tabular-nums">
                {currentBimester.label} · Meta MEC: ≥60% Infantil / ≥75% Fundamental · {filteredRows.length}{' '}
                {filteredRows.length === 1 ? 'estudante' : 'estudantes'} listados
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Seletor de Modo: Grade vs Lista */}
            <div className="ios-segmented inline-flex items-center gap-0.5 p-1 rounded-full">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`min-h-[32px] px-3.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-[var(--surface-base)] text-[var(--text-primary)] font-semibold shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title="Exibir grade de cartões"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grade</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('compact')}
                className={`min-h-[32px] px-3.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'compact'
                    ? 'bg-[var(--surface-base)] text-[var(--text-primary)] font-semibold shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                title="Exibir lista compacta"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lista</span>
              </button>
            </div>

            <ExportFormatButton
              label="Exportar Lista"
              variant="primary"
              disabled={groupedByClass.length === 0}
              onExport={async (format) => {
                if (groupedByClass.length === 0) {
                  showToast('Nenhum estudante listado no filtro atual para exportar.');
                  return;
                }
                if (format === 'xls') {
                  await handleExportXLS();
                  return;
                }
                const orderedRows = groupedByClass.flatMap((g) => g.rows);
                const report = buildBolsaFamiliaNominalReport({
                  rows: orderedRows,
                  bimesterId: currentBimester.id,
                  bimesterLabel: currentBimester.label,
                  bimesterShortLabel: currentBimester.shortLabel,
                });
                const fileName = await exportUniversalReport(report, format);
                showToast(`Arquivo ${fileName} exportado com sucesso (${orderedRows.length} estudantes).`);
              }}
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-4 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-base)] shadow-[var(--shadow-card)] text-[var(--text-primary)] font-semibold text-xs sm:text-[13px] flex items-center gap-1.5 cursor-pointer transition-all"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden min-[400px]:inline">Imprimir</span>
            </button>
          </div>
        </div>

        {/* BARRA DE BUSCA RÁPIDA */}
        <div className="relative min-w-0">
          <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome, RA, NIS (Bolsa Família) ou responsável..."
            aria-label="Buscar estudante nas listas nominais do Bolsa Família"
            className="w-full min-h-[44px] pl-11 pr-11 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Limpar busca"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* FILTROS GERAIS: BIMESTRE, STATUS DE ALERTA E ATESTADO */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <CustomSelect
            value={selectedBimesterId}
            onChange={(val) => setSelectedBimesterId(val as BimesterId2027)}
            options={OFFICIAL_BIMESTERS_2027.map((bim) => ({
              value: bim.id,
              label: bim.label,
            }))}
            variant="pill"
            size="sm"
            ariaLabel="Bimestre de referência"
            className="min-h-[38px]"
          />

          <button
            type="button"
            onClick={() => setOnlyBelowTarget((prev) => !prev)}
            className={`min-h-[38px] px-4 rounded-full text-xs sm:text-[13px] font-semibold cursor-pointer transition-colors tabular-nums ${
              onlyBelowTarget
                ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] shadow-xs'
                : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-base)] text-[var(--text-primary)]'
            }`}
          >
            {onlyBelowTarget
              ? `Abaixo da Meta MEC (${counts.belowTarget})`
              : `Todos os Listados (${counts.totalEvaluated})`}
          </button>

          <CustomSelect
            value={selectedAtestadoFilter}
            onChange={(val) => setSelectedAtestadoFilter(val as 'all' | 'com_atestado' | 'sem_atestado')}
            options={[
              { value: 'all', label: 'Atestado Médico: Todos' },
              { value: 'com_atestado', label: 'Com Atestado Registrado' },
              { value: 'sem_atestado', label: 'Sem Atestado (Faltas Diretas)' },
            ]}
            variant="pill"
            size="sm"
            ariaLabel="Filtrar por atestado médico"
            className="min-h-[38px]"
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSelectedSchoolGroup('all');
                setSelectedClassFilter('all');
                setSelectedAtestadoFilter('all');
                setOnlyBelowTarget(sourceScope === 'all_school');
                setSearchQuery('');
              }}
              className="min-h-[38px] px-3.5 rounded-full text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </header>

      {/* =====================================================================
          CAMPO ADMIN: COLAR LISTA DE BENEFICIÁRIOS E COMPUTAR FALTAS NO BIMESTRE
          ===================================================================== */}
      <section className="glass-surface-strong rounded-3xl p-3.5 sm:p-3.5 space-y-2.5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-[var(--action-primary)] shrink-0" />
                <span>Computar Lista Colada de Beneficiários no Bimestre</span>
              </h2>
              {computedRawList.trim().length > 0 && (
                <span
                  data-status="info"
                  className="px-2.5 py-0.5 rounded-full bg-[var(--action-primary)] text-[var(--text-on-primary)] text-xs font-semibold tabular-nums"
                >
                  {pastedMatchResult.matchedItems.length} localizado(s) · {currentBimester.shortLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Cole nomes completos, números de NIS ou RAs (um por linha ou copiados de planilha/Gov.br). O sistema cruza automaticamente com todas as turmas e soma as faltas dentro do <span className="font-semibold text-[var(--text-primary)]">{currentBimester.label}</span>.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {computedRawList.trim().length > 0 && (
              <div className="ios-segmented flex items-center gap-1 p-1 rounded-full">
                <button
                  type="button"
                  onClick={() => {
                    setSourceScope('pasted_beneficiaries');
                    setOnlyBelowTarget(false);
                  }}
                  className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                    sourceScope === 'pasted_beneficiaries'
                      ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Lista Colada ({pastedMatchResult.matchedItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSourceScope('all_school')}
                  className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                    sourceScope === 'all_school'
                      ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Base Completa ({allSchoolEvaluatedRows.length})
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsPastePanelOpen((prev) => !prev)}
              aria-expanded={isPastePanelOpen}
              className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-base)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>{isPastePanelOpen ? 'Ocultar campo' : 'Colar / Editar lista'}</span>
              {isPastePanelOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {isPastePanelOpen && (
          <div className="space-y-3">
            <label htmlFor="bolsa-familia-paste-input" className="sr-only">
              Cole a lista de estudantes beneficiários do Bolsa Família
            </label>
            <textarea
              id="bolsa-familia-paste-input"
              rows={4}
              value={pastedListText}
              onChange={(e) => setPastedListText(e.target.value)}
              placeholder={"Cole aqui a lista dos beneficiários (um por linha — nome, NIS ou RA).\nExemplo:\nANA CLARA DE OLIVEIRA\n16254897123\nJOÃO PEDRO SANTOS"}
              className="w-full p-3.5 rounded-2xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-medium leading-relaxed resize-y transition-colors"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleComputePastedList}
                  className="min-h-[42px] px-5 py-2 rounded-full bg-[var(--status-present-solid)] hover:brightness-95 text-[var(--text-on-primary)] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-xs"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>Computar Faltas no {currentBimester.shortLabel}</span>
                </button>

                {pastedEvaluatedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyComputedList}
                    className="min-h-[42px] px-4 py-2 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-base)] text-[var(--action-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {copiedComputedSummary ? (
                      <Check className="w-4 h-4 text-[var(--status-present-fg)] shrink-0" />
                    ) : (
                      <Copy className="w-4 h-4 shrink-0" />
                    )}
                    <span>{copiedComputedSummary ? 'Resumo Copiado!' : 'Copiar Lista com Faltas'}</span>
                  </button>
                )}
              </div>

              {(pastedListText.trim().length > 0 || computedRawList.trim().length > 0) && (
                <button
                  type="button"
                  onClick={handleClearPastedList}
                  className="min-h-[40px] px-3.5 rounded-full bg-[var(--feedback-danger-bg)] hover:brightness-95 text-[var(--feedback-danger-fg)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Limpar Lista Colada</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Resumo do Cômputo Bimestral quando a Lista Colada estiver ativa */}
        {sourceScope === 'pasted_beneficiaries' && computedRawList.trim().length > 0 && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
              <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)]">
                <span className="block text-[11px] font-semibold text-[var(--text-muted)]">Beneficiários Colados</span>
                <span className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                  {pastedMatchResult.matchedItems.length}
                  <span className="text-xs font-sans font-normal text-[var(--text-muted)] ml-1">
                    de {pastedMatchResult.parsedLinesCount} linha(s)
                  </span>
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)]">
                <span className="block text-[11px] font-semibold text-[var(--text-muted)]">
                  Faltas ({currentBimester.shortLabel})
                </span>
                <span className="font-display text-lg font-bold text-[var(--status-absent-fg)] tabular-nums">
                  {formatFaltas(pastedSummaryStats.totalFaltas)}
                </span>
                <span className="block text-[11px] text-[var(--text-muted)]">
                  {pastedSummaryStats.totalSemAtestado} s/ atestado · {pastedSummaryStats.totalAtestados} at.
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)]">
                <span className="block text-[11px] font-semibold text-[var(--text-muted)]">Abaixo da Meta MEC</span>
                <span className="font-display text-lg font-bold text-[var(--status-justified-fg)] tabular-nums">
                  {pastedSummaryStats.belowTarget} estudante(s)
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] flex flex-col justify-between">
                <span className="block text-[11px] font-semibold text-[var(--text-muted)]">Não Localizados</span>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                    {pastedMatchResult.unmatchedLines.length}
                  </span>
                  {pastedMatchResult.unmatchedLines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowUnmatchedDetails((prev) => !prev)}
                      className="text-xs font-semibold text-[var(--action-primary)] hover:underline cursor-pointer"
                    >
                      {showUnmatchedDetails ? 'Ocultar' : 'Ver nomes'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {showUnmatchedDetails && pastedMatchResult.unmatchedLines.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] space-y-2 text-xs">
                <p className="font-semibold">
                  Linhas coladas não encontradas na base atual da escola ({pastedMatchResult.unmatchedLines.length}):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {pastedMatchResult.unmatchedLines.map((line, idx) => (
                    <span
                      key={`${line}-${idx}`}
                      className="px-2.5 py-1 rounded-xl bg-[var(--surface-base)] text-[var(--text-primary)] font-medium shadow-xs"
                    >
                      {line}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* =====================================================================
          SISTEMA DE ABAS POR TURMA & GRUPOS ESCOLARES (NOVA NAVEGAÇÃO RÁPIDA)
          ===================================================================== */}
      <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5 min-w-0">
        {/* Nível 1: Seletor Segmentado de Grupo Escolar */}
        <div className="space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5">
              <Folder className="w-[17px] h-[17px] text-[var(--action-primary)]" />
              <span>Grupos Escolares</span>
            </span>
            <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
              {visibleTabClasses.length} turmas disponíveis · <strong className="text-[var(--status-absent-fg)]">{totalBelowInVisibleGroup}</strong> em alerta no grupo
            </span>
          </div>

          <div className="ios-segmented flex flex-wrap items-center gap-1.5 p-1 rounded-full">
            {SCHOOL_GROUPS.map((grp) => {
              const isSelected = selectedSchoolGroup === grp.id;
              return (
                <button
                  key={grp.id}
                  type="button"
                  onClick={() => {
                    setSelectedSchoolGroup(grp.id);
                    if (selectedClassFilter !== 'all') {
                      const isStillInGroup = classes
                        .filter((c) => isClassInSchoolGroup(c, grp.id))
                        .some((c) => c.id === selectedClassFilter);
                      if (!isStillInGroup) {
                        setSelectedClassFilter('all');
                      }
                    }
                  }}
                  className={`min-h-[36px] px-4 rounded-full text-xs sm:text-[13px] font-semibold cursor-pointer transition-all duration-150 ${
                    isSelected
                      ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                  }`}
                  title={grp.description}
                >
                  {grp.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Nível 2: Barra de Abas Horizontais por Turma */}
        <div className="space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] flex items-center gap-1.5">
              <PanelsTopLeft className="w-[17px] h-[17px] text-[var(--action-primary)]" />
              <span>Abas de Turmas</span>
            </span>
            {selectedClassFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedClassFilter('all')}
                className="text-xs font-semibold text-[var(--action-primary)] hover:underline cursor-pointer flex items-center gap-1"
              >
                <LayoutGrid className="w-[15px] h-[15px]" />
                <span>Ver Todas as Turmas Juntas</span>
              </button>
            )}
          </div>

          <div className="relative min-w-0" ref={tabsRowRef}>
            <div className="flex items-center gap-2 overflow-x-auto pb-2 pt-1 scroll-smooth no-scrollbar">
              {/* Aba Consolidada: Todas as Turmas */}
              <button
                type="button"
                onClick={() => setSelectedClassFilter('all')}
                className={`min-h-[42px] px-4 rounded-full text-xs sm:text-[13px] font-semibold flex items-center gap-2 shrink-0 cursor-pointer transition-all duration-150 ${
                  selectedClassFilter === 'all'
                    ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs'
                    : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                }`}
              >
                <LayoutDashboard className="w-[18px] h-[18px]" />
                <span>Todas ({visibleTabClasses.length})</span>
                {totalBelowInVisibleGroup > 0 && (
                  <span
                    data-status={selectedClassFilter === 'all' ? undefined : 'danger'}
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                      selectedClassFilter === 'all'
                        ? 'bg-[var(--text-on-primary)]/20 text-[var(--text-on-primary)]'
                        : 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)]'
                    }`}
                  >
                    {totalBelowInVisibleGroup}
                  </span>
                )}
              </button>

              {/* Abas Individuais para Cada Turma */}
              {visibleTabClasses.map((cls) => {
                const isSelected = selectedClassFilter === cls.id;
                const stats = classStatsMap.get(cls.id) || { total: 0, belowTarget: 0, withAtestado: 0 };
                const hasAlert = stats.belowTarget > 0;
                const shiftFull = cls.shift.replace('Turno ', '');

                return (
                  <button
                    key={cls.id}
                    type="button"
                    onClick={() => setSelectedClassFilter(cls.id)}
                    className={`min-h-[42px] px-4 rounded-full text-xs sm:text-[13px] font-semibold flex items-center gap-2 shrink-0 cursor-pointer transition-all duration-150 ${
                      isSelected
                        ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs'
                        : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{cls.name}</span>
                    <span
                      className={`text-[11px] font-medium ${
                        isSelected ? 'text-[var(--text-on-primary)] opacity-80' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {shiftFull}
                    </span>
                    <span
                      data-status={hasAlert ? 'danger' : undefined}
                      className={`min-w-[20px] px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums text-center ${
                        isSelected
                          ? hasAlert
                            ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)]'
                            : 'bg-[var(--text-on-primary)]/20 text-[var(--text-on-primary)]'
                          : hasAlert
                          ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)]'
                          : 'bg-[var(--surface-base)] text-[var(--text-secondary)]'
                      }`}
                      title={
                        hasAlert
                          ? `${stats.belowTarget} estudante(s) abaixo da meta legal`
                          : 'Nenhum estudante abaixo da meta'
                      }
                    >
                      {stats.belowTarget}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Navegação Rápida Anterior / Próxima Turma */}
          {activeSelectedClass && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handlePrevClass}
                  className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Turma Anterior</span>
                </button>
                <button
                  type="button"
                  onClick={handleNextClass}
                  className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>Próxima Turma</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
                <span>
                  Turma <strong className="text-[var(--text-primary)]">{currentClassIndex + 1}</strong> de{' '}
                  <strong className="text-[var(--text-primary)]">{visibleTabClasses.length}</strong>
                </span>
                <span>·</span>
                <span className="text-[var(--text-primary)] font-semibold">{activeSelectedClass.name}</span>
                <span>({activeSelectedClass.shift.replace('Turno ', '')})</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* PAINEL HERO DA TURMA ATIVA (QUANDO UMA TURMA INDIVIDUAL ESTÁ SELECIONADA) */}
      {activeSelectedClass && (
        <section className="glass-surface-strong rounded-3xl p-3.5 sm:p-7 space-y-2.5 animate-gentle-fade text-[var(--text-primary)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-3 py-0.5 rounded-full bg-[var(--surface-sunken)] text-[var(--text-primary)] text-xs font-semibold uppercase">
                  {activeSelectedClass.shift.replace('Turno ', '').toUpperCase()}
                </span>
                {activeSelectedClass.room && (
                  <span className="text-xs text-[var(--text-muted)]">Sala {activeSelectedClass.room}</span>
                )}
                <span className="text-[var(--text-muted)]">·</span>
                <span className="text-xs text-[var(--text-muted)]">
                  {activeSelectedClass.name.toUpperCase().startsWith('GRUPO') ||
                  activeSelectedClass.grade.toUpperCase().includes('INFANTIL')
                    ? 'Meta LDB Educação Infantil: ≥ 60%'
                    : 'Meta LDB Ensino Fundamental: ≥ 75%'}
                </span>
              </div>

              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                {activeSelectedClass.name}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                Regente PEB I: <strong className="text-[var(--text-primary)] font-semibold">{activeSelectedClass.teacherName || 'Não informado'}</strong>
              </p>
            </div>

            {/* Contadores da Turma e Alternância Rápida de Visualização */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setOnlyBelowTarget(true)}
                className={`min-h-[40px] px-4 rounded-full text-xs sm:text-[13px] font-semibold cursor-pointer transition-all flex items-center gap-2 ${
                  onlyBelowTarget
                    ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] shadow-xs'
                    : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] hover:brightness-95'
                }`}
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Apenas em Alerta ({classStatsMap.get(activeSelectedClass.id)?.belowTarget || 0})</span>
              </button>

              <button
                type="button"
                onClick={() => setOnlyBelowTarget(false)}
                className={`min-h-[40px] px-4 rounded-full text-xs sm:text-[13px] font-semibold cursor-pointer transition-all flex items-center gap-2 ${
                  !onlyBelowTarget
                    ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs'
                    : 'bg-[var(--surface-sunken)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Todos da Turma ({classStatsMap.get(activeSelectedClass.id)?.total || 0})</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ESTADO VAZIO */}
      {groupedByClass.length === 0 ? (
        <div className="glass-surface-strong rounded-3xl p-10 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] flex items-center justify-center mx-auto">
            <BadgeCheck className="w-8 h-8" />
          </div>
          <h3 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)]">
            {activeSelectedClass
              ? `A turma ${activeSelectedClass.name} está 100% regular!`
              : 'Nenhum estudante encontrado para os filtros selecionados'}
          </h3>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
            {activeSelectedClass
              ? `Todos os ${classStatsMap.get(activeSelectedClass.id)?.total || 0} estudantes desta turma cumpriram a meta de presença no ${currentBimester.label}.`
              : 'Ajuste os filtros de busca ou alterne para visualizar todos os estudantes ativos.'}
          </p>
          {activeSelectedClass && onlyBelowTarget && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setOnlyBelowTarget(false)}
                className="min-h-[44px] px-6 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold cursor-pointer shadow-xs"
              >
                Ver todos os {classStatsMap.get(activeSelectedClass.id)?.total || 0} estudantes desta turma
              </button>
            </div>
          )}
        </div>
      ) : (
        <div ref={listTopRef} className="space-y-3 scroll-mt-24">
          {paginatedGroupedByClass.map((group) => {
            const isInfantil =
              group.cls.name.toUpperCase().startsWith('GRUPO') ||
              group.cls.grade.toUpperCase().includes('INFANTIL');

            return (
              <section key={group.cls.id} className="space-y-3.5 min-w-0">
                {/* Cabeçalho da Turma no modo consolidado */}
                {selectedClassFilter === 'all' && (
                  <div className="flex items-baseline justify-between gap-2 px-4 py-2.5 glass-surface rounded-2xl">
                    <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
                      <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                        {group.cls.name}
                      </h2>
                      <span className="text-xs font-medium text-[var(--text-muted)]">
                        {group.cls.shift.replace('Turno ', '')} ·{' '}
                        {isInfantil ? 'Meta legal 60%' : 'Meta legal 75%'}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums shrink-0">
                      {group.rows.length}{' '}
                      {group.rows.length === 1 ? 'estudante' : 'estudantes'}
                    </span>
                  </div>
                )}

                {/* MODO 1: GRADE DE CARTÕES DE ESTUDANTES */}
                {viewMode === 'grid' ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 min-[1360px]:grid-cols-3 gap-3.5 items-stretch min-w-0">
                    {group.rows.map((row) => {
                      const { student, cls, rep, hasAtestado, isBelowTarget } = row;
                      const hasPdf = Boolean(
                        (student.fichaPdfDriveUrl && student.fichaPdfDriveUrl.trim().length > 0) ||
                          (student.fichaPdfDriveId && student.fichaPdfDriveId.trim().length > 0)
                      );
                      const maskSensitive = Boolean(getStoredLgpdConfig().maskSensitiveDataByDefault);
                      const waList = buildWhatsAppLinksFromPhoneString(
                        student.telefones || student.guardianPhone,
                        student.name
                      );
                      const parents = getStudentParentsDisplay(student);
                      const disabilityLabel = getStudentDisabilityDisplay(student);
                      const siblingsInfo = getStudentSiblingsDisplay(student, classes);

                      return (
                        <article
                          key={`${cls.id}-${student.id}`}
                          className={`rounded-3xl p-4 sm:p-3.5 flex flex-col justify-between gap-3.5 min-w-0 card-interactive shadow-[var(--shadow-card)] ${
                            isBelowTarget
                              ? 'bg-[var(--feedback-danger-bg)] hover:brightness-95'
                              : 'glass-surface hover:bg-[var(--surface-hover)]'
                          }`}
                        >
                          <div className="space-y-2.5 min-w-0">
                            {/* Topo do Cartão: Nome do Estudante + Avatar */}
                            <div className="flex items-start gap-3.5 min-w-0">
                              <StudentAvatar
                                student={student}
                                size="lg"
                                onUploadPhotoClick={() => onOpenPhotoModal(student, cls.name)}
                                className="bg-[var(--surface-sunken)]"
                              />

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1.5 min-w-0">
                                  <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)] tabular-nums truncate">
                                    <span>Nº {student.number.toString().padStart(2, '0')}</span>
                                    {student.ra && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>RA {student.ra}{student.digRa ? `-${student.digRa}` : ''}</span>
                                      </>
                                    )}
                                  </div>
                                  <span
                                    className={`text-[13px] font-display font-bold tabular-nums shrink-0 ${
                                      isBelowTarget ? 'text-[var(--status-absent-fg)]' : 'text-[var(--status-present-fg)]'
                                    }`}
                                  >
                                    {rep.frequenciaBimestrePercent}%
                                  </span>
                                </div>

                                <h3 className="mt-0.5 font-display text-[16px] sm:text-[17px] font-bold text-[var(--text-primary)] tracking-tight leading-[1.24] break-words">
                                  {student.name}
                                </h3>

                                {disabilityLabel && (
                                  <div className="mt-1">
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] text-[11px] font-semibold leading-tight break-words">
                                      {disabilityLabel}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Cômputo no Bimestre */}
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                              <span
                                data-status={
                                  rep.totalFaltasBimestre > 0
                                    ? isBelowTarget
                                      ? 'error'
                                      : 'warning'
                                    : 'success'
                                }
                                className={`px-2 py-0.5 rounded-md text-[var(--text-on-primary)] font-semibold text-[11px] ${
                                  rep.totalFaltasBimestre > 0
                                    ? isBelowTarget
                                      ? 'bg-[var(--status-absent-solid)]'
                                      : 'bg-[var(--status-justified-solid)]'
                                    : 'bg-[var(--status-present-solid)]'
                                }`}
                              >
                                {formatFaltas(rep.totalFaltasBimestre)} no {currentBimester.shortLabel}
                              </span>
                              <span>{formatDL(rep.totalDiasBimestre)}</span>
                              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                              <span>{hasAtestado ? formatAtestados(rep.totalAtestadosBimestre) : 'Sem atestado'}</span>
                              {student.nis && (
                                <>
                                  <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                                  <span className="text-[var(--status-justified-fg)] tabular-nums font-semibold">
                                    NIS {maskSensitive ? maskSensitiveText(student.nis, 'nis') : student.nis}
                                  </span>
                                </>
                              )}
                            </div>

                            {/* Responsáveis (Mãe e Pai) e Contato com Link WhatsApp */}
                            {(parents.length > 0 || waList.length > 0) && (
                              <div className="space-y-1 text-[12px] text-[var(--text-secondary)] min-w-0">
                                {parents.length > 0 && (
                                  <div className="space-y-0.5 min-w-0">
                                    {parents.map((p, pIdx) => (
                                      <p key={`${p.roleLabel}-${pIdx}`} className="truncate leading-snug">
                                        <span className="font-semibold text-[var(--text-muted)]">{p.roleLabel}:</span>{' '}
                                        <span className="text-[var(--text-primary)] font-medium">{p.name}</span>
                                      </p>
                                    ))}
                                  </div>
                                )}
                                {waList.length > 0 && (
                                  <div className="pt-0.5">
                                    {maskSensitive ? (
                                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                                        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                        <span>{maskSensitiveText(waList[0].display, 'phone')}</span>
                                      </span>
                                    ) : (
                                      <a
                                        href={waList[0].waUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--status-present-fg)] hover:underline tabular-nums"
                                      >
                                        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                        <span>{waList[0].display}</span>
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Irmãos na Escola (Nomes e Turmas Visíveis) */}
                            {siblingsInfo.hasSiblings && (
                              <div
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] text-[11.5px] font-semibold leading-snug max-w-full"
                                title={siblingsInfo.fullTooltip}
                              >
                                <Users className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">
                                  {siblingsInfo.label}: {siblingsInfo.summaryText}
                                </span>
                              </div>
                            )}

                            {/* Detalhamento Mensal no Bimestre */}
                            {rep.monthsBreakdown.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] font-medium tabular-nums">
                                {rep.monthsBreakdown.map((mb) => (
                                  <span
                                    key={mb.monthName}
                                    className={`px-2 py-0.5 rounded-lg ${
                                      mb.isBelowLegalThreshold
                                        ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] font-semibold'
                                        : 'bg-[var(--surface-sunken)] text-[var(--text-muted)]'
                                    }`}
                                  >
                                    {mb.monthName}: {formatFreqPercent(mb.frequenciaPercent)} ({formatFaltas(mb.faltas)})
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Ações Rápidas no Rodapé do Cartão */}
                          <div className="flex flex-wrap items-center gap-2 pt-1 mt-auto min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenPhotoModal(student, cls.name)}
                              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[12px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                              title="Atualizar foto"
                            >
                              <Camera className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                              <span>Foto</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onOpenStudentPdf(student, cls.name)}
                              className={`h-9 px-3.5 rounded-full font-semibold text-[12px] flex-1 min-w-[138px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                                hasPdf
                                  ? 'bg-[var(--action-primary-soft)] hover:brightness-95 text-[var(--action-primary)]'
                                  : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                              }`}
                              title="Abrir ficha informativa PDF"
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span>Ficha Informativa</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                onOpenStudentGrid(student, cls.id, cls.name, cls.classesHeld || 20)
                              }
                              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[12px] flex-1 min-w-[138px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                              title="Abrir ficha cadastral do estudante"
                            >
                              <LayoutGrid className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                              <span>Dados Cadastrais</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  /* MODO 2: LISTA COMPACTA SEM CONTORNOS */
                  <div className="glass-surface-strong rounded-3xl overflow-hidden">
                    {group.rows.map((row, idx) => {
                      const { student, cls, rep, hasAtestado, isBelowTarget } = row;
                      const hasPdf = Boolean(
                        (student.fichaPdfDriveUrl && student.fichaPdfDriveUrl.trim().length > 0) ||
                          (student.fichaPdfDriveId && student.fichaPdfDriveId.trim().length > 0)
                      );
                      const disabilityLabel = getStudentDisabilityDisplay(student);
                      const parents = getStudentParentsDisplay(student);
                      const siblingsInfo = getStudentSiblingsDisplay(student, classes);
                      const maskSensitive = Boolean(getStoredLgpdConfig().maskSensitiveDataByDefault);

                      return (
                        <div
                          key={`${cls.id}-${student.id}`}
                          className={`w-full min-w-0 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            idx % 2 === 1 ? 'bg-[var(--surface-sunken)]/55' : 'bg-transparent'
                          } hover:bg-[var(--surface-hover)]`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0 flex-1">
                            <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums w-6 text-center shrink-0">
                              {(idx + 1).toString().padStart(2, '0')}
                            </span>

                            <StudentAvatar
                              student={student}
                              size="md"
                              onUploadPhotoClick={() => onOpenPhotoModal(student, cls.name)}
                              className="bg-[var(--surface-sunken)]"
                            />

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-display block text-[15px] sm:text-[16px] font-bold text-[var(--text-primary)] leading-snug break-words tracking-tight">
                                  {student.name}
                                </span>
                                {disabilityLabel && (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] font-semibold text-[11px] shrink-0">
                                    {disabilityLabel}
                                  </span>
                                )}
                                {siblingsInfo.hasSiblings && (
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] font-semibold text-[11px] max-w-full"
                                    title={siblingsInfo.fullTooltip}
                                  >
                                    <Users className="w-3 h-3 shrink-0" />
                                    <span className="truncate">
                                      {siblingsInfo.label}: {siblingsInfo.summaryText}
                                    </span>
                                  </span>
                                )}
                              </div>

                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                                <span>Nº {student.number.toString().padStart(2, '0')}</span>
                                {student.ra && (
                                  <>
                                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                                    <span>RA {student.ra}{student.digRa ? `-${student.digRa}` : ''}</span>
                                  </>
                                )}
                                {student.nis && (
                                  <>
                                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                                    <span className="text-[var(--status-justified-fg)] font-semibold">
                                      NIS {maskSensitive ? maskSensitiveText(student.nis, 'nis') : student.nis}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                                <span
                                  data-status={
                                    rep.totalFaltasBimestre > 0
                                      ? isBelowTarget
                                        ? 'danger'
                                        : 'warning'
                                      : 'success'
                                  }
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[var(--text-on-primary)] font-semibold text-[11px] ${
                                    rep.totalFaltasBimestre > 0
                                      ? isBelowTarget
                                        ? 'bg-[var(--status-absent-solid)]'
                                        : 'bg-[var(--status-justified-solid)]'
                                      : 'bg-[var(--status-present-solid)]'
                                  }`}
                                >
                                  {formatFaltas(rep.totalFaltasBimestre)} no {currentBimester.shortLabel}
                                </span>
                                <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                                <span>{hasAtestado ? formatAtestados(rep.totalAtestadosBimestre) : 'sem atestado'}</span>
                              </div>

                              {parents.length > 0 && (
                                <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)] truncate">
                                  {parents.map((p) => `${p.roleLabel}: ${p.name}`).join(' · ')}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0">
                            <span
                              className={`font-display text-base font-bold tabular-nums ${
                                isBelowTarget ? 'text-[var(--status-absent-fg)]' : 'text-[var(--status-present-fg)]'
                              }`}
                            >
                              {rep.frequenciaBimestrePercent}%
                            </span>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenStudentGrid(student, cls.id, cls.name, cls.classesHeld || 20)
                                }
                                className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <LayoutGrid className="w-[15px] h-[15px] text-[var(--text-muted)] shrink-0" />
                                <span>Dados Cadastrais</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => onOpenStudentPdf(student, cls.name)}
                                className={`h-9 px-3.5 rounded-full font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                                  hasPdf
                                    ? 'bg-[var(--action-primary-soft)] hover:brightness-95 text-[var(--action-primary)]'
                                    : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                                }`}
                              >
                                <FileText className="w-[15px] h-[15px] shrink-0" />
                                <span>Ficha Informativa</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          <PaginationBar
            currentPage={safePage}
            totalItems={orderedFilteredRows.length}
            pageSize={PAGE_SIZE}
            onPageChange={handlePageChange}
            itemLabel="estudantes"
          />
        </div>
      )}
    </div>
  );
};
