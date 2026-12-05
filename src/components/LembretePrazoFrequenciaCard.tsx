import React, { useState } from 'react';
import { AttendanceWindowConfig, AuthorizedUser, ClassGroup, UserRole } from '../types';
import { evaluateAttendanceLaunchWindow, isStrictSchoolAdmin } from '../services/db';
import {
  dispatchWindowClosingFcmAlert,
  evaluateTeacherEndOfDayPendingClasses,
  setupCompulsoryFcmAutoActivation,
} from '../services/fcmService';
import {
  Clock,
  LockOpen,
  CalendarCheck,
  AlertTriangle,
  Settings,
  Bell,
  Send,
  X,
} from 'lucide-react';
import { Badge, Button } from './ui';

interface LembretePrazoFrequenciaCardProps {
  attendanceWindowConfig: AttendanceWindowConfig;
  userRole?: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  userEmail?: string;
  userName?: string;
  classes?: ClassGroup[];
  assignedClassId?: string;
  assignedClassIds?: string[];
  onOpenMonthlyAttendance?: (cls: ClassGroup) => void;
  onNavigateToAcessos?: () => void;
}

export const LembretePrazoFrequenciaCard: React.FC<LembretePrazoFrequenciaCardProps> = ({
  attendanceWindowConfig,
  userRole = 'usuario',
  teacherRoleType,
  userEmail = 'emebjfreitas@jundiai.sp.gov.br',
  userName,
  classes = [],
  assignedClassId,
  assignedClassIds = [],
  onOpenMonthlyAttendance,
  onNavigateToAcessos,
}) => {
  const isStrictAdmin = isStrictSchoolAdmin(userRole, teacherRoleType, userEmail);
  const [isDismissed, setIsDismissed] = useState(false);
  const [fcmActionLoading, setFcmActionLoading] = useState(false);
  const [fcmToastMsg, setFcmToastMsg] = useState<string | null>(null);

  const win = evaluateAttendanceLaunchWindow(attendanceWindowConfig);

  const targetClass = React.useMemo(() => {
    if (assignedClassId) {
      const found = classes.find((c) => c.id === assignedClassId);
      if (found) return found;
    }
    if (assignedClassIds.length > 0) {
      const found = classes.find((c) => assignedClassIds.includes(c.id));
      if (found) return found;
    }
    return classes[0];
  }, [classes, assignedClassId, assignedClassIds]);

  const pendingSummary = React.useMemo(() => {
    const list =
      userRole === 'usuario'
        ? classes.filter((c) => assignedClassIds.includes(c.id) || c.id === assignedClassId)
        : classes;
    const pending = list.filter((c) => c.isPending);
    return {
      total: list.length,
      pendingCount: pending.length,
      firstPendingClass: pending[0] || list[0],
    };
  }, [classes, userRole, assignedClassId, assignedClassIds]);

  const teacherEodSummary = React.useMemo(() => {
    const effectiveAssigned =
      assignedClassIds.length > 0
        ? assignedClassIds
        : assignedClassId
        ? [assignedClassId]
        : [];
    return evaluateTeacherEndOfDayPendingClasses({
      attendanceWindowConfig,
      visibleClasses: classes,
      userRole,
      teacherRoleType,
      assignedClassIds: effectiveAssigned,
    });
  }, [
    attendanceWindowConfig,
    classes,
    userRole,
    teacherRoleType,
    assignedClassId,
    assignedClassIds,
  ]);

  const dueTeacherReminder = teacherEodSummary.dueNowEvaluations[0];
  const upcomingTeacherReminder = teacherEodSummary.upcomingEvaluations[0];

  React.useEffect(() => {
    const unsub = setupCompulsoryFcmAutoActivation({
      userEmail,
      userName: userName || userEmail.split('@')[0],
      userRole,
      teacherRoleType,
      assignedClassIds:
        assignedClassIds.length > 0
          ? assignedClassIds
          : assignedClassId
          ? [assignedClassId]
          : [],
    });
    return unsub;
  }, [userEmail, userName, userRole, teacherRoleType, assignedClassIds, assignedClassId]);

  const handleAdminNotifyPendingViaFcm = async () => {
    if (!isStrictAdmin || fcmActionLoading) return;
    setFcmActionLoading(true);
    setFcmToastMsg(null);
    try {
      const res = await dispatchWindowClosingFcmAlert({
        targetAudience: 'pending_only',
        attendanceWindowConfig,
        classes,
        senderEmail: userEmail,
        senderName: userName || 'Equipe Administrativa',
        senderRole: userRole,
        senderTeacherRoleType: teacherRoleType,
      });
      setFcmToastMsg(res.message);
    } finally {
      setFcmActionLoading(false);
    }
  };

  if (isDismissed) {
    return (
      <div className="flex items-center justify-between px-3.5 py-2 rounded-2xl bg-[var(--surface-sunken)] text-xs text-[var(--text-primary)] animate-gentle-fade">
        <div className="flex items-center gap-1.5">
          <Bell className="w-3.5 h-3.5 text-[var(--action-primary)]" />
          <span className="font-medium">Lembrete de prazos minimizado</span>
        </div>
        <button
          type="button"
          onClick={() => setIsDismissed(false)}
          className="font-semibold text-[var(--action-primary)] hover:underline cursor-pointer"
        >
          Reexibir
        </button>
      </div>
    );
  }

  const hasEndOfDayPendingAlert = Boolean(dueTeacherReminder);
  const isUrgent = win.urgencyLevel === 'urgent' || hasEndOfDayPendingAlert;
  const isWarning = win.urgencyLevel === 'warning';
  const isOpen = win.isAllowedToLaunch;

  const bgClass = isUrgent
    ? 'bg-[var(--feedback-danger-bg)] shadow-[var(--shadow-card)]'
    : isOpen
    ? 'bg-[var(--feedback-success-bg)] shadow-[var(--shadow-card)]'
    : isWarning
    ? 'bg-[var(--feedback-warning-bg)] shadow-[var(--shadow-card)]'
    : 'bg-[var(--surface-sunken)]';

  const tone = isUrgent ? 'danger' : isOpen ? 'success' : isWarning ? 'warning' : 'info';

  const iconBg = isUrgent
    ? 'bg-[var(--surface-base)] text-[var(--status-absent-fg)]'
    : isOpen
    ? 'bg-[var(--surface-base)] text-[var(--status-present-fg)]'
    : isWarning
    ? 'bg-[var(--surface-base)] text-[var(--status-justified-fg)]'
    : 'bg-[var(--surface-base)] text-[var(--action-primary)]';

  return (
    <aside
      aria-label="Lembrete Oficial de Prazo de Fechamento da Frequência"
      className={`rounded-3xl p-4 sm:p-3.5 transition-all duration-200 space-y-2.5 animate-gentle-fade ${bgClass}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Left Side: Icon + Message */}
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-2xs ${iconBg}`}
          >
            {isUrgent ? (
              <AlertTriangle className="w-5 h-5" />
            ) : isOpen ? (
              <LockOpen className="w-5 h-5" />
            ) : (
              <Clock className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tone} solid>
                {hasEndOfDayPendingAlert
                  ? 'Fim do Turno · Pendente'
                  : isOpen
                  ? 'Janela Aberta'
                  : 'Lembrete de Prazo'}
              </Badge>

              <span className="text-xs text-[var(--text-muted)] font-medium tabular-nums">
                {win.currentDateFormatted} · Mês de {win.targetMonthName}
              </span>

              {pendingSummary.pendingCount > 0 && (
                <Badge tone="neutral">
                  {pendingSummary.pendingCount} fechamento(s) pendente(s)
                </Badge>
              )}
            </div>

            <h2 className="font-display text-base tracking-tight leading-snug mt-1 font-bold text-[var(--text-primary)]">
              {dueTeacherReminder ? (
                <span>
                  Fim do {dueTeacherReminder.evaluation.shiftLabel} (
                  {dueTeacherReminder.evaluation.closingTimeLabel}) — Frequência da turma{' '}
                  {dueTeacherReminder.cls.name} ainda não lançada
                </span>
              ) : isOpen ? (
                <span>
                  Prazo de Fechamento Aberto — Encerramento em {win.closingDateFormatted}
                </span>
              ) : (
                <span>
                  Próxima Abertura de Lançamento: {win.nextWindowOpenDateFormatted}
                </span>
              )}
            </h2>

            <p className="text-xs sm:text-sm text-[var(--text-secondary)] font-normal leading-normal mt-0.5">
              {dueTeacherReminder ? (
                <span>
                  Seu expediente do {dueTeacherReminder.evaluation.shiftLabel.toLowerCase()} encerra às{' '}
                  <strong className="tabular-nums font-semibold text-[var(--text-primary)]">
                    {dueTeacherReminder.evaluation.closingTimeLabel}
                  </strong>
                  . Atualize o registro de faltas da sua turma agora (salvamento automático · prazo até{' '}
                  {win.closingDateFormatted}).
                </span>
              ) : upcomingTeacherReminder ? (
                <span>
                  Lembrete automático de fim de turno programado para{' '}
                  <strong className="tabular-nums font-semibold text-[var(--text-primary)]">
                    {upcomingTeacherReminder.evaluation.reminderStartTimeLabel}
                  </strong>{' '}
                  ({upcomingTeacherReminder.evaluation.shiftLabel} · até{' '}
                  {upcomingTeacherReminder.evaluation.closingTimeLabel}). Prazo mensal até{' '}
                  {win.closingDateFormatted}.
                </span>
              ) : isOpen ? (
                <span>
                  Os educadores devem preencher as faltas e atestados antes do prazo final ({win.closingDateFormatted}, 2º dia letivo). Tudo é salvo automaticamente.
                </span>
              ) : (
                <span>
                  {win.reasonLabel}. {win.windowRuleDescription}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Right Side: Quick Action CTA Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0 pt-1 sm:pt-0">
          {isOpen && onOpenMonthlyAttendance && (dueTeacherReminder?.cls || targetClass) && (
            <Button
              variant={hasEndOfDayPendingAlert ? 'danger' : 'primary'}
              size="sm"
              onClick={() =>
                onOpenMonthlyAttendance(
                  dueTeacherReminder?.cls || pendingSummary.firstPendingClass || targetClass
                )
              }
              leftIcon={<CalendarCheck className="w-3.5 h-3.5 shrink-0" />}
            >
              {hasEndOfDayPendingAlert
                ? 'Lançar Minhas Faltas Agora'
                : userRole === 'usuario'
                ? 'Lançar Minhas Faltas'
                : 'Conferir Fechamentos'}
            </Button>
          )}

          {isStrictAdmin && (
            <Button
              variant="secondary"
              size="sm"
              isLoading={fcmActionLoading}
              loadingText="Enviando..."
              onClick={handleAdminNotifyPendingViaFcm}
              title="Enviar lembrete de fechamento para professores com turmas pendentes"
              leftIcon={<Send className="w-3.5 h-3.5 text-[var(--action-primary)]" />}
            >
              Notificar Pendentes
            </Button>
          )}

          {isStrictAdmin && onNavigateToAcessos && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onNavigateToAcessos}
              title="Configurar Janela de Lançamento e Prazos"
              leftIcon={<Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
            >
              Ajustar Prazos
            </Button>
          )}

          <button
            type="button"
            onClick={() => setIsDismissed(true)}
            title="Dispensar lembrete temporariamente"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors active:scale-90 cursor-pointer"
            aria-label="Dispensar lembrete temporariamente"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {fcmToastMsg && (
        <div className="px-3 py-2 rounded-xl bg-[var(--surface-base)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between gap-2 animate-gentle-fade">
          <span>{fcmToastMsg}</span>
          <button
            type="button"
            onClick={() => setFcmToastMsg(null)}
            className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}
    </aside>
  );
};
