import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { SFSymbol } from './ui/SFSymbol';
import { ClassGroup, ScreenType, Student, UserRole } from '../types';
import { getRecentNavEntries, RecentNavEntry } from '../utils/navigation';
import { useModalScrollLock } from '../hooks/useModalScrollLock';

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (screen: ScreenType) => void;
  isAdmin: boolean;
  userRole?: UserRole;
  visibleClasses?: ClassGroup[];
  onSelectClass?: (cls: ClassGroup, targetScreen?: 'detalhes' | 'frequencia_mensal') => void;
  onOpenStudent?: (student: Student, cls: ClassGroup) => void;
  onQuickAttendance?: () => void;
  highContrast?: boolean;
  onToggleHighContrast?: () => void;
  initialMode?: 'all' | 'students';
}

interface PaletteEntry {
  id: string;
  section: string;
  title: string;
  subtitle: string;
  symbol: string;
  badge: string;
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
  onNavigate,
  isAdmin,
  userRole = 'admin',
  visibleClasses = [],
  onSelectClass,
  onOpenStudent,
  onQuickAttendance,
  highContrast = false,
  onToggleHighContrast,
  initialMode = 'all',
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [recents, setRecents] = useState<RecentNavEntry[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  useModalScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setRecents(getRecentNavEntries());
      setActiveIndex(0);
      const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    } else {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  const screenCommands = useMemo<PaletteEntry[]>(() => {
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      screen: ScreenType;
      symbol: string;
      badge: string;
      adminOnly?: boolean;
      hideForPeb2?: boolean;
    }> = [
      {
        id: 'screen-home',
        title: 'Início & Painel Escolar',
        subtitle: 'Indicadores, avisos da direção e prazos',
        screen: 'home',
        symbol: 'home',
        badge: 'Tela',
      },
      {
        id: 'screen-faltas',
        title: 'Faltas do Mês',
        subtitle: 'Informar faltas e atestados mensais',
        screen: 'frequencia_mensal',
        symbol: 'event_available',
        badge: 'Tela',
        hideForPeb2: true,
      },
      {
        id: 'screen-turmas',
        title: userRole === 'usuario' ? 'Minha Turma' : 'Turmas & Alunos',
        subtitle: 'Visualizar estudantes, fichas e anotações',
        screen: userRole === 'usuario' ? 'detalhes' : 'turmas',
        symbol: 'groups',
        badge: 'Tela',
      },
      {
        id: 'screen-alertas',
        title: 'Busca Ativa & Faltas Consecutivas',
        subtitle: 'Monitoramento de alertas e contatos com famílias',
        screen: 'faltas_consecutivas',
        symbol: 'gpp_maybe',
        badge: 'Tela',
      },
      {
        id: 'screen-bolsa',
        title: 'Listas Nominais & Bolsa Família',
        subtitle: 'Beneficiários e apuração bimestral',
        screen: 'bolsa_familia',
        symbol: 'volunteer_activism',
        badge: 'Gestão',
        adminOnly: true,
      },
      {
        id: 'screen-calendario',
        title: 'Calendário 200 Dias & Prazos',
        subtitle: 'Dias letivos, janela de lançamento e alertas FCM',
        screen: 'dias_letivos',
        symbol: 'calendar_month',
        badge: 'Gestão',
        adminOnly: true,
      },
      {
        id: 'screen-usuarios',
        title: 'Acessos, Docentes & LGPD',
        subtitle: 'Quadro docente, permissões RBAC e auditoria',
        screen: 'usuarios_acesso',
        symbol: 'admin_panel_settings',
        badge: 'Gestão',
        adminOnly: true,
      },
      {
        id: 'screen-importar',
        title: 'Importações em Lote (SED / Fotos / PDFs)',
        subtitle: 'Atualização de matrículas, deficiências .HTM e JSON',
        screen: 'importar_deficiencias_htm',
        symbol: 'upload_file',
        badge: 'Gestão',
        adminOnly: true,
      },
      {
        id: 'screen-diagnostico',
        title: 'Diagnóstico BD & Nuvem',
        subtitle: 'Integridade SED, Planilhas Google, Backup e PWA',
        screen: 'diagnostico_bd',
        symbol: 'database',
        badge: 'Sistema',
        adminOnly: true,
      },
    ];

    return items
      .filter((item) => (item.adminOnly ? isAdmin : true))
      .filter((item) => (item.hideForPeb2 && userRole === 'peb2' ? false : true))
      .map((item) => ({
        id: item.id,
        section: 'Telas & Módulos',
        title: item.title,
        subtitle: item.subtitle,
        symbol: item.symbol,
        badge: item.badge,
        onSelect: () => {
          onNavigate(item.screen);
          onClose();
        },
      }));
  }, [isAdmin, userRole, onNavigate, onClose]);

