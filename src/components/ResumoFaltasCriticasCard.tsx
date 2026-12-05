import React, { useState, useMemo } from 'react';
import {
  AuthorizedUser,
  ClassGroup,
  ConsecutiveAbsenceOccurrence,
  Student,
  UserRole,
} from '../types';
import {
  AlertTriangle,
  CalendarX2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  MessageCircle,
} from 'lucide-react';
import { StudentAvatar } from './StudentAvatar';
import { getStudentCumulativeOccurrences } from '../services/pushNotificationService';
import { getStoredLgpdConfig, isStrictSchoolAdmin, maskSensitiveText } from '../services/db';
import {
  getStudentDisabilityDisplay,
  getStudentParentsDisplay,
  getStudentSiblingsDisplay,
  formatDatesWithWeekdays,
} from '../utils/studentDisplayHelpers';
import { Badge, Button, Card, EmptyState, Modal, Tabs } from './ui';

export interface CriticalAbsenceItem {
  cls: ClassGroup;
  student: Student;
  occurrences: ConsecutiveAbsenceOccurrence[];
  latestOccurrence?: ConsecutiveAbsenceOccurrence;
  consecutiveDaysCount: number;
  totalConsecutiveDaysYear: number;
  monthlyUnjustifiedAbsences: number;
  hasFamilyFeedback: boolean;
  familyFeedbackText: string;
}

interface ResumoFaltasCriticasCardProps {
  classes: ClassGroup[];
  userRole: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  defaultThreshold?: number;
  onSelectStudentForConsecutiveScreen?: (cls: ClassGroup, student: Student) => void;
  onOpenStudentGrid?: (
    student: Student,
    classId: string,
    className: string,
    diasLetivosMes: number
  ) => void;
  onOpenStudentPdf?: (student: Student, className: string) => void;
}

const THRESHOLD_STORAGE_KEY = 'emeb_candelario_critical_absence_threshold_2027';

