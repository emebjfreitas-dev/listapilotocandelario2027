import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { SFSymbol } from './ui/SFSymbol';
import { ClassGroup, ScreenType, Student, UserRole } from '../types';
import { useModalScrollLock } from '../hooks/useModalScrollLock';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (screen: ScreenType) => void;
  isAdmin?: boolean;
  userRole?: UserRole;
  visibleClasses?: ClassGroup[];
  onSelectClass?: (cls: ClassGroup, targetScreen?: 'detalhes' | 'frequencia_mensal') => void;
  onOpenStudent?: (student: Student, cls: ClassGroup) => void;
  onQuickAttendance?: () => void;
  highContrast?: boolean;
  onToggleHighContrast?: () => void;
  initialMode?: 'all' | 'students';
}

interface StudentPaletteEntry {
  id: string;
  section: string;
  student: Student;
  cls: ClassGroup;
  title: string;
  subtitle: string;
  raText: string;
  callNumber: string;
  isPcd: boolean;
  onSelect: () => void;
}

const normalize = (val: string) =>
  val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  visibleClasses = [],
  onOpenStudent,
  onSelectClass,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  useModalScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setActiveIndex(0);
      const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    } else {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  // Lista de estudantes com autocomplete em tempo real e busca única
  const entries = useMemo<StudentPaletteEntry[]>(() => {
    const q = normalize(query);
    const list: StudentPaletteEntry[] = [];

    // Se a busca estiver vazia, exibe estudantes das turmas disponíveis para acesso imediato
    if (!q) {
      for (const cls of visibleClasses) {
        for (const st of cls.students) {
          if (list.length >= 24) break;
          const displayName = (st.estudante || st.name || 'Estudante').trim();
          const callNum = String(st.numeroChamada || st.number || '-');
          const raNum = String(st.ra || st.digRa || '-');
          const isPcd = Boolean(st.deficiencia || st.nee);

          list.push({
            id: `stu-${cls.id}-${st.id}`,
            section: cls.name,
            student: st,
            cls,
            title: displayName,
            subtitle: `${cls.name} · Nº ${callNum} · RA ${raNum}`,
            raText: raNum,
            callNumber: callNum,
            isPcd,
            onSelect: () => {
              if (onOpenStudent) {
                onOpenStudent(st, cls);
              } else if (onSelectClass) {
                onSelectClass(cls, 'detalhes');
              }
              onClose();
            },
          });
        }
        if (list.length >= 24) break;
      }
      return list;
    }

    // Autocomplete em tempo real ao digitar: nome, RA, número de chamada ou turma
    for (const cls of visibleClasses) {
      const normClsName = normalize(cls.name);
      const normClsAbrev = normalize(cls.turmaAbrev || '');

      for (const st of cls.students) {
        if (list.length >= 35) break;

        const displayName = (st.estudante || st.name || '').trim();
        if (!displayName) continue;

        const normName = normalize(displayName);
        const raNum = String(st.ra || st.digRa || '');
        const normRa = normalize(raNum);
        const callNum = String(st.numeroChamada || st.number || '');
        const normCall = normalize(callNum);
        const isPcd = Boolean(st.deficiencia || st.nee);

        const matchesName = normName.includes(q);
        const matchesRa = normRa.includes(q);
        const matchesCall = normCall === q || normCall === q.replace(/^0+/, '');
        const matchesClass = normClsName.includes(q) || normClsAbrev.includes(q);

        if (matchesName || matchesRa || matchesCall || matchesClass) {
          list.push({
            id: `stu-${cls.id}-${st.id}`,
            section: matchesName
              ? 'Resultados por Nome'
              : matchesRa
              ? 'Resultados por RA'
              : matchesCall
              ? 'Resultados por Número de Chamada'
              : `Turma: ${cls.name}`,
            student: st,
            cls,
            title: displayName,
            subtitle: `${cls.name} · Chamada: Nº ${callNum || '-'} · RA: ${raNum || '-'}`,
            raText: raNum,
            callNumber: callNum,
            isPcd,
            onSelect: () => {
              if (onOpenStudent) {
                onOpenStudent(st, cls);
              } else if (onSelectClass) {
                onSelectClass(cls, 'detalhes');
              }
              onClose();
            },
          });
        }
      }
      if (list.length >= 35) break;
    }

    return list;
  }, [query, visibleClasses, onOpenStudent, onSelectClass, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (entries.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % entries.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + entries.length) % entries.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = entries[activeIndex];
      if (target) target.onSelect();
    }
  };

  if (!isOpen) return null;

  const groupedSections: Array<{
    section: string;
    items: Array<{ entry: StudentPaletteEntry; index: number }>;
  }> = [];
  entries.forEach((entry, index) => {
    const last = groupedSections[groupedSections.length - 1];
    if (last && last.section === entry.section) {
      last.items.push({ entry, index });
    } else {
      groupedSections.push({ section: entry.section, items: [{ entry, index }] });
    }
  });

  const activeEntry = entries[activeIndex];

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Localizador rápido de estudantes"
        className="fixed inset-0 z-[var(--z-modal)] flex items-start justify-center pt-12 sm:pt-20 px-3 sm:px-4"
        onKeyDown={handleKeyDown}
      >
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-md"
        />

        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.97, y: -10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.97, y: -6 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="relative w-full max-w-2xl modal-shell overflow-hidden z-10 shadow-2xl"
        >
          {/* Campo de Busca Única de Estudantes com Autocomplete */}
          <div className="flex items-center px-4 py-3.5 modal-header-surface gap-3">
            <SFSymbol name="search" size={20} className="text-[var(--text-muted)] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-palette-listbox"
              aria-activedescendant={activeEntry ? `cmd-opt-${activeEntry.id}` : undefined}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Localizar estudante por nome, RA ou chamada..."
              className="w-full bg-transparent text-[var(--text-primary)] placeholder-[var(--text-muted)] text-sm sm:text-base focus:shadow-none font-medium"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Limpar busca"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer shrink-0"
              >
                <SFSymbol name="close" size={17} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="text-xs px-2.5 py-1 bg-[var(--surface-base)] text-[var(--text-secondary)] rounded-lg font-mono font-semibold shrink-0 cursor-pointer hover:bg-[var(--surface-hover)] shadow-[var(--shadow-card)]"
              aria-label="Fechar busca"
            >
              ESC
            </button>
          </div>

          {/* Lista de Resultados de Estudantes */}
          <div
            id="command-palette-listbox"
            role="listbox"
            ref={listRef}
            className="max-h-[60vh] overflow-y-auto p-2.5 space-y-3 modal-scroll-body"
          >
            {entries.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  Nenhum estudante encontrado para &ldquo;{query}&rdquo;
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Digite as primeiras letras do nome, os dígitos do RA ou o número de chamada do aluno.
                </p>
              </div>
            ) : (
              groupedSections.map((group) => (
                <div key={group.section} className="space-y-1">
                  <div className="px-3 pt-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {group.section}
                    </span>
                  </div>
                  {group.items.map(({ entry, index }) => {
                    const isHighlighted = index === activeIndex;
                    return (
                      <button
                        key={entry.id}
                        id={`cmd-opt-${entry.id}`}
                        data-palette-index={index}
                        role="option"
                        aria-selected={isHighlighted}
                        type="button"
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={entry.onSelect}
                        className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center gap-3 transition-colors cursor-pointer ${
                          isHighlighted
                            ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-[var(--shadow-card)]'
                            : 'hover:bg-[var(--surface-sunken)] text-[var(--text-primary)]'
                        }`}
                      >
                        {/* Ícone de Estudante */}
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            isHighlighted
                              ? 'bg-white/20 text-white'
                              : 'bg-[var(--surface-sunken)] text-[var(--action-primary-text)]'
                          }`}
                        >
                          <SFSymbol name="person" size={19} />
                        </div>

                        {/* Dados do Estudante */}
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-semibold leading-snug truncate ${
                              isHighlighted ? 'text-white' : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {entry.title}
                          </p>
                          <p
                            className={`text-xs truncate mt-0.5 ${
                              isHighlighted ? 'text-white/80' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {entry.subtitle}
                          </p>
                        </div>

                        {/* Badges: PCD e Número Chamada */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {entry.isPcd && (
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                                isHighlighted
                                  ? 'bg-white/30 text-white'
                                  : 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                              }`}
                            >
                              PCD
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              isHighlighted
                                ? 'bg-white/20 text-white'
                                : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                            }`}
                          >
                            Nº {entry.callNumber}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {/* Rodapé da Busca Rápida */}
          <div className="px-4 py-2.5 modal-footer-surface flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-2">
              <span>↑↓ navegar</span>
              <span aria-hidden="true">·</span>
              <span>Enter abrir ficha do aluno</span>
              <span aria-hidden="true">·</span>
              <span>Esc fechar</span>
            </span>
            <span className="font-medium text-[var(--text-primary)]">
              {entries.length} estudante{entries.length === 1 ? '' : 's'} localizado{entries.length === 1 ? '' : 's'}
            </span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
