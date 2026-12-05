import React, { useMemo, useState, useEffect, useRef, Suspense, lazy } from 'react';
import {
  AuthorizedUser,
  ClassGroup,
  Student,
  UserRole,
  SchoolNotice,
  AttendanceWindowConfig,
  ScreenType,
} from '../types';
import {
  evaluateAttendanceLaunchWindow,
  getStoredOfficialCalendarConfig,
  isStrictSchoolAdmin,
} from '../services/db';
import { getDefaultReferencePeriod } from '../utils/attendanceRules';
import { QuadroAvisosDirecao } from './QuadroAvisosDirecao';
import { LembretePrazoFrequenciaCard } from './LembretePrazoFrequenciaCard';
import { ResumoFaltasCriticasCard } from './ResumoFaltasCriticasCard';
import { PaginationBar } from './ui/PaginationBar';
import { motion, useReducedMotion } from 'framer-motion';
import { SFSymbol } from './ui/SFSymbol';
import { triggerMenuHaptic } from '../utils/haptics';
import { toast } from 'sonner';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { exportUniversalReport } from '../utils/universalExport';
import { buildHomeSchoolOverviewReport } from '../utils/reportBuilders';
import {
  getStudentDisabilityDisplay,
  getStudentParentsDisplay,
  getStudentSiblingsDisplay,
} from '../utils/studentDisplayHelpers';
import { Badge, Button, Card, EmptyState, SkeletonCard, Tabs } from './ui';

const HomeAttendanceChart = lazy(() => import('./HomeAttendanceChart'));

