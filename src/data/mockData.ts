import type { ClassGroup, GoogleSheetConfig, SheetRowData, SchoolDay } from '../types/index.ts';
import { getStudentAttendanceMetrics, getStudentConsecutiveAlertInfo } from '../utils/attendanceRules.ts';

export {
  CITY_NAME,
  SECRETARY_NAME,
  SCHOOL_NAME,
  INSTITUTIONAL_EMAIL_DOMAIN,
  formatDisplayNameFromEmail,
  OFFICIAL_WHITELISTED_EMAILS,
  PEB2_SPECIALISTS_BY_EMAIL,
  INITIAL_AUTHORIZED_USERS,
} from './authorizedUsersData.ts';
import {
  type OfficialMatrixRow,
  OFFICIAL_MATRIX_REVISION,
  OFFICIAL_SCHOOL_MATRIX_2027,
} from './officialMatrix2027.ts';
export { type OfficialMatrixRow, OFFICIAL_MATRIX_REVISION, OFFICIAL_SCHOOL_MATRIX_2027 };

const APP_BASE_URL =
  (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
export const APP_LOGO_URL = `${APP_BASE_URL}brasao-jundiai.png`;
export const APP_LOGO_FALLBACK_URL =
  'https://jundiai.sp.gov.br/a-cidade/wp-content/uploads/sites/31/2024/11/brasao_tradicional_jundiai_v1656_solitario_2024.png';
export const SCHOOL_PATRON_WATERMARK_URL =
  'https://live.staticflickr.com/65535/51747624614_48845297df_b.jpg';

export const SCHOOL_WATERMARK_GALLERY: string[] = [
  'https://jundiai.sp.gov.br/noticias/wp-content/uploads/sites/32/2024/12/candelario-1-1536x1024.jpg',
  'https://jundiai.sp.gov.br/noticias/wp-content/uploads/sites/32/2022/07/inauguracao_emeb_candelario_de_freitas-404.jpg',
  'https://jundiai.sp.gov.br/noticias/wp-content/uploads/sites/32/2023/05/parque_naturalizado_emeb_candelario_de_freitas_pa-3-1536x1024.jpg',
  'https://jundiai.sp.gov.br/noticias/wp-content/uploads/sites/32/2021/11/grafite-emeb-candelario-77.jpg',
  'https://jundiai.sp.gov.br/noticias/wp-content/uploads/sites/32/2022/07/alunos-emeb-candelario-em-aula-de-chromebooks-laboratorio-maker_c_-27.jpg',
  'https://jundiai.sp.gov.br/noticias/wp-content/uploads/sites/32/2023/05/espaco-maker-fablab-emeb-candelario-formacao-alunos-para-uso-dos-chromebooks_fm_-4-1536x1024.jpg',
  'https://live.staticflickr.com/65535/51747624614_48845297df_b.jpg',
  `${APP_BASE_URL}escola-candelario.jpg`,
];

export const TEACHER_AVATAR_URL =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuD1tNB8f_YzRDEnOX7J-c3VPCSR3ojnGgdR5a2C4rW2hVcV660D4e5OWn63fjSZK5KQ4g_yWHlJoeOx5KEvQt593NNKaIQrl5O6nr3nZQv4gi2FC7TNoRqsU30o2GhNtBb5wK00uLoqwqm3e_2gjJp_gVfrvPkEi3zNpz-o-Xq0RYzfFlB5HQCeT-3OSYttOQz1KQPUGHkJv-v7s6FQHQleuYLnJHtRcjgsw6Gkt0P6zsimskCx0x2m';

// Planilha Oficial Única do Sistema (Google Sheets)
export const OFFICIAL_SPREADSHEET_ID = '19Iqe4f5DiNReKyvmdK_bernscI5FLcbPr26urXMEKOU';
export const OFFICIAL_PILOT_TAB = 'LISTA PILOTO 2027';

export const DEFAULT_GOOGLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${OFFICIAL_SPREADSHEET_ID}/edit?usp=drivesdk`;
export const DEFAULT_GOOGLE_DRIVE_PHOTOS_URL =
  'https://drive.google.com/drive/folders/1FzKx1qghv2_WhOjw7ttvbT_rvaTGYPpn';

// Dias letivos oficiais por mês no Calendário SME Jundiaí 2027 (Soma Exata = 200 Dias Letivos Anuais)
export const MONTHLY_SCHOOL_DAYS_2027: Array<{ month: string; monthNumber: number; schoolDays: number }> = [
  { month: 'Fevereiro', monthNumber: 2, schoolDays: 16 },
  { month: 'Março', monthNumber: 3, schoolDays: 22 },
  { month: 'Abril', monthNumber: 4, schoolDays: 20 },
  { month: 'Maio', monthNumber: 5, schoolDays: 20 },
  { month: 'Junho', monthNumber: 6, schoolDays: 20 },
  { month: 'Julho', monthNumber: 7, schoolDays: 10 },
  { month: 'Agosto', monthNumber: 8, schoolDays: 22 },
  { month: 'Setembro', monthNumber: 9, schoolDays: 20 },
  { month: 'Outubro', monthNumber: 10, schoolDays: 20 },
  { month: 'Novembro', monthNumber: 11, schoolDays: 18 },
  { month: 'Dezembro', monthNumber: 12, schoolDays: 12 },
];

export const TOTAL_ANNUAL_SCHOOL_DAYS = 200;

export const getDefaultMonthlySchoolDaysMap = (): Record<string, number> => {
  const map: Record<string, number> = {};
  MONTHLY_SCHOOL_DAYS_2027.forEach((m) => {
    map[m.month] = m.schoolDays;
  });
  return map;
};

export const getClassSchoolDaysForMonth = (cls: ClassGroup, monthName: string): number => {
  if (cls.monthlySchoolDays && typeof cls.monthlySchoolDays[monthName] === 'number') {
    return cls.monthlySchoolDays[monthName];
  }
  const found = MONTHLY_SCHOOL_DAYS_2027.find((m) => m.month === monthName);
  return found ? found.schoolDays : cls.classesHeld || 20;
};

// Official School Calendar for October 2027 (20 dias letivos: 19 dias regulares + 1 sábado letivo)
export const OFFICIAL_OCTOBER_DAYS: SchoolDay[] = [
  { id: 'd01', date: '01/10/2027', dayOfWeek: 'Sexta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd02', date: '02/10/2027', dayOfWeek: 'Sábado', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd03', date: '03/10/2027', dayOfWeek: 'Domingo', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd04', date: '04/10/2027', dayOfWeek: 'Segunda-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd05', date: '05/10/2027', dayOfWeek: 'Terça-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd06', date: '06/10/2027', dayOfWeek: 'Quarta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd07', date: '07/10/2027', dayOfWeek: 'Quinta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd08', date: '08/10/2027', dayOfWeek: 'Sexta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd09', date: '09/10/2027', dayOfWeek: 'Sábado', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd10', date: '10/10/2027', dayOfWeek: 'Domingo', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd11', date: '11/10/2027', dayOfWeek: 'Segunda-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular (Antecipação Letiva SME)' },
  { id: 'd12', date: '12/10/2027', dayOfWeek: 'Terça-feira', month: 'Outubro', type: 'feriado', description: 'Nossa Senhora Aparecida / Dia das Crianças (Feriado Nacional)' },
  { id: 'd13', date: '13/10/2027', dayOfWeek: 'Quarta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd14', date: '14/10/2027', dayOfWeek: 'Quinta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd15', date: '15/10/2027', dayOfWeek: 'Sexta-feira', month: 'Outubro', type: 'feriado', description: 'Dia do Professor (Recesso Escolar SME Jundiaí)' },
  { id: 'd16', date: '16/10/2027', dayOfWeek: 'Sábado', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd17', date: '17/10/2027', dayOfWeek: 'Domingo', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd18', date: '18/10/2027', dayOfWeek: 'Segunda-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd19', date: '19/10/2027', dayOfWeek: 'Terça-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd20', date: '20/10/2027', dayOfWeek: 'Quarta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd21', date: '21/10/2027', dayOfWeek: 'Quinta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd22', date: '22/10/2027', dayOfWeek: 'Sexta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd23', date: '23/10/2027', dayOfWeek: 'Sábado', month: 'Outubro', type: 'sabado_letivo', description: 'Sábado Letivo Temático - Feira de Ciências e Família' },
  { id: 'd24', date: '24/10/2027', dayOfWeek: 'Domingo', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd25', date: '25/10/2027', dayOfWeek: 'Segunda-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd26', date: '26/10/2027', dayOfWeek: 'Terça-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd27', date: '27/10/2027', dayOfWeek: 'Quarta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd28', date: '28/10/2027', dayOfWeek: 'Quinta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular (Atividade Pedagógica Letiva)' },
  { id: 'd29', date: '29/10/2027', dayOfWeek: 'Sexta-feira', month: 'Outubro', type: 'dia_letivo', description: 'Aula Regular' },
  { id: 'd30', date: '30/10/2027', dayOfWeek: 'Sábado', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
  { id: 'd31', date: '31/10/2027', dayOfWeek: 'Domingo', month: 'Outubro', type: 'recesso', description: 'Fim de semana' },
];

// 40 official classes configuration for 2027 (single source of truth derived from OFFICIAL_SCHOOL_MATRIX_2027):
export const OFFICIAL_2027_CLASSES_CONFIG = OFFICIAL_SCHOOL_MATRIX_2027.map((row) => ({
  ...row,
  totalStudents: row.sedExpectedStudents,
}));

// Classes iniciam vazias (0 estudantes) até sincronização com a aba "LISTA PILOTO 2027" do Google Sheets.
export const INITIAL_CLASSES: ClassGroup[] = OFFICIAL_SCHOOL_MATRIX_2027.map((cfg) => ({
  id: cfg.id,
  name: cfg.name,
  turmaAbrev: cfg.turmaAbrev,
  grade: cfg.grade,
  shift: cfg.shift,
  room: cfg.room,
  teacherName: cfg.teacherName,
  teacherEmail: cfg.teacherEmail,
  pronoun: cfg.pronoun,
  teacherPronoun: cfg.pronoun,
  teacherFirstName: cfg.teacherFirstName,
  sedClassName: cfg.sedClassName,
  turmaSedName: cfg.sedClassName,
  sedExpectedStudents: cfg.sedExpectedStudents,
  classeSedCode: cfg.classeSedCode,
  artTeacher: cfg.artTeacher,
  peTeacher: cfg.peTeacher,
  englishTeacher: cfg.englishTeacher,
  totalStudents: 0,
  presenceRate: 0,
  statusText: 'Aguardando sincronização LISTA PILOTO 2027',
  isPending: cfg.isPending,
  students: [],
  monthlyAbsences: 0,
  classesHeld: 20,
  classesPlanned: 20,
  monthlySchoolDays: getDefaultMonthlySchoolDaysMap(),
  weeklyPerformance: [],
  pedagogicalNotes: '',
  isVaga: Boolean(cfg.isVaga),
  periodo: cfg.periodo,
  matrixRevision: OFFICIAL_MATRIX_REVISION,
}));

export const TOTAL_STUDENTS_COUNT = 0;

export const DEFAULT_SHEET_CONFIG: GoogleSheetConfig = {
  sheetUrl: `https://docs.google.com/spreadsheets/d/${OFFICIAL_SPREADSHEET_ID}/edit?usp=drivesdk`,
  sheetId: OFFICIAL_SPREADSHEET_ID,
  sheetName: 'Diário_Oficial_EMEB_Joaquim_Candelario_2027',
  lastSync: 'Aguardando sincronização',
  status: 'connected',
  rowsCount: 0,
  isAutoSyncEnabled: true,
  activeTabId: 'frequencia',
  tabs: [
    {
      id: 'frequencia',
      name: OFFICIAL_PILOT_TAB,
      description: 'Base oficial mestre de estudantes (somente leitura na origem SED)',
      rowsCount: 0,
    },
    {
      id: 'lancamentos',
      name: 'Lancamentos_Frequencia_2027',
      description: 'Lançamentos operacionais de faltas, atestados, observações e mídias',
      rowsCount: 0,
    },
    {
      id: 'dias_letivos',
      name: 'Dias_Letivos_SME_2027',
      description: 'Calendário de dias letivos, feriados e reuniões pedagógicas SME Jundiaí',
      rowsCount: 31,
    },
    {
      id: 'turmas',
      name: 'Turmas_Salas_2027',
      description: 'Relação das 40 turmas ativas, recados pedagógicos e dias letivos mensais',
      rowsCount: 40,
    },
  ],
};

