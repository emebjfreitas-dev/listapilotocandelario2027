import React, { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { useDynamicRowHeight, useVirtualizer } from 'react-window';
import { ClassGroup, Student, UserRole, SchoolNotice } from '../types';
import {
  getStoredLgpdConfig,
  maskSensitiveText,
} from '../services/db';
import {
  DEFAULT_CLASS_EXPORT_COLUMN_IDS,
  ClassExportSortOrder,
  ClassExportStatusFilter,
  downloadClassCustomXLS,
} from '../services/xlsExportService';
import { OFFICIAL_OCTOBER_DAYS } from '../data/mockData';
import {
  getStudentAttendanceMetrics,
  getStudentConsecutiveAlertInfo,
} from '../utils/attendanceRules';
import {
  resolveStudentGender,
  getStudentGenderLabel,
  resolveGuardianRelationshipInfo,
} from '../utils/genderDictionary';
import { StudentAvatar } from './StudentAvatar';
import { StudentDataExpansionPanel } from './StudentDataExpansionPanel';
import { DetalhesExportModal } from './DetalhesExportModal';
import { ModalPortal } from './ui/ModalPortal';
import { PaginationBar } from './ui/PaginationBar';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { exportUniversalReport } from '../utils/universalExport';
import { buildMonthlyAttendanceReport } from '../utils/reportBuilders';
import { getDefaultReferencePeriod } from '../utils/attendanceRules';
import { buildWhatsAppLinksFromPhoneString } from './VisualizarPdfNominalModal';
import { getStudentCumulativeOccurrences } from '../services/pushNotificationService';
import { findStudentSiblings } from '../utils/siblingDetection';
import {
  getStudentDisabilityDisplay,
  getStudentParentsDisplay,
  getStudentSiblingsDisplay,
} from '../utils/studentDisplayHelpers';
import { formatFaltas } from '../utils/attendanceAbbreviations';
import {
  AlertTriangle,
  BadgeCheck,
  BellRing,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCheck,
  Copy,
  Download,
  FileText,
  FileWarning,
  FilterX,
  LayoutGrid,
  List as ListIcon,
  MessageCircle,
  Rows3,
  Search,
  ShieldAlert,
  X,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

type ViewMode = 'grid' | 'compact' | 'table';
type StatusFilter =
  | 'all'
  | 'ativos'
  | 'sem_ficha_pdf'
  | 'movimentados'
  | 'bolsa_familia'
  | 'alerta'
  | 'irmaos';

interface DetalhesTurmaScreenProps {
  classGroup: ClassGroup;
  allClasses?: ClassGroup[];
  assignedClasses?: ClassGroup[];
  onSwitchAssignedClass?: (cls: ClassGroup) => void;
  userRole?: UserRole;
  userEmail?: string;
  userName?: string;
  schoolNotices?: SchoolNotice[];
  onSaveSchoolNotices?: (updatedNotices: SchoolNotice[]) => void;
  isMainAdminAccount?: boolean;
  onReturnToAdminMode?: () => void;
  canLaunchAttendance?: boolean;
  onGoToMonthlyAttendance: () => void;
  onGoToMonthlySummary: () => void;
  onOpenStudentList: () => void;
  onOpenNotes: () => void;
  onOpenStudentGrid?: (student: Student) => void;
  onOpenPhotoModal?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student) => void;
  onNavigateToBolsaFamilia?: () => void;
  onNavigateToConsecutiveAbsences?: () => void;
  onBackToClasses: () => void;
  initialStatusFilter?: StatusFilter;
}

interface EstudanteCardProps {
  student: Student;
  classGroup: ClassGroup;
  allClasses?: ClassGroup[];
  diasLetivosMes: number;
  minLegalPresence: number;
  isExpanded: boolean;
  onToggleExpand: (studentId: string) => void;
  onOpenStudentGrid?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student) => void;
  onOpenPhotoModal?: (student: Student) => void;
  showMissingPdfAction?: boolean;
  renderStudentDetailedExpansion: (student: Student) => React.ReactNode;
}

const EstudanteCard: React.FC<EstudanteCardProps> = memo(({
  student,
  allClasses,
  diasLetivosMes,
  isExpanded,
  onToggleExpand,
  onOpenStudentGrid,
  onOpenStudentPdf,
  onOpenPhotoModal,
  showMissingPdfAction = true,
  renderStudentDetailedExpansion,
}) => {
  const m = getStudentAttendanceMetrics(student, diasLetivosMes, OFFICIAL_OCTOBER_DAYS);
  const sit = (student.situacao || 'ATIVO').toUpperCase().trim();
  const isTransferred = sit.includes('BXTR') || sit.includes('TRANSF');
  const isRemanejado = sit.includes('REMAN') || sit.includes('RM');
  const isOtherNonActive = !isTransferred && !isRemanejado && sit !== 'ATIVO' && sit !== '';
  const isNonActive = isTransferred || isRemanejado || isOtherNonActive;
  const siblingsInfo = useMemo(
    () => getStudentSiblingsDisplay(student, allClasses),
    [student, allClasses]
  );
  const disabilityLabel = getStudentDisabilityDisplay(student);
  const parentsList = getStudentParentsDisplay(student);

  const cardSurfaceClasses = isExpanded
    ? 'glass-surface-strong'
    : isTransferred
    ? 'bg-[var(--feedback-warning-bg)] hover:brightness-95 shadow-[var(--shadow-card)]'
    : isRemanejado
    ? 'bg-[var(--accent-gold-bg)] hover:brightness-95 shadow-[var(--shadow-card)]'
    : isOtherNonActive
    ? 'bg-[var(--surface-sunken)] shadow-[var(--shadow-card)]'
    : 'glass-surface card-interactive';

  const cumulativeOccs = getStudentCumulativeOccurrences(student);
  const latestConsecOcc = cumulativeOccs.length > 0 ? cumulativeOccs[cumulativeOccs.length - 1] : null;
  const consecDaysCount = latestConsecOcc ? latestConsecOcc.selectedDates.length : 0;

  const studentGenderInfo = getStudentGenderLabel(student);
  const hasStudentPdf = Boolean(
    (student.fichaPdfDriveUrl && student.fichaPdfDriveUrl.trim().length > 0) ||
      (student.fichaPdfDriveId && student.fichaPdfDriveId.trim().length > 0)
  );
  const waList = buildWhatsAppLinksFromPhoneString(
    student.telefones || student.guardianPhone,
    student.name
  );
  const maskPhone = Boolean(getStoredLgpdConfig().maskSensitiveDataByDefault);
  const displayPhone = waList[0]
    ? maskPhone
      ? maskSensitiveText(waList[0].display, 'phone')
      : waList[0].display
    : '';

  return (
    <article
      onClick={() => onToggleExpand(student.id)}
      className={`rounded-3xl p-4 sm:p-3.5 flex flex-col justify-between gap-3 cursor-pointer select-none transition-all duration-150 min-w-0 ${
        isExpanded ? '' : 'h-full'
      } ${cardSurfaceClasses}`}
    >
      <div className="space-y-2.5 min-w-0">
        <div className="flex items-start justify-between gap-3 min-w-0">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <StudentAvatar
              student={student}
              size="sm"
              onUploadPhotoClick={onOpenPhotoModal ? () => onOpenPhotoModal(student) : undefined}
              className="w-14 h-14 text-sm shrink-0"
            />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] font-semibold tracking-[-0.006em] text-[var(--text-secondary)] tabular-nums">
                <span>{student.number.toString().padStart(2, '0')}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    m.isBelowLegalThreshold && !isNonActive
                      ? 'text-[var(--status-absent-fg)] font-semibold'
                      : 'text-[var(--text-primary)]'
                  }
                >
                  {m.frequenciaPercent}%
                </span>
                <span aria-hidden="true">·</span>
                <span
                  data-status={
                    m.faltas === 0
                      ? 'success'
                      : m.isBelowLegalThreshold && !isNonActive
                      ? 'danger'
                      : 'warning'
                  }
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[var(--text-on-primary)] font-sans font-medium text-[11px] shadow-2xs ${
                    m.faltas === 0
                      ? 'bg-[var(--status-present-solid)]'
                      : m.isBelowLegalThreshold && !isNonActive
                      ? 'bg-[var(--status-absent-solid)]'
                      : 'bg-[var(--status-justified-solid)]'
                  }`}
                  title={`${m.faltas} falta(s) no mês${m.atestados > 0 ? ` · ${m.atestados} atestado(s)` : ''}`}
                >
                  {formatFaltas(m.faltas)}
                </span>
                {isNonActive && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans font-semibold text-[var(--text-secondary)]">
                      {isTransferred
                        ? studentGenderInfo.transferidoTerm
                        : isRemanejado
                        ? studentGenderInfo.remanejadoTerm
                        : sit}
                    </span>
                  </>
                )}
                {consecDaysCount >= 3 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-sans ${
                        consecDaysCount >= 5
                          ? 'text-[var(--status-absent-fg)] font-semibold'
                          : 'text-[var(--status-justified-fg)] font-semibold'
                      }`}
                    >
                      {consecDaysCount} faltas seguidas
                    </span>
                  </>
                )}
              </div>

              <h3
                className={`mt-1 text-[17px] sm:text-[18px] font-display font-semibold tracking-[-0.02em] leading-[1.24] break-words ${
                  isNonActive ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {student.name}
              </h3>

              {disabilityLabel && (
                <div className="mt-1.5">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] text-[11.5px] font-semibold leading-snug break-words">
                    {disabilityLabel}
                  </span>
                </div>
              )}
            </div>
          </div>

          <ChevronDown
            className={`w-5 h-5 text-[var(--text-muted)] shrink-0 mt-1 transition-transform duration-200 ${
              isExpanded ? 'rotate-180 text-[var(--action-primary-text)]' : ''
            }`}
            aria-hidden="true"
          />
        </div>

        {(parentsList.length > 0 || waList.length > 0 || siblingsInfo.hasSiblings) && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-2xl bg-[var(--surface-sunken)] px-3.5 py-2.5 space-y-1 text-[12px] leading-snug min-w-0"
          >
            {parentsList.length > 0 && (
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="space-y-0.5 min-w-0 flex-1">
                  {parentsList.map((p, idx) => (
                    <div key={`${p.roleLabel}-${idx}`} className="text-[var(--text-secondary)] break-words min-w-0">
                      <span className="font-semibold text-[var(--text-muted)]">{p.roleLabel}: </span>
                      <span className="font-medium text-[var(--text-primary)]">{p.name}</span>
                    </div>
                  ))}
                </div>
                {waList.length > 0 && (
                  <a
                    href={waList[0].waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--status-present-fg)] hover:underline tabular-nums shrink-0 pt-0.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{displayPhone}</span>
                  </a>
                )}
              </div>
            )}

            {parentsList.length === 0 && waList.length > 0 && (
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-[var(--text-muted)]">Contato da família</span>
                <a
                  href={waList[0].waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--status-present-fg)] hover:underline tabular-nums shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{displayPhone}</span>
                </a>
              </div>
            )}

            {siblingsInfo.hasSiblings && (
              <div
                className="flex items-start gap-1.5 text-[11.5px] text-[var(--status-present-fg)] pt-0.5 min-w-0"
                title={siblingsInfo.fullTooltip}
              >
                <Users className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="break-words min-w-0 leading-snug">
                  <strong className="font-semibold">{siblingsInfo.label}: </strong>
                  <span className="font-medium text-[var(--text-primary)]">{siblingsInfo.summaryText}</span>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {isExpanded && renderStudentDetailedExpansion(student)}

      {!isExpanded && (onOpenPhotoModal || onOpenStudentPdf || onOpenStudentGrid) && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center gap-2 min-w-0 pt-1 mt-auto"
        >
          {onOpenPhotoModal && (
            <button
              type="button"
              onClick={() => onOpenPhotoModal(student)}
              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-[0.98]"
            >
              <Camera className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span>Foto</span>
            </button>
          )}

          {onOpenStudentPdf && (hasStudentPdf || showMissingPdfAction) && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenStudentPdf(student);
              }}
              className={`h-9 px-3.5 rounded-full font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap flex-1 min-w-[138px] transition-all cursor-pointer active:scale-[0.98] ${
                hasStudentPdf
                  ? 'bg-[var(--action-primary-soft)] hover:brightness-95 text-[var(--action-primary)]'
                  : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Ficha Informativa</span>
            </button>
          )}

          {onOpenStudentGrid && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenStudentGrid(student);
              }}
              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap flex-1 min-w-[138px] cursor-pointer transition-all active:scale-[0.98]"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span>Dados Cadastrais</span>
            </button>
          )}
        </div>
      )}
    </article>
  );
}, (prev, next) => {
  return (
    prev.student === next.student &&
    prev.allClasses === next.allClasses &&
    prev.isExpanded === next.isExpanded &&
    prev.diasLetivosMes === next.diasLetivosMes &&
    prev.minLegalPresence === next.minLegalPresence &&
    prev.showMissingPdfAction === next.showMissingPdfAction &&
    prev.onOpenPhotoModal === next.onOpenPhotoModal &&
    prev.onOpenStudentPdf === next.onOpenStudentPdf &&
    prev.onOpenStudentGrid === next.onOpenStudentGrid &&
    prev.renderStudentDetailedExpansion === next.renderStudentDetailedExpansion
  );
});
EstudanteCard.displayName = 'EstudanteCard';

