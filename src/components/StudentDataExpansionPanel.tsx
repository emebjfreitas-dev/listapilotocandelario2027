import React, { useState, useMemo } from 'react';
import { ClassGroup, Student } from '../types';
import { OFFICIAL_OCTOBER_DAYS, SCHOOL_NAME } from '../data/mockData';
import {
  getStudentAttendanceMetrics,
  getStudentConsecutiveAlertInfo,
} from '../utils/attendanceRules';
import { resolveGuardianRelationshipInfo } from '../utils/genderDictionary';
import { buildWhatsAppLinksFromPhoneString } from './VisualizarPdfNominalModal';
import { findStudentSiblings } from '../utils/siblingDetection';
import { getStoredLgpdConfig, maskSensitiveText } from '../services/securityAuditService';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  LayoutGrid,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Users,
  X,
} from 'lucide-react';
import { StudentSiblingsCard } from './StudentSiblingsCard';
import { StudentAvatar } from './StudentAvatar';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { exportUniversalReport } from '../utils/universalExport';
import { buildStudentIndividualReport } from '../utils/reportBuilders';
import { getStudentDisabilityDisplay } from '../utils/studentDisplayHelpers';
import { toast } from 'sonner';

interface StudentDataExpansionPanelProps {
  student: Student;
  classGroup: ClassGroup;
  allClasses?: ClassGroup[];
  diasLetivosMes?: number;
  minLegalPresence?: number;
  onOpenStudentPdf?: (student: Student) => void;
  onOpenStudentGrid?: (student: Student) => void;
  onOpenPhotoModal?: (student: Student) => void;
  onCollapse?: () => void;
  showHeaderMeta?: boolean;
  familyFeedback?: string;
}

type ExpansionTab = 'familia' | 'endereco';

