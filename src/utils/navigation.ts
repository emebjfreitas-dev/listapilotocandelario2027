import { AuthorizedUser, ClassGroup, ScreenType, UserRole } from '../types';

export interface NavItemConfig {
  id: string;
  label: string;
  shortLabel?: string;
  description?: string;
  screen?: ScreenType;
  action?: 'open_student_search' | 'open_more' | 'open_today_attendance';
  symbolName: string;
  adminOnly?: boolean;
  hideForPeb2?: boolean;
  badgeCount?: number;
}

export interface NavGroupConfig {
  id: string;
  groupLabel: string;
  items: NavItemConfig[];
}

export interface BreadcrumbItem {
  id: string;
  label: string;
  screen?: ScreenType;
  classId?: string;
  isCurrent?: boolean;
}

export interface RecentNavEntry {
  id: string;
  kind: 'screen' | 'class';
  label: string;
  subtitle: string;
  screen: ScreenType;
  classId?: string;
  symbolName: string;
  timestampMs: number;
}

export interface NavHistoryEntry {
  screen: ScreenType;
  classId: string;
  scrollY: number;
  detalhesFilter?: 'all' | 'sem_ficha_pdf';
}

const RECENTS_SESSION_KEY = 'emeb_nav_recents_session_v1';

export const ADMIN_ONLY_SCREENS: ScreenType[] = [
  'dias_letivos',
  'usuarios_acesso',
  'diagnostico_bd',
  'importar_deficiencias_htm',
  'bolsa_familia',
];

export function canUserAccessScreen(
  screen: ScreenType,
  opts: { isStrictAdmin: boolean; userRole: UserRole }
): boolean {
  if (screen === 'login') return true;
  if (!opts.isStrictAdmin && ADMIN_ONLY_SCREENS.includes(screen)) {
    return false;
  }
  if (opts.userRole === 'peb2' && screen === 'frequencia_mensal') {
    return false;
  }
  return true;
}

export function normalizeScreenForRole(
  rawScreen: ScreenType,
  opts: { isStrictAdmin: boolean; userRole: UserRole }
): ScreenType {
  if (!canUserAccessScreen(rawScreen, opts)) {
    return 'home';
  }
  if (opts.userRole === 'usuario' && rawScreen === 'turmas') {
    return 'detalhes';
  }
  return rawScreen;
}

