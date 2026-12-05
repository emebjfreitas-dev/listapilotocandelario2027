import React from 'react';
import { Student } from '../types';
import { DetectedSibling } from '../utils/siblingDetection';
import { StudentAvatar } from './StudentAvatar';
import { Eye, User, Users } from 'lucide-react';

interface StudentSiblingsCardProps {
  siblings: DetectedSibling[];
  onSelectSibling?: (student: Student) => void;
  onOpenSiblingFicha?: (student: Student, classId?: string) => void;
  className?: string;
  compact?: boolean;
  title?: string;
}

export const StudentSiblingsCard: React.FC<StudentSiblingsCardProps> = ({
  siblings,
  onSelectSibling,
  onOpenSiblingFicha,
  className = '',
  compact = false,
  title = 'Irmãos Identificados na Escola',
}) => {
  if (!siblings || siblings.length === 0) return null;

  const otherClassSiblings = siblings.filter((s) => !s.isSameClass);

  const getBadgeStyle = (type: DetectedSibling['relationType']) => {
    switch (type) {
      case 'both':
      case 'mother':
        return 'bg-[var(--status-present-solid)] text-[var(--text-on-primary)]';
      case 'father':
      case 'guardian':
        return 'bg-[var(--action-primary)] text-[var(--text-on-primary)]';
      default:
        return 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]';
    }
  };

  const renderRelationIcon = (type: DetectedSibling['relationType']) => {
    switch (type) {
      case 'mother':
      case 'father':
        return <User className="w-[13px] h-[13px] shrink-0" strokeWidth={2} />;
      default:
        return <Users className="w-[13px] h-[13px] shrink-0" strokeWidth={2} />;
    }
  };

  const handleAction = (sib: DetectedSibling) => {
    if (onOpenSiblingFicha) {
      onOpenSiblingFicha(sib.student, sib.classId);
    } else if (onSelectSibling) {
      onSelectSibling(sib.student);
    }
  };

  return (
    <div
      className={`rounded-2xl bg-[var(--feedback-success-bg)] p-3 sm:p-3.5 space-y-2.5 shadow-[var(--shadow-card)] ${className}`}
    >
      {/* Cabeçalho de Destaque */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-[var(--status-present-solid)] text-[var(--text-on-primary)] flex items-center justify-center shadow-xs shrink-0">
            <Users className="w-4 h-4" strokeWidth={2} />
          </div>
          <div>
            <h5 className="font-bold text-xs uppercase tracking-wider text-[var(--feedback-success-fg)] flex items-center gap-1.5">
              <span>{title}</span>
              <span className="px-1.5 py-0.2 rounded-full bg-[var(--surface-base)] text-[var(--feedback-success-fg)] text-[11px] font-extrabold tabular-nums">
                {siblings.length}
              </span>
            </h5>
            <p className="text-[11px] text-[var(--feedback-success-fg)] opacity-90 font-medium leading-tight">
              Cruzamento automático de filiação (Mãe, Pai ou Ambos)
            </p>
          </div>
        </div>

        {otherClassSiblings.length > 0 && (
          <span className="text-[11px] font-semibold text-[var(--feedback-success-fg)] bg-[var(--surface-base)] px-2.5 py-1 rounded-xl shadow-2xs tabular-nums">
            {otherClassSiblings.length}{' '}
            {otherClassSiblings.length === 1 ? 'irmão em outra turma' : 'irmãos em outras turmas'}
          </span>
        )}
      </div>

      {/* Lista de Irmãos Identificados */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-0.5">
        {siblings.map((sib) => {
          const hasAction = Boolean(onSelectSibling || onOpenSiblingFicha);
          return (
            <div
              key={sib.student.id}
              className={`rounded-xl bg-[var(--surface-elevated)] p-2.5 flex items-center justify-between gap-2.5 shadow-2xs transition-all duration-200 ${
                hasAction ? 'hover:-translate-y-0.5 hover:bg-[var(--surface-hover)] hover:shadow-[var(--shadow-card)]' : ''
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <StudentAvatar
                  student={sib.student}
                  name={sib.student.name}
                  photo={sib.student.photo}
                  size={compact ? 'md' : 'lg'}
                />

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-sm tracking-[-0.01em] text-[var(--text-primary)] truncate block">
                      {sib.student.name}
                    </span>
                  </div>

                  {/* Turma e Turno */}
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-secondary)] font-medium">
                    <span className="font-medium text-[var(--text-on-primary)] bg-[var(--status-present-solid)] px-1.5 py-0.5 rounded-md text-[11px]">
                      Turma {sib.className}
                    </span>
                    {sib.shift && (
                      <span className="text-[var(--text-secondary)] text-[11px]">· {sib.shift}</span>
                    )}
                    {sib.student.idade && (
                      <span className="text-[var(--text-secondary)] text-[11px]">· {sib.student.idade} anos</span>
                    )}
                    {sib.isSameClass && (
                      <span className="text-[11px] bg-[var(--surface-sunken)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded font-medium">
                        Mesma turma
                      </span>
                    )}
                  </div>

                  {/* Relação Detectada (Mãe, Pai ou Ambos) */}
                  <div className="pt-0.5 flex items-center gap-1">
                    <span
                      title={sib.matchedReason}
                      className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md ${getBadgeStyle(
                        sib.relationType
                      )}`}
                    >
                      {renderRelationIcon(sib.relationType)}
                      <span>{sib.relationLabel}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Botão de Ação Rápida */}
              {hasAction && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAction(sib);
                  }}
                  title={`Abrir dados de ${sib.student.name}`}
                  className="shrink-0 min-h-[34px] px-2.5 py-1 rounded-xl bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-semibold text-[11.5px] flex items-center justify-center gap-1 cursor-pointer transition-all duration-200 shadow-2xs active:scale-[0.97]"
                >
                  <Eye className="w-4 h-4" strokeWidth={2} />
                  <span className="hidden sm:inline">Ver</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