export const StudentDataExpansionPanel: React.FC<StudentDataExpansionPanelProps> = ({
  student,
  classGroup,
  allClasses,
  diasLetivosMes,
  minLegalPresence,
  onOpenStudentPdf,
  onOpenStudentGrid,
  onOpenPhotoModal,
  onCollapse,
  showHeaderMeta = true,
  familyFeedback,
}) => {
  const [activeTab, setActiveTab] = useState<ExpansionTab>('familia');
  const [copied, setCopied] = useState(false);

  const effectiveDiasLetivos = diasLetivosMes ?? classGroup.classesHeld ?? 20;
  const isInfantilClass =
    classGroup.name.toUpperCase().startsWith('GRUPO') ||
    classGroup.grade.toUpperCase().includes('INFANTIL');
  const effectiveMinPresence = minLegalPresence ?? (isInfantilClass ? 60 : 75);

  const metrics = getStudentAttendanceMetrics(
    student,
    effectiveDiasLetivos,
    OFFICIAL_OCTOBER_DAYS
  );
  const consecInfo = getStudentConsecutiveAlertInfo(student);
  const disabilityLabel = getStudentDisabilityDisplay(student);
  const guardian1Info = resolveGuardianRelationshipInfo(
    student.filiacao1 || student.guardianName,
    'filiacao1',
    student.notes
  );
  const guardian2Info = resolveGuardianRelationshipInfo(
    student.filiacao2,
    'filiacao2',
    student.notes
  );

  // Cruzamento automático de dados para identificar irmãos na escola (Mãe, Pai ou Ambos)
  const detectedSiblings = useMemo(
    () => findStudentSiblings(student, allClasses),
    [student, allClasses]
  );

  const isCompliant = metrics.frequenciaPercent >= effectiveMinPresence;
  const unexcusedAbsences = Math.max(0, metrics.faltas - metrics.atestados);
  const totalBase = Math.max(1, metrics.diasLetivosMatriculados);
  const presenceBarPct = Math.min(100, Math.round((metrics.presencas / totalBase) * 100));
  const excusedBarPct = Math.min(100 - presenceBarPct, Math.round((metrics.atestados / totalBase) * 100));
  const unexcusedBarPct = Math.max(0, 100 - presenceBarPct - excusedBarPct);

  const hasPdf = Boolean(
    (student.fichaPdfDriveUrl && student.fichaPdfDriveUrl.trim().length > 0) ||
      (student.fichaPdfDriveId && student.fichaPdfDriveId.trim().length > 0)
  );

  const rawPhones = student.telefones || student.guardianPhone || '';
  const waList = buildWhatsAppLinksFromPhoneString(
    rawPhones,
    student.name,
    `Olá! Somos da ${SCHOOL_NAME}. Gostaríamos de conversar sobre o acompanhamento escolar de ${student.name}.`
  );

  const sit = (student.situacao || 'ATIVO').toUpperCase().trim();
  const isTransferred = sit.includes('BXTR') || sit.includes('TRANSF');
  const isRemanejado = sit.includes('REMAN') || sit.includes('RM');
  const enrollmentStatusText = isTransferred
    ? `Transferência realizada${student.dataMovimentacao ? ` em ${student.dataMovimentacao}` : ''}`
    : isRemanejado
    ? `Mudou de turma${student.dataMovimentacao ? ` em ${student.dataMovimentacao}` : ''}`
    : sit && sit !== 'ATIVO'
    ? `${student.situacao}${student.dataMovimentacao ? ` (${student.dataMovimentacao})` : ''}`
    : 'Matriculado e frequentando';

  const hasGuardian1 = Boolean(
    guardian1Info.cleanName &&
      guardian1Info.cleanName.trim() !== '' &&
      guardian1Info.cleanName.toLowerCase() !== 'não informado'
  );
  const hasGuardian2 = Boolean(
    guardian2Info.cleanName &&
      guardian2Info.cleanName.trim() !== '' &&
      guardian2Info.cleanName.toLowerCase() !== 'não informado'
  );

  const lgpdConfig = getStoredLgpdConfig();
  const maskSensitivePii = Boolean(lgpdConfig.maskSensitiveDataByDefault);

  const displayedPhone =
    waList.length > 0
      ? maskSensitivePii
        ? maskSensitiveText(waList[0].display, 'phone')
        : waList[0].display
      : '';

  const formattedAddress = [
    student.logradouro
      ? `${
          maskSensitivePii
            ? maskSensitiveText(student.logradouro, 'address')
            : student.logradouro
        }${
          student.numeroResidencia
            ? `, nº ${maskSensitivePii ? '***' : student.numeroResidencia}`
            : ''
        }`
      : null,
    student.bairro || null,
    student.cep
      ? `CEP ${maskSensitivePii ? maskSensitiveText(student.cep, 'cep') : student.cep}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const displayedNis = student.nis
    ? maskSensitivePii
      ? maskSensitiveText(student.nis, 'nis')
      : student.nis
    : '';

  const handleCopyPlainSummary = (e: React.MouseEvent) => {
    e.stopPropagation();
    const safePhonesForSummary = rawPhones
      ? maskSensitivePii
        ? maskSensitiveText(rawPhones, 'phone')
        : rawPhones
      : '';
    const summary = [
      `ESTUDANTE: ${student.name} (Nº ${student.number.toString().padStart(2, '0')} · Turma ${classGroup.name})`,
      student.ra ? `RA: ${student.ra}${student.digRa ? `-${student.digRa}` : ''}` : '',
      `Frequência no mês: ${metrics.frequenciaPercent}% (${metrics.presencas} de ${metrics.diasLetivosMatriculados} dias de aula)`,
      `Faltas: ${metrics.faltas} (${metrics.atestados} com atestado, ${unexcusedAbsences} sem justificativa)`,
      `Responsável 1 (${guardian1Info.shortRoleLabel}): ${hasGuardian1 ? guardian1Info.cleanName : 'Não informado'}`,
      hasGuardian2 ? `Responsável 2 (${guardian2Info.shortRoleLabel}): ${guardian2Info.cleanName}` : '',
      safePhonesForSummary ? `Telefones: ${safePhonesForSummary}` : 'Telefone: Não cadastrado',
      formattedAddress ? `Endereço: ${formattedAddress}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard.writeText(summary);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const renderMetaSubline = () => (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] tracking-[-0.006em] text-[var(--text-muted)] font-medium tabular-nums">
      {student.ra && (
        <span>
          RA {student.ra}
          {student.digRa ? `-${student.digRa}` : ''}
        </span>
      )}
      {student.dataNascimento && (
        <>
          {student.ra && <span aria-hidden="true">·</span>}
          <span>
            Nasc. {student.dataNascimento}
            {student.idade
              ? ` (${
                  /\banos?\b|\bmes|\bdias?/i.test(String(student.idade))
                    ? student.idade
                    : `${student.idade}a`
                })`
              : ''}
          </span>
        </>
      )}
      {(student.ra || student.dataNascimento) && <span aria-hidden="true">·</span>}
      <span className="font-semibold text-[var(--action-primary)]">{classGroup.name}</span>
      {disabilityLabel && (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] text-[11px] font-semibold leading-tight break-words">
          {disabilityLabel}
        </span>
      )}
    </div>
  );

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="mt-2 rounded-2xl bg-[var(--surface-sunken)] p-3.5 sm:p-3 space-y-3 text-[var(--text-primary)] animate-gentle-fade min-w-0 break-words"
    >
      {/* Barra Superior: Identificação (apenas quando fora de um card que já exibe foto/nome) + Ações Rápidas */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 min-w-0">
        {showHeaderMeta ? (
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <StudentAvatar
              student={student}
              size="md"
              onUploadPhotoClick={onOpenPhotoModal ? () => onOpenPhotoModal(student) : undefined}
              className="w-10 h-10 text-base shadow-xs"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <h4 className="font-display font-bold text-[16px] sm:text-[17px] tracking-[-0.02em] text-[var(--text-primary)] leading-snug break-words min-w-0">
                {student.name}
              </h4>
              {renderMetaSubline()}
            </div>
          </div>
        ) : (
          <div className="min-w-0 flex-1">{renderMetaSubline()}</div>
        )}

        {/* Ações Rápidas */}
        <div className="flex flex-wrap items-center gap-2 min-w-0 shrink-0 w-full lg:w-auto lg:justify-end">
          {onOpenStudentGrid && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenStudentGrid(student);
              }}
              className="flex-1 sm:flex-initial h-9 px-3.5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-[12.5px] tracking-[-0.01em] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors duration-100 shadow-[var(--shadow-card)]"
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span>Dados Cadastrais</span>
            </button>
          )}

          {onOpenStudentPdf && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenStudentPdf(student);
              }}
              className={`flex-1 sm:flex-initial h-9 px-3.5 rounded-full font-semibold text-[12.5px] tracking-[-0.01em] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors duration-100 ${
                hasPdf
                  ? 'bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)]'
                  : 'bg-[var(--feedback-danger-bg)] hover:opacity-90 text-[var(--feedback-danger-fg)]'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>{hasPdf ? 'Ficha Informativa' : 'Enviar Informativa'}</span>
            </button>
          )}

          <ExportFormatButton
            label="Baixar"
            variant="compact"
            onExport={async (format) => {
              const report = buildStudentIndividualReport({
                student,
                classGroup,
                diasLetivosMes: effectiveDiasLetivos,
              });
              const fileName = await exportUniversalReport(report, format);
              toast.success(`Ficha ${fileName} baixada com sucesso!`);
            }}
          />

          <button
            type="button"
            onClick={handleCopyPlainSummary}
            className="h-9 px-3.5 rounded-full bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[12.5px] tracking-[-0.01em] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors duration-100"
          >
            {copied ? (
              <Check className="w-4 h-4 shrink-0 text-[var(--status-present-fg)]" />
            ) : (
              <Copy className="w-4 h-4 shrink-0" />
            )}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </button>

          {onCollapse && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCollapse();
              }}
              aria-label="Fechar resumo do estudante"
              className="w-9 h-9 rounded-full bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer transition-colors duration-100 shrink-0"
            >
              <X className="w-[18px] h-[18px] shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Grade Balanceada em 2 Colunas no Desktop (Sem repetição de dados) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Coluna Esquerda: Frequência Consolidada */}
        <div className="lg:col-span-5 flex flex-col gap-2.5 min-w-0">
          <div className="bg-[var(--surface-elevated)] rounded-2xl p-3.5 sm:p-3 space-y-3 shadow-[var(--shadow-card)] flex-1 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span
                    className={`font-display text-[24px] font-bold tracking-[-0.025em] tabular-nums ${
                      isCompliant ? 'text-[var(--status-present-fg)]' : 'text-[var(--status-absent-fg)]'
                    }`}
                  >
                    {metrics.frequenciaPercent}%
                  </span>
                  <span className="text-[12.5px] font-medium text-[var(--text-muted)] tabular-nums">
                    {metrics.presencas}/{metrics.diasLetivosMatriculados} dias
                  </span>
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold tabular-nums ${
                    isCompliant
                      ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                      : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                  }`}
                >
                  {isCompliant ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {isCompliant
                      ? `Meta ${effectiveMinPresence}%`
                      : `Abaixo de ${effectiveMinPresence}%`}
                  </span>
                </span>
              </div>

              {/* Barra Segmentada Proporcional + Marcador da Meta Legal */}
              <div className="relative py-1">
                <div className="w-full h-2.5 rounded-full bg-[var(--surface-sunken)] overflow-hidden flex">
                  {presenceBarPct > 0 && (
                    <div
                      style={{ width: `${presenceBarPct}%` }}
                      className="h-full bg-[var(--status-present-solid)] transition-all duration-150"
                      title={`Presenças: ${metrics.presencas} dias`}
                    />
                  )}
                  {excusedBarPct > 0 && (
                    <div
                      style={{ width: `${excusedBarPct}%` }}
                      className="h-full bg-[var(--action-primary)] transition-all duration-150"
                      title={`Atestados: ${metrics.atestados} dias`}
                    />
                  )}
                  {unexcusedBarPct > 0 && (
                    <div
                      style={{ width: `${unexcusedBarPct}%` }}
                      className="h-full bg-[var(--status-absent-solid)] transition-all duration-150"
                      title={`Faltas sem justificativa: ${unexcusedAbsences} dias`}
                    />
                  )}
                </div>
                <div
                  style={{ left: `${effectiveMinPresence}%` }}
                  title={`Mínimo legal: ${effectiveMinPresence}%`}
                  className="absolute top-0 bottom-0 w-0.5 bg-[var(--text-primary)]/70"
                />
              </div>

              {/* Indicadores Únicos (sem duplicação abaixo) */}
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="p-2.5 rounded-xl bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]">
                  <span className="text-[11px] font-semibold block">Presenças</span>
                  <span className="font-display text-[17px] font-bold tracking-[-0.02em] tabular-nums">
                    {metrics.presencas}d
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]">
                  <span className="text-[11px] font-semibold block">Atestados</span>
                  <span className="font-display text-[17px] font-bold tracking-[-0.02em] tabular-nums">
                    {metrics.atestados}d
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]">
                  <span className="text-[11px] font-semibold block">Sem Just.</span>
                  <span className="font-display text-[17px] font-bold tracking-[-0.02em] tabular-nums">
                    {unexcusedAbsences}d
                  </span>
                </div>
              </div>
            </div>

            {familyFeedback ? (
              <div className="rounded-xl p-2.5 bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] flex items-start gap-2 text-[12.5px]">
                <MessageSquare className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[10.5px] uppercase tracking-[0.03em]">
                    Devolutiva da Família
                  </p>
                  <p className="font-medium text-[var(--text-primary)] mt-0.5">“{familyFeedback}”</p>
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-[var(--text-muted)] font-medium tabular-nums pt-0.5">
                {enrollmentStatusText} · {metrics.diasLetivosMatriculados} dias letivos
              </p>
            )}
          </div>

          {consecInfo.tier !== 'none' && (
            <div
              className={`rounded-2xl p-3 flex items-start gap-2.5 text-[12.5px] ${
                consecInfo.tier === '10d'
                  ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                  : 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
              }`}
            >
              <AlertTriangle className="w-[17px] h-[17px] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {consecInfo.tier === '10d'
                    ? '10+ faltas seguidas · Alerta Crítico'
                    : consecInfo.tier === '5d'
                    ? '5+ faltas seguidas · Busca Ativa'
                    : '3+ faltas seguidas'}
                </p>
                <p className="text-[11.5px] opacity-90 mt-0.5">
                  {consecInfo.tier === '10d'
                    ? 'Acionar Busca Ativa e registrar justificativa ou comunicar Conselho Tutelar.'
                    : 'Recomendado entrar em contato com a família.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Coluna Direita: Família/Contato & Endereço/Apoios */}
        <div className="lg:col-span-7 bg-[var(--surface-elevated)] rounded-2xl p-3.5 sm:p-3 space-y-3 shadow-[var(--shadow-card)] min-w-0 flex flex-col justify-between">
          <div className="space-y-3">
            <div
              role="tablist"
              aria-label="Dados cadastrais do estudante"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-sunken)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'familia'}
                onClick={() => setActiveTab('familia')}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[12.5px] font-semibold flex items-center justify-center gap-1.5 text-center whitespace-normal cursor-pointer transition-all duration-100 ${
                  activeTab === 'familia'
                    ? 'bg-[var(--surface-base)] text-[var(--action-primary)] shadow-2xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Users className="w-[15px] h-[15px] shrink-0" />
                <span>Família e Contato</span>
                {detectedSiblings.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] text-[10px] font-extrabold tabular-nums">
                    {detectedSiblings.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'endereco'}
                onClick={() => setActiveTab('endereco')}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[12.5px] font-semibold flex items-center justify-center gap-1.5 text-center whitespace-normal cursor-pointer transition-all duration-100 ${
                  activeTab === 'endereco'
                    ? 'bg-[var(--surface-base)] text-[var(--action-primary)] shadow-2xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <MapPin className="w-[15px] h-[15px] shrink-0" />
                <span>Endereço e Apoios</span>
              </button>
            </div>

            {activeTab === 'familia' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-gentle-fade">
                <div className="space-y-2">
                  <div className="p-2.5 rounded-xl bg-[var(--surface-sunken)]">
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                      {guardian1Info.shortRoleLabel || 'Responsável 1'}
                    </span>
                    <p
                      className={`text-[13.5px] font-semibold leading-snug mt-0.5 ${
                        hasGuardian1 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] font-normal'
                      }`}
                    >
                      {hasGuardian1 ? guardian1Info.cleanName : 'Não informado'}
                    </p>
                  </div>

                  <div className="p-2.5 rounded-xl bg-[var(--surface-sunken)]">
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                      {guardian2Info.shortRoleLabel || 'Responsável 2'}
                    </span>
                    <p
                      className={`text-[13.5px] font-semibold leading-snug mt-0.5 ${
                        hasGuardian2 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] font-normal'
                      }`}
                    >
                      {hasGuardian2 ? guardian2Info.cleanName : 'Não informado'}
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[var(--surface-sunken)] flex flex-col justify-between gap-2.5">
                  {waList.length > 0 ? (
                    <>
                      <div>
                        <span className="text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                          Telefone
                        </span>
                        <p className="text-[15.5px] font-semibold text-[var(--text-primary)] tabular-nums mt-0.5">
                          {displayedPhone}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={waList[0].waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-h-[38px] py-1.5 px-3 rounded-xl bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-semibold text-[12.5px] flex items-center justify-center gap-1.5 transition-opacity duration-100 cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4 shrink-0" />
                          <span>WhatsApp</span>
                        </a>
                        <a
                          href={`tel:${waList[0].digits || rawPhones.replace(/\D/g, '')}`}
                          className="flex-1 sm:flex-initial min-h-[38px] py-1.5 px-3 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[12.5px] flex items-center justify-center gap-1.5 transition-colors duration-100 cursor-pointer shrink-0"
                        >
                          <Phone className="w-4 h-4 shrink-0" />
                          <span>Ligar</span>
                        </a>
                      </div>
                      {waList.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {waList.slice(1, 3).map((extraWa, idx) => (
                            <a
                              key={`${extraWa.digits}-${idx}`}
                              href={extraWa.waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--status-present-fg)] text-[11px] font-semibold tabular-nums transition-colors cursor-pointer"
                            >
                              <MessageCircle className="w-3 h-3 shrink-0" />
                              <span>
                                {maskSensitivePii
                                  ? maskSensitiveText(extraWa.display, 'phone')
                                  : extraWa.display}
                              </span>
                            </a>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-[13px] font-normal text-[var(--text-muted)]">
                      Nenhum telefone cadastrado.
                    </p>
                  )}
                </div>

                {detectedSiblings.length > 0 && (
                  <div className="sm:col-span-2 pt-0.5">
                    <StudentSiblingsCard
                      siblings={detectedSiblings}
                      onOpenSiblingFicha={onOpenStudentGrid}
                    />
                  </div>
                )}
              </div>
            )}

            {activeTab === 'endereco' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-gentle-fade">
                <div className="p-3 rounded-xl bg-[var(--surface-sunken)] space-y-1.5">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                    Endereço
                  </span>
                  <p
                    className={`text-[13.5px] font-medium leading-snug ${
                      formattedAddress ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {formattedAddress || 'Não cadastrado'}
                  </p>
                  {student.zonaResidencial && (
                    <p className="text-[11.5px] text-[var(--text-muted)] font-medium">
                      Zona {student.zonaResidencial}
                    </p>
                  )}
                  {(student.rotaOnibus || student.distanciaEscola) && (
                    <p className="text-[11.5px] text-[var(--action-primary)] font-semibold pt-0.5">
                      {[student.rotaOnibus, student.distanciaEscola].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-[var(--surface-sunken)] space-y-1.5">
                  {disabilityLabel ? (
                    <div>
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                        Deficiência / Necessidade Especial
                      </span>
                      <p className="text-[13.5px] font-semibold text-[var(--feedback-info-fg)] mt-0.5 break-words">
                        {disabilityLabel}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                        Identificação Social
                      </span>
                      <p className="text-[13.5px] font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                        {displayedNis ? `NIS ${displayedNis}` : 'Sem NIS informado'}
                      </p>
                    </div>
                  )}

                  {student.deficiencia && displayedNis && (
                    <div className="text-[12px] text-[var(--text-muted)] tabular-nums pt-0.5">
                      NIS <strong className="font-semibold text-[var(--status-present-fg)]">{displayedNis}</strong>
                    </div>
                  )}

                  {student.procedenciaEscolar && (
                    <div className="text-[11.5px] text-[var(--text-muted)] pt-0.5 break-words">
                      Procedência:{' '}
                      <strong className="font-semibold text-[var(--text-primary)]">
                        {student.procedenciaEscolar}
                      </strong>
                    </div>
                  )}

                  {student.emailMunicipal && (
                    <div className="text-[12px] text-[var(--text-muted)] break-all pt-0.5">
                      {student.emailMunicipal}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