export function getNavigationConfigForRole(opts: {
  userRole: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  isStrictAdmin: boolean;
  assignedClassCount?: number;
}): {
  bottomItems: NavItemConfig[];
  sidebarGroups: NavGroupConfig[];
  moreSheetGroups: NavGroupConfig[];
} {
  const { userRole, isStrictAdmin, assignedClassCount = 1 } = opts;

  const classLabel =
    userRole === 'usuario'
      ? assignedClassCount > 1
        ? 'Minhas Turmas'
        : 'Minha Turma'
      : 'Turmas';

  const classShortLabel =
    userRole === 'usuario' ? (assignedClassCount > 1 ? 'Turmas' : 'Turma') : 'Turmas';

  const classScreen: ScreenType = userRole === 'usuario' ? 'detalhes' : 'turmas';

  // Máximo de 5 destinos na barra inferior para todos os papéis
  const bottomItems: NavItemConfig[] = [
    {
      id: 'nav-home',
      label: 'Início',
      shortLabel: 'Início',
      screen: 'home',
      symbolName: 'home',
    },
    ...(userRole !== 'peb2'
      ? [
          {
            id: 'nav-faltas',
            label: 'Faltas do Mês',
            shortLabel: 'Faltas',
            screen: 'frequencia_mensal' as ScreenType,
            symbolName: 'event_available',
          },
        ]
      : [
          {
            id: 'nav-alunos',
            label: 'Alunos',
            shortLabel: 'Alunos',
            action: 'open_student_search' as const,
            symbolName: 'person_search',
          },
        ]),
    {
      id: 'nav-turmas',
      label: classLabel,
      shortLabel: classShortLabel,
      screen: classScreen,
      symbolName: 'groups',
    },
    {
      id: 'nav-alertas',
      label: 'Alertas',
      shortLabel: 'Alertas',
      screen: 'faltas_consecutivas',
      symbolName: 'gpp_maybe',
    },
    {
      id: 'nav-mais',
      label: 'Mais',
      shortLabel: 'Mais',
      action: 'open_more',
      symbolName: isStrictAdmin ? 'tune' : 'menu',
    },
  ];

  const routineItems: NavItemConfig[] = [
    {
      id: 'side-home',
      label: 'Início',
      description: 'Painel geral, avisos e prazos',
      screen: 'home',
      symbolName: 'home',
    },
    ...(userRole !== 'peb2'
      ? [
          {
            id: 'side-faltas',
            label: 'Faltas do Mês',
            description: 'Informar faltas e atestados do mês',
            screen: 'frequencia_mensal' as ScreenType,
            symbolName: 'event_available',
          },
        ]
      : []),
    {
      id: 'side-turmas',
      label: classLabel,
      description:
        userRole === 'usuario'
          ? 'Estudantes, fichas e anotações da turma'
          : 'Visão das turmas e listas de alunos',
      screen: classScreen,
      symbolName: 'groups',
    },
    {
      id: 'side-alertas',
      label: 'Alertas & Busca Ativa',
      description: 'Faltas consecutivas e contatos com famílias',
      screen: 'faltas_consecutivas',
      symbolName: 'gpp_maybe',
    },
  ];

  const adminGroups: NavGroupConfig[] = isStrictAdmin
    ? [
        {
          id: 'group-programas',
          groupLabel: 'Programas & Calendário',
          items: [
            {
              id: 'side-listas',
              label: 'Listas Nominais & Bolsa Família',
              description: 'Beneficiários e apuração bimestral',
              screen: 'bolsa_familia',
              symbolName: 'volunteer_activism',
              adminOnly: true,
            },
            {
              id: 'side-calendario',
              label: 'Calendário 200 Dias & Prazos',
              description: 'Dias letivos, janela de lançamento e FCM',
              screen: 'dias_letivos',
              symbolName: 'calendar_month',
              adminOnly: true,
            },
          ],
        },
        {
          id: 'group-acervo',
          groupLabel: 'Acervo & Importações',
          items: [
            {
              id: 'side-importacoes',
              label: 'Importações em Lote',
              description: 'Fotos, PDFs, AEE .HTM, Cadastral .CSV e JSON',
              screen: 'importar_deficiencias_htm',
              symbolName: 'upload_file',
              adminOnly: true,
            },
          ],
        },
        {
          id: 'group-governanca',
          groupLabel: 'Governança & Sistema',
          items: [
            {
              id: 'side-acessos',
              label: 'Acessos, Docentes & LGPD',
              description: 'Quadro docente, contas RBAC e auditoria',
              screen: 'usuarios_acesso',
              symbolName: 'admin_panel_settings',
              adminOnly: true,
            },
            {
              id: 'side-diagnostico',
              label: 'Diagnóstico BD & Nuvem',
              description: 'Integridade SED, Planilhas, Backup e PWA',
              screen: 'diagnostico_bd',
              symbolName: 'database',
              adminOnly: true,
            },
          ],
        },
      ]
    : [];

  const sidebarGroups: NavGroupConfig[] = [
    {
      id: 'group-rotina',
      groupLabel: 'Rotina Escolar',
      items: routineItems,
    },
    ...adminGroups,
  ];

  const moreSheetGroups: NavGroupConfig[] = [...adminGroups];

  return {
    bottomItems,
    sidebarGroups,
    moreSheetGroups,
  };
}

/**
 * Converte tela + classId em hash seguro para deep link offline/PWA.
 * REGRA LGPD: Nunca inclui nome, RA, NIS, CPF ou ID pessoal de estudante na URL/hash.
 */