  const quickActions = useMemo<PaletteEntry[]>(() => {
    const actions: PaletteEntry[] = [];
    if (onToggleHighContrast) {
      actions.push({
        id: 'act-toggle-hc',
        section: 'Ações Rápidas',
        title: `Alto Contraste: ${highContrast ? 'Ativo' : 'Desativado'}`,
        subtitle: 'Reforçar contraste de texto e superfícies para máxima legibilidade',
        symbol: 'visibility',
        badge: 'Acessibilidade',
        onSelect: () => {
          onToggleHighContrast();
          onClose();
        },
      });
    }
    return actions;
  }, [highContrast, onToggleHighContrast, onClose]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = normalize(query);
    const list: PaletteEntry[] = [];

    if (!q) {
      if (initialMode === 'students' && onOpenStudent) {
        for (const cls of visibleClasses) {
          for (const st of cls.students.slice(0, 8)) {
            if (list.length >= 16) break;
            const displayName = (st.estudante || st.name || 'Estudante').trim();
            list.push({
              id: `stu-${cls.id}-${st.id}`,
              section: 'Estudantes (Turmas Permitidas)',
              title: displayName,
              subtitle: `${cls.name} · Nº ${st.numeroChamada || st.number || '-'}`,
              symbol: 'person',
              badge: 'Aluno',
              onSelect: () => {
                onOpenStudent(st, cls);
                onClose();
              },
            });
          }
        }
        return list;
      }

      recents.slice(0, 3).forEach((rec) => {
        list.push({
          id: `recent-${rec.id}`,
          section: 'Recentes',
          title: rec.label,
          subtitle: rec.subtitle,
          symbol: rec.symbolName,
          badge: 'Recente',
          onSelect: () => {
            if (rec.kind === 'class' && rec.classId && onSelectClass) {
              const matched = visibleClasses.find((c) => c.id === rec.classId);
              if (matched) {
                onSelectClass(
                  matched,
                  rec.screen === 'frequencia_mensal' ? 'frequencia_mensal' : 'detalhes'
                );
                onClose();
                return;
              }
            }
            onNavigate(rec.screen);
            onClose();
          },
        });
      });

      list.push(...quickActions);
      list.push(...screenCommands);
      return list;
    }

    quickActions.forEach((act) => {
      if (normalize(`${act.title} ${act.subtitle}`).includes(q)) list.push(act);
    });

    screenCommands.forEach((cmd) => {
      if (normalize(`${cmd.title} ${cmd.subtitle} ${cmd.badge}`).includes(q)) list.push(cmd);
    });

    if (onSelectClass) {
      visibleClasses
        .filter((cls) =>
          normalize(`${cls.name} ${cls.turmaAbrev || ''} ${cls.shift || ''} ${cls.teacherName || ''}`).includes(q)
        )
        .slice(0, 6)
        .forEach((cls) => {
          list.push({
            id: `cls-${cls.id}`,
            section: 'Turmas',
            title: cls.name,
            subtitle: `${cls.shift || cls.periodo || ''} · ${cls.students.length} estudantes`,
            symbol: 'groups',
            badge: 'Turma',
            onSelect: () => {
              onSelectClass(cls, 'detalhes');
              onClose();
            },
          });
        });
    }

    if (q.length >= 2 && onOpenStudent) {
      let studentCount = 0;
      for (const cls of visibleClasses) {
        for (const st of cls.students) {
          if (studentCount >= 12) break;
          const displayName = (st.estudante || st.name || '').trim();
          if (!displayName) continue;
          if (normalize(displayName).includes(q)) {
            studentCount++;
            list.push({
              id: `stu-${cls.id}-${st.id}`,
              section: 'Estudantes',
              title: displayName,
              subtitle: `${cls.name} · Nº ${st.numeroChamada || st.number || '-'}`,
              symbol: 'person',
              badge: 'Aluno',
              onSelect: () => {
                onOpenStudent(st, cls);
                onClose();
              },
            });
          }
        }
        if (studentCount >= 12) break;
      }
    }

    return list;
  }, [
    query,
    initialMode,
    recents,
    quickActions,
    screenCommands,
    visibleClasses,
    onSelectClass,
    onOpenStudent,
    onNavigate,
    onClose,
  ]);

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
    items: Array<{ entry: PaletteEntry; index: number }>;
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
        aria-label="Busca rápida e paleta de comandos"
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
              placeholder={
                initialMode === 'students'
                  ? 'Digite o nome do estudante...'
                  : 'Buscar aluno, turma, tela ou ação (ex: Faltas do Mês, Busca Ativa)...'
              }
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
              aria-label="Fechar paleta de comandos"
            >
              ESC
            </button>
          </div>

          <div
            id="command-palette-listbox"
            role="listbox"
            ref={listRef}
            className="max-h-[60vh] overflow-y-auto p-2.5 space-y-3 modal-scroll-body"
          >
            {entries.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-1.5">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  Nenhum resultado encontrado para &ldquo;{query}&rdquo;
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Experimente buscar pelo nome do estudante (mín. 2 letras), nome da turma ou módulo.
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
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            isHighlighted
                              ? 'bg-white/20 text-white'
                              : 'bg-[var(--surface-sunken)] text-[var(--action-primary-text)]'
                          }`}
                        >
                          <SFSymbol name={entry.symbol} size={19} />
                        </div>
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
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${
                            isHighlighted
                              ? 'bg-white/20 text-white'
                              : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {entry.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="px-4 py-2.5 modal-footer-surface flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-2">
              <span>↑↓ navegar</span>
              <span aria-hidden="true">·</span>
              <span>Enter abrir</span>
              <span aria-hidden="true">·</span>
              <span>Esc fechar</span>
            </span>
            <span className="font-medium text-[var(--text-primary)]">
              EMEB Prof. Joaquim Candelário de Freitas
            </span>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