interface HomeScreenProps {
  userRole: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  userName?: string;
  userEmail?: string;
  classes: ClassGroup[];
  assignedClassId: string;
  assignedClassIds?: string[];
  schoolNotices?: SchoolNotice[];
  attendanceWindowConfig: AttendanceWindowConfig;
  onNavigateToScreen: (screen: ScreenType) => void;
  onSelectClassForDetails?: (cls: ClassGroup) => void;
  onSelectClassForMonthlyAttendance: (cls: ClassGroup) => void;
  onSelectStudentForConsecutiveScreen?: (classId: string, studentId: string) => void;
  onOpenStudentGrid?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student, className: string) => void;
  onSaveSchoolNotices?: (updatedNotices: SchoolNotice[]) => void;
  onMarkNoticeRead?: (
    noticeIds: string[],
    reader: { userEmail: string; userName: string; userRole?: string }
  ) => void;
  onNavigateToAcessos?: () => void;
  onOpenClassPendingFichas?: (cls: ClassGroup) => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  userRole,
  teacherRoleType,
  userName = 'Educador(a)',
  userEmail,
  classes = [],
  assignedClassId,
  assignedClassIds = [],
  schoolNotices = [],
  attendanceWindowConfig,
  onNavigateToScreen,
  onSelectClassForDetails,
  onSelectClassForMonthlyAttendance,
  onSelectStudentForConsecutiveScreen,
  onOpenStudentGrid,
  onOpenStudentPdf,
  onSaveSchoolNotices,
  onMarkNoticeRead,
  onNavigateToAcessos,
  onOpenClassPendingFichas,
}) => {
  const isStrictAdmin = isStrictSchoolAdmin(userRole, teacherRoleType, userEmail);
  const canLaunchAttendance =
    isStrictAdmin || userRole === 'usuario';
  const prefersReducedMotion = useReducedMotion();
  const tapAnimation = prefersReducedMotion ? undefined : { scale: 0.97 };

  const [selectedShiftFilter, setSelectedShiftFilter] = useState<'TODOS' | 'MANHÃ' | 'TARDE'>('TODOS');
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [classesPage, setClassesPage] = useState(1);
  const classesSectionRef = useRef<HTMLElement | null>(null);
  const HOME_CLASSES_PAGE_SIZE = 8;
  const [activeHubTab, setActiveHubTab] = useState<'prazos' | 'busca_ativa'>('prazos');
  const [chartFilterShift, setChartFilterShift] = useState<'all' | 'MANHÃ' | 'TARDE'>('all');
  const [chartSortMode, setChartSortMode] = useState<'default' | 'asc'>('default');
  const [showAllMissingFichasClasses, setShowAllMissingFichasClasses] = useState(false);
  const [copiedFamilyFichaPrompt, setCopiedFamilyFichaPrompt] = useState(false);

  const referencePeriod = useMemo(() => getDefaultReferencePeriod(new Date()), []);
  const activeSchoolYear = useMemo(
    () => getStoredOfficialCalendarConfig().year || referencePeriod.year || 2027,
    [referencePeriod.year]
  );
  const windowEval = useMemo(
    () => evaluateAttendanceLaunchWindow(attendanceWindowConfig),
    [attendanceWindowConfig]
  );

  const visibleBaseClasses = useMemo(() => {
    if (userRole !== 'usuario') return classes;
    const allowedIds =
      assignedClassIds.length > 0 ? assignedClassIds : assignedClassId ? [assignedClassId] : [];
    const matched = classes.filter((c) => allowedIds.includes(c.id));
    return matched.length > 0 ? matched : classes.slice(0, 1);
  }, [classes, userRole, assignedClassId, assignedClassIds]);

  const schoolStats = useMemo(() => {
    let totalStudents = 0;
    let activeStudents = 0;
    let aeeCount = 0;
    let sumPresence = 0;
    let countedClasses = 0;
    let criticalConsecutiveCount = 0;
    let morningCount = 0;
    let afternoonCount = 0;
    let launchedClassesCount = 0;

    visibleBaseClasses.forEach((cls) => {
      totalStudents += cls.students.length;
      if (!cls.isPending && cls.students.length > 0) {
        launchedClassesCount++;
      }
      if (typeof cls.presenceRate === 'number' && cls.presenceRate > 0) {
        sumPresence += cls.presenceRate;
        countedClasses++;
      }

      cls.students.forEach((s) => {
        const sit = (s.situacao || 'ATIVO').toUpperCase().trim();
        const isMoved =
          sit.includes('BXTR') || sit.includes('TRANSF') || sit.includes('REMAN') || sit.includes('RM');
        if (!isMoved) {
          activeStudents++;
          if ((s.deficiencia || '').trim().length > 0) aeeCount++;
        }
        if (s.consecutiveAbsenceAlert?.active) {
          criticalConsecutiveCount++;
        }
      });

      const isMorning =
        (cls.shift || '').toUpperCase().includes('MANHÃ') || cls.periodo === 'MANHÃ';
      if (isMorning) morningCount++;
      else afternoonCount++;
    });

    const avgPresence = countedClasses > 0 ? Math.round(sumPresence / countedClasses) : 0;

    return {
      totalClasses: visibleBaseClasses.length,
      launchedClassesCount,
      morningCount,
      afternoonCount,
      totalStudents,
      activeStudents,
      aeeCount,
      avgPresence,
      criticalConsecutiveCount,
    };
  }, [visibleBaseClasses]);

  // Levantamento de estudantes ativos ainda sem Ficha Informativa preenchida/anexada
  const missingFichasSummary = useMemo(() => {
    const classesWithMissing: Array<{
      classGroup: ClassGroup;
      missingStudents: Student[];
    }> = [];
    let totalMissing = 0;

    visibleBaseClasses.forEach((cls) => {
      const missingStudents = cls.students.filter((s) => {
        const sit = (s.situacao || 'ATIVO').toUpperCase().trim();
        const isMoved =
          sit.includes('BXTR') || sit.includes('TRANSF') || sit.includes('REMAN') || sit.includes('RM');
        if (isMoved) return false;
        const hasFicha = Boolean(
          (s.fichaPdfDriveUrl && s.fichaPdfDriveUrl.trim().length > 0) ||
            (s.fichaPdfDriveId && s.fichaPdfDriveId.trim().length > 0)
        );
        return !hasFicha;
      });
      if (missingStudents.length > 0) {
        totalMissing += missingStudents.length;
        classesWithMissing.push({
          classGroup: cls,
          missingStudents: [...missingStudents].sort((a, b) => a.number - b.number),
        });
      }
    });

    return {
      totalMissing,
      classesWithMissing,
      firstPendingClass: classesWithMissing[0]?.classGroup || visibleBaseClasses[0],
    };
  }, [visibleBaseClasses]);

  const handleCopyFamilyFichaRequest = async () => {
    const message =
      'Prezados responsáveis, solicitamos a gentileza de preencher e encaminhar a Ficha Informativa do(a) estudante para atualização do prontuário escolar na EMEB Prof. Joaquim Candelário de Freitas. Contamos com a colaboração da família!';
    try {
      await navigator.clipboard.writeText(message);
      setCopiedFamilyFichaPrompt(true);
      toast.success('Recado copiado! Basta repassar no WhatsApp ou bilhete das famílias.');
      window.setTimeout(() => setCopiedFamilyFichaPrompt(false), 3000);
    } catch {
      toast.info(message);
    }
  };

  const filteredClasses = useMemo(() => {
    let list = visibleBaseClasses;
    if (selectedShiftFilter === 'MANHÃ') {
      list = list.filter(
        (c) => (c.shift || '').toUpperCase().includes('MANHÃ') || c.periodo === 'MANHÃ'
      );
    } else if (selectedShiftFilter === 'TARDE') {
      list = list.filter(
        (c) => (c.shift || '').toUpperCase().includes('TARDE') || c.periodo === 'TARDE'
      );
    }
    return list;
  }, [visibleBaseClasses, selectedShiftFilter]);

  const globalSearchResults = useMemo(() => {
    const normalizeSearch = (val?: string) =>
      String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const q = normalizeSearch(globalSearchQuery);
    if (!q) {
      return {
        hasQuery: false,
        classes: [] as ClassGroup[],
        students: [] as Array<{ student: Student; classGroup: ClassGroup }>,
        totalStudentsMatched: 0,
      };
    }

    const qDigits = q.replace(/\D/g, '');
    const matchedClasses = visibleBaseClasses.filter((cls) => {
      return (
        normalizeSearch(cls.name).includes(q) ||
        normalizeSearch(cls.turmaAbrev).includes(q) ||
        normalizeSearch(cls.teacherName).includes(q) ||
        normalizeSearch(cls.room).includes(q) ||
        normalizeSearch(cls.shift).includes(q)
      );
    });

    const matchedStudents: Array<{ student: Student; classGroup: ClassGroup }> = [];
    for (const cls of visibleBaseClasses) {
      for (const st of cls.students) {
        const nameNorm = normalizeSearch(st.estudante || st.name);
        const altNameNorm = normalizeSearch(st.name);
        const raNorm = normalizeSearch(st.ra);
        const raDigits = (st.ra || '').replace(/\D/g, '');
        const numStr = String(st.number ?? '').padStart(2, '0');
        const clsNorm = normalizeSearch(cls.name);

        const matches =
          nameNorm.includes(q) ||
          altNameNorm.includes(q) ||
          raNorm.includes(q) ||
          (qDigits.length >= 2 && raDigits.includes(qDigits)) ||
          numStr === q ||
          String(st.number) === q ||
          (`${clsNorm} ${numStr}`).includes(q);

        if (matches) {
          matchedStudents.push({ student: st, classGroup: cls });
        }
      }
    }

    return {
      hasQuery: true,
      classes: matchedClasses,
      students: matchedStudents.slice(0, 12),
      totalStudentsMatched: matchedStudents.length,
    };
  }, [visibleBaseClasses, globalSearchQuery]);

  useEffect(() => {
    setClassesPage(1);
  }, [selectedShiftFilter]);

  const totalClassesPages = Math.max(1, Math.ceil(filteredClasses.length / HOME_CLASSES_PAGE_SIZE));
  const safeClassesPage = Math.min(classesPage, totalClassesPages);
  const displayedClasses = useMemo(() => {
    const start = (safeClassesPage - 1) * HOME_CLASSES_PAGE_SIZE;
    return filteredClasses.slice(start, start + HOME_CLASSES_PAGE_SIZE);
  }, [filteredClasses, safeClassesPage]);

  const chartData = useMemo(() => {
    const filtered = visibleBaseClasses.filter((c) => {
      if (chartFilterShift === 'all') return true;
      return (c.shift || '').toUpperCase().includes(chartFilterShift);
    });

    const mapped = filtered.map((c) => {
      const presenceVal =
        c.students.length === 0
          ? 0
          : typeof c.presenceRate === 'number' && !Number.isNaN(c.presenceRate)
          ? Math.max(0, Math.min(100, Math.round(c.presenceRate)))
          : 0;
      return {
        id: c.id,
        classRef: c,
        name: c.name,
        shortName: c.name,
        presence: presenceVal,
        studentsCount: c.students.length,
        shift: c.shift || 'Integral',
        teacherName: c.teacherName || 'Regente atribuído',
      };
    });

    if (chartSortMode === 'asc') {
      return [...mapped].sort((a, b) => a.presence - b.presence);
    }
    return mapped;
  }, [visibleBaseClasses, chartFilterShift, chartSortMode]);

  const chartBandSummary = useMemo(() => {
    if (chartData.length === 0) {
      return { avg: 0, regular: 0, attention: 0, below: 0 };
    }
    let sum = 0;
    let regular = 0;
    let attention = 0;
    let below = 0;
    chartData.forEach((d) => {
      sum += d.presence;
      if (d.presence < 75) below++;
      else if (d.presence < 85) attention++;
      else regular++;
    });
    return {
      avg: Math.round(sum / chartData.length),
      regular,
      attention,
      below,
    };
  }, [chartData]);

  const todayFormatted = useMemo(() => {
    try {
      const str = new Intl.DateTimeFormat('pt-BR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date());
      return str.charAt(0).toUpperCase() + str.slice(1);
    } catch {
      return 'Hoje';
    }
  }, []);

  const formattedGreetingName = useMemo(() => {
    if (!userName) return 'Educador(a)';
    const trimmed = userName.trim();
    if (
      trimmed.includes('EMEB Professor Joaquim Candelário') ||
      trimmed.includes('Direção / Admin') ||
      trimmed.includes('Direção') ||
      trimmed.startsWith('EMEB')
    ) {
      return 'Equipe Administrativa';
    }
    const clean = trimmed.replace(/\s*\(.*?\)\s*/g, '').trim();
    return clean || 'Educador(a)';
  }, [userName]);

  const roleLabel = isStrictAdmin
    ? 'Equipe Administrativa'
    : teacherRoleType === 'aee'
    ? 'Educação Especial (AEE)'
    : teacherRoleType === 'apoio'
    ? 'Apoio Pedagógico'
    : userRole === 'peb2'
    ? 'Especialista PEB II'
    : 'Regente PEB I';

  const primaryTeacherClass = visibleBaseClasses[0];

  const showRoleInSubline =
    formattedGreetingName.trim().toLowerCase() !== roleLabel.trim().toLowerCase();

  return (
    <div className="flex flex-col w-full min-w-0 max-w-[1600px] mx-auto space-y-3 pb-20 text-[var(--text-primary)] animate-gentle-fade">
      {/* 1. CABEÇALHO INSTITUCIONAL SEMI-GLASS + INDICADORES ESSENCIAIS */}
      <Card variant="glass" containerQuery className="p-3.5 sm:p-8 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="space-y-1.5 min-w-0 flex-1">
            <p className="text-xs sm:text-[13px] font-semibold text-[var(--text-muted)] tracking-tight text-balance break-words flex items-center gap-1.5 uppercase">
              <SFSymbol name="school" filled size={15} className="text-[var(--action-primary)] shrink-0" />
              <span>EMEB Prof. Joaquim Candelário de Freitas · Ano Letivo {activeSchoolYear}</span>
            </p>
            <h1 className="text-2xl sm:text-[32px] font-bold tracking-tight text-[var(--text-primary)] text-balance break-words leading-tight">
              Olá, {formattedGreetingName}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-[var(--text-muted)] break-words">
              {showRoleInSubline && (
                <>
                  <span className="font-semibold text-[var(--text-primary)]">{roleLabel}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="font-normal text-[var(--text-secondary)]">{todayFormatted}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto min-w-0 shrink-0">
            <ExportFormatButton
              label="Exportar Panorama"
              variant="secondary"
              onExport={async (format) => {
                const report = buildHomeSchoolOverviewReport({
                  classes: visibleBaseClasses,
                  schoolYear: activeSchoolYear,
                  activeStudents: schoolStats.activeStudents,
                  aeeCount: schoolStats.aeeCount,
                  avgPresence: schoolStats.avgPresence,
                  criticalConsecutiveCount: schoolStats.criticalConsecutiveCount,
                  missingFichasTotal: missingFichasSummary.totalMissing,
                  userName,
                });
                const fileName = await exportUniversalReport(report, format);
                toast.success(`Arquivo ${fileName} baixado com sucesso!`);
              }}
            />

            {canLaunchAttendance ? (
              <motion.button
                type="button"
                whileTap={tapAnimation}
                onClick={() => {
                  triggerMenuHaptic('medium');
                  onNavigateToScreen('frequencia_mensal');
                }}
                 className="w-full sm:w-auto min-h-[44px] py-2 px-5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-sm font-semibold inline-flex items-center justify-center text-center whitespace-nowrap gap-2 cursor-pointer transition-all duration-150 active:scale-95 shadow-[var(--shadow-card)]"
               >
                 <SFSymbol name="event_available" filled size={18} weight={500} className="shrink-0" />
                 <span>Informar Faltas · {referencePeriod.monthName}</span>
               </motion.button>
             ) : (
               <motion.button
                 type="button"
                 whileTap={tapAnimation}
                 onClick={() => {
                   triggerMenuHaptic('light');
                   onNavigateToScreen('turmas');
                 }}
                 className="w-full sm:w-auto min-h-[44px] py-2 px-5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-sm font-semibold inline-flex items-center justify-center text-center whitespace-nowrap gap-2 cursor-pointer transition-all duration-150 active:scale-95 shadow-[var(--shadow-card)]"
               >
                 <SFSymbol name="groups" filled size={18} weight={500} className="shrink-0" />
                 <span>Ver Turmas ({schoolStats.totalClasses})</span>
               </motion.button>
             )}
           </div>
         </div>

         {/* Faixa Unificada de KPIs Semi-Glass */}
         <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 min-w-0 items-stretch">
           <div className="p-4 sm:p-3.5 rounded-2xl glass-tile shadow-[var(--shadow-card)] min-w-0 flex flex-col justify-between h-full">
             <div className="flex items-start justify-between gap-2">
               <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-muted)] leading-snug">
                 Estudantes Ativos
               </span>
               <span className="w-7 h-7 rounded-xl bg-[var(--surface-sunken)] text-[var(--action-primary-text)] flex items-center justify-center shrink-0">
                 <SFSymbol name="groups" filled size={15} weight={500} />
               </span>
             </div>
             <span className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] tabular-nums block my-1.5 leading-tight">
               {schoolStats.activeStudents}
             </span>
             <span className="text-xs text-[var(--text-muted)] font-normal tabular-nums block">
               {schoolStats.aeeCount} em AEE
             </span>
           </div>

           {userRole === 'usuario' && primaryTeacherClass ? (
             <motion.button
               type="button"
               whileTap={tapAnimation}
               onClick={() => {
                 triggerMenuHaptic('light');
                 onNavigateToScreen('detalhes');
               }}
               className="text-left p-4 sm:p-3.5 rounded-2xl glass-tile card-interactive shadow-[var(--shadow-card)] cursor-pointer min-w-0 flex flex-col justify-between h-full"
             >
               <div className="flex items-start justify-between gap-2 w-full">
                 <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-muted)] leading-snug">
                   Minha Turma
                 </span>
                 <span className="w-7 h-7 rounded-xl bg-[var(--surface-sunken)] text-[var(--action-primary-text)] flex items-center justify-center shrink-0">
                   <SFSymbol name="school" filled size={15} weight={500} />
                 </span>
               </div>
               <span className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] block my-1.5 leading-tight truncate">
                 {primaryTeacherClass.name}
               </span>
               <span className="text-xs text-[var(--text-muted)] font-normal block truncate">
                 {primaryTeacherClass.shift.replace('Turno ', '')} · {primaryTeacherClass.room || 'Sala'}
               </span>
             </motion.button>
           ) : (
             <motion.button
               type="button"
               whileTap={tapAnimation}
               onClick={() => {
                 triggerMenuHaptic('light');
                 onNavigateToScreen('turmas');
               }}
               className="text-left p-4 sm:p-3.5 rounded-2xl glass-tile card-interactive shadow-[var(--shadow-card)] cursor-pointer min-w-0 flex flex-col justify-between h-full"
             >
               <div className="flex items-start justify-between gap-2 w-full">
                 <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-muted)] leading-snug">
                   Turmas
                 </span>
                 <span className="w-7 h-7 rounded-xl bg-[var(--surface-sunken)] text-[var(--action-primary-text)] flex items-center justify-center shrink-0">
                   <SFSymbol name="school" filled size={15} weight={500} />
                 </span>
               </div>
               <span className="text-2xl sm:text-[28px] font-bold text-[var(--text-primary)] tabular-nums block my-1.5 leading-tight">
                 {schoolStats.totalClasses}
               </span>
               <span className="text-xs text-[var(--text-muted)] font-normal tabular-nums block">
                 {schoolStats.morningCount} manhã · {schoolStats.afternoonCount} tarde
               </span>
             </motion.button>
           )}

           <div className="p-4 sm:p-3.5 rounded-2xl glass-tile shadow-[var(--shadow-card)] min-w-0 flex flex-col justify-between h-full">
             <div className="flex items-start justify-between gap-2">
               <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-muted)] leading-snug">
                 Presença Média
               </span>
               <span className="w-7 h-7 rounded-xl bg-[var(--status-present-bg)] text-[var(--status-present-fg)] flex items-center justify-center shrink-0">
                 <SFSymbol name="verified" filled size={15} weight={500} />
               </span>
             </div>
             <span className="text-2xl sm:text-[28px] font-bold text-[var(--status-present-fg)] tabular-nums block my-1.5 leading-tight">
               {schoolStats.avgPresence}%
             </span>
             <span className="text-xs text-[var(--text-muted)] font-normal block">Meta MEC ≥ 75%</span>
           </div>

           <motion.button
             type="button"
             whileTap={tapAnimation}
             onClick={() => {
               triggerMenuHaptic('light');
               onNavigateToScreen('faltas_consecutivas');
             }}
             className="text-left p-4 sm:p-3.5 rounded-2xl glass-tile card-interactive shadow-[var(--shadow-card)] cursor-pointer min-w-0 flex flex-col justify-between h-full"
           >
             <div className="flex items-start justify-between gap-2 w-full">
               <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-muted)] leading-snug">
                 Busca Ativa (ECA)
               </span>
               <span className="w-7 h-7 rounded-xl bg-[var(--status-absent-bg)] text-[var(--status-absent-fg)] flex items-center justify-center shrink-0">
                 <SFSymbol name="gpp_maybe" filled size={15} weight={500} />
               </span>
             </div>
             <span className="text-2xl sm:text-[28px] font-bold text-[var(--status-absent-fg)] tabular-nums block my-1.5 leading-tight">
               {schoolStats.criticalConsecutiveCount}
             </span>
             <span className="text-xs text-[var(--text-muted)] font-normal flex items-center justify-between gap-1 w-full">
               <span>Casos em atenção</span>
               <SFSymbol name="chevron_right" size={15} weight={500} className="text-[var(--text-muted)]" />
             </span>
           </motion.button>

           <div className="p-4 sm:p-3.5 rounded-2xl glass-tile shadow-[var(--shadow-card)] col-span-2 sm:col-span-1 min-w-0 flex flex-col justify-between h-full">
             <div className="flex items-start justify-between gap-2">
               <span className="text-xs sm:text-[13px] font-semibold text-[var(--text-muted)] leading-snug">
                 Referência
               </span>
               <span className="w-7 h-7 rounded-xl bg-[var(--surface-sunken)] text-[var(--action-primary-text)] flex items-center justify-center shrink-0">
                 <SFSymbol name="calendar_month" filled size={15} weight={500} />
               </span>
             </div>
             <span className="text-lg sm:text-xl font-bold text-[var(--text-primary)] block my-1.5 leading-tight whitespace-nowrap">
               {referencePeriod.monthName}/{referencePeriod.year}
             </span>
             <div className="flex items-center gap-1.5 flex-wrap">
               <Badge tone={windowEval.isAllowedToLaunch ? 'success' : 'neutral'}>
                 {windowEval.isAllowedToLaunch ? 'Janela aberta' : 'Consulta disponível'}
               </Badge>
               {userRole !== 'usuario' && schoolStats.totalClasses > 1 && (
                 <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                   {schoolStats.launchedClassesCount}/{schoolStats.totalClasses} turmas lançadas
                 </span>
               )}
             </div>
           </div>
         </div>

        {/* Barra de Pesquisa Global Instantânea (Turmas e Estudantes) */}
        <div className="pt-1 space-y-3 min-w-0">
          <div className="relative w-full">
            <SFSymbol
              name="search"
              size={18}
              weight={500}
              className="text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="search"
              value={globalSearchQuery}
              onChange={(e) => setGlobalSearchQuery(e.target.value)}
              placeholder={
                userRole === 'usuario'
                  ? 'Pesquisar estudante ou RA na sua turma...'
                  : 'Pesquisar turma, docente, estudante ou RA instantaneamente...'
              }
              aria-label="Pesquisa global de turmas e estudantes"
              className="w-full min-h-[46px] pl-11 pr-10 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] text-sm sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all duration-150"
            />
            {globalSearchQuery && (
              <button
                type="button"
                onClick={() => setGlobalSearchQuery('')}
                aria-label="Limpar pesquisa global"
                className="w-7 h-7 rounded-full bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer transition-colors"
              >
                <span className="text-xs font-bold leading-none">✕</span>
              </button>
            )}
          </div>

          {globalSearchResults.hasQuery && (
            <div
              role="region"
              aria-label="Resultados da pesquisa global"
              className="rounded-2xl bg-[var(--surface-sunken)] p-4 space-y-2.5 min-w-0 animate-fade-in"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                <span className="font-semibold">
                  Resultados para &ldquo;{globalSearchQuery.trim()}&rdquo;:{' '}
                  <strong className="text-[var(--text-primary)] tabular-nums">
                    {globalSearchResults.classes.length} turma(s)
                  </strong>{' '}
                  e{' '}
                  <strong className="text-[var(--text-primary)] tabular-nums">
                    {globalSearchResults.totalStudentsMatched} estudante(s)
                  </strong>
                </span>
                {globalSearchResults.totalStudentsMatched > globalSearchResults.students.length && (
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">
                    Exibindo os primeiros {globalSearchResults.students.length} estudantes
                  </span>
                )}
              </div>

              {globalSearchResults.classes.length === 0 && globalSearchResults.totalStudentsMatched === 0 ? (
                <EmptyState
                  title="Nenhuma turma ou estudante encontrado"
                  description="Tente buscar por parte do nome do estudante, número do RA, turma (ex: 1º A) ou docente."
                  actionLabel="Limpar pesquisa"
                  onAction={() => setGlobalSearchQuery('')}
                />
              ) : (
                <div className="space-y-2.5 min-w-0">
                  {globalSearchResults.classes.length > 0 && (
                    <div className="space-y-2 min-w-0">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Turmas encontradas ({globalSearchResults.classes.length})
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 min-w-0">
                        {globalSearchResults.classes.slice(0, 6).map((cls) => (
                          <button
                            key={`gsearch-cls-${cls.id}`}
                            type="button"
                            onClick={() => {
                              triggerMenuHaptic('light');
                              if (onSelectClassForDetails) onSelectClassForDetails(cls);
                              else onNavigateToScreen('detalhes');
                            }}
                            className="text-left p-3.5 rounded-xl glass-tile flex items-center justify-between gap-2.5 cursor-pointer min-w-0 group"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--action-primary)] truncate">
                                {cls.name}
                              </p>
                              <p className="text-xs text-[var(--text-muted)] truncate">
                                {cls.teacherName || 'Regente'} · {cls.students.length} aluno(s)
                              </p>
                            </div>
                            <Badge tone="success">
                              {cls.students.length === 0 ? '—' : `${cls.presenceRate}%`}
                            </Badge>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {globalSearchResults.students.length > 0 && (
                    <div className="space-y-2 min-w-0">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Estudantes encontrados ({globalSearchResults.totalStudentsMatched})
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 min-w-0">
                        {globalSearchResults.students.map(({ student: st, classGroup: cls }) => {
                          const hasPdf = Boolean(
                            (st.fichaPdfDriveUrl && st.fichaPdfDriveUrl.trim().length > 0) ||
                              (st.fichaPdfDriveId && st.fichaPdfDriveId.trim().length > 0)
                          );
                          const disabilityLabel = getStudentDisabilityDisplay(st);
                          const parents = getStudentParentsDisplay(st);
                          const siblingsInfo = getStudentSiblingsDisplay(st, classes);

                          return (
                            <div
                              key={`gsearch-stu-${cls.id}-${st.id}`}
                              className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface-base)] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <span className="text-xs font-semibold tabular-nums text-[var(--action-primary)] shrink-0">
                                    Nº {String(st.number).padStart(2, '0')}
                                  </span>
                                  <p className="text-sm font-semibold text-[var(--text-primary)] break-words leading-snug">
                                    {st.estudante || st.name}
                                  </p>
                                  {disabilityLabel && (
                                    <Badge tone="info">{disabilityLabel}</Badge>
                                  )}
                                </div>
                                <p className="text-xs text-[var(--text-muted)] truncate">
                                  {cls.name}
                                  {st.ra ? ` · RA ${st.ra}` : ''}
                                  {st.situacao && st.situacao !== 'ATIVO' ? ` · ${st.situacao}` : ''}
                                </p>
                                {parents.length > 0 && (
                                  <p className="text-[11.5px] text-[var(--text-secondary)] truncate">
                                    {parents.map((p) => `${p.roleLabel}: ${p.name}`).join(' · ')}
                                  </p>
                                )}
                                {siblingsInfo.hasSiblings && (
                                  <p
                                    className="text-[11.5px] font-semibold text-[var(--status-present-fg)] truncate"
                                    title={siblingsInfo.fullTooltip}
                                  >
                                    {siblingsInfo.label}: {siblingsInfo.summaryText}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {onOpenStudentGrid && (
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    onClick={() => {
                                      triggerMenuHaptic('light');
                                      onOpenStudentGrid(st);
                                    }}
                                  >
                                    Dados Cadastrais
                                  </Button>
                                )}
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    triggerMenuHaptic('light');
                                    if (onSelectClassForDetails) onSelectClassForDetails(cls);
                                    else onNavigateToScreen('detalhes');
                                  }}
                                >
                                  Turma
                                </Button>
                                {hasPdf && onOpenStudentPdf && (
                                  <Button
                                    variant="success"
                                    size="sm"
                                    onClick={() => {
                                      triggerMenuHaptic('light');
                                      onOpenStudentPdf(st, cls.name);
                                    }}
                                  >
                                    Ficha PDF
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* AVISO INICIAL: FICHAS INFORMATIVAS NÃO PREENCHIDAS */}
      {missingFichasSummary.totalMissing > 0 && (
        <section
          aria-label="Aviso de Fichas Informativas Pendentes"
          className="glass-surface rounded-3xl p-3.5 sm:p-3.5 space-y-2.5 min-w-0"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-2xl bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] flex items-center justify-center shrink-0 mt-0.5">
                <SFSymbol name="description" filled size={20} weight={500} />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight break-words">
                    Fichas Informativas Pendentes
                  </h2>
                </div>
                <p className="text-xs sm:text-[13.5px] text-[var(--text-secondary)] leading-relaxed break-words">
                  <strong className="font-semibold text-[var(--feedback-warning-fg)] tabular-nums">
                    {missingFichasSummary.totalMissing} estudante(s)
                  </strong>{' '}
                  em{' '}
                  <strong className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {missingFichasSummary.classesWithMissing.length} turma(s)
                  </strong>{' '}
                  sem Ficha Informativa anexada.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <motion.button
                type="button"
                whileTap={tapAnimation}
                onClick={() => {
                  triggerMenuHaptic('light');
                  void handleCopyFamilyFichaRequest();
                }}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors active:scale-95"
              >
                {copiedFamilyFichaPrompt ? (
                  <>
                    <SFSymbol name="check" size={16} weight={600} className="text-[var(--status-present-fg)]" />
                    <span>Recado copiado</span>
                  </>
                ) : (
                  <>
                    <SFSymbol name="content_copy" size={16} weight={500} className="text-[var(--action-primary)]" />
                    <span>Copiar recado para família</span>
                  </>
                )}
              </motion.button>

              {missingFichasSummary.firstPendingClass && (
                <motion.button
                  type="button"
                  whileTap={tapAnimation}
                  onClick={() => {
                    triggerMenuHaptic('light');
                    if (onOpenClassPendingFichas) {
                      onOpenClassPendingFichas(missingFichasSummary.firstPendingClass);
                    } else if (onSelectClassForDetails) {
                      onSelectClassForDetails(missingFichasSummary.firstPendingClass);
                    } else {
                      onNavigateToScreen('detalhes');
                    }
                  }}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors active:scale-95"
                >
                  <span>Ver pendentes</span>
                  <SFSymbol name="chevron_right" size={16} weight={500} />
                </motion.button>
              )}
            </div>
          </div>

          {/* Lista compacta de estudantes/turmas com Ficha Informativa pendente */}
          {userRole === 'usuario' && missingFichasSummary.classesWithMissing[0] ? (
            <div className="p-3.5 rounded-2xl bg-[var(--feedback-warning-bg)] space-y-2">
              <span className="text-xs font-semibold text-[var(--feedback-warning-fg)] block">
                Estudantes sem Ficha Informativa em {missingFichasSummary.classesWithMissing[0].classGroup.name}:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(showAllMissingFichasClasses
                  ? missingFichasSummary.classesWithMissing[0].missingStudents
                  : missingFichasSummary.classesWithMissing[0].missingStudents.slice(0, 8)
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() =>
                      onOpenStudentPdf
                        ? onOpenStudentPdf(st, missingFichasSummary.classesWithMissing[0].classGroup.name)
                        : onOpenClassPendingFichas?.(missingFichasSummary.classesWithMissing[0].classGroup)
                    }
                    className="px-2.5 py-1 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] tabular-nums cursor-pointer transition-colors shadow-2xs"
                  >
                    {st.number.toString().padStart(2, '0')} · {st.name}
                  </button>
                ))}
                {missingFichasSummary.classesWithMissing[0].missingStudents.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllMissingFichasClasses((prev) => !prev)}
                    className="px-2.5 py-1 rounded-xl text-xs font-semibold text-[var(--action-primary)] hover:underline cursor-pointer"
                  >
                    {showAllMissingFichasClasses
                      ? 'Mostrar menos'
                      : `+${missingFichasSummary.classesWithMissing[0].missingStudents.length - 8} estudantes`}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {(showAllMissingFichasClasses
                ? missingFichasSummary.classesWithMissing
                : missingFichasSummary.classesWithMissing.slice(0, 8)
              ).map(({ classGroup: cls, missingStudents }) => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => {
                    triggerMenuHaptic('light');
                    if (onOpenClassPendingFichas) {
                      onOpenClassPendingFichas(cls);
                    } else if (onSelectClassForDetails) {
                      onSelectClassForDetails(cls);
                    } else {
                      onNavigateToScreen('detalhes');
                    }
                  }}
                  className="min-h-[34px] px-3.5 py-1 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 tabular-nums cursor-pointer transition-colors"
                >
                  <span>{cls.name}</span>
                  <span className="px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--status-justified-solid)] text-white">
                    {missingStudents.length}
                  </span>
                </button>
              ))}
              {missingFichasSummary.classesWithMissing.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllMissingFichasClasses((prev) => !prev)}
                  className="px-2.5 py-1.5 text-xs font-semibold text-[var(--action-primary)] hover:underline cursor-pointer"
                >
                  {showAllMissingFichasClasses
                    ? 'Ocultar turmas extras'
                    : `Ver todas (${missingFichasSummary.classesWithMissing.length} turmas)`}
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* QUADRO DE AVISOS DA DIREÇÃO */}
      <QuadroAvisosDirecao
        notices={schoolNotices}
        canManage={isStrictAdmin}
        userEmail={userEmail}
        userName={userName}
        userRoleLabel={roleLabel}
        onSaveNotices={onSaveSchoolNotices}
        onMarkNoticesRead={onMarkNoticeRead}
      />

      {/* 2. SELETOR DIRETO DE TURMAS */}
      {userRole !== 'usuario' && (
      <section ref={classesSectionRef} className="glass-surface rounded-3xl p-3.5 sm:p-3.5 space-y-5 min-w-0 scroll-mt-24">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 min-w-0">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] break-words">
              Turmas da Escola ({filteredClasses.length})
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5 break-words">
              Toque em uma turma para abrir a lista nominal, faltas do mês e Fichas Informativas
            </p>
          </div>

          {visibleBaseClasses.length > 1 && (
            <Tabs
              ariaLabel="Filtrar turmas da escola por turno"
              value={selectedShiftFilter}
              onChange={(val) => {
                triggerMenuHaptic('light');
                setSelectedShiftFilter(val);
              }}
              items={[
                { id: 'TODOS', label: 'Todas', badge: schoolStats.totalClasses },
                {
                  id: 'MANHÃ',
                  label: 'Manhã',
                  badge: schoolStats.morningCount,
                  icon: <SFSymbol name="light_mode" filled size={15} className="text-[var(--accent-gold)]" />,
                },
                {
                  id: 'TARDE',
                  label: 'Tarde',
                  badge: schoolStats.afternoonCount,
                  icon: <SFSymbol name="nights_stay" filled size={15} className="text-[var(--action-primary)]" />,
                },
              ]}
            />
          )}
        </div>

        <div
          key={`${selectedShiftFilter}-${safeClassesPage}`}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 min-w-0"
        >
          {displayedClasses.map((cls, index) => {
            const isMorning =
              (cls.shift || '').toUpperCase().includes('MANHÃ') || cls.periodo === 'MANHÃ';
            const presenceTone =
              cls.students.length === 0
                ? 'neutral'
                : cls.presenceRate < 75
                ? 'danger'
                : cls.presenceRate < 85
                ? 'warning'
                : 'success';

            return (
              <motion.button
                key={cls.id}
                type="button"
                initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.05 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0.12, ease: 'easeOut' }
                    : {
                        duration: 0.24,
                        delay: Math.min(index, 7) * 0.025,
                        ease: [0.22, 1, 0.36, 1],
                      }
                }
                whileTap={tapAnimation}
                onClick={() => {
                  triggerMenuHaptic('light');
                  if (onSelectClassForDetails) onSelectClassForDetails(cls);
                  else onNavigateToScreen('detalhes');
                }}
                className="@container w-full min-w-0 min-h-[122px] text-left glass-tile card-interactive shadow-[var(--shadow-card)] rounded-2xl p-4 sm:p-3.5 flex flex-col justify-between gap-2.5 cursor-pointer group transition-all"
              >
                <div className="flex items-start justify-between gap-2 w-full min-w-0">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base @[240px]:text-[17px] font-bold text-[var(--text-primary)] group-hover:text-[var(--action-primary-text)] transition-colors leading-snug break-words">
                      {cls.name}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-[var(--text-muted)] break-words leading-snug mt-0.5">
                      {isMorning ? 'Manhã' : 'Tarde'} · {cls.room || '—'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <Badge tone={presenceTone} className="tabular-nums">
                      {cls.students.length === 0 ? '—' : `${cls.presenceRate}%`}
                    </Badge>
                    <SFSymbol
                      name="chevron_right"
                      size={18}
                      weight={500}
                      className="text-[var(--text-muted)] group-hover:text-[var(--action-primary-text)] group-hover:translate-x-0.5 transition-all duration-150"
                    />
                  </div>
                </div>

                <div className="w-full space-y-0.5 pt-0.5 min-w-0">
                  <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] font-semibold break-words leading-snug">
                    {cls.teacherName || 'Professor(a) atribuído'}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] font-normal tabular-nums">
                    {cls.students.length} estudantes
                  </p>
                </div>
              </motion.button>
            );
          })}
        </div>

        {filteredClasses.length > HOME_CLASSES_PAGE_SIZE && (
          <PaginationBar
            currentPage={safeClassesPage}
            totalItems={filteredClasses.length}
            pageSize={HOME_CLASSES_PAGE_SIZE}
            onPageChange={(nextPage) => {
              setClassesPage(nextPage);
              classesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            itemLabel="turmas"
          />
        )}

        {filteredClasses.length === 0 && (
          <EmptyState
            title="Nenhuma turma encontrada neste turno"
            description="Selecione outro turno acima para visualizar as turmas."
          />
        )}
      </section>
      )}

      {/* 3. PRAZOS E BUSCA ATIVA */}
      <section
        id="central-comunicados"
        className="glass-surface rounded-3xl p-3.5 sm:p-3.5 space-y-5 min-w-0"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 min-w-0">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] break-words">
              Prazos e Busca Ativa
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5 break-words">
              Prazo mensal de lançamento de faltas e casos prioritários de busca ativa
            </p>
          </div>

          <Tabs
            ariaLabel="Alternar entre prazos e busca ativa"
            value={activeHubTab}
            onChange={(val) => {
              triggerMenuHaptic('light');
              setActiveHubTab(val);
            }}
            items={[
              {
                id: 'prazos',
                label: 'Prazos do Mês',
                icon: <SFSymbol name="schedule" filled={activeHubTab === 'prazos'} size={17} />,
              },
              {
                id: 'busca_ativa',
                label: 'Busca Ativa',
                badge: schoolStats.criticalConsecutiveCount,
                icon: <SFSymbol name="gpp_maybe" filled={activeHubTab === 'busca_ativa'} size={17} />,
              },
            ]}
          />
        </div>

        {activeHubTab === 'prazos' && (
          <LembretePrazoFrequenciaCard
            attendanceWindowConfig={attendanceWindowConfig}
            userRole={userRole}
            teacherRoleType={teacherRoleType}
            userEmail={userEmail}
            userName={userName}
            classes={classes}
            assignedClassId={assignedClassId}
            assignedClassIds={assignedClassIds}
            onOpenMonthlyAttendance={onSelectClassForMonthlyAttendance}
            onNavigateToAcessos={isStrictAdmin ? onNavigateToAcessos : undefined}
          />
        )}

        {activeHubTab === 'busca_ativa' && (
          <ResumoFaltasCriticasCard
            classes={visibleBaseClasses}
            userRole={userRole}
            teacherRoleType={teacherRoleType}
            onSelectStudentForConsecutiveScreen={(cls, student) => {
              onSelectStudentForConsecutiveScreen?.(cls.id, student.id);
            }}
            onOpenStudentGrid={
              onOpenStudentGrid ? (student) => onOpenStudentGrid(student) : undefined
            }
            onOpenStudentPdf={
              onOpenStudentPdf ? (student, className) => onOpenStudentPdf(student, className) : undefined
            }
          />
        )}
      </section>

      {/* 5. GRÁFICO COMPARATIVO POR TURMA */}
      {userRole !== 'usuario' && visibleBaseClasses.length > 1 && (
        <Suspense
          fallback={<SkeletonCard lines={4} />}
        >
          <HomeAttendanceChart
            chartData={chartData}
            chartBandSummary={chartBandSummary}
            chartSortMode={chartSortMode}
            onToggleSortMode={() =>
              setChartSortMode((prev) => (prev === 'default' ? 'asc' : 'default'))
            }
            chartFilterShift={chartFilterShift}
            onChangeFilterShift={setChartFilterShift}
            totalClassesCount={schoolStats.totalClasses}
            morningCount={schoolStats.morningCount}
            afternoonCount={schoolStats.afternoonCount}
            onSelectClass={(cls) => {
              if (onSelectClassForDetails) onSelectClassForDetails(cls);
              else onNavigateToScreen('detalhes');
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