export function screenToHash(screen: ScreenType, classId?: string): string {
  const safeClass = classId ? encodeURIComponent(classId.replace(/[^a-zA-Z0-9_-]/g, '')) : '';
  switch (screen) {
    case 'login':
      return '#/entrar';
    case 'home':
      return '#/inicio';
    case 'turmas':
      return '#/turmas';
    case 'detalhes':
      return safeClass ? `#/turmas/${safeClass}` : '#/turma';
    case 'frequencia_mensal':
      return safeClass ? `#/faltas/${safeClass}` : '#/faltas';
    case 'faltas_consecutivas':
      return safeClass ? `#/alertas/${safeClass}` : '#/alertas';
    case 'bolsa_familia':
      return '#/listas-nominais';
    case 'dias_letivos':
      return '#/admin/calendario';
    case 'usuarios_acesso':
      return '#/admin/acessos';
    case 'importar_deficiencias_htm':
      return '#/admin/importacoes';
    case 'diagnostico_bd':
      return '#/admin/diagnostico';
    default:
      return '#/inicio';
  }
}

export function parseHashRoute(hashStr: string): {
  screen: ScreenType | null;
  classId?: string;
} {
  if (!hashStr) return { screen: null };
  const cleaned = hashStr.replace(/^#\/?/, '').trim();
  if (!cleaned) return { screen: null };

  const [seg0, seg1] = cleaned.split('/').map((s) => decodeURIComponent(s || '').trim());

  switch (seg0) {
    case 'inicio':
    case 'home':
      return { screen: 'home' };
    case 'turmas':
      return seg1 ? { screen: 'detalhes', classId: seg1 } : { screen: 'turmas' };
    case 'turma':
      return seg1 ? { screen: 'detalhes', classId: seg1 } : { screen: 'detalhes' };
    case 'faltas':
    case 'chamada':
      return seg1 ? { screen: 'frequencia_mensal', classId: seg1 } : { screen: 'frequencia_mensal' };
    case 'alertas':
      return seg1
        ? { screen: 'faltas_consecutivas', classId: seg1 }
        : { screen: 'faltas_consecutivas' };
    case 'listas-nominais':
    case 'bolsa-familia':
      return { screen: 'bolsa_familia' };
    case 'admin':
      if (seg1 === 'calendario') return { screen: 'dias_letivos' };
      if (seg1 === 'acessos') return { screen: 'usuarios_acesso' };
      if (seg1 === 'importacoes') return { screen: 'importar_deficiencias_htm' };
      if (seg1 === 'diagnostico') return { screen: 'diagnostico_bd' };
      return { screen: 'usuarios_acesso' };
    default:
      return { screen: null };
  }
}

export function getScreenMetaTitle(screen: ScreenType, selectedClass?: ClassGroup): string {
  const suffix = 'Lista Piloto Candelário 2027';
  switch (screen) {
    case 'login':
      return `Entrar — ${suffix}`;
    case 'home':
      return `Início — ${suffix}`;
    case 'turmas':
      return `Turmas — ${suffix}`;
    case 'detalhes':
      return selectedClass?.name ? `${selectedClass.name} — ${suffix}` : `Turma — ${suffix}`;
    case 'frequencia_mensal':
      return selectedClass?.name
        ? `Faltas do Mês · ${selectedClass.name} — ${suffix}`
        : `Faltas do Mês — ${suffix}`;
    case 'faltas_consecutivas':
      return `Alertas & Busca Ativa — ${suffix}`;
    case 'bolsa_familia':
      return `Listas Nominais & Bolsa Família — ${suffix}`;
    case 'dias_letivos':
      return `Calendário 200 Dias — ${suffix}`;
    case 'usuarios_acesso':
      return `Acessos & Docentes — ${suffix}`;
    case 'importar_deficiencias_htm':
      return `Importações em Lote — ${suffix}`;
    case 'diagnostico_bd':
      return `Diagnóstico & Nuvem — ${suffix}`;
    default:
      return suffix;
  }
}

export function getBreadcrumbsForScreen(opts: {
  currentScreen: ScreenType;
  userRole: UserRole;
  selectedClass?: ClassGroup;
}): BreadcrumbItem[] {
  const { currentScreen, userRole, selectedClass } = opts;
  const root: BreadcrumbItem = { id: 'bc-home', label: 'Início', screen: 'home' };
  const className = selectedClass?.name || 'Turma';

  switch (currentScreen) {
    case 'home':
      return [{ ...root, isCurrent: true }];
    case 'turmas':
      return [root, { id: 'bc-turmas', label: 'Turmas', screen: 'turmas', isCurrent: true }];
    case 'detalhes':
      return userRole === 'usuario'
        ? [root, { id: 'bc-detalhes', label: className, screen: 'detalhes', isCurrent: true }]
        : [
            root,
            { id: 'bc-turmas', label: 'Turmas', screen: 'turmas' },
            { id: 'bc-detalhes', label: className, screen: 'detalhes', isCurrent: true },
          ];
    case 'frequencia_mensal':
      return userRole === 'usuario'
        ? [
            root,
            { id: 'bc-detalhes', label: className, screen: 'detalhes', classId: selectedClass?.id },
            { id: 'bc-faltas', label: 'Faltas do Mês', screen: 'frequencia_mensal', isCurrent: true },
          ]
        : [
            root,
            { id: 'bc-turmas', label: 'Turmas', screen: 'turmas' },
            { id: 'bc-detalhes', label: className, screen: 'detalhes', classId: selectedClass?.id },
            { id: 'bc-faltas', label: 'Faltas do Mês', screen: 'frequencia_mensal', isCurrent: true },
          ];
    case 'faltas_consecutivas':
      return [
        root,
        {
          id: 'bc-alertas',
          label: 'Alertas & Busca Ativa',
          screen: 'faltas_consecutivas',
          isCurrent: true,
        },
      ];
    case 'bolsa_familia':
      return [
        root,
        { id: 'bc-admin', label: 'Equipe Administrativa', screen: 'usuarios_acesso' },
        {
          id: 'bc-bolsa',
          label: 'Listas Nominais & Bolsa Família',
          screen: 'bolsa_familia',
          isCurrent: true,
        },
      ];
    case 'dias_letivos':
      return [
        root,
        { id: 'bc-admin', label: 'Equipe Administrativa', screen: 'usuarios_acesso' },
        { id: 'bc-dias', label: 'Calendário 200 Dias & Prazos', screen: 'dias_letivos', isCurrent: true },
      ];
    case 'usuarios_acesso':
      return [
        root,
        { id: 'bc-admin', label: 'Acessos, Docentes & LGPD', screen: 'usuarios_acesso', isCurrent: true },
      ];
    case 'importar_deficiencias_htm':
      return [
        root,
        { id: 'bc-admin', label: 'Equipe Administrativa', screen: 'usuarios_acesso' },
        {
          id: 'bc-import',
          label: 'Importações em Lote',
          screen: 'importar_deficiencias_htm',
          isCurrent: true,
        },
      ];
    case 'diagnostico_bd':
      return [
        root,
        { id: 'bc-admin', label: 'Equipe Administrativa', screen: 'usuarios_acesso' },
        { id: 'bc-diag', label: 'Diagnóstico BD & Nuvem', screen: 'diagnostico_bd', isCurrent: true },
      ];
    default:
      return [{ ...root, isCurrent: true }];
  }
}

export function getRecentNavEntries(): RecentNavEntry[] {
  try {
    const raw = sessionStorage.getItem(RECENTS_SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordRecentNavEntry(entry: Omit<RecentNavEntry, 'timestampMs'>): void {
  try {
    const current = getRecentNavEntries().filter((e) => e.id !== entry.id);
    const next: RecentNavEntry[] = [{ ...entry, timestampMs: Date.now() }, ...current].slice(0, 6);
    sessionStorage.setItem(RECENTS_SESSION_KEY, JSON.stringify(next));
  } catch {
    // ignore sessionStorage restriction
  }
}