interface LinhaEstudanteProps {
  student: Student;
  classGroup: ClassGroup;
  allClasses?: ClassGroup[];
  diasLetivosMes: number;
  minLegalPresence: number;
  isExpanded: boolean;
  onToggleExpand: (studentId: string) => void;
  onOpenStudentGrid?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student) => void;
  onOpenPhotoModal?: (student: Student) => void;
  showMissingPdfAction?: boolean;
  renderStudentDetailedExpansion: (student: Student) => React.ReactNode;
}

const LinhaEstudante: React.FC<LinhaEstudanteProps> = memo(({
  student,
  allClasses,
  diasLetivosMes,
  isExpanded,
  onToggleExpand,
  onOpenStudentGrid,
  onOpenStudentPdf,
  onOpenPhotoModal,
  showMissingPdfAction = true,
  renderStudentDetailedExpansion,
}) => {
  const m = getStudentAttendanceMetrics(student, diasLetivosMes, OFFICIAL_OCTOBER_DAYS);
  const sit = (student.situacao || 'ATIVO').toUpperCase().trim();
  const isTransferred = sit.includes('BXTR') || sit.includes('TRANSF');
  const isRemanejado = sit.includes('REMAN') || sit.includes('RM');
  const isOtherNonActive = !isTransferred && !isRemanejado && sit !== 'ATIVO' && sit !== '';
  const isNonActive = isTransferred || isRemanejado || isOtherNonActive;
  const studentGenderInfo = getStudentGenderLabel(student);
  const disabilityLabel = getStudentDisabilityDisplay(student);
  const parentsList = getStudentParentsDisplay(student);
  const siblingsInfo = useMemo(
    () => getStudentSiblingsDisplay(student, allClasses),
    [student, allClasses]
  );
  const hasPdf = Boolean(
    (student.fichaPdfDriveUrl && student.fichaPdfDriveUrl.trim().length > 0) ||
      (student.fichaPdfDriveId && student.fichaPdfDriveId.trim().length > 0)
  );
  const maskPhone = Boolean(getStoredLgpdConfig().maskSensitiveDataByDefault);
  const waList = buildWhatsAppLinksFromPhoneString(
    student.telefones || student.guardianPhone,
    student.name
  );
  const displayPhone = waList[0]
    ? maskPhone
      ? maskSensitiveText(waList[0].display, 'phone')
      : waList[0].display
    : '';

  return (
    <div
      onClick={() => onToggleExpand(student.id)}
      className={`p-4 sm:px-5 rounded-3xl flex flex-col gap-3 cursor-pointer transition-all duration-150 ${
        isTransferred
          ? 'bg-[var(--feedback-warning-bg)] hover:brightness-95 shadow-[var(--shadow-card)]'
          : isRemanejado
          ? 'bg-[var(--accent-gold-bg)] hover:brightness-95 shadow-[var(--shadow-card)]'
          : isOtherNonActive
          ? 'bg-[var(--surface-sunken)] shadow-[var(--shadow-card)]'
          : 'glass-surface hover:bg-[var(--surface-hover)]'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
          <StudentAvatar
            student={student}
            size="sm"
            onUploadPhotoClick={onOpenPhotoModal ? () => onOpenPhotoModal(student) : undefined}
            className="w-14 h-14 text-sm shrink-0"
          />

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] font-semibold tracking-[-0.006em] text-[var(--text-secondary)] tabular-nums">
              <span>{student.number.toString().padStart(2, '0')}</span>
              <span aria-hidden="true">·</span>
              <span className={m.isBelowLegalThreshold && !isNonActive ? 'text-[var(--status-absent-fg)] font-semibold' : 'text-[var(--text-primary)]'}>
                {m.frequenciaPercent}%
              </span>
              <span aria-hidden="true">·</span>
              <span
                data-status={
                  m.faltas === 0
                    ? 'success'
                    : m.isBelowLegalThreshold && !isNonActive
                    ? 'danger'
                    : 'warning'
                }
                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[var(--text-on-primary)] font-sans font-medium text-[11px] shadow-2xs ${
                  m.faltas === 0
                    ? 'bg-[var(--status-present-solid)]'
                    : m.isBelowLegalThreshold && !isNonActive
                    ? 'bg-[var(--status-absent-solid)]'
                    : 'bg-[var(--status-justified-solid)]'
                }`}
                title={`${m.faltas} falta(s) no mês${m.atestados > 0 ? ` · ${m.atestados} atestado(s)` : ''}`}
              >
                {formatFaltas(m.faltas)}
              </span>
              {isTransferred && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans">{studentGenderInfo.transferidoTerm}</span>
                </>
              )}
              {isRemanejado && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans">{studentGenderInfo.remanejadoTerm}</span>
                </>
              )}
              {disabilityLabel && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] font-sans font-semibold text-[11px] leading-tight">
                  {disabilityLabel}
                </span>
              )}
            </div>

            <span
              className={`block font-display font-semibold text-[16px] sm:text-[17px] tracking-[-0.02em] leading-[1.24] break-words ${
                isNonActive ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'
              }`}
            >
              {student.name}
            </span>

            {(parentsList.length > 0 || waList.length > 0 || siblingsInfo.hasSiblings) && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--text-secondary)] leading-snug min-w-0"
              >
                {parentsList.map((p, idx) => (
                  <span key={`${p.roleLabel}-${idx}`} className="break-words">
                    <span className="font-semibold text-[var(--text-muted)]">{p.roleLabel}: </span>
                    <span className="font-medium text-[var(--text-primary)]">{p.name}</span>
                  </span>
                ))}
                {waList.length > 0 && (
                  <a
                    href={waList[0].waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--status-present-fg)] hover:underline tabular-nums font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{displayPhone}</span>
                  </a>
                )}
                {siblingsInfo.hasSiblings && (
                  <span
                    className="inline-flex items-center gap-1 text-[var(--status-present-fg)]"
                    title={siblingsInfo.fullTooltip}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="break-words">
                      <strong className="font-semibold">{siblingsInfo.label}: </strong>
                      <span className="font-medium text-[var(--text-primary)]">{siblingsInfo.summaryText}</span>
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center justify-end gap-2 w-full lg:w-auto shrink-0"
        >
          {onOpenPhotoModal && (
            <button
              type="button"
              onClick={() => onOpenPhotoModal(student)}
              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all active:scale-[0.98]"
            >
              <Camera className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span>Foto</span>
            </button>
          )}

          {onOpenStudentPdf && (hasPdf || showMissingPdfAction) && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenStudentPdf(student);
              }}
              className={`h-9 px-3.5 rounded-full font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all active:scale-[0.98] ${
                hasPdf
                  ? 'bg-[var(--action-primary-soft)] hover:brightness-95 text-[var(--action-primary)]'
                  : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Ficha Informativa</span>
            </button>
          )}

          {onOpenStudentGrid && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenStudentGrid(student);
              }}
              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all active:scale-[0.98]"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span>Dados Cadastrais</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleExpand(student.id)}
            aria-label={isExpanded ? 'Recolher detalhes' : 'Expandir detalhes'}
            className="w-9 h-9 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer transition-all shrink-0"
          >
            <ChevronDown
              className={`w-[18px] h-[18px] transition-transform duration-150 ${
                isExpanded ? 'rotate-180 text-[var(--action-primary)]' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {isExpanded && renderStudentDetailedExpansion(student)}
    </div>
  );
}, (prev, next) => {
  return (
    prev.student === next.student &&
    prev.allClasses === next.allClasses &&
    prev.isExpanded === next.isExpanded &&
    prev.diasLetivosMes === next.diasLetivosMes &&
    prev.showMissingPdfAction === next.showMissingPdfAction &&
    prev.onOpenPhotoModal === next.onOpenPhotoModal &&
    prev.onOpenStudentPdf === next.onOpenStudentPdf &&
    prev.onOpenStudentGrid === next.onOpenStudentGrid &&
    prev.renderStudentDetailedExpansion === next.renderStudentDetailedExpansion
  );
});
LinhaEstudante.displayName = 'LinhaEstudante';

