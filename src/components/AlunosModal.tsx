import React, { useState, useMemo } from 'react';
import { Student } from '../types';
import { StudentAvatar } from './StudentAvatar';
import {
  getStudentGenderLabel,
  resolveGuardianRelationshipInfo,
} from '../utils/genderDictionary';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { ModalPortal } from './ui/ModalPortal';
import { findStudentSiblings } from '../utils/siblingDetection';
import {
  getStudentDisabilityDisplay,
  getStudentParentsDisplay,
  getStudentSiblingsDisplay,
} from '../utils/studentDisplayHelpers';
import { StudentSiblingsCard } from './StudentSiblingsCard';
import { ChevronRight, FileSpreadsheet, FileText, Search, Users, X, XCircle } from 'lucide-react';

interface AlunosModalProps {
  isOpen: boolean;
  onClose: () => void;
  className: string;
  students: Student[];
  onOpenPhotoModal: (student: Student) => void;
  onOpenStudentGrid?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student) => void;
}

export const AlunosModal: React.FC<AlunosModalProps> = ({
  isOpen,
  onClose,
  className,
  students,
  onOpenPhotoModal,
  onOpenStudentGrid,
  onOpenStudentPdf,
}) => {
  useModalScrollLock(isOpen);

  const [search, setSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    students[0]?.id || null
  );

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return students.filter(
      (s) =>
        q === '' ||
        s.name.toLowerCase().includes(q) ||
        s.number.toString().includes(q) ||
        (s.ra && s.ra.toLowerCase().includes(q))
    );
  }, [students, search]);

  const selectedStudent =
    students.find((s) => s.id === selectedStudentId) || filtered[0] || students[0] || null;

  // Cruzamento automático de irmãos por Mãe, Pai ou Ambos
  const detectedSiblings = useMemo(() => {
    if (!isOpen || !selectedStudent) return [];
    return findStudentSiblings(selectedStudent);
  }, [isOpen, selectedStudent]);

  if (!isOpen) return null;

  return (
    <ModalPortal onClose={onClose}>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center p-2 sm:p-4 bg-slate-950/45 backdrop-blur-xs animate-backdrop-in"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Relação de estudantes — ${className}`}
          onClick={(e) => e.stopPropagation()}
          className="modal-shell w-full max-w-4xl rounded-2xl sm:rounded-3xl p-4 sm:p-3.5 overflow-hidden flex flex-col max-h-[88dvh] animate-apple-pop"
        >
        {/* Header: Proporcional e Elegante */}
        <div className="flex items-center justify-between gap-3 pb-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Users className="w-5 h-5 text-[var(--action-primary)] shrink-0" strokeWidth={2} />
              <h3 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] break-words leading-snug">
                {className} · Relação de Estudantes
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface-sunken)] text-[var(--text-primary)] text-xs font-semibold tabular-nums shrink-0">
                {students.length}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 break-words">
              Selecione o estudante para visualizar detalhes, fotos e Ficha Informativa.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[var(--surface-sunken)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center justify-center cursor-pointer transition-colors shrink-0"
            aria-label="Fechar visualização da turma"
          >
            <X className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        {/* Search Bar Minimalista */}
        <div className="py-2.5 shrink-0">
          <div className="relative flex items-center">
            <Search className="w-[18px] h-[18px] absolute left-3.5 text-[var(--text-muted)]" strokeWidth={2} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, nº na turma ou RA..."
              className="w-full h-10 pl-10 pr-9 bg-[var(--surface-sunken)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] font-medium text-xs sm:text-sm rounded-xl focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] transition-all"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                aria-label="Limpar busca"
              >
                <XCircle className="w-[18px] h-[18px]" strokeWidth={2} />
              </button>
            )}
          </div>
        </div>

        {/* Main Content: 1-Col on Mobile, 12-Col Master-Detail Split on Widescreen Desktop */}
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 lg:gap-3.5 overflow-hidden">
          {/* Left Column (7 cols on Widescreen): Responsive Grid of Students */}
          <div className="lg:col-span-7 modal-scroll-body pr-1 space-y-2 sm:space-y-0 sm:grid sm:grid-cols-2 sm:gap-2.5 content-start flex-1">
            {filtered.map((student) => {
              const isSelected = selectedStudent?.id === student.id;
              const hasAlert = student.totalAbsencesMonth >= 4;
              const disabilityLabel = getStudentDisabilityDisplay(student);
              const parents = getStudentParentsDisplay(student);
              const siblingsInfo = getStudentSiblingsDisplay(student);

              return (
                <div
                  key={student.id}
                  onClick={() => setSelectedStudentId(student.id)}
                  className={`p-3.5 rounded-2xl flex items-center justify-between gap-3 cursor-pointer transition-all duration-200 ${
                    isSelected
                      ? 'bg-[var(--action-primary-soft)] shadow-[var(--shadow-card)] -translate-y-px'
                      : hasAlert
                      ? 'bg-[var(--feedback-danger-bg)] hover:opacity-95'
                      : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <StudentAvatar student={student} size="lg" />

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs tabular-nums font-semibold text-[var(--text-secondary)]">
                          Nº {student.number.toString().padStart(2, '0')}
                        </span>
                        {student.ra && (
                          <span className="text-xs bg-[var(--surface-base)] px-1.5 py-0.5 rounded tabular-nums font-bold text-[var(--action-primary)] shadow-2xs">
                            RA: {student.ra}-{student.digRa}
                          </span>
                        )}
                        {disabilityLabel && (
                          <span className="text-[11px] font-semibold text-[var(--feedback-info-fg)] bg-[var(--feedback-info-bg)] px-2 py-0.5 rounded-full break-words">
                            {disabilityLabel}
                          </span>
                        )}
                      </div>
                      <span className="font-display text-[15px] font-bold text-[var(--text-primary)] break-words leading-snug block">
                        {student.name}
                      </span>
                      {parents.length > 0 ? (
                        <div className="space-y-0.5">
                          {parents.map((p, idx) => (
                            <p key={`${p.roleLabel}-${idx}`} className="text-[11.5px] text-[var(--text-secondary)] break-words leading-snug">
                              <span className="font-semibold text-[var(--text-muted)]">{p.roleLabel}:</span>{' '}
                              <span className="font-medium text-[var(--text-primary)]">{p.name}</span>
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs font-medium text-[var(--text-muted)] break-words">
                          Responsável cadastrado
                        </p>
                      )}
                      {siblingsInfo.hasSiblings && (
                        <p
                          className="text-[11px] font-semibold text-[var(--status-present-fg)] break-words"
                          title={siblingsInfo.fullTooltip}
                        >
                          {siblingsInfo.label}: {siblingsInfo.summaryText}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-end shrink-0">
                    <span
                      className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded-lg ${
                        student.totalAbsencesMonth > 0
                          ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                          : 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                      }`}
                    >
                      {student.totalAbsencesMonth}{' '}
                      {student.totalAbsencesMonth === 1 ? 'falta' : 'faltas'}
                    </span>
                    <ChevronRight className="w-[18px] h-[18px] text-[var(--action-primary)] mt-0.5" strokeWidth={2} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Column (5 cols on Widescreen, Bottom Card on Mobile): Selected Student Detail Ficha */}
          {selectedStudent && (
            <div className="mt-3 lg:mt-0 lg:col-span-5 p-4 sm:p-3.5 bg-[var(--surface-sunken)] rounded-2xl flex flex-col justify-between gap-3 max-h-[42vh] lg:max-h-full modal-scroll-body">
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-2">
                  <span className="text-xs font-semibold text-[var(--action-primary)] uppercase tracking-wide tabular-nums">
                    Ficha {getStudentGenderLabel(selectedStudent).doEstudante} — Nº{' '}
                    {selectedStudent.number.toString().padStart(2, '0')}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--action-primary-soft)] text-[var(--text-primary)] font-semibold text-xs">
                    {className}
                  </span>
                </div>

                {/* Avatar + Name + Ficha Informativa Escaneada (Drive) */}
                <div className="flex items-center gap-4 bg-[var(--surface-elevated)] p-3.5 rounded-2xl shadow-[var(--shadow-card)]">
                  <StudentAvatar
                    student={selectedStudent}
                    size="xl"
                    expandableOnClick={true}
                    onUploadPhotoClick={() => onOpenPhotoModal(selectedStudent)}
                  />
                  <div className="min-w-0 flex-1">
                    <h4 className="font-display text-lg font-bold text-[var(--action-primary)] leading-tight block">
                      {selectedStudent.name}
                    </h4>
                    <p className="text-sm tabular-nums font-bold text-[var(--text-primary)] mt-0.5">
                      RA: {selectedStudent.ra || '—'}-{selectedStudent.digRa || ''}/{selectedStudent.ufRa || 'SP'} •{' '}
                      {getStudentGenderLabel(selectedStudent).label}
                    </p>
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {onOpenStudentPdf && (
                        <a
                          href={
                            selectedStudent.fichaPdfDriveUrl ||
                            (selectedStudent.fichaPdfDriveId
                              ? `https://drive.google.com/file/d/${selectedStudent.fichaPdfDriveId}/view`
                              : `#doc-${selectedStudent.id}`)
                          }
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenStudentPdf(selectedStudent);
                          }}
                          className="doc-hyperlink px-3 py-1.5 bg-[var(--surface-sunken)] hover:bg-[var(--action-primary)] text-[var(--action-primary)] hover:!text-[var(--text-on-primary)] rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                        >
                          <FileText className="w-4 h-4" strokeWidth={2} />
                          <span>Ficha Informativa Escaneada (Drive)</span>
                        </a>
                      )}

                      {onOpenStudentGrid && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenStudentGrid(selectedStudent);
                          }}
                          className="px-3 py-1.5 bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all duration-200 active:scale-[0.97]"
                        >
                          <FileSpreadsheet className="w-4 h-4" strokeWidth={2} />
                          <span>Abrir Ficha Completa</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Key Student Data Grid (Mobile + Widescreen friendly) */}
                <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2 text-sm">
                  <div className="bg-[var(--surface-elevated)] p-2.5 rounded-xl min-w-0 shadow-2xs">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase block">
                      Nascimento / Idade
                    </span>
                    <span className="font-semibold text-[var(--action-primary)] tabular-nums break-words">
                      {selectedStudent.dataNascimento || '—'}{' '}
                      {selectedStudent.idade ? `(${selectedStudent.idade})` : ''}
                    </span>
                  </div>

                  <div className="bg-[var(--surface-elevated)] p-2.5 rounded-xl min-w-0 shadow-2xs">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase block">
                      Frequência no Mês
                    </span>
                    <span className="font-semibold text-[var(--status-present-fg)] tabular-nums break-words">
                      {selectedStudent.totalAbsencesMonth} faltas •{' '}
                      {selectedStudent.justifiedAbsences || 0} atestados
                    </span>
                  </div>

                  <div className="min-[400px]:col-span-2 bg-[var(--surface-elevated)] p-2.5 rounded-xl min-w-0 shadow-2xs">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase block">
                      Filiação / Responsáveis (Gênero &amp; Vínculo)
                    </span>
                    {(() => {
                      const g1 = resolveGuardianRelationshipInfo(
                        selectedStudent.filiacao1 || selectedStudent.guardianName,
                        'filiacao1',
                        selectedStudent.notes
                      );
                      const g2 = resolveGuardianRelationshipInfo(
                        selectedStudent.filiacao2,
                        'filiacao2',
                        selectedStudent.notes
                      );
                      return (
                        <>
                          <span className="font-bold text-[var(--text-primary)] block break-words">
                            1. {g1.roleLabel}: {g1.cleanName || '—'}
                          </span>
                          {selectedStudent.filiacao2 && (
                            <span className="font-bold text-[var(--text-secondary)] block break-words">
                              2. {g2.roleLabel}: {g2.cleanName}
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {detectedSiblings.length > 0 && (
                    <div className="min-[400px]:col-span-2 min-w-0">
                      <StudentSiblingsCard
                        siblings={detectedSiblings}
                        compact
                        onSelectSibling={(sibSt) => {
                          if (students.some((s) => s.id === sibSt.id)) {
                            setSelectedStudentId(sibSt.id);
                          } else if (onOpenStudentGrid) {
                            onOpenStudentGrid(sibSt);
                          }
                        }}
                      />
                    </div>
                  )}

                  <div className="min-[400px]:col-span-2 bg-[var(--surface-elevated)] p-2.5 rounded-xl min-w-0 shadow-2xs">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase block">
                      Telefones &amp; Contato
                    </span>
                    <span className="font-semibold text-[var(--action-primary)] tabular-nums break-words">
                      {selectedStudent.telefones || selectedStudent.guardianPhone || '(11) 98765-4321'}
                    </span>
                    {selectedStudent.emailMunicipal && (
                      <span className="block text-xs text-[var(--status-present-fg)] mt-0.5 break-all">
                        {selectedStudent.emailMunicipal}
                      </span>
                    )}
                  </div>

                  <div className="min-[400px]:col-span-2 bg-[var(--surface-elevated)] p-2.5 rounded-xl min-w-0 shadow-2xs">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase block">
                      Endereço Residencial
                    </span>
                    <span className="font-semibold text-[var(--text-primary)] break-words">
                      {selectedStudent.logradouro || '—'}, {selectedStudent.numeroResidencia || 'S/N'}{' '}
                      {selectedStudent.complemento ? `(${selectedStudent.complemento})` : ''} —{' '}
                      {selectedStudent.bairro || 'Jundiaí/SP'} (CEP: {selectedStudent.cep || '—'})
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="pt-3 mt-2 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-w-[160px] h-10 px-5 bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-xs sm:text-sm rounded-xl flex items-center justify-center transition-all duration-200 active:scale-[0.97] cursor-pointer"
          >
            Fechar Relação
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