export const generateSheetRowsFromClasses = (classes: ClassGroup[]): SheetRowData[] => {
  const rows: SheetRowData[] = [];
  classes.forEach((c) => {
    const diasLetivosMes = c.classesHeld || 20;
    const isInfantil =
      c.name.toUpperCase().startsWith('GRUPO') ||
      c.grade.toUpperCase().includes('INFANTIL');
    const tipoEnsino: 'EDUCACAO INFANTIL' | 'ENSINO FUNDAMENTAL' = isInfantil
      ? 'EDUCACAO INFANTIL'
      : 'ENSINO FUNDAMENTAL';

    c.students.forEach((s, sIdx) => {
      const m = getStudentAttendanceMetrics(s, diasLetivosMes, OFFICIAL_OCTOBER_DAYS);
      const faltasSemAtestado = Math.max(0, m.faltas - m.atestados);
      const percentFaltas =
        m.diasLetivosMatriculados > 0
          ? Math.round((m.faltas / m.diasLetivosMatriculados) * 100)
          : 0;
      const percentAtestadosSobreFaltas =
        m.faltas > 0 ? Math.round((m.atestados / m.faltas) * 100) : 0;
      const percentAtestadosSobreDias =
        m.diasLetivosMatriculados > 0
          ? Math.round((m.atestados / m.diasLetivosMatriculados) * 100)
          : 0;

      const consecInfo = getStudentConsecutiveAlertInfo(s);

      rows.push({
        id: `${c.id}-${s.id || `s${sIdx + 1}`}-idx${sIdx}`,
        studentId: s.id,
        classId: c.id,
        tipoEnsino,
        etapaSerie: c.grade,
        turma: c.name,
        turno: c.shift.replace('Turno ', ''),
        sala: c.room,
        numero: s.number,
        nome: s.name,
        fotoUrl: s.photo || '',
        fichaPdfDriveId: s.fichaPdfDriveId || '',
        fichaPdfDriveUrl: s.fichaPdfDriveUrl || '',
        ra: s.ra || '',
        digRa: s.digRa || '',
        ufRa: s.ufRa || 'SP',
        deficiencia: s.deficiencia || '',
        diasLetivosMes: m.diasLetivosMes,
        diasLetivosMatriculados: m.diasLetivosMatriculados,
        presencasMes: m.presencas,
        recorteInfo: m.recorteLabel,
        dataMatricula: s.dataMatriculaSed || '03/02/2027',
        dataMovimentacao: s.dataMovimentacao || '',
        faltasMes: m.faltas,
        faltasJustificadas: m.atestados,
        faltasSemAtestado,
        percentFaltas,
        percentAtestadosSobreFaltas,
        percentAtestadosSobreDias,
        frequenciaPercent: m.frequenciaPercent,
        situacao: m.isBelowLegalThreshold
          ? `Alerta <${m.minLegalPresencePercent}% (${m.isEducacaoInfantil ? 'Ed. Infantil' : 'Ens. Fund.'})`
          : !m.isMesCheio
          ? `Recorte Parcial (${m.diasLetivosMatriculados}/${m.diasLetivosMes}d)`
          : m.frequenciaPercent === 100
          ? '100% Presença'
          : `Regular (≥${m.minLegalPresencePercent}%)`,
        observacoesAtestado: s.notes || '',
        filiacao1: s.filiacao1 || s.guardianName || 'Não informado',
        filiacao2: s.filiacao2 || 'Não informado',
        genero: s.genero || '',
        emailMunicipal: s.emailMunicipal || '',
        responsavel: s.filiacao1 || s.guardianName || 'Não informado',
        telefone: s.telefones || s.guardianPhone || '(11) 98765-4321',
        consecutiveDays: consecInfo.days,
        consecutiveTier: consecInfo.tier,
        consecutiveSelectedDates: consecInfo.selectedDates,
        consecutiveFamilyFeedback: consecInfo.familyFeedback || '',
      });
    });
  });
  return rows;
};