interface EstudanteTabelaRowProps {
  student: Student;
  classGroup: ClassGroup;
  allClasses?: ClassGroup[];
  diasLetivosMes: number;
  minLegalPresence: number;
  rowIndex: number;
  tbodyRef?: (element: Element | null) => void;
  isExpanded: boolean;
  onToggleExpand: (studentId: string) => void;
  onOpenStudentGrid?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student) => void;
  onOpenPhotoModal?: (student: Student) => void;
  showMissingPdfAction?: boolean;
  renderStudentDetailedExpansion: (student: Student) => React.ReactNode;
}

const EstudanteTabelaRow: React.FC<EstudanteTabelaRowProps> = memo(({
  student,
  allClasses,
  diasLetivosMes,
  rowIndex,
  tbodyRef,
  isExpanded,
  onToggleExpand,
  onOpenStudentGrid,
  onOpenStudentPdf,
  onOpenPhotoModal,
  showMissingPdfAction = true,
  renderStudentDetailedExpansion,
}) => {
  const m = getStudentAttendanceMetrics(student, diasLetivosMes, OFFICIAL_OCTOBER_DAYS);
  const consecInfo = getStudentConsecutiveAlertInfo(student);
  const pctFalta =
    m.diasLetivosMatriculados > 0
      ? Math.round((m.faltas / m.diasLetivosMatriculados) * 100)
      : 0;
  const sit = (student.situacao || 'ATIVO').toUpperCase().trim();
  const isTransferred = sit.includes('BXTR') || sit.includes('TRANSF');
  const isRemanejado = sit.includes('REMAN') || sit.includes('RM');
  const isOtherNonActive = !isTransferred && !isRemanejado && sit !== 'ATIVO' && sit !== '';

  const studentGenderInfo = getStudentGenderLabel(student);
  const guardian1Info = resolveGuardianRelationshipInfo(student.filiacao1 || student.guardianName, 'filiacao1', student.notes);
  const guardian2Info = resolveGuardianRelationshipInfo(student.filiacao2, 'filiacao2', student.notes);
  const disabilityLabel = getStudentDisabilityDisplay(student);
  const siblingsInfo = useMemo(
    () => getStudentSiblingsDisplay(student, allClasses),
    [student, allClasses]
  );

  const zebraBgClass = rowIndex % 2 === 1 ? 'bg-[var(--surface-sunken)]/45' : 'bg-[var(--surface-base)]/40';
  const rowColorClass = isTransferred
    ? 'bg-[var(--feedback-warning-bg)]/85 hover:bg-[var(--feedback-warning-bg)]'
    : isRemanejado
    ? 'bg-[var(--accent-gold-bg)]/85 hover:bg-[var(--accent-gold-bg)]'
    : isOtherNonActive
    ? 'bg-[var(--surface-sunken)]/70'
    : consecInfo.tier === '10d'
    ? 'bg-[var(--feedback-danger-bg)]/85 hover:bg-[var(--feedback-danger-bg)]'
    : consecInfo.tier === '5d'
    ? 'bg-[var(--feedback-warning-bg)]/85 hover:bg-[var(--feedback-warning-bg)]'
    : consecInfo.tier === '3d'
    ? 'bg-[var(--feedback-warning-bg)]/85 hover:bg-[var(--feedback-warning-bg)]'
    : m.isBelowLegalThreshold
    ? 'bg-[var(--feedback-danger-bg)]/85 hover:bg-[var(--feedback-danger-bg)]'
    : `${zebraBgClass} hover:bg-[var(--surface-hover)]`;

  const hasPdf = Boolean(
    (student.fichaPdfDriveUrl && student.fichaPdfDriveUrl.trim().length > 0) ||
      (student.fichaPdfDriveId && student.fichaPdfDriveId.trim().length > 0)
  );

  return (
    <tbody ref={tbodyRef} data-index={rowIndex}>
      <tr
        onClick={() => onToggleExpand(student.id)}
        className={`cursor-pointer transition-colors ${rowColorClass} ${
          isExpanded ? 'bg-[var(--surface-elevated)]' : ''
        }`}
      >
        <td className="py-2.5 px-3 text-center">
          <div className="flex items-center justify-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(student.id);
              }}
              title={isExpanded ? 'Recolher detalhes' : 'Expandir dados completos'}
              className="p-1 rounded-lg hover:bg-[var(--surface-sunken)] text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform ${
                  isExpanded ? 'rotate-180 text-[var(--action-primary)]' : ''
                }`}
              />
            </button>
            <span className="font-semibold text-[var(--text-muted)] text-[12px] tabular-nums">
              {student.number.toString().padStart(2, '0')}
            </span>
          </div>
        </td>
        <td className="py-2.5 px-3">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <StudentAvatar
                student={student}
                size="md"
                onUploadPhotoClick={onOpenPhotoModal ? () => onOpenPhotoModal(student) : undefined}
                className="bg-[var(--surface-sunken)] shrink-0"
              />
              <div className="min-w-0 space-y-0.5">
                <span className="font-semibold text-[15px] text-[var(--text-primary)] tracking-[-0.015em] break-words block leading-snug">
                  {student.name}
                </span>
                {disabilityLabel && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] text-[11px] font-semibold leading-tight">
                    {disabilityLabel}
                  </span>
                )}
                {siblingsInfo.hasSiblings && (
                  <span
                    className="flex items-center gap-1 text-[11.5px] text-[var(--status-present-fg)] leading-snug"
                    title={siblingsInfo.fullTooltip}
                  >
                    <Users className="w-3 h-3 shrink-0" />
                    <span className="break-words">
                      <strong className="font-semibold">{siblingsInfo.label}:</strong>{' '}
                      <span className="font-medium text-[var(--text-primary)]">{siblingsInfo.summaryText}</span>
                    </span>
                  </span>
                )}
              </div>
            </div>
            <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5 shrink-0">
              {onOpenPhotoModal && (
                <button
                  type="button"
                  onClick={() => onOpenPhotoModal(student)}
                  title={`Foto (${student.name})`}
                  className="h-8 px-3 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12px] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>Foto</span>
                </button>
              )}
              {onOpenStudentPdf && (hasPdf || showMissingPdfAction) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenStudentPdf(student);
                  }}
                  title={`Ficha Informativa (${student.name})`}
                  className={`h-8 px-3 rounded-full font-medium text-[12px] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    hasPdf
                      ? 'bg-[var(--action-primary-soft)] hover:brightness-95 text-[var(--action-primary)]'
                      : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Ficha Informativa</span>
                </button>
              )}
              {onOpenStudentGrid && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenStudentGrid(student);
                  }}
                  title={`Ficha Cadastral (${student.name})`}
                  className="h-8 px-3 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12px] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>Dados Cadastrais</span>
                </button>
              )}
            </div>
          </div>
        </td>
        <td className="py-2.5 px-2.5 text-center">
          {consecInfo.tier !== 'none' ? (
            <div className="inline-flex flex-col items-center">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold text-xs uppercase tabular-nums ${consecInfo.badgeBgClass} ${consecInfo.badgeTextClass}`}
              >
                {consecInfo.tier === '10d' ? (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                ) : consecInfo.tier === '5d' ? (
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{consecInfo.shortBadge}</span>
              </span>
              <span className="text-[11px] font-semibold text-[var(--text-muted)] mt-0.5">
                {consecInfo.tier === '10d'
                  ? 'Evasão Crítica'
                  : consecInfo.tier === '5d'
                  ? 'Busca Ativa'
                  : 'Contato Família'}
              </span>
            </div>
          ) : (
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] font-semibold text-[11.5px]">
              Em dia
            </span>
          )}
        </td>
        <td className="py-2.5 px-2.5 tabular-nums text-[var(--text-secondary)] font-medium">
          {student.ra}-{student.digRa}
        </td>
        <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">
          <span className="text-xs font-semibold uppercase text-[var(--status-present-fg)] block">
            {guardian1Info.roleLabel}
          </span>
          <span className="break-words">{guardian1Info.cleanName}</span>
        </td>
        <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">
          <span className="text-xs font-semibold uppercase text-[var(--action-primary)] block">
            {guardian2Info.roleLabel}
          </span>
          <span className="break-words">{guardian2Info.cleanName}</span>
        </td>
        <td className="py-2.5 px-2.5 text-xs">
          <div className="text-[var(--status-present-fg)] font-semibold tabular-nums">
            {student.telefones || '—'}
          </div>
          <div className="text-[var(--text-muted)] break-all max-w-[200px] leading-snug">
            {student.emailMunicipal || '—'}
          </div>
        </td>
        <td className="py-2.5 px-2.5 text-center font-bold tabular-nums text-[var(--status-present-fg)]">
          {m.presencas}/{m.diasLetivosMatriculados} dias ({m.frequenciaPercent}%)
        </td>
        <td className="py-2.5 px-2.5 text-center font-bold tabular-nums text-[var(--status-absent-fg)]">
          {m.faltas} ({pctFalta}%)
        </td>
        <td className="py-2.5 px-2.5 text-center">
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase ${
              isTransferred
                ? 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)]'
                : isRemanejado
                ? 'bg-[var(--accent-gold)] text-[var(--text-on-primary)]'
                : isOtherNonActive
                ? 'bg-[var(--text-muted)] text-[var(--text-on-primary)]'
                : 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
            }`}
          >
            {isTransferred
              ? studentGenderInfo.transferidoTerm.toUpperCase()
              : isRemanejado
              ? studentGenderInfo.remanejadoTerm.toUpperCase()
              : studentGenderInfo.ativoTerm.toUpperCase()}
          </span>
        </td>
      </tr>
      {isExpanded && (
        <tr className="bg-[var(--surface-sunken)]/70 animate-gentle-fade">
          <td colSpan={10} className="p-3 sm:p-4">
            <div className="w-full max-w-[calc(100vw-3.5rem)] lg:max-w-full min-w-0">
              {renderStudentDetailedExpansion(student)}
            </div>
          </td>
        </tr>
      )}
    </tbody>
  );
}, (prev, next) => {
  return (
    prev.student === next.student &&
    prev.rowIndex === next.rowIndex &&
    prev.isExpanded === next.isExpanded &&
    prev.diasLetivosMes === next.diasLetivosMes &&
    prev.showMissingPdfAction === next.showMissingPdfAction &&
    prev.tbodyRef === next.tbodyRef &&
    prev.onOpenPhotoModal === next.onOpenPhotoModal &&
    prev.onOpenStudentPdf === next.onOpenStudentPdf &&
    prev.onOpenStudentGrid === next.onOpenStudentGrid &&
    prev.renderStudentDetailedExpansion === next.renderStudentDetailedExpansion
  );
});
EstudanteTabelaRow.displayName = 'EstudanteTabelaRow';

