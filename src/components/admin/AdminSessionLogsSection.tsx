import React from 'react';
import { UserAccessSessionLog } from '../../types';
import { formatDurationHuman } from '../../services/db';
import { PaginationBar } from '../ui/PaginationBar';

interface AdminSessionLogsSectionProps {
  totalLogsCount: number;
  filteredLogs: UserAccessSessionLog[];
  pagedLogs: UserAccessSessionLog[];
  currentPage: number;
  pageSize: number;
  searchTerm: string;
  canManage: boolean;
  hasClearAction: boolean;
  onChangeSearchTerm: (val: string) => void;
  onPageChange: (page: number) => void;
  onClearLogs?: () => void;
}

export const AdminSessionLogsSection: React.FC<AdminSessionLogsSectionProps> = ({
  totalLogsCount,
  filteredLogs,
  pagedLogs,
  currentPage,
  pageSize,
  searchTerm,
  canManage,
  hasClearAction,
  onChangeSearchTerm,
  onPageChange,
  onClearLogs,
}) => {
  return (
    <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)]">
            Sessões e Tempo de Tela (<span className="tabular-nums">{totalLogsCount}</span>)
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Histórico de entradas, telas visitadas e permanência em tempo real
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => onChangeSearchTerm(e.target.value)}
            placeholder="Filtrar por e-mail ou turma..."
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors shadow-2xs"
          />
          {canManage && hasClearAction && onClearLogs && totalLogsCount > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--feedback-danger-bg)] hover:opacity-90 text-[var(--feedback-danger-fg)] font-semibold text-xs cursor-pointer transition-all duration-150 active:scale-[0.97]"
            >
              Limpar Logs
            </button>
          )}
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[var(--surface-sunken)] text-center text-xs text-[var(--text-muted)] font-medium">
          Nenhuma sessão registrada para o filtro informado.
        </div>
      ) : (
        <>
          {/* Cards Mobile Sessões */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 lg:hidden">
            {pagedLogs.map((log) => {
              const isOnline =
                !log.logoutTimeISO &&
                Date.now() - new Date(log.lastHeartbeatISO).getTime() < 120000;
              return (
                <div key={log.id} className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                        isOnline
                          ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                          : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isOnline ? 'bg-[var(--status-present-solid)]' : 'bg-[var(--text-muted)]'
                        }`}
                      />
                      <span>{isOnline ? 'Online' : 'Finalizada'}</span>
                    </span>
                    <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                      {formatDurationHuman(log.durationSeconds)}
                    </span>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)] break-words">
                      {log.name}
                    </p>
                    <p className="text-xs text-[var(--feedback-success-fg)] font-medium break-all">{log.email}</p>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5 break-words">
                      {log.assignedClassName}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] pt-1">
                    <span className="tabular-nums">
                      Início: {new Date(log.loginTimeISO).toLocaleString('pt-BR')}
                    </span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {log.lastScreen || '1. Turmas'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tabela Desktop Sessões */}
          <div className="hidden lg:block overflow-x-auto max-h-[520px] rounded-2xl bg-[var(--surface-elevated)] shadow-[var(--shadow-card)] no-scrollbar">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-semibold text-xs sticky top-0 z-10">
                <tr>
                  <th className="py-3 px-3 rounded-tl-xl">Status</th>
                  <th className="py-3 px-3">Educador(a) e E-mail</th>
                  <th className="py-3 px-3">Turma / Perfil</th>
                  <th className="py-3 px-3">Início</th>
                  <th className="py-3 px-3">Última Atividade</th>
                  <th className="py-3 px-3">Tela Visitada</th>
                  <th className="py-3 px-3 text-center rounded-tr-xl">Permanência</th>
                </tr>
              </thead>
              <tbody>
                {pagedLogs.map((log) => {
                  const isOnline =
                    !log.logoutTimeISO &&
                    Date.now() - new Date(log.lastHeartbeatISO).getTime() < 120000;
                  return (
                    <tr key={log.id} className="glass-table-row transition-colors">
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                            isOnline
                              ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                              : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isOnline ? 'bg-[var(--status-present-solid)]' : 'bg-[var(--text-muted)]'
                            }`}
                          />
                          <span>{isOnline ? 'Online' : 'Finalizada'}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-[var(--text-primary)] block break-words">
                          {log.name}
                        </span>
                        <span className="text-xs text-[var(--feedback-success-fg)] font-medium break-all">{log.email}</span>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)] break-words">
                        {log.assignedClassName}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-xs text-[var(--text-muted)]">
                        {new Date(log.loginTimeISO).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-xs text-[var(--text-muted)]">
                        {new Date(log.lastHeartbeatISO).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[var(--text-primary)]">
                        {log.lastScreen || '1. Turmas'}
                      </td>
                      <td className="py-2.5 px-3 text-center font-semibold text-[var(--text-primary)] tabular-nums">
                        {formatDurationHuman(log.durationSeconds)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <PaginationBar
            currentPage={currentPage}
            totalItems={filteredLogs.length}
            pageSize={pageSize}
            itemLabel="sessões"
            onPageChange={onPageChange}
          />
        </>
      )}
    </section>
  );
};
