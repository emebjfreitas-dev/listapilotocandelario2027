import React, { useMemo, useState } from 'react';
import { NoticePriority, NoticeReadReceipt, SchoolNotice } from '../types';
import { toast } from 'sonner';
import { SFSymbol } from './ui/SFSymbol';
import { Badge, BadgeTone, Button, Card, EmptyState } from './ui';
import { triggerMenuHaptic } from '../utils/haptics';

interface QuadroAvisosDirecaoProps {
  notices: SchoolNotice[];
  canManage: boolean;
  userEmail?: string;
  userName?: string;
  userRoleLabel?: string;
  onSaveNotices?: (updatedNotices: SchoolNotice[]) => void;
  onMarkNoticesRead?: (
    noticeIds: string[],
    reader: { userEmail: string; userName: string; userRole?: string }
  ) => void;
}

const READ_NOTICES_STORAGE_KEY = 'emeb_candelario_read_notices_2027_v1';
const MAX_SHORT_MESSAGE_LENGTH = 280;

const getReadMap = (email: string): Record<string, boolean> => {
  try {
    const raw = localStorage.getItem(
      `${READ_NOTICES_STORAGE_KEY}_${email.trim().toLowerCase()}`
    );
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage read error
  }
  return {};
};

const saveReadMap = (email: string, map: Record<string, boolean>) => {
  try {
    localStorage.setItem(
      `${READ_NOTICES_STORAGE_KEY}_${email.trim().toLowerCase()}`,
      JSON.stringify(map)
    );
  } catch {
    // ignore storage write error
  }
};

const PRIORITY_META: Record<
  NoticePriority,
  { label: string; tone: BadgeTone; surfaceClass: string }
> = {
  urgente: {
    label: 'Urgente',
    tone: 'danger',
    surfaceClass: 'bg-[var(--feedback-danger-bg)] shadow-[var(--shadow-card)]',
  },
  importante: {
    label: 'Importante',
    tone: 'warning',
    surfaceClass: 'bg-[var(--feedback-warning-bg)] shadow-[var(--shadow-card)]',
  },
  informativo: {
    label: 'Informativo',
    tone: 'info',
    surfaceClass: 'bg-[var(--surface-sunken)]',
  },
};