interface VirtualCardRowData {
  key: string;
  students: Student[];
  isExpandedRow: boolean;
}

function buildVirtualCardRows(
  students: Student[],
  columns: number,
  expandedStudentId: string | null
): VirtualCardRowData[] {
  const rows: VirtualCardRowData[] = [];
  let buffer: Student[] = [];

  const flushBuffer = () => {
    if (buffer.length === 0) return;
    rows.push({
      key: buffer.map((s) => s.id).join('_'),
      students: buffer,
      isExpandedRow: false,
    });
    buffer = [];
  };

  for (const student of students) {
    const isExpanded =
      expandedStudentId === '__ALL__' || expandedStudentId === student.id;
    if (isExpanded && columns > 1) {
      flushBuffer();
      rows.push({
        key: `exp_${student.id}`,
        students: [student],
        isExpandedRow: true,
      });
    } else {
      buffer.push(student);
      if (buffer.length >= columns) {
        flushBuffer();
      }
    }
  }
  flushBuffer();
  return rows;
}

interface Peb1StudentCardProps {
  student: Student;
  allClasses?: ClassGroup[];
  diasLetivosMes: number;
  isExpanded: boolean;
  onToggleExpand: (studentId: string) => void;
  onOpenPhotoModal?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student) => void;
  onOpenStudentGrid?: (student: Student) => void;
  renderStudentDetailedExpansion: (student: Student) => React.ReactNode;
}

const Peb1StudentCard: React.FC<Peb1StudentCardProps> = memo(({
  student,
  allClasses,
  diasLetivosMes,
  isExpanded,
  onToggleExpand,
  onOpenPhotoModal,
  onOpenStudentPdf,
  onOpenStudentGrid,
  renderStudentDetailedExpansion,
}) => {
  const sit = (student.situacao || 'ATIVO').toUpperCase().trim();
  const isTransferred = sit.includes('BXTR') || sit.includes('TRANSF');
  const isRemanejado = sit.includes('REMAN') || sit.includes('RM');
  const isOtherNonActive =
    !isTransferred && !isRemanejado && sit !== 'ATIVO' && sit !== '';
  const isNonActive = isTransferred || isRemanejado || isOtherNonActive;
  const studentGenderInfo = getStudentGenderLabel(student);
  const disabilityLabel = getStudentDisabilityDisplay(student);
  const parentsList = getStudentParentsDisplay(student);
  const siblingsInfo = useMemo(
    () => getStudentSiblingsDisplay(student, allClasses),
    [student, allClasses]
  );
  const waList = buildWhatsAppLinksFromPhoneString(
    student.telefones || student.guardianPhone,
    student.name
  );
  const maskPhone = Boolean(getStoredLgpdConfig().maskSensitiveDataByDefault);
  const displayPhone = waList[0]
    ? maskPhone
      ? maskSensitiveText(waList[0].display, 'phone')
      : waList[0].display
    : '';
  const metrics = getStudentAttendanceMetrics(
    student,
    diasLetivosMes,
    OFFICIAL_OCTOBER_DAYS
  );
  const cumulativeOccs = getStudentCumulativeOccurrences(student);
  const latestConsecOcc =
    cumulativeOccs.length > 0 ? cumulativeOccs[cumulativeOccs.length - 1] : null;
  const consecDaysCount = latestConsecOcc ? latestConsecOcc.selectedDates.length : 0;
  const hasStudentPdf = Boolean(
    (student.fichaPdfDriveUrl && student.fichaPdfDriveUrl.trim().length > 0) ||
      (student.fichaPdfDriveId && student.fichaPdfDriveId.trim().length > 0)
  );

  return (
    <article
      className={`rounded-3xl p-4 sm:p-3.5 flex flex-col justify-between gap-3 transition-all duration-150 min-w-0 ${
        isExpanded ? 'glass-surface-strong' : 'h-full glass-surface hover:bg-[var(--surface-hover)]'
      }`}
    >
      <div className="space-y-2.5 min-w-0">
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={() => onToggleExpand(student.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggleExpand(student.id);
            }
          }}
          className="flex items-start justify-between gap-3 cursor-pointer select-none min-w-0"
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <StudentAvatar
              student={student}
              size="sm"
              onUploadPhotoClick={onOpenPhotoModal ? () => onOpenPhotoModal(student) : undefined}
              className="w-14 h-14 text-sm shrink-0"
            />

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] font-semibold tracking-[-0.006em] text-[var(--text-secondary)] tabular-nums">
                <span>{student.number.toString().padStart(2, '0')}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    metrics.isBelowLegalThreshold && !isNonActive
                      ? 'text-[var(--status-absent-fg)] font-semibold'
                      : 'text-[var(--text-primary)]'
                  }
                >
                  {metrics.frequenciaPercent}%
                </span>
                <span aria-hidden="true">·</span>
                <span
                  data-status={
                    metrics.faltas === 0
                      ? 'success'
                      : metrics.isBelowLegalThreshold && !isNonActive
                      ? 'danger'
                      : 'warning'
                  }
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[var(--text-on-primary)] font-sans font-medium text-[11px] shadow-2xs ${
                    metrics.faltas === 0
                      ? 'bg-[var(--status-present-solid)]'
                      : metrics.isBelowLegalThreshold && !isNonActive
                      ? 'bg-[var(--status-absent-solid)]'
                      : 'bg-[var(--status-justified-solid)]'
                  }`}
                  title={`${metrics.faltas} falta(s) no mês${metrics.atestados > 0 ? ` · ${metrics.atestados} atestado(s)` : ''}`}
                >
                  {formatFaltas(metrics.faltas)}
                </span>
                {isNonActive && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans font-semibold text-[var(--text-secondary)]">
                      {isTransferred
                        ? studentGenderInfo.transferidoTerm
                        : isRemanejado
                        ? studentGenderInfo.remanejadoTerm
                        : sit}
                    </span>
                  </>
                )}
                {consecDaysCount >= 3 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-sans ${
                        consecDaysCount >= 5
                          ? 'text-[var(--status-absent-fg)] font-semibold'
                          : 'text-[var(--status-justified-fg)] font-semibold'
                      }`}
                    >
                      {consecDaysCount} faltas seguidas
                    </span>
                  </>
                )}
              </div>

              <h2
                className={`mt-1 text-[17px] sm:text-[18px] font-display font-semibold tracking-[-0.02em] leading-[1.24] break-words ${
                  isNonActive ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {student.name}
              </h2>

              {disabilityLabel && (
                <div className="mt-1.5">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] text-[11.5px] font-semibold leading-snug break-words">
                    {disabilityLabel}
                  </span>
                </div>
              )}
            </div>
          </div>

          <ChevronDown
            className={`w-5 h-5 text-[var(--text-muted)] shrink-0 mt-1 transition-transform duration-150 ${
              isExpanded ? 'rotate-180 text-[var(--action-primary)]' : ''
            }`}
            aria-hidden="true"
          />
        </div>

        {(parentsList.length > 0 || waList.length > 0 || siblingsInfo.hasSiblings) && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-2xl bg-[var(--surface-sunken)] px-3.5 py-2.5 space-y-1 text-[12px] leading-snug min-w-0"
          >
            {parentsList.length > 0 && (
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="space-y-0.5 min-w-0 flex-1">
                  {parentsList.map((p, idx) => (
                    <div key={`${p.roleLabel}-${idx}`} className="text-[var(--text-secondary)] break-words min-w-0">
                      <span className="font-semibold text-[var(--text-muted)]">{p.roleLabel}: </span>
                      <span className="font-medium text-[var(--text-primary)]">{p.name}</span>
                    </div>
                  ))}
                </div>
                {waList.length > 0 && (
                  <a
                    href={waList[0].waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--status-present-fg)] hover:underline tabular-nums shrink-0 pt-0.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{displayPhone}</span>
                  </a>
                )}
              </div>
            )}

            {parentsList.length === 0 && waList.length > 0 && (
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="text-[var(--text-muted)]">Contato da família</span>
                <a
                  href={waList[0].waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--status-present-fg)] hover:underline tabular-nums shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{displayPhone}</span>
                </a>
              </div>
            )}

            {siblingsInfo.hasSiblings && (
              <div
                className="flex items-start gap-1.5 text-[11.5px] text-[var(--status-present-fg)] pt-0.5 min-w-0"
                title={siblingsInfo.fullTooltip}
              >
                <Users className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="break-words min-w-0 leading-snug">
                  <strong className="font-semibold">{siblingsInfo.label}: </strong>
                  <span className="font-medium text-[var(--text-primary)]">{siblingsInfo.summaryText}</span>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {(onOpenPhotoModal || onOpenStudentPdf || onOpenStudentGrid) && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex flex-wrap items-center gap-2 min-w-0 pt-1 mt-auto"
        >
          {onOpenPhotoModal && (
            <button
              type="button"
              onClick={() => onOpenPhotoModal(student)}
              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-[0.98]"
            >
              <Camera className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span>Foto</span>
            </button>
          )}

          {onOpenStudentPdf && (
            <button
              type="button"
              onClick={() => onOpenStudentPdf(student)}
              className={`h-9 px-3.5 rounded-full font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap flex-1 min-w-[138px] cursor-pointer transition-all active:scale-[0.98] ${
                hasStudentPdf
                  ? 'bg-[var(--action-primary-soft)] hover:brightness-95 text-[var(--action-primary)]'
                  : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Ficha Informativa</span>
            </button>
          )}

          {onOpenStudentGrid && (
            <button
              type="button"
              onClick={() => onOpenStudentGrid(student)}
              className="h-9 px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12.5px] flex items-center justify-center gap-1.5 whitespace-nowrap flex-1 min-w-[138px] cursor-pointer transition-all active:scale-[0.98]"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <span>Dados Cadastrais</span>
            </button>
          )}
        </div>
      )}

      {isExpanded && (
        <div className="pt-1">{renderStudentDetailedExpansion(student)}</div>
      )}
    </article>
  );
}, (prev, next) => {
  return (
    prev.student === next.student &&
    prev.allClasses === next.allClasses &&
    prev.isExpanded === next.isExpanded &&
    prev.diasLetivosMes === next.diasLetivosMes &&
    prev.onOpenPhotoModal === next.onOpenPhotoModal &&
    prev.onOpenStudentPdf === next.onOpenStudentPdf &&
    prev.onOpenStudentGrid === next.onOpenStudentGrid &&
    prev.renderStudentDetailedExpansion === next.renderStudentDetailedExpansion
  );
});
Peb1StudentCard.displayName = 'Peb1StudentCard';