export const ResumoFaltasCriticasCard: React.FC<ResumoFaltasCriticasCardProps> = ({
  classes,
  userRole,
  teacherRoleType,
  defaultThreshold = 3,
  onSelectStudentForConsecutiveScreen,
  onOpenStudentGrid,
  onOpenStudentPdf,
}) => {
  const isStrictAdmin = isStrictSchoolAdmin(userRole, teacherRoleType);
  const isPeb1 = userRole === 'usuario';
  const [threshold, setThreshold] = useState<number>(() => {
    try {
      const saved = parseInt(localStorage.getItem(THRESHOLD_STORAGE_KEY) || '', 10);
      if ([3, 5, 10].includes(saved)) return saved;
    } catch {
      // ignore
    }
    return defaultThreshold;
  });

  const [statusFilter, setStatusFilter] = useState<
    'todos' | 'pendente_retorno' | 'com_retorno'
  >('todos');
  const [selectedDetailItem, setSelectedDetailItem] =
    useState<CriticalAbsenceItem | null>(null);
  const [showAllStudents, setShowAllStudents] = useState(false);

  const handleUpdateThreshold = (nextVal: number) => {
    setThreshold(nextVal);
    try {
      localStorage.setItem(THRESHOLD_STORAGE_KEY, String(nextVal));
    } catch {
      // ignore
    }
  };

  // Identifica todos os estudantes que atingiram o limiar de faltas consecutivas configurado (ou faltas seguidas acumuladas)
  const criticalItems = useMemo(() => {
    const list: CriticalAbsenceItem[] = [];

    classes.forEach((cls) => {
      const activeStudents = cls.students.filter((s) => {
        const sit = (s.situacao || 'ATIVO').toUpperCase().trim();
        return (
          !sit.includes('BXTR') &&
          !sit.includes('TRANSF') &&
          !sit.includes('REMAN') &&
          !sit.includes('RM')
        );
      });

      activeStudents.forEach((student) => {
        const occurrences = getStudentCumulativeOccurrences(student);
        const latestOcc =
          occurrences.length > 0 ? occurrences[occurrences.length - 1] : undefined;

        const maxOccStreak = occurrences.reduce(
          (max, occ) => Math.max(max, occ.selectedDates?.length || 0),
          0
        );
        const totalConsecutiveDaysYear = occurrences.reduce(
          (sum, occ) => sum + (occ.selectedDates?.length || 0),
          0
        );

        const monthlyUnjustified = Math.max(
          0,
          (student.totalAbsencesMonth || 0) - (student.justifiedAbsences || 0)
        );

        const effectiveStreak =
          maxOccStreak > 0 ? maxOccStreak : monthlyUnjustified >= threshold ? monthlyUnjustified : 0;

        if (effectiveStreak >= threshold) {
          const feedbackText = (
            latestOcc?.familyFeedback ||
            student.consecutiveAbsenceAlert?.familyFeedback ||
            ''
          ).trim();

          list.push({
            cls,
            student,
            occurrences,
            latestOccurrence: latestOcc,
            consecutiveDaysCount: effectiveStreak,
            totalConsecutiveDaysYear:
              totalConsecutiveDaysYear > 0 ? totalConsecutiveDaysYear : effectiveStreak,
            monthlyUnjustifiedAbsences: monthlyUnjustified,
            hasFamilyFeedback: feedbackText.length > 0,
            familyFeedbackText: feedbackText,
          });
        }
      });
    });

    return list.sort((a, b) => {
      if (a.hasFamilyFeedback !== b.hasFamilyFeedback) {
        return a.hasFamilyFeedback ? 1 : -1;
      }
      if (b.consecutiveDaysCount !== a.consecutiveDaysCount) {
        return b.consecutiveDaysCount - a.consecutiveDaysCount;
      }
      return a.student.name.localeCompare(b.student.name, 'pt-BR');
    });
  }, [classes, threshold]);

  const filteredItems = useMemo(() => {
    return criticalItems.filter((item) => {
      if (statusFilter === 'pendente_retorno') return !item.hasFamilyFeedback;
      if (statusFilter === 'com_retorno') return item.hasFamilyFeedback;
      return true;
    });
  }, [criticalItems, statusFilter]);

  const pendingFeedbackCount = useMemo(
    () => criticalItems.filter((i) => !i.hasFamilyFeedback).length,
    [criticalItems]
  );
  const withFeedbackCount = useMemo(
    () => criticalItems.filter((i) => i.hasFamilyFeedback).length,
    [criticalItems]
  );

  const visibleItems = showAllStudents ? filteredItems : filteredItems.slice(0, 6);

  return (
    <>
      <Card variant="glass" noPadding className="p-3 sm:p-3 space-y-2">
        {/* Cabeçalho do Resumo de Faltas Críticas */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-2">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--status-absent-fg)]">
              <AlertTriangle className="w-[18px] h-[18px] shrink-0" />
              <span>Busca Ativa Escolar · Monitoramento de Faltas Consecutivas</span>
              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-secondary)] tabular-nums">
                Limiar: {threshold}+ dias seguidos
              </span>
            </div>
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)] tracking-tight">
              Resumo de Faltas Críticas ({criticalItems.length})
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Alerta visual para cada estudante que atingiu o limiar de faltas seguidas. Clique sobre o estudante para inspecionar os dias faltosos, histórico anual e retorno da família.
            </p>
          </div>

          {/* Controles: Seletor de Limiar Configurado (3+, 5+, 10+ dias) & Filtros Rápidos */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1 bg-[var(--surface-sunken)] p-1 rounded-2xl">
              <span className="text-xs font-semibold text-[var(--text-secondary)] px-2.5">
                Limiar:
              </span>
              {[3, 5, 10].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => { if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(10); handleUpdateThreshold(val); }}
                  aria-pressed={threshold === val}
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold tabular-nums transition-all duration-150 active:scale-95 cursor-pointer whitespace-nowrap text-center ${
                    threshold === val
                      ? val === 10
                        ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] shadow-2xs'
                        : val === 5
                        ? 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)] shadow-2xs'
                        : 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-2xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {val}+ dias
                </button>
              ))}
            </div>

            <Tabs
              ariaLabel="Filtrar faltas críticas por retorno da família"
              value={statusFilter}
              onChange={setStatusFilter}
              items={[
                { id: 'todos', label: `Todos (${criticalItems.length})` },
                { id: 'pendente_retorno', label: `Sem Retorno (${pendingFeedbackCount})` },
                { id: 'com_retorno', label: `Com Feedback (${withFeedbackCount})` },
              ]}
            />
          </div>
        </div>

        {/* Lista de Cards de Alerta Visual por Estudante */}
        {filteredItems.length === 0 ? (
          <EmptyState
            icon={<CalendarX2 className="w-6 h-6" />}
            title={`Nenhum estudante atingiu o limiar de ${threshold}+ faltas críticas neste filtro`}
            description="Todos os estudantes monitorados estão abaixo do limite configurado ou já foram filtrados."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-stretch">
            {visibleItems.map((item) => {
              const {
                cls,
                student,
                occurrences,
                latestOccurrence,
                consecutiveDaysCount,
                totalConsecutiveDaysYear,
                hasFamilyFeedback,
                familyFeedbackText,
              } = item;

              const datesList =
                latestOccurrence?.selectedDates && latestOccurrence.selectedDates.length > 0
                  ? formatDatesWithWeekdays(latestOccurrence.selectedDates)
                  : 'Dias registrados no lançamento mensal';

              const cardTierColor =
                consecutiveDaysCount >= 10
                  ? 'bg-[var(--feedback-danger-bg)] shadow-[var(--shadow-card)]'
                  : consecutiveDaysCount >= 5
                  ? 'bg-[var(--feedback-warning-bg)] shadow-[var(--shadow-card)]'
                  : 'bg-[var(--surface-base)] shadow-[var(--shadow-card)]';

              const badgeTone =
                consecutiveDaysCount >= 10
                  ? 'danger'
                  : consecutiveDaysCount >= 5
                  ? 'warning'
                  : 'info';

              return (
                <div
                  key={`crit-${cls.id}-${student.id}`}
                  onClick={() => setSelectedDetailItem(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedDetailItem(item);
                    }
                  }}
                  className={`@container card-interactive group rounded-2xl p-3 cursor-pointer flex flex-col justify-between gap-2.5 h-full min-h-[118px] transition-colors ${cardTierColor}`}
                >
                  <div className="flex items-start justify-between gap-2.5 min-w-0">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <StudentAvatar student={student} size="md" />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)] group-hover:text-[var(--action-primary)] transition-colors duration-150 break-words leading-snug">
                          {student.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)] font-medium">
                          <span className="font-semibold text-[var(--text-primary)]">{cls.name}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            Nº {student.number.toString().padStart(2, '0')}
                          </span>
                          {cls.teacherFirstName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="break-words">Professor(a) {cls.teacherFirstName}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <Badge tone={badgeTone} solid className="tabular-nums">
                        {consecutiveDaysCount >= 10
                          ? `10+ DIAS (${consecutiveDaysCount} dias)`
                          : consecutiveDaysCount >= 5
                          ? `5+ DIAS (${consecutiveDaysCount} dias)`
                          : `3+ DIAS (${consecutiveDaysCount} dias)`}
                      </Badge>
                      <span className="text-xs text-[var(--text-muted)] tabular-nums block mt-1">
                        Ano: {totalConsecutiveDaysYear} {totalConsecutiveDaysYear === 1 ? 'dia' : 'dias'} ({occurrences.length || 1}x)
                      </span>
                    </div>
                  </div>

                  {/* Linha de Datas e Status do Retorno da Família */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                    <div className="min-w-0 flex-1 break-words">
                      <span className="text-[var(--text-muted)]">Datas: </span>
                      <span className="font-semibold text-[var(--text-primary)] tabular-nums break-words">
                        {datesList}
                      </span>
                    </div>

                    <span
                      className={`font-semibold shrink-0 flex items-center gap-1 ${
                        hasFamilyFeedback
                          ? 'text-[var(--status-present-fg)]'
                          : 'text-[var(--status-absent-fg)]'
                      }`}
                    >
                      <span>
                        {hasFamilyFeedback ? 'Feedback recebido' : 'Aguardando contato'}
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0" />
                    </span>
                  </div>

                  {hasFamilyFeedback && (
                    <p className="text-xs text-[var(--text-primary)] bg-[var(--surface-base)] px-3 py-2 rounded-xl font-normal break-words leading-relaxed">
                      “{familyFeedbackText}”
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Rodapé */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {filteredItems.length > 6 ? (
            <button
              type="button"
              onClick={() => setShowAllStudents(!showAllStudents)}
              className="text-sm font-semibold text-[var(--action-primary)] hover:underline cursor-pointer flex items-center gap-1"
            >
              <span>
                {showAllStudents
                  ? 'Mostrar menos estudantes'
                  : `Ver todos os ${filteredItems.length} estudantes em alerta crítico`}
              </span>
              {showAllStudents ? (
                <ChevronUp className="w-[17px] h-[17px] shrink-0" />
              ) : (
                <ChevronDown className="w-[17px] h-[17px] shrink-0" />
              )}
            </button>
          ) : (
            <span className="text-xs text-[var(--text-muted)]">
              Clique em qualquer estudante acima para abrir os detalhes completos da ocorrência.
            </span>
          )}

          {onSelectStudentForConsecutiveScreen &&
            (criticalItems.length > 0 || (classes[0] && classes[0].students[0])) && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                onSelectStudentForConsecutiveScreen(
                  (criticalItems[0] || { cls: classes[0], student: classes[0].students[0] }).cls,
                  (criticalItems[0] || { cls: classes[0], student: classes[0].students[0] }).student
                )
              }
              leftIcon={<CalendarX2 className="w-[17px] h-[17px] text-[var(--status-absent-fg)] shrink-0" />}
            >
              {isStrictAdmin
                ? 'Atender Contatos & Feedbacks'
                : isPeb1
                ? 'Pedir Contato à Secretaria'
                : 'Abrir Painel de Busca Ativa'}
            </Button>
          )}
        </div>
      </Card>

      {/* Modal Minimalista de Detalhes da Falta Crítica */}
      <Modal
        isOpen={Boolean(selectedDetailItem)}
        onClose={() => setSelectedDetailItem(null)}
        size="lg"
        title={selectedDetailItem ? selectedDetailItem.student.name : undefined}
        subtitle={
          selectedDetailItem
            ? `Alerta de Faltas Críticas · Turma ${selectedDetailItem.cls.name} · Nº ${selectedDetailItem.student.number
                .toString()
                .padStart(2, '0')} · RA ${selectedDetailItem.student.ra || '—'} · Regente: ${
                selectedDetailItem.cls.teacherName || 'PEB I'
              }`
            : undefined
        }
        footer={
          selectedDetailItem ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {onOpenStudentGrid && (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    const item = selectedDetailItem;
                    setSelectedDetailItem(null);
                    onOpenStudentGrid(
                      item.student,
                      item.cls.id,
                      item.cls.name,
                      item.cls.classesHeld || 20
                    );
                  }}
                >
                  Dados Cadastrais
                </Button>
              )}

              {onOpenStudentPdf && (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    const item = selectedDetailItem;
                    setSelectedDetailItem(null);
                    onOpenStudentPdf(item.student, item.cls.name);
                  }}
                >
                  Ficha Informativa
                </Button>
              )}

              {onSelectStudentForConsecutiveScreen && (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    const item = selectedDetailItem;
                    setSelectedDetailItem(null);
                    onSelectStudentForConsecutiveScreen(item.cls, item.student);
                  }}
                  leftIcon={<ExternalLink className="w-4 h-4 shrink-0" />}
                >
                  {isStrictAdmin
                    ? 'Contatar e Registrar Feedback'
                    : isPeb1
                    ? 'Pedir Contato à Secretaria'
                    : 'Ver na Busca Ativa'}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {selectedDetailItem && (
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <StudentAvatar student={selectedDetailItem.student} size="lg" />
              <div className="min-w-0">
                <Badge tone="danger">
                  Alerta de Faltas Críticas · Turma {selectedDetailItem.cls.name}
                </Badge>
                <p className="text-xs text-[var(--text-muted)] tabular-nums mt-1 break-words">
                  Nº {selectedDetailItem.student.number.toString().padStart(2, '0')} · RA{' '}
                  {selectedDetailItem.student.ra || '—'} · Regente:{' '}
                  {selectedDetailItem.cls.teacherName || 'PEB I'}
                </p>
              </div>
            </div>

            {/* Resumo Numérico do Estudante */}
            <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2.5 text-center">
              <div className="bg-[var(--feedback-danger-bg)] rounded-2xl p-3.5 min-w-0">
                <span className="text-xs font-semibold text-[var(--status-absent-fg)] block">
                  Sequência Atual
                </span>
                <span className="font-display text-xl font-bold text-[var(--status-absent-fg)] tabular-nums">
                  {selectedDetailItem.consecutiveDaysCount} dias
                </span>
              </div>

              <div className="bg-[var(--surface-sunken)] rounded-2xl p-3.5 min-w-0">
                <span className="text-xs font-semibold text-[var(--text-muted)] block">
                  Ocorrências no Ano
                </span>
                <span className="font-display text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                  {selectedDetailItem.occurrences.length || 1}x ({selectedDetailItem.totalConsecutiveDaysYear} dias)
                </span>
              </div>

              <div className="bg-[var(--surface-sunken)] rounded-2xl p-3.5 min-w-0">
                <span className="text-xs font-semibold text-[var(--text-muted)] block">
                  Faltas no Mês
                </span>
                <span className="font-display text-lg font-semibold text-[var(--text-primary)] tabular-nums">
                  {selectedDetailItem.student.totalAbsencesMonth || 0} faltas ·{' '}
                  {selectedDetailItem.student.justifiedAbsences || 0} atest.
                </span>
              </div>
            </div>

            {/* Contato Rápido com a Família */}
            <div className="bg-[var(--surface-sunken)] rounded-2xl p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-muted)] block">
                  Responsáveis Familiares &amp; Contato Direto
                </span>
                {(() => {
                  const disabilityLabel = getStudentDisabilityDisplay(selectedDetailItem.student);
                  if (!disabilityLabel) return null;
                  return <Badge tone="info">{disabilityLabel}</Badge>;
                })()}
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  {(() => {
                    const parents = getStudentParentsDisplay(selectedDetailItem.student);
                    if (parents.length === 0) {
                      return (
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          Familiar Responsável
                        </span>
                      );
                    }
                    return parents.map((p, idx) => (
                      <p key={`${p.roleLabel}-${idx}`} className="text-sm text-[var(--text-primary)] break-words">
                        <span className="font-semibold text-[var(--text-muted)]">{p.roleLabel}:</span>{' '}
                        <span className="font-semibold">{p.name}</span>
                      </p>
                    ));
                  })()}
                  {(() => {
                    const siblingsInfo = getStudentSiblingsDisplay(selectedDetailItem.student, classes);
                    if (!siblingsInfo.hasSiblings) return null;
                    return (
                      <p
                        className="text-xs font-semibold text-[var(--status-present-fg)] pt-0.5 break-words"
                        title={siblingsInfo.fullTooltip}
                      >
                        {siblingsInfo.label}: {siblingsInfo.summaryText}
                      </p>
                    );
                  })()}
                </div>
                {(() => {
                  const rawPhone =
                    selectedDetailItem.student.telefones ||
                    selectedDetailItem.student.guardianPhone ||
                    '';
                  const firstPhone = rawPhone.split('/')[0]?.trim() || '';
                  const digits = firstPhone.replace(/\D/g, '');
                  if (!digits) {
                    return (
                      <span className="text-xs text-[var(--text-muted)] shrink-0">
                        Telefone não informado
                      </span>
                    );
                  }
                  const maskSensitive = Boolean(getStoredLgpdConfig().maskSensitiveDataByDefault);
                  if (maskSensitive) {
                    return (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums text-[var(--text-muted)] shrink-0">
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span>{maskSensitiveText(firstPhone, 'phone')}</span>
                      </span>
                    );
                  }
                  const waNumber = digits.startsWith('55') ? digits : `55${digits}`;
                  const waHref = `https://wa.me/${waNumber}?text=${encodeURIComponent(
                    `Olá, família de ${selectedDetailItem.student.name}! Aqui é da EMEB Prof. Joaquim Candelário de Freitas. Notamos ${selectedDetailItem.consecutiveDaysCount} faltas seguidas recentes. Está tudo bem com o(a) estudante?`
                  )}`;
                  return (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums text-[var(--status-present-fg)] hover:underline shrink-0"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>{firstPhone} (WhatsApp)</span>
                    </a>
                  );
                })()}
              </div>
            </div>

            {/* Histórico Acumulado */}
            <div className="space-y-2">
              <h4 className="text-sm font-bold text-[var(--text-primary)]">
                Histórico de Sequências e Devolutivas da Família no Ano
              </h4>

              {selectedDetailItem.occurrences.length === 0 ? (
                <div className="rounded-2xl bg-[var(--feedback-danger-bg)] p-3.5 space-y-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {selectedDetailItem.monthlyUnjustifiedAbsences} faltas não justificadas registradas no mês
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isStrictAdmin
                      ? 'Aguardando o(a) docente PEB I solicitar contato na aba Busca Ativa caso identifique 3 ou mais faltas seguidas.'
                      : isPeb1
                      ? 'Clique em "Pedir Contato à Secretaria" abaixo para informar os dias exatos de faltas seguidas.'
                      : 'Aguardando solicitação de contato pelo(a) docente PEB I e devolutiva da secretaria.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedDetailItem.occurrences.map((occ, idx) => {
                    const seq = occ.sequenceNumber || idx + 1;
                    const fb = (occ.familyFeedback || '').trim();
                    return (
                      <div
                        key={occ.id || `occ-${idx}`}
                        className="rounded-2xl bg-[var(--surface-sunken)] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {seq}ª Solicitação · {formatDatesWithWeekdays(occ.selectedDates)} (
                            {occ.selectedDates.length} dias)
                          </span>
                          <span className="text-xs text-[var(--text-muted)] tabular-nums">
                            {occ.reportedAt || 'Registrado'}
                          </span>
                        </div>
                        {fb ? (
                          <div className="bg-[var(--surface-base)] rounded-xl p-2.5 text-sm text-[var(--text-primary)]">
                            <span className="font-semibold text-[var(--status-present-fg)] block text-xs">
                              Devolutiva da Família ({occ.feedbackByName || 'Secretaria'} · {occ.feedbackUpdatedAt || 'Recente'}):
                            </span>
                            <p className="mt-0.5 leading-relaxed text-xs text-[var(--text-secondary)]">{fb}</p>
                          </div>
                        ) : (
                          <p className="text-xs text-[var(--status-absent-fg)] font-medium">
                            {isStrictAdmin
                              ? 'Pendente de contato com a família e preenchimento do feedback.'
                              : 'Aguardando contato e devolutiva da secretaria com a família.'}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};