export const QuadroAvisosDirecao: React.FC<QuadroAvisosDirecaoProps> = ({
  notices,
  canManage,
  userEmail = 'equipe@educacao.jundiai.sp.gov.br',
  userName = 'Equipe Escolar',
  userRoleLabel = 'Equipe Escolar',
  onSaveNotices,
  onMarkNoticesRead,
}) => {
  const isAdminEditor = canManage && Boolean(onSaveNotices);
  const normalizedCurrentEmail = userEmail.trim().toLowerCase();

  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState<NoticePriority>('importante');
  const [pinned, setPinned] = useState(true);
  const [showAllNotices, setShowAllNotices] = useState(false);
  const [expandedReadersByNoticeId, setExpandedReadersByNoticeId] = useState<
    Record<string, boolean>
  >({});

  const [localReadMap, setLocalReadMap] = useState<Record<string, boolean>>(() =>
    getReadMap(normalizedCurrentEmail)
  );

  const visibleNotices = useMemo(() => {
    const prioWeight: Record<NoticePriority, number> = {
      urgente: 3,
      importante: 2,
      informativo: 1,
    };

    return notices
      .filter((n) => n.active !== false)
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) {
          return a.pinned ? -1 : 1;
        }
        if (prioWeight[a.priority] !== prioWeight[b.priority]) {
          return prioWeight[b.priority] - prioWeight[a.priority];
        }
        return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
      });
  }, [notices]);

  const displayedNotices = showAllNotices
    ? visibleNotices
    : visibleNotices.slice(0, 3);

  const hasCurrentUserRead = (notice: SchoolNotice): boolean => {
    if (
      Array.isArray(notice.readBy) &&
      notice.readBy.some(
        (r) => r.userEmail.trim().toLowerCase() === normalizedCurrentEmail
      )
    ) {
      return true;
    }
    return Boolean(localReadMap[notice.id]);
  };

  const unreadNotices = useMemo(
    () => visibleNotices.filter((n) => !hasCurrentUserRead(n)),
    [visibleNotices, localReadMap, normalizedCurrentEmail]
  );

  const resetComposer = () => {
    setEditingNoticeId(null);
    setTitle('');
    setContent('');
    setPriority('importante');
    setPinned(true);
    setIsComposerOpen(false);
  };

  const handleOpenNew = () => {
    setEditingNoticeId(null);
    setTitle('');
    setContent('');
    setPriority('importante');
    setPinned(true);
    setIsComposerOpen(true);
  };

  const handleStartEdit = (notice: SchoolNotice) => {
    setEditingNoticeId(notice.id);
    setTitle(notice.title === 'Aviso da Direção' ? '' : notice.title);
    setContent(notice.content);
    setPriority(notice.priority);
    setPinned(Boolean(notice.pinned));
    setIsComposerOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveNotices) return;

    const cleanContent = content.trim().slice(0, MAX_SHORT_MESSAGE_LENGTH);
    if (!cleanContent) return;

    const cleanTitle = title.trim() || 'Aviso da Direção';
    const nowMs = Date.now();
    const nowISO = new Date(nowMs).toISOString();

    if (editingNoticeId) {
      const updated = notices.map((n) =>
        n.id === editingNoticeId
          ? {
              ...n,
              title: cleanTitle,
              content: cleanContent,
              priority,
              pinned,
              targetAudience: 'all' as const,
              updatedAtMs: nowMs,
            }
          : n
      );
      onSaveNotices(updated);
      toast.success('Aviso atualizado no Quadro da Direção.');
    } else {
      const newNotice: SchoolNotice = {
        id: `notice-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        content: cleanContent,
        priority,
        authorName: userName?.trim() || 'Equipe Administrativa',
        authorEmail: userEmail,
        createdAtISO: nowISO,
        updatedAtMs: nowMs,
        pinned,
        active: true,
        targetAudience: 'all',
        readBy: [],
      };
      onSaveNotices([newNotice, ...notices]);
      toast.success('Aviso publicado para toda a equipe escolar.');
    }

    resetComposer();
  };

  const handleTogglePin = (id: string) => {
    if (!onSaveNotices) return;
    const nowMs = Date.now();
    onSaveNotices(
      notices.map((n) =>
        n.id === id ? { ...n, pinned: !n.pinned, updatedAtMs: nowMs } : n
      )
    );
  };

  const handleDelete = (id: string) => {
    if (!onSaveNotices) return;
    onSaveNotices(notices.filter((n) => n.id !== id));
    toast.success('Aviso removido do quadro.');
  };

  const persistReadReceipts = (noticeIds: string[]) => {
    if (noticeIds.length === 0) return;

    const nextMap = { ...localReadMap };
    noticeIds.forEach((id) => {
      nextMap[id] = true;
    });
    setLocalReadMap(nextMap);
    saveReadMap(normalizedCurrentEmail, nextMap);

    const readerPayload = {
      userEmail: normalizedCurrentEmail,
      userName: userName?.trim() || normalizedCurrentEmail,
      userRole: userRoleLabel,
    };

    if (onMarkNoticesRead) {
      onMarkNoticesRead(noticeIds, readerPayload);
      return;
    }

    if (onSaveNotices) {
      const nowISO = new Date().toISOString();
      const idSet = new Set(noticeIds);
      const updated = notices.map((notice) => {
        if (!idSet.has(notice.id)) return notice;
        const existingReaders = Array.isArray(notice.readBy) ? notice.readBy : [];
        const alreadyRecorded = existingReaders.some(
          (r) => r.userEmail.trim().toLowerCase() === normalizedCurrentEmail
        );
        if (alreadyRecorded) return notice;
        return {
          ...notice,
          readBy: [
            {
              userEmail: normalizedCurrentEmail,
              userName: readerPayload.userName,
              userRole: readerPayload.userRole,
              readAtISO: nowISO,
            },
            ...existingReaders,
          ],
        };
      });
      onSaveNotices(updated);
    }
  };

  const handleMarkRead = (id: string) => {
    persistReadReceipts([id]);
    toast.success('Ciência registrada com sucesso.');
  };

  const handleMarkAllRead = () => {
    const ids = unreadNotices.map((n) => n.id);
    if (ids.length === 0) return;
    persistReadReceipts(ids);
    toast.success('Ciência registrada em todos os avisos.');
  };

  const toggleReadersPanel = (noticeId: string) => {
    setExpandedReadersByNoticeId((prev) => ({
      ...prev,
      [noticeId]: !prev[noticeId],
    }));
  };

  const formatNoticeDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  };

  const formatReadDateTime = (iso: string) => {
    try {
      const d = new Date(iso);
      const dateStr = d.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
      });
      const timeStr = d.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      return `${dateStr} · ${timeStr}`;
    } catch {
      return '';
    }
  };

  const remainingChars = MAX_SHORT_MESSAGE_LENGTH - content.length;

  return (
    <Card
      variant="glass"
      noPadding
      id="quadro-avisos-direcao"
      aria-label="Quadro de Avisos da Direção"
      className="p-3.5 sm:p-3.5 space-y-2.5 min-w-0"
    >
      {/* Cabeçalho do Quadro */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[var(--action-primary)] text-[var(--text-on-primary)] flex items-center justify-center shrink-0 shadow-[var(--shadow-card)]">
            <SFSymbol name="campaign" filled size={21} weight={500} />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-primary)] tracking-tight text-balance break-words">
              Quadro de Avisos da Direção
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-[13px] text-[var(--text-muted)] mt-0.5">
              <span>Visível para toda a equipe escolar</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                {visibleNotices.length}{' '}
                {visibleNotices.length === 1 ? 'aviso ativo' : 'avisos ativos'}
              </span>
              {unreadNotices.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <Badge tone="danger" solid>
                    {unreadNotices.length}{' '}
                    {unreadNotices.length === 1 ? 'pendente de ciência' : 'pendentes de ciência'}
                  </Badge>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {unreadNotices.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                triggerMenuHaptic('light');
                handleMarkAllRead();
              }}
              leftIcon={
                <SFSymbol
                  name="done_all"
                  size={17}
                  weight={500}
                  className="text-[var(--status-present-fg)] shrink-0"
                />
              }
            >
              Dar ciência em tudo
            </Button>
          )}

          {isAdminEditor && !isComposerOpen && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                triggerMenuHaptic('light');
                handleOpenNew();
              }}
              leftIcon={<SFSymbol name="add" size={17} weight={550} className="shrink-0" />}
            >
              Postar Aviso
            </Button>
          )}
        </div>
      </div>

      {/* Formulário Rápido de Mensagem Curta (Exclusivo Administradores) */}
      {isAdminEditor && isComposerOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-3 animate-fade-in"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {editingNoticeId
                ? 'Editar aviso da Direção'
                : 'Nova mensagem curta para toda a equipe'}
            </h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={resetComposer}
              leftIcon={<SFSymbol name="close" size={16} />}
            >
              Cancelar
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="direcao-notice-title"
                className="block text-xs font-semibold text-[var(--text-primary)] mb-1"
              >
                Assunto (opcional)
              </label>
              <input
                id="direcao-notice-title"
                type="text"
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Conselho de Classe / Fechamento de Faltas"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[var(--surface-base)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] text-sm font-medium transition-colors"
              />
            </div>

            <div>
              <span className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                Prioridade
              </span>
              <div
                role="group"
                aria-label="Prioridade do aviso"
                className="grid grid-cols-3 gap-1 p-1 bg-[var(--surface-base)] rounded-xl"
              >
                {(['informativo', 'importante', 'urgente'] as NoticePriority[]).map(
                  (level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => {
                        triggerMenuHaptic('light');
                        setPriority(level);
                      }}
                      aria-pressed={priority === level}
                      className={`min-h-[32px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-all duration-150 ${
                        priority === level
                          ? level === 'urgente'
                            ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] shadow-2xs'
                            : level === 'importante'
                            ? 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)] shadow-2xs'
                            : 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-2xs'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {PRIORITY_META[level].label}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="direcao-notice-content"
                className="text-xs font-semibold text-[var(--text-primary)]"
              >
                Mensagem curta para a equipe escolar
              </label>
              <span
                className={`text-xs font-medium tabular-nums ${
                  remainingChars < 30 ? 'text-[var(--status-absent-fg)] font-bold' : 'text-[var(--text-muted)]'
                }`}
              >
                {content.length}/{MAX_SHORT_MESSAGE_LENGTH}
              </span>
            </div>
            <textarea
              id="direcao-notice-content"
              required
              rows={2}
              maxLength={MAX_SHORT_MESSAGE_LENGTH}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Escreva um recado direto para docentes e funcionários..."
              className="w-full p-3 rounded-xl bg-[var(--surface-base)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] text-sm leading-relaxed transition-colors resize-none"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs sm:text-[13px] font-medium text-[var(--text-primary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--action-primary)]"
              />
              <span>Fixar no topo do quadro</span>
            </label>

            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!content.trim()}
              leftIcon={<SFSymbol name="send" filled size={16} className="shrink-0" />}
            >
              {editingNoticeId ? 'Salvar alterações' : 'Publicar para equipe'}
            </Button>
          </div>
        </form>
      )}

      {/* Lista de Mensagens / Estado Vazio */}
      {visibleNotices.length === 0 ? (
        <EmptyState
          icon={<SFSymbol name="campaign" size={22} />}
          title="Nenhum aviso publicado pela Direção no momento"
          actionLabel={isAdminEditor && !isComposerOpen ? 'Publicar primeiro aviso' : undefined}
          onAction={
            isAdminEditor && !isComposerOpen
              ? () => {
                  triggerMenuHaptic('light');
                  handleOpenNew();
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-2.5">
          {displayedNotices.map((notice) => {
            const meta = PRIORITY_META[notice.priority] || PRIORITY_META.informativo;
            const isRead = hasCurrentUserRead(notice);
            const readersList: NoticeReadReceipt[] = Array.isArray(notice.readBy)
              ? [...notice.readBy].sort(
                  (a, b) =>
                    new Date(b.readAtISO).getTime() - new Date(a.readAtISO).getTime()
                )
              : [];
            const isReadersExpanded = Boolean(expandedReadersByNoticeId[notice.id]);
            const hasDistinctTitle =
              notice.title &&
              notice.title.trim().length > 0 &&
              notice.title.trim() !== 'Aviso da Direção';

            return (
              <article
                key={notice.id}
                className={`p-4 rounded-2xl ${meta.surfaceClass} transition-all duration-200 space-y-2.5 min-w-0`}
              >
                {/* Linha superior de metadados */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-[var(--text-muted)]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    <Badge tone={meta.tone} solid>
                      {meta.label}
                    </Badge>
                    {notice.pinned && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1">
                          <SFSymbol name="push_pin" filled size={13} className="text-[var(--action-primary)]" />
                          <span>Fixado</span>
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[var(--text-primary)] break-words">
                      {notice.authorName || 'Equipe Administrativa'}
                    </span>
                  </div>

                  <time
                    dateTime={notice.createdAtISO}
                    className="tabular-nums font-medium text-[var(--text-muted)] shrink-0"
                  >
                    {formatNoticeDate(notice.createdAtISO)}
                  </time>
                </div>

                {/* Conteúdo do Aviso */}
                <div className="space-y-1 min-w-0">
                  {hasDistinctTitle && (
                    <h3 className="text-sm sm:text-[15px] font-bold text-[var(--text-primary)] leading-snug break-words">
                      {notice.title}
                    </h3>
                  )}
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-line break-words">
                    {notice.content}
                  </p>
                </div>

                {/* Rodapé de Leitura e Gestão */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {!isRead ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          triggerMenuHaptic('light');
                          handleMarkRead(notice.id);
                        }}
                        leftIcon={<SFSymbol name="check" size={15} weight={600} className="shrink-0" />}
                      >
                        Dar ciência
                      </Button>
                    ) : (
                      <Badge
                        tone="success"
                        icon={<SFSymbol name="done_all" size={15} weight={550} className="shrink-0" />}
                      >
                        Ciência confirmada
                      </Badge>
                    )}

                    {isAdminEditor && (
                      <Button
                        variant={isReadersExpanded ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => {
                          triggerMenuHaptic('light');
                          toggleReadersPanel(notice.id);
                        }}
                        aria-expanded={isReadersExpanded}
                        leftIcon={<SFSymbol name="groups" filled size={15} className="shrink-0" />}
                        rightIcon={
                          <SFSymbol
                            name={isReadersExpanded ? 'expand_less' : 'expand_more'}
                            size={16}
                            className="shrink-0"
                          />
                        }
                      >
                        Confirmados ({readersList.length})
                      </Button>
                    )}
                  </div>

                  {isAdminEditor && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          triggerMenuHaptic('light');
                          handleTogglePin(notice.id);
                        }}
                        className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <SFSymbol
                          name={notice.pinned ? 'keep_off' : 'push_pin'}
                          size={15}
                        />
                        <span>{notice.pinned ? 'Desafixar' : 'Fixar'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerMenuHaptic('light');
                          handleStartEdit(notice);
                        }}
                        className="font-medium text-[var(--action-primary)] hover:underline inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <SFSymbol name="edit" size={15} />
                        <span>Editar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerMenuHaptic('medium');
                          handleDelete(notice.id);
                        }}
                        className="font-medium text-[var(--status-absent-fg)] hover:underline inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <SFSymbol name="delete" size={15} />
                        <span>Excluir</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Lista de Confirmações de Leitura da Equipe */}
                {isAdminEditor && isReadersExpanded && (
                  <div className="pt-2.5 space-y-2 animate-fade-in">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Equipe que confirmou a leitura
                      </span>
                      <span className="tabular-nums font-medium text-[var(--text-muted)]">
                        {readersList.length}{' '}
                        {readersList.length === 1 ? 'confirmação' : 'confirmações'}
                      </span>
                    </div>

                    {readersList.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)] py-1">
                        Nenhum membro da equipe clicou em &ldquo;Dar ciência&rdquo; neste comunicado ainda.
                      </p>
                    ) : (
                      <ul className="space-y-1 bg-[var(--surface-base)] rounded-xl p-2">
                        {readersList.map((reader, idx) => (
                          <li
                            key={reader.userEmail}
                            className={`py-2 px-2.5 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs min-w-0 ${
                              idx % 2 === 1 ? 'bg-[var(--surface-sunken)]' : 'bg-[var(--surface-base)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-[var(--text-primary)] block break-words">
                                {reader.userName}
                              </span>
                              <span className="text-[var(--text-muted)] break-all">
                                {reader.userRole ? `${reader.userRole} · ` : ''}
                                {reader.userEmail}
                              </span>
                            </div>
                            <time
                              dateTime={reader.readAtISO}
                              className="tabular-nums font-medium text-[var(--text-muted)] shrink-0"
                            >
                              {formatReadDateTime(reader.readAtISO)}
                            </time>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Botão para ver avisos extras além dos 3 principais */}
      {visibleNotices.length > 3 && (
        <div className="pt-1 flex justify-center">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              triggerMenuHaptic('light');
              setShowAllNotices((prev) => !prev);
            }}
            leftIcon={
              <SFSymbol
                name={showAllNotices ? 'expand_less' : 'expand_more'}
                size={17}
              />
            }
          >
            {showAllNotices
              ? 'Mostrar menos avisos'
              : `Ver todos os ${visibleNotices.length} avisos`}
          </Button>
        </div>
      )}
    </Card>
  );
};