export const DetalhesTurmaScreen: React.FC<DetalhesTurmaScreenProps> = ({
  classGroup,
  allClasses,
  userRole = 'admin',
  canLaunchAttendance = true,
  onGoToMonthlyAttendance,
  onOpenStudentGrid,
  onOpenPhotoModal,
  onOpenStudentPdf,
  onBackToClasses: _onBackToClasses,
  initialStatusFilter = 'all',
}) => {
  const isPeb1 = userRole === 'usuario';
  const [searchStudent, setSearchStudent] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(initialStatusFilter);
  const [copiedFichaAlert, setCopiedFichaAlert] = useState(false);
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [showAllStudentsInView, setShowAllStudentsInView] = useState(false);
  const [tableElement, setTableElement] = useState<HTMLTableElement | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const PAGE_SIZE = 500;

  useEffect(() => {
    setExpandedStudentId(null);
    setStatusFilter(initialStatusFilter);
    setCurrentPage(1);
    setShowAllStudentsInView(false);
  }, [classGroup.id, initialStatusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchStudent, statusFilter, viewMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const viewportWidth = viewportSize.width;
  const defaultVirtualViewportHeight = Math.max(460, viewportSize.height - 180);
  const peb1ColumnCount = viewportWidth >= 1360 ? 3 : viewportWidth >= 720 ? 2 : 1;
  const adminGridColumnCount =
    viewportWidth >= 1360 ? 3 : viewportWidth >= 720 ? 2 : 1;

  // Referências estáveis para callbacks externos evitando re-renderizações em massa durante scroll virtualizado
  const onOpenStudentGridRef = useRef(onOpenStudentGrid);
  const onOpenPhotoModalRef = useRef(onOpenPhotoModal);
  const onOpenStudentPdfRef = useRef(onOpenStudentPdf);
  useEffect(() => {
    onOpenStudentGridRef.current = onOpenStudentGrid;
    onOpenPhotoModalRef.current = onOpenPhotoModal;
    onOpenStudentPdfRef.current = onOpenStudentPdf;
  }, [onOpenStudentGrid, onOpenPhotoModal, onOpenStudentPdf]);

  const hasGridAction = Boolean(onOpenStudentGrid);
  const hasPhotoAction = Boolean(onOpenPhotoModal);
  const hasPdfAction = Boolean(onOpenStudentPdf);

  const stableOpenStudentGrid = useMemo(
    () => (hasGridAction ? (student: Student) => onOpenStudentGridRef.current?.(student) : undefined),
    [hasGridAction]
  );
  const stableOpenPhotoModal = useMemo(
    () => (hasPhotoAction ? (student: Student) => onOpenPhotoModalRef.current?.(student) : undefined),
    [hasPhotoAction]
  );
  const stableOpenStudentPdf = useMemo(
    () => (hasPdfAction ? (student: Student) => onOpenStudentPdfRef.current?.(student) : undefined),
    [hasPdfAction]
  );

  // Estado do Configurador de Download .XLS da Turma (Colunas, Campos e Ordem)
  const [isExportXlsModalOpen, setIsExportXlsModalOpen] = useState(false);

  const handleToggleExportModal = useCallback((open: boolean) => {
    setIsExportXlsModalOpen(open);
  }, []);
  const [selectedColumnIds, setSelectedColumnIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('emeb_turma_xls_columns_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_CLASS_EXPORT_COLUMN_IDS;
  });
  const [exportSortBy, setExportSortBy] = useState<ClassExportSortOrder>('number_asc');
  const [exportStatusFilter, setExportStatusFilter] =
    useState<ClassExportStatusFilter>('all');
  const [includeSummarySheet, setIncludeSummarySheet] = useState<boolean>(true);
  const [exportFileFormat, setExportFileFormat] = useState<'xls' | 'xlsx' | 'docx' | 'pdf'>('xlsx');
  const [exportSuccessToast, setExportSuccessToast] = useState<string | null>(null);

  const saveSelectedColumns = (nextCols: string[]) => {
    setSelectedColumnIds(nextCols);
    try {
      localStorage.setItem('emeb_turma_xls_columns_v1', JSON.stringify(nextCols));
    } catch {
      // ignore
    }
  };

  const handleExecuteDownloadXLS = async () => {
    await downloadClassCustomXLS(classGroup, {
      columnIds: selectedColumnIds,
      sortBy: exportSortBy,
      statusFilter: exportStatusFilter,
      includeSummarySheet,
      fileFormat: exportFileFormat,
    });
    setIsExportXlsModalOpen(false);
    setExportSuccessToast(
      `Relatorio_${classGroup.name.replace(/\s+/g, '_')}_2027.${exportFileFormat} baixado com ${selectedColumnIds.length} colunas!`
    );
    window.setTimeout(() => setExportSuccessToast(null), 4000);
  };

  const diasLetivosMes = classGroup.classesHeld || 20;
  const isInfantilClass =
    classGroup.name.toUpperCase().startsWith('GRUPO') ||
    classGroup.grade.toUpperCase().includes('INFANTIL');
  const minLegalPresence = isInfantilClass ? 60 : 75;

  // Strict numerical ordering by Nº da chamada (1, 2, 3...)
  const orderedStudents = useMemo(() => {
    return [...classGroup.students].sort((a, b) => a.number - b.number);
  }, [classGroup.students]);

  const handleQuickExportTurma = async (
    format: 'docx' | 'xlsx' | 'xls' | 'pdf' | 'csv'
  ) => {
    const refPeriod = getDefaultReferencePeriod();
    const report = buildMonthlyAttendanceReport({
      classGroup,
      students: orderedStudents,
      monthName: refPeriod.monthName,
      diasLetivosMes,
      minLegalPresence,
    });
    const fileName = await exportUniversalReport(report, format);
    setExportSuccessToast(`Arquivo ${fileName} baixado com sucesso!`);
    window.setTimeout(() => setExportSuccessToast(null), 4000);
  };


  // Complete Top Class Summary (Resumo da Alta da Turma: Ativos, Feminino, Masculino, Transferidos, Remanejados, Presença e Faltas)
  const classSummary = useMemo(() => {
    let ativos = 0;
    let feminino = 0;
    let masculino = 0;
    let transferidos = 0;
    let remanejados = 0;
    let pcdCount = 0;
    let alertaLegalCount = 0;
    let bolsaFamiliaCount = 0;
    let semFichaEscaneadaCount = 0;
    let comFichaEscaneadaCount = 0;
    let irmaosCount = 0;
    let somaDiasMatriculados = 0;
    let somaPresencas = 0;
    let somaFaltas = 0;
    let somaAtestados = 0;

    orderedStudents.forEach((s) => {
      const sit = (s.situacao || 'ATIVO').toUpperCase().trim();
      const genCode = resolveStudentGender(s);
      if (sit.includes('BXTR') || sit.includes('TRANSF')) {
        transferidos++;
      } else if (sit.includes('REMAN') || sit.includes('RM')) {
        remanejados++;
      } else {
        ativos++;
      }

      if (genCode === 'F') feminino++;
      else masculino++;

      if (s.deficiencia && s.deficiencia.trim().length > 0) pcdCount++;
      if (s.nis && s.nis.trim().length > 0) bolsaFamiliaCount++;
      if (findStudentSiblings(s, allClasses).length > 0) irmaosCount++;

      const isMoved = sit.includes('BXTR') || sit.includes('TRANSF') || sit.includes('REMAN') || sit.includes('RM');
      const hasScannedPdf = Boolean(
        (s.fichaPdfDriveUrl && s.fichaPdfDriveUrl.trim().length > 0) ||
          (s.fichaPdfDriveId && s.fichaPdfDriveId.trim().length > 0)
      );
      if (hasScannedPdf) comFichaEscaneadaCount++;
      else if (!isMoved) semFichaEscaneadaCount++;

      const m = getStudentAttendanceMetrics(s, diasLetivosMes, OFFICIAL_OCTOBER_DAYS);
      if (m.isBelowLegalThreshold) alertaLegalCount++;

      somaDiasMatriculados += m.diasLetivosMatriculados;
      somaPresencas += m.presencas;
      somaFaltas += m.faltas;
      somaAtestados += m.atestados;
    });

    const pctPresencaTotal =
      somaDiasMatriculados > 0
        ? Math.round((somaPresencas / somaDiasMatriculados) * 100)
        : 100;
    const pctFaltaTotal =
      somaDiasMatriculados > 0
        ? Math.round((somaFaltas / somaDiasMatriculados) * 100)
        : 0;

    return {
      totalMatriculados: orderedStudents.length,
      ativos,
      feminino,
      masculino,
      transferidos,
      remanejados,
      pcdCount,
      alertaLegalCount,
      bolsaFamiliaCount,
      irmaosCount,
      semFichaEscaneadaCount,
      comFichaEscaneadaCount,
      somaDiasMatriculados,
      somaPresencas,
      somaFaltas,
      somaAtestados,
      pctPresencaTotal,
      pctFaltaTotal,
    };
  }, [orderedStudents, diasLetivosMes, allClasses]);

  const filteredStudents = useMemo(() => {
    const q = searchStudent.toLowerCase().trim();
    return orderedStudents.filter((s) => {
      const matchesQuery =
        q === '' ||
        s.name.toLowerCase().includes(q) ||
        s.number.toString().padStart(2, '0').includes(q) ||
        (s.ra && s.ra.toLowerCase().includes(q)) ||
        (s.nis && s.nis.toLowerCase().includes(q)) ||
        (s.filiacao1 && s.filiacao1.toLowerCase().includes(q)) ||
        (s.filiacao2 && s.filiacao2.toLowerCase().includes(q)) ||
        (s.deficiencia && s.deficiencia.toLowerCase().includes(q));
      if (!matchesQuery) return false;

      const sit = (s.situacao || 'ATIVO').toUpperCase().trim();
      const isMov =
        sit.includes('BXTR') ||
        sit.includes('TRANSF') ||
        sit.includes('REMAN') ||
        sit.includes('RM');

      const hasScannedPdf = Boolean(
        (s.fichaPdfDriveUrl && s.fichaPdfDriveUrl.trim().length > 0) ||
          (s.fichaPdfDriveId && s.fichaPdfDriveId.trim().length > 0)
      );

      if (statusFilter === 'ativos') return !isMov;
      if (statusFilter === 'sem_ficha_pdf') return !isMov && !hasScannedPdf;
      if (statusFilter === 'movimentados') return isMov;
      if (statusFilter === 'bolsa_familia' && userRole === 'admin') {
        return Boolean(s.nis && s.nis.trim().length > 0);
      }
      if (statusFilter === 'alerta') {
        const m = getStudentAttendanceMetrics(s, diasLetivosMes, OFFICIAL_OCTOBER_DAYS);
        return m.isBelowLegalThreshold;
      }
      if (statusFilter === 'irmaos') {
        return findStudentSiblings(s, allClasses).length > 0;
      }
      return true;
    });
  }, [orderedStudents, searchStudent, statusFilter, userRole, diasLetivosMes, minLegalPresence, allClasses]);

  const handleToggleExpand = useCallback((studentId: string) => {
    setExpandedStudentId((prev) => (prev === studentId ? null : studentId));
  }, []);

  const renderStudentDetailedExpansion = useCallback(
    (student: Student) => {
      const occs = getStudentCumulativeOccurrences(student);
      const latestWithFeedback = [...occs]
        .reverse()
        .find((o) => (o.familyFeedback || '').trim().length > 0);
      const latestFeedback =
        latestWithFeedback?.familyFeedback ||
        student.consecutiveAbsenceAlert?.familyFeedback ||
        undefined;

      return (
        <StudentDataExpansionPanel
          student={student}
          classGroup={classGroup}
          allClasses={allClasses}
          diasLetivosMes={diasLetivosMes}
          minLegalPresence={minLegalPresence}
          onOpenStudentPdf={stableOpenStudentPdf}
          onOpenStudentGrid={stableOpenStudentGrid}
          onOpenPhotoModal={onOpenPhotoModal}
          showHeaderMeta={false}
          familyFeedback={latestFeedback}
        />
      );
    },
    [
      classGroup,
      allClasses,
      diasLetivosMes,
      minLegalPresence,
      stableOpenStudentPdf,
      stableOpenStudentGrid,
      onOpenPhotoModal,
    ]
  );

  const renderTableStudentDetailedExpansion = useCallback(
    (student: Student) => {
      const occs = getStudentCumulativeOccurrences(student);
      const latestWithFeedback = [...occs]
        .reverse()
        .find((o) => (o.familyFeedback || '').trim().length > 0);
      const latestFeedback =
        latestWithFeedback?.familyFeedback ||
        student.consecutiveAbsenceAlert?.familyFeedback ||
        undefined;

      return (
        <StudentDataExpansionPanel
          student={student}
          classGroup={classGroup}
          allClasses={allClasses}
          diasLetivosMes={diasLetivosMes}
          minLegalPresence={minLegalPresence}
          onOpenStudentPdf={stableOpenStudentPdf}
          onOpenStudentGrid={stableOpenStudentGrid}
          onOpenPhotoModal={onOpenPhotoModal}
          onCollapse={() => setExpandedStudentId(null)}
          showHeaderMeta={true}
          familyFeedback={latestFeedback}
        />
      );
    },
    [
      classGroup,
      allClasses,
      diasLetivosMes,
      minLegalPresence,
      stableOpenStudentPdf,
      stableOpenStudentGrid,
      onOpenPhotoModal,
    ]
  );

  const totalStudentPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const safeStudentPage = Math.min(currentPage, totalStudentPages);
  const paginatedStudents = useMemo(() => {
    if (showAllStudentsInView) return filteredStudents;
    const start = (safeStudentPage - 1) * PAGE_SIZE;
    return filteredStudents.slice(start, start + PAGE_SIZE);
  }, [filteredStudents, safeStudentPage, showAllStudentsInView]);

  const handleStudentPageChange = useCallback((nextPage: number) => {
    setCurrentPage(nextPage);
    if (listContainerRef.current) {
      listContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const peb1Rows = useMemo(
    () => buildVirtualCardRows(paginatedStudents, peb1ColumnCount, expandedStudentId),
    [paginatedStudents, peb1ColumnCount, expandedStudentId]
  );

  const adminGridRows = useMemo(
    () => buildVirtualCardRows(paginatedStudents, adminGridColumnCount, expandedStudentId),
    [paginatedStudents, adminGridColumnCount, expandedStudentId]
  );

  const tableDynamicRowHeight = useDynamicRowHeight({
    defaultRowHeight: 84,
    key: `table-${classGroup.id}-${filteredStudents.length}-${
      expandedStudentId === '__ALL__' ? 'all' : 'single'
    }`,
  });

  const tableVirtualizer = useVirtualizer({
    count: !isPeb1 && viewMode === 'table' ? filteredStudents.length : 0,
    element: tableElement,
    scrollElement: 'window',
    defaultSize: defaultVirtualViewportHeight,
    itemSize: tableDynamicRowHeight,
    overscanCount: 6,
  });

  if (isPeb1) {
    return (
      <div className="flex flex-col w-full min-w-0 space-y-5 pb-16 animate-gentle-fade">
        <header className="glass-surface-strong rounded-3xl p-3.5 sm:p-3.5 space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-3 flex-wrap min-w-0">
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-[var(--text-primary)] tracking-tight leading-tight break-words">
                {classGroup.name}
              </h1>
              <p className="text-sm font-medium text-[var(--text-muted)] tabular-nums mt-0.5">
                {searchStudent.trim()
                  ? `${filteredStudents.length} de ${orderedStudents.length} estudantes`
                  : `${orderedStudents.length} estudantes`}
                {classGroup.shift ? ` · ${classGroup.shift.replace('Turno ', '')}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <ExportFormatButton
                label="Baixar Turma"
                variant="secondary"
                onExport={handleQuickExportTurma}
              />
            </div>
          </div>

          <div className="relative min-w-0">
            <Search className="w-[18px] h-[18px] absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchStudent}
              onChange={(e) => setSearchStudent(e.target.value)}
              placeholder="Buscar estudante por nome, número ou responsável..."
              aria-label="Buscar estudante"
              className="w-full min-h-[44px] pl-11 pr-10 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[14px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] transition-all"
            />
            {searchStudent && (
              <button
                type="button"
                onClick={() => setSearchStudent('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {classSummary.semFichaEscaneadaCount > 0 && (
            <div className="p-4 rounded-2xl bg-[var(--feedback-warning-bg)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[var(--surface-elevated)] text-[var(--feedback-warning-fg)] flex items-center justify-center shrink-0">
                  <FileWarning className="w-[18px] h-[18px] stroke-[1.5]" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                    {classSummary.semFichaEscaneadaCount} Ficha(s) Informativa(s) não preenchida(s)
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] leading-snug">
                    Repasse o pedido de preenchimento da Ficha Informativa às famílias destes estudantes.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const msg =
                      'Prezados responsáveis, solicitamos a gentileza de preencher e enviar a Ficha Informativa do(a) estudante para atualização do prontuário escolar na EMEB Prof. Joaquim Candelário de Freitas.';
                    try {
                      await navigator.clipboard.writeText(msg);
                      setCopiedFichaAlert(true);
                      toast.success('Recado para família copiado!');
                      window.setTimeout(() => setCopiedFichaAlert(false), 3000);
                    } catch {
                      toast.info(msg);
                    }
                  }}
                  className="min-h-[34px] px-3.5 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {copiedFichaAlert ? (
                    <Check className="w-3.5 h-3.5 text-[var(--status-present-fg)] stroke-[1.8]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[var(--text-muted)] stroke-[1.5]" />
                  )}
                  <span>{copiedFichaAlert ? 'Copiado' : 'Copiar recado'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStatusFilter(statusFilter === 'sem_ficha_pdf' ? 'all' : 'sem_ficha_pdf')
                  }
                  className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                    statusFilter === 'sem_ficha_pdf'
                      ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-sm'
                      : 'bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--feedback-warning-fg)]'
                  }`}
                >
                  {statusFilter === 'sem_ficha_pdf'
                    ? 'Mostrar toda a turma'
                    : `Filtrar pendentes (${classSummary.semFichaEscaneadaCount})`}
                </button>
              </div>
            </div>
          )}
        </header>

        {peb1Rows.length === 0 ? (
          <div className="glass-surface rounded-3xl py-12 px-4 text-center space-y-2">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Nenhum estudante encontrado.
            </p>
            {searchStudent && (
              <button
                type="button"
                onClick={() => setSearchStudent('')}
                className="text-xs font-semibold text-[var(--action-primary)] hover:underline cursor-pointer"
              >
                Limpar busca
              </button>
            )}
          </div>
        ) : (
          <section ref={listContainerRef} aria-label="Estudantes da turma" className="min-w-0 space-y-3.5 scroll-mt-24">
            {peb1Rows.map((row, index) => (
              <div key={row.key || index} className="pb-1">
                <div className={`grid ${row.isExpandedRow || peb1ColumnCount <= 1 ? 'grid-cols-1' : peb1ColumnCount === 2 ? 'grid-cols-2' : 'grid-cols-3'} gap-3.5 ${row.isExpandedRow ? 'items-start' : 'items-stretch'}`}>
                  {row.students.map((student) => (
                    <Peb1StudentCard
                      key={student.id}
                      student={student}
                      allClasses={allClasses}
                      diasLetivosMes={diasLetivosMes}
                      isExpanded={expandedStudentId === '__ALL__' || expandedStudentId === student.id}
                      onToggleExpand={handleToggleExpand}
                      onOpenPhotoModal={stableOpenPhotoModal}
                      onOpenStudentPdf={stableOpenStudentPdf}
                      onOpenStudentGrid={stableOpenStudentGrid}
                      renderStudentDetailedExpansion={renderStudentDetailedExpansion}
                    />
                  ))}
                </div>
              </div>
            ))}

            {filteredStudents.length > PAGE_SIZE && (
              <PaginationBar
                currentPage={showAllStudentsInView ? 1 : safeStudentPage}
                totalItems={filteredStudents.length}
                pageSize={showAllStudentsInView ? filteredStudents.length : PAGE_SIZE}
                onPageChange={handleStudentPageChange}
                itemLabel="estudantes"
                extraAction={
                  <button
                    type="button"
                    onClick={() => setShowAllStudentsInView((prev) => !prev)}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {showAllStudentsInView ? `Paginar (${PAGE_SIZE} por página)` : `Ver todos (${filteredStudents.length})`}
                  </button>
                }
              />
            )}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full min-w-0 space-y-5 pb-16 animate-gentle-fade text-[var(--text-primary)]">

      {/* Painel Coeso da Turma & Controles */}
      <section className="glass-surface-strong rounded-3xl p-3.5 sm:p-3.5 space-y-2.5 min-w-0">
        {/* Linha 1: Título da Turma + Docentes + Ações */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-baseline gap-2 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-[var(--text-primary)] tracking-tight leading-tight break-words">
                {classGroup.name}
              </h1>
              {classGroup.classeSedCode && (
                <span className="text-[12px] font-medium text-[var(--text-muted)] tabular-nums">
                  SED {classGroup.classeSedCode}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] font-medium tabular-nums">
              {classGroup.shift.replace('Turno ', '')} · {classGroup.room} · {diasLetivosMes} dias letivos
            </p>
            <p className="text-sm text-[var(--text-muted)] font-normal break-words leading-relaxed">
              <span className="font-semibold text-[var(--text-primary)]">Regente:</span> {classGroup.teacherName || 'Docente Regente'}
              {classGroup.artTeacher && (
                <> · <span className="font-semibold text-[var(--text-primary)]">Arte:</span> {classGroup.artTeacher}</>
              )}
              {classGroup.peTeacher && (
                <> · <span className="font-semibold text-[var(--text-primary)]">Educação Física:</span> {classGroup.peTeacher}</>
              )}
              {classGroup.englishTeacher && (
                <> · <span className="font-semibold text-[var(--text-primary)]">Inglês:</span> {classGroup.englishTeacher}</>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto min-w-0 shrink-0">
            {canLaunchAttendance && (
              <button
                type="button"
                onClick={onGoToMonthlyAttendance}
                className="w-full sm:w-auto min-h-[40px] py-2 px-4 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-medium text-sm flex items-center justify-center text-center whitespace-normal gap-1.5 cursor-pointer transition-all shadow-[var(--shadow-card)] active:scale-[0.98]"
              >
                <ClipboardCheck className="w-[18px] h-[18px] shrink-0" />
                <span>Informar Faltas</span>
              </button>
            )}

            {userRole === 'admin' ? (
              <button
                type="button"
                onClick={() => setIsExportXlsModalOpen(true)}
                className="w-full sm:w-auto min-h-[40px] py-2 px-4 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-sm flex items-center justify-center text-center whitespace-normal gap-1.5 cursor-pointer transition-all"
              >
                <Download className="w-[18px] h-[18px] text-[var(--text-muted)] shrink-0" />
                <span>Word / Excel / PDF</span>
              </button>
            ) : (
              <ExportFormatButton
                label="Exportar Lista"
                variant="secondary"
                onExport={handleQuickExportTurma}
              />
            )}
          </div>
        </div>

        {/* Linha 2: Resumo Estatístico Limpo + Filtros Clicáveis */}
        <div className="space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
            <span>
              Presença <strong className="font-semibold text-[var(--status-present-fg)]">{classSummary.pctPresencaTotal}%</strong>{' '}
              <span className="text-[var(--text-muted)]">(meta {minLegalPresence}%)</span>
            </span>
            <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
            <span>
              <strong className="font-semibold text-[var(--text-primary)]">{classSummary.feminino}</strong> Feminino ·{' '}
              <strong className="font-semibold text-[var(--text-primary)]">{classSummary.masculino}</strong> Masculino
            </span>
            {classSummary.semFichaEscaneadaCount === 0 && (
              <>
                <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--status-present-fg)]">
                  <BadgeCheck className="w-3.5 h-3.5" />
                  <span>100% PDFs</span>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'ativos' ? 'all' : 'ativos')}
              className={`min-h-[32px] px-3.5 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer flex items-center gap-1.5 tabular-nums ${
                statusFilter === 'ativos'
                  ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-sm font-semibold'
                  : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
              }`}
            >
              <span>Ativos</span>
              <span className="font-semibold">{classSummary.ativos}/{classSummary.totalMatriculados}</span>
            </button>

            {(classSummary.transferidos + classSummary.remanejados > 0) && (
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'movimentados' ? 'all' : 'movimentados')}
                className={`min-h-[32px] px-3.5 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer flex items-center gap-1 tabular-nums ${
                  statusFilter === 'movimentados'
                    ? 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)] font-semibold'
                    : 'bg-[var(--feedback-warning-bg)] hover:brightness-95 text-[var(--feedback-warning-fg)]'
                }`}
              >
                <span>Movimentados</span>
                <span className="font-semibold">{classSummary.transferidos + classSummary.remanejados}</span>
              </button>
            )}

            {classSummary.semFichaEscaneadaCount > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'sem_ficha_pdf' ? 'all' : 'sem_ficha_pdf')}
                className={`min-h-[32px] px-3.5 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer flex items-center gap-1 tabular-nums ${
                  statusFilter === 'sem_ficha_pdf'
                    ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] font-semibold'
                    : 'bg-[var(--feedback-danger-bg)] hover:brightness-95 text-[var(--feedback-danger-fg)]'
                }`}
              >
                <span>PDFs pendentes</span>
                <span className="font-semibold">{classSummary.semFichaEscaneadaCount}</span>
              </button>
            )}

            {classSummary.alertaLegalCount > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'alerta' ? 'all' : 'alerta')}
                className={`min-h-[32px] px-3.5 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer flex items-center gap-1 tabular-nums ${
                  statusFilter === 'alerta'
                    ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] font-semibold'
                    : 'bg-[var(--feedback-danger-bg)] hover:brightness-95 text-[var(--feedback-danger-fg)]'
                }`}
              >
                <span>Alerta</span>
                <span className="font-semibold">{classSummary.alertaLegalCount}</span>
              </button>
            )}

            {userRole === 'admin' && classSummary.bolsaFamiliaCount > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'bolsa_familia' ? 'all' : 'bolsa_familia')}
                className={`min-h-[32px] px-3.5 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer flex items-center gap-1 tabular-nums ${
                  statusFilter === 'bolsa_familia'
                    ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold'
                    : 'bg-[var(--action-primary-soft)] hover:brightness-95 text-[var(--action-primary)]'
                }`}
              >
                <span>Bolsa Família</span>
                <span className="font-semibold">{classSummary.bolsaFamiliaCount}</span>
              </button>
            )}

            {classSummary.irmaosCount > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'irmaos' ? 'all' : 'irmaos')}
                className={`min-h-[32px] px-3.5 py-1 rounded-full text-[12px] font-medium transition-all cursor-pointer flex items-center gap-1 tabular-nums ${
                  statusFilter === 'irmaos'
                    ? 'bg-[var(--status-present-solid)] text-[var(--text-on-primary)] shadow-xs font-semibold'
                    : 'bg-[var(--feedback-success-bg)] hover:brightness-95 text-[var(--feedback-success-fg)]'
                }`}
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>Irmãos na Escola</span>
                <span className="font-semibold">({classSummary.irmaosCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* Linha 3: Busca + Controles */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-0.5 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-[18px] h-[18px] absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchStudent}
              onChange={(e) => setSearchStudent(e.target.value)}
              placeholder="Buscar por Nº, nome, RA ou responsável..."
              aria-label="Buscar estudante"
              className="w-full min-h-[44px] pl-11 pr-9 rounded-2xl bg-[var(--surface-sunken)] text-[14px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] transition-all"
            />
            {searchStudent && (
              <button
                type="button"
                onClick={() => setSearchStudent('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 justify-between sm:justify-end shrink-0">
            {statusFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-[12.5px] flex items-center gap-1 cursor-pointer transition-colors"
              >
                <FilterX className="w-[14px] h-[14px]" />
                <span>Limpar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setExpandedStudentId((prev) => (prev === '__ALL__' ? null : '__ALL__'))
              }
              title="Expandir ou recolher resumo de todos"
              className="min-h-[36px] px-3.5 rounded-full text-[12.5px] font-medium text-[var(--text-primary)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] flex items-center gap-1 cursor-pointer transition-colors"
            >
              {expandedStudentId === '__ALL__' ? (
                <ChevronsDownUp className="w-[16px] h-[16px]" />
              ) : (
                <ChevronsUpDown className="w-[16px] h-[16px]" />
              )}
              <span>{expandedStudentId === '__ALL__' ? 'Recolher' : 'Expandir'}</span>
            </button>

            <div className="ios-segmented inline-flex items-center gap-0.5 p-1 rounded-full">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Cartões"
                className={`min-h-[32px] px-3 rounded-full text-[12.5px] flex items-center gap-1 cursor-pointer transition-all ${
                  viewMode === 'grid'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] font-semibold shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('compact')}
                title="Lista"
                className={`min-h-[32px] px-3 rounded-full text-[12.5px] flex items-center gap-1 cursor-pointer transition-all ${
                  viewMode === 'compact'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] font-semibold shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
                }`}
              >
                <ListIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lista</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                title="Tabela"
                className={`min-h-[32px] px-3 rounded-full text-[12.5px] flex items-center gap-1 cursor-pointer transition-all ${
                  viewMode === 'table'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] font-semibold shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] font-medium'
                }`}
              >
                <Rows3 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tabela</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {filteredStudents.length === 0 ? (
        <div className="glass-surface rounded-3xl py-12 px-4 text-center space-y-2">
          <p className="text-[15px] font-medium tracking-[-0.012em] text-[var(--text-muted)]">
            Nenhum estudante encontrado.
          </p>
          {(searchStudent || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchStudent('');
                setStatusFilter('all');
              }}
              className="text-sm font-semibold text-[var(--action-primary)] hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <>
          {/* MODO 1: CARDS EM ORDEM NUMÉRICA DA TURMA */}
          {viewMode === 'grid' && (
            <div ref={listContainerRef} className="min-w-0 space-y-3.5 scroll-mt-24">
              {adminGridRows.map((row, index) => (
                <div key={row.key || index} className="pb-1">
                  <div
                    className={`grid ${
                      row.isExpandedRow || adminGridColumnCount <= 1
                        ? 'grid-cols-1'
                        : adminGridColumnCount === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-3'
                    } gap-3.5 ${row.isExpandedRow ? 'items-start' : 'items-stretch'}`}
                  >
                    {row.students.map((student) => (
                      <EstudanteCard
                        key={student.id}
                        student={student}
                        classGroup={classGroup}
                        allClasses={allClasses}
                        diasLetivosMes={diasLetivosMes}
                        minLegalPresence={minLegalPresence}
                        isExpanded={expandedStudentId === '__ALL__' || expandedStudentId === student.id}
                        onToggleExpand={handleToggleExpand}
                        onOpenStudentGrid={stableOpenStudentGrid}
                        onOpenStudentPdf={stableOpenStudentPdf}
                        onOpenPhotoModal={stableOpenPhotoModal}
                        showMissingPdfAction={userRole === 'admin'}
                        renderStudentDetailedExpansion={renderStudentDetailedExpansion}
                      />
                    ))}
                  </div>
                </div>
              ))}

              {filteredStudents.length > PAGE_SIZE && (
                <PaginationBar
                  currentPage={showAllStudentsInView ? 1 : safeStudentPage}
                  totalItems={filteredStudents.length}
                  pageSize={showAllStudentsInView ? filteredStudents.length : PAGE_SIZE}
                  onPageChange={handleStudentPageChange}
                  itemLabel="estudantes"
                  extraAction={
                    <button
                      type="button"
                      onClick={() => setShowAllStudentsInView((prev) => !prev)}
                      className="px-3.5 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)] text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {showAllStudentsInView ? `Paginar (${PAGE_SIZE} por página)` : `Ver todos (${filteredStudents.length})`}
                    </button>
                  }
                />
              )}
            </div>
          )}

          {/* MODO 2: LISTA COMPACTA (Ordem Numérica + Expansão Fluida Inline) */}
          {viewMode === 'compact' && (
            <div ref={listContainerRef} className="min-w-0 space-y-3.5 scroll-mt-24">
              {paginatedStudents.map((student) => (
                <LinhaEstudante
                  key={student.id}
                  student={student}
                  classGroup={classGroup}
                  allClasses={allClasses}
                  diasLetivosMes={diasLetivosMes}
                  minLegalPresence={minLegalPresence}
                  isExpanded={expandedStudentId === '__ALL__' || expandedStudentId === student.id}
                  onToggleExpand={handleToggleExpand}
                  onOpenStudentGrid={stableOpenStudentGrid}
                  onOpenStudentPdf={stableOpenStudentPdf}
                  onOpenPhotoModal={stableOpenPhotoModal}
                  showMissingPdfAction={userRole === 'admin'}
                  renderStudentDetailedExpansion={renderStudentDetailedExpansion}
                />
              ))}

              {filteredStudents.length > PAGE_SIZE && (
                <PaginationBar
                  currentPage={showAllStudentsInView ? 1 : safeStudentPage}
                  totalItems={filteredStudents.length}
                  pageSize={showAllStudentsInView ? filteredStudents.length : PAGE_SIZE}
                  onPageChange={handleStudentPageChange}
                  itemLabel="estudantes"
                  extraAction={
                    <button
                      type="button"
                      onClick={() => setShowAllStudentsInView((prev) => !prev)}
                      className="px-3.5 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)] text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {showAllStudentsInView ? `Paginar (${PAGE_SIZE} por página)` : `Ver todos (${filteredStudents.length})`}
                    </button>
                  }
                />
              )}
            </div>
          )}

          {/* MODO 3: TABELA NOMINAL VIRTUALIZADA */}
          {viewMode === 'table' && (() => {
            const vItems = tableVirtualizer.items;
            const topSpacerPx = vItems.length > 0 ? vItems[0].offset : 0;
            const lastVItem = vItems.length > 0 ? vItems[vItems.length - 1] : null;
            const bottomSpacerPx = lastVItem
              ? Math.max(0, tableVirtualizer.totalSize - (lastVItem.offset + lastVItem.size))
              : 0;

            return (
              <div className="space-y-2.5">
                <div className="glass-surface rounded-3xl overflow-x-auto no-scrollbar">
                  <div className="px-4 py-3 bg-[var(--surface-sunken)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold text-[var(--text-primary)]">Faltas seguidas:</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center px-3 py-0.5 rounded-full bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] font-medium tabular-nums">
                        3+ Atenção
                      </span>
                      <span className="inline-flex items-center px-3 py-0.5 rounded-full bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] font-semibold tabular-nums">
                        5+ Busca Ativa
                      </span>
                      <span className="inline-flex items-center px-3 py-0.5 rounded-full bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] font-semibold tabular-nums">
                        10+ Crítico
                      </span>
                    </div>
                  </div>

                  <table
                    ref={setTableElement}
                    className="w-full text-left text-sm min-w-[1160px]"
                  >
                    <thead className="bg-[var(--surface-sunken)] text-[var(--text-muted)] font-semibold text-xs">
                      <tr>
                        <th className="py-3 px-3 text-center">Nº</th>
                        <th className="py-3 px-3">Estudante</th>
                        <th className="py-3 px-2.5 text-center">Faltas Seguidas</th>
                        <th className="py-3 px-2.5">RA</th>
                        <th className="py-3 px-3">Filiação 1</th>
                        <th className="py-3 px-3">Filiação 2</th>
                        <th className="py-3 px-2.5">Contato</th>
                        <th className="py-3 px-2.5 text-center">Presença</th>
                        <th className="py-3 px-2.5 text-center">Faltas</th>
                        <th className="py-3 px-2.5 text-center">Situação</th>
                      </tr>
                    </thead>
                    {topSpacerPx > 0 && (
                      <tbody aria-hidden="true">
                        <tr>
                          <td colSpan={10} className="p-0" style={{ height: topSpacerPx }} />
                        </tr>
                      </tbody>
                    )}
                    {vItems.map((virtualItem) => {
                      const student = filteredStudents[virtualItem.index];
                      if (!student) return null;
                      return (
                        <EstudanteTabelaRow
                          key={student.id}
                          student={student}
                          classGroup={classGroup}
                          allClasses={allClasses}
                          diasLetivosMes={diasLetivosMes}
                          minLegalPresence={minLegalPresence}
                          rowIndex={virtualItem.index}
                          tbodyRef={tableVirtualizer.measureElement}
                          isExpanded={expandedStudentId === '__ALL__' || expandedStudentId === student.id}
                          onToggleExpand={handleToggleExpand}
                          onOpenStudentGrid={stableOpenStudentGrid}
                          onOpenStudentPdf={stableOpenStudentPdf}
                          onOpenPhotoModal={stableOpenPhotoModal}
                          showMissingPdfAction={userRole === 'admin'}
                          renderStudentDetailedExpansion={renderTableStudentDetailedExpansion}
                        />
                      );
                    })}
                    {bottomSpacerPx > 0 && (
                      <tbody aria-hidden="true">
                        <tr>
                          <td colSpan={10} className="p-0" style={{ height: bottomSpacerPx }} />
                        </tr>
                      </tbody>
                    )}
                  </table>
                </div>
              </div>
            );
          })()}
        </>
      )}

      {/* Toast de Confirmação de Download .XLS */}
      {exportSuccessToast && (
        <ModalPortal>
          <div className="fixed bottom-20 lg:bottom-6 left-4 right-4 z-[var(--z-status)] max-w-md mx-auto animate-in fade-in duration-150 pointer-events-none">
            <div className="bg-[var(--surface-elevated)] text-[var(--text-primary)] px-4 py-3.5 rounded-2xl shadow-[var(--shadow-modal)] flex items-center gap-3">
              <CheckCircle2 className="w-[22px] h-[22px] text-[var(--status-present-fg)] shrink-0" />
              <p className="text-[13.5px] font-semibold tracking-[-0.01em] leading-snug">{exportSuccessToast}</p>
            </div>
          </div>
        </ModalPortal>
      )}

      <DetalhesExportModal
        isOpen={isExportXlsModalOpen}
        classGroup={classGroup}
        totalAtivos={classSummary.ativos}
        totalMovimentados={classSummary.transferidos + classSummary.remanejados}
        totalAlertaLegal={classSummary.alertaLegalCount}
        minLegalPresence={minLegalPresence}
        selectedColumnIds={selectedColumnIds}
        exportSortBy={exportSortBy}
        exportStatusFilter={exportStatusFilter}
        includeSummarySheet={includeSummarySheet}
        exportFileFormat={exportFileFormat}
        onSaveSelectedColumns={saveSelectedColumns}
        onChangeSortBy={setExportSortBy}
        onChangeStatusFilter={setExportStatusFilter}
        onChangeIncludeSummarySheet={setIncludeSummarySheet}
        onChangeFileFormat={setExportFileFormat}
        onExecuteDownload={handleExecuteDownloadXLS}
        onClose={() => setIsExportXlsModalOpen(false)}
      />
    </div>
  );
};
