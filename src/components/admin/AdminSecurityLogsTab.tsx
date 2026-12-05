import React, { useState } from 'react';
import { AlertTriangle, Download, Info, ShieldAlert } from 'lucide-react';
import { SecurityAuditLogEntry } from '../../types';
import { CustomSelect } from '../CustomSelect';
import { PaginationBar } from '../ui/PaginationBar';

interface AdminSecurityLogsTabProps {
  securityLogsTotal: number;
  filteredSecurityLogs: SecurityAuditLogEntry[];
  pagedSecurityLogs: SecurityAuditLogEntry[];
  currentPage: number;
  pageSize: number;
  searchTerm: string;
  severityFilter: 'all' | 'info' | 'warning' | 'security_alert';
  canManage: boolean;
  onChangeSearchTerm: (val: string) => void;
  onChangeSeverityFilter: (val: 'all' | 'info' | 'warning' | 'security_alert') => void;
  onPageChange: (page: number) => void;
  onExportBeforeClear?: () => void;
  onClearLogs: () => void;
}

export const AdminSecurityLogsTab: React.FC<AdminSecurityLogsTabProps> = ({
  securityLogsTotal,
  filteredSecurityLogs,
  pagedSecurityLogs,
  currentPage,
  pageSize,
  searchTerm,
  severityFilter,
  canManage,
  onChangeSearchTerm,
  onChangeSeverityFilter,
  onPageChange,
  onExportBeforeClear,
  onClearLogs,
}) => {
  const [confirmingClear, setConfirmingClear] = useState(false);

  return (
    <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
            Trilha de Auditoria (<span className="tabular-nums">{securityLogsTotal}</span>)
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Eventos de acesso, alterações e bloqueios registrados automaticamente
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => onChangeSearchTerm(e.target.value)}
            placeholder="Buscar usuário ou ação..."
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors shadow-2xs"
          />

          <CustomSelect
            value={severityFilter}
            onChange={(val) => onChangeSeverityFilter(val as 'all' | 'info' | 'warning' | 'security_alert')}
            ariaLabel="Filtrar severidade da auditoria"
            className="text-xs font-semibold"
            options={[
              { value: 'all', label: 'Todas severidades' },
              { value: 'info', label: 'Informativo' },
              { value: 'warning', label: 'Avisos' },
              { value: 'security_alert', label: 'Bloqueios' },
            ]}
          />

          {canManage && securityLogsTotal > 0 && !confirmingClear && (
            <button
              type="button"
              onClick={() => setConfirmingClear(true)}
              className="min-h-[40px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--feedback-danger-bg)] text-[var(--text-primary)] hover:text-[var(--feedback-danger-fg)] text-xs font-semibold cursor-pointer transition-all duration-150 active:scale-[0.97]"
            >
              Limpar histórico
            </button>
          )}
        </div>
      </div>

      {canManage && confirmingClear && (
        <div
          role="alertdialog"
          aria-label="Confirmação para limpeza da trilha de auditoria LGPD"
          className="p-4 rounded-2xl bg-[var(--feedback-warning-bg)] flex flex-col lg:flex-row lg:items-center justify-between gap-3 animate-gentle-fade"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[var(--feedback-warning-fg)] shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                Confirmar limpeza da trilha de auditoria local?
              </p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Pela conformidade LGPD Art. 14, recomenda-se exportar o arquivo .CSV antes de limpar. Um registro imutável desta limpeza permanecerá gravado com seu usuário.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onExportBeforeClear && (
              <button
                type="button"
                onClick={onExportBeforeClear}
                className="min-h-[40px] px-3.5 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Download className="w-3.5 h-3.5 shrink-0 text-[var(--action-primary)]" />
                <span>Exportar .CSV antes</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setConfirmingClear(false);
                onClearLogs();
              }}
              className="min-h-[40px] px-4 rounded-full bg-[var(--status-absent-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs font-semibold cursor-pointer shadow-xs"
            >
              Confirmar limpeza
            </button>
            <button
              type="button"
              onClick={() => setConfirmingClear(false)}
              className="min-h-[40px] px-3.5 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer shadow-xs"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {filteredSecurityLogs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[var(--surface-sunken)] text-center text-xs text-[var(--text-muted)] font-medium">
          Nenhum evento registrado para o filtro selecionado.
        </div>
      ) : (
        <>
          {/* Cards Mobile Auditoria */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 lg:hidden">
            {pagedSecurityLogs.map((log) => {
              const isAlert =
                log.severity === 'security_alert' || log.severity === 'critical';
              const isWarning = log.severity === 'warning';
              return (
                <div key={log.id} className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 ${
                        isAlert
                          ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                          : isWarning
                          ? 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                          : 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                      }`}
                    >
                      {isAlert ? (
                        <ShieldAlert className="w-3 h-3" />
                      ) : isWarning ? (
                        <AlertTriangle className="w-3 h-3" />
                      ) : (
                        <Info className="w-3 h-3" />
                      )}
                      <span>
                        {isAlert ? 'Bloqueio' : isWarning ? 'Aviso' : 'Registro'}
                      </span>
                    </span>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      {new Date(log.timestampISO).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[var(--text-primary)] break-words">
                    {log.actionTitle}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] break-words">{log.details}</p>
                  <p className="text-xs text-[var(--feedback-success-fg)] font-medium break-all">
                    {log.userEmail} ({log.userRole.toUpperCase()})
                  </p>
                </div>
              );
            })}
          </div>

          {/* Tabela Desktop Auditoria */}
          <div className="hidden lg:block overflow-x-auto max-h-[520px] rounded-2xl bg-[var(--surface-elevated)] shadow-[var(--shadow-card)] no-scrollbar">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-sunken)] text-[var(--text-secondary)] text-xs font-semibold sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-3 rounded-tl-xl">Tipo</th>
                  <th className="py-2.5 px-3">Data/Hora</th>
                  <th className="py-3 px-3">Usuário</th>
                  <th className="py-2.5 px-3">Evento</th>
                  <th className="py-2.5 px-3 rounded-tr-xl">Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {pagedSecurityLogs.map((log) => {
                  const isAlert =
                    log.severity === 'security_alert' || log.severity === 'critical';
                  const isWarning = log.severity === 'warning';
                  return (
                    <tr key={log.id} className="glass-table-row transition-colors">
                      <td className="py-2.5 px-3 align-top">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 ${
                            isAlert
                              ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                              : isWarning
                              ? 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                              : 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                          }`}
                        >
                          {isAlert ? 'Bloqueio' : isWarning ? 'Aviso' : 'Registro'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 align-top tabular-nums text-xs text-[var(--text-muted)] whitespace-nowrap">
                        {new Date(log.timestampISO).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <span className="font-semibold text-[var(--text-primary)] block break-words">
                          {log.userName || log.userEmail.split('@')[0]}
                        </span>
                        <span className="text-xs text-[var(--text-muted)] break-all">
                          {log.userEmail} · {log.userRole.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 align-top font-semibold text-[var(--text-primary)] break-words">
                        {log.actionTitle}
                      </td>
                      <td className="py-2.5 px-3 align-top text-[var(--text-secondary)] max-w-md break-words">
                        {log.details}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <PaginationBar
            currentPage={currentPage}
            totalItems={filteredSecurityLogs.length}
            pageSize={pageSize}
            itemLabel="eventos de auditoria"
            onPageChange={onPageChange}
          />
        </>
      )}
    </section>
  );
};
