import { ClassGroup, Student } from '../types';

export const EMEB_CANDELARIO_SCHOOL_CODE = '207275';

export type SedSheetKind = 'dados_pessoais' | 'dados_matricula' | 'unknown';
export type CadastralMergeMode = 'fill_missing' | 'overwrite_sed';

export interface ParsedDadosPessoaisRecord {
  ra: string;
  raCanonical: string;
  nome: string;
  nomeSocial?: string;
  nomeAfetivo?: string;
  dataNascimento?: string;
  genero?: string;
  racaCor?: string;
  tipoSanguineo?: string;
  filiacao1?: string;
  filiacao2?: string;
  irmaosQtd?: string;
  cep?: string;
  logradouro?: string;
  numeroResidencia?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  zonaResidencial?: string;
  localizacaoDiferenciada?: string;
  lat?: number;
  lng?: number;
  latitude?: string;
  longitude?: string;
  telefonesList: string[];
  telefones?: string;
  emailGoogle?: string;
  emailMicrosoft?: string;
  cpf?: string;
  rg?: string;
  dataEmissaoRg?: string;
  cartaoSus?: string;
  nis?: string;
  certidao?: string;
  dataEmissaoCertidao?: string;
  educacenso?: string;
  nee?: string;
  mobilidadeReduzida?: string;
  cuidador?: string;
  profissionalSaude?: string;
  nacionalidade?: string;
  paisOrigem?: string;
  municipioNascimento?: string;
  estrangeiro?: string;
  refugiado?: string;
  quilombola?: string;
  sigilo?: string;
  bolsaFamiliaSed?: string;
  internetEmCasa?: string;
  smartphonePessoal?: string;
  dataAlteracaoSed?: string;
  ultimaAtualizacaoSed?: string;
  ultimaAtualizacaoMs: number;
  populatedCount: number;
}

export interface ParsedMatriculaEntry {
  ra: string;
  raCanonical: string;
  nome: string;
  anoLetivo: number;
  barreira?: string;
  boletim?: string;
  codigoMatriculaAluno?: string;
  codigoAlunoSed?: string;
  codigoAlunoTransporte?: string;
  compatibilizado?: string;
  comprovanteResidencial?: string;
  codigoEscola: string;
  deficiente?: string;
  distanciaEscola?: string;
  dtFimMatricula?: string;
  dtInicioMatricula?: string;
  escola: string;
  executorTransporte?: string;
  habilitadoTransporte?: string;
  justificativaFaltaComprovante?: string;
  municipioEscola?: string;
  nomeDiretoria?: string;
  nrChamada?: string;
  nrClasse?: string;
  numeroClasseSed?: string;
  redeEnsino?: string;
  rendimento?: string;
  rotaAluno?: string;
  situacao?: string;
  statusTransporte?: string;
  serieTermo?: string;
  tipoEnsino?: string;
  transporteHomologado?: string;
  turma?: string;
  turno?: string;
  zona?: string;
}

export interface ParsedDadosMatriculaSummary {
  ra: string;
  raCanonical: string;
  nome: string;
  entries: ParsedMatriculaEntry[];
  activeOrLatestEntry?: ParsedMatriculaEntry;
  procedenciaEscolar?: string;
  dataMatriculaSed?: string;
  dataMovimentacao?: string;
  situacao?: string;
  codigoMatriculaAluno?: string;
  codigoAlunoSed?: string;
  numeroClasseSed?: string;
  distanciaEscola?: string;
  statusTransporte?: string;
  transporteHomologado?: string;
  executorTransporte?: string;
  rotaOnibus?: string;
  barreira?: string;
  comprovanteResidencial?: string;
  deficienteFlag?: boolean;
  historicoMatriculasResumo?: string;
  dadosMatriculasAnoLetivo?: string;
}

export interface CadastralParseSummary<T> {
  kind: SedSheetKind;
  totalRowsRead: number;
  uniqueRecordsCount: number;
  duplicateRowsMerged: number;
  recordsByRa: Map<string, T>;
  recordsByName: Map<string, T>;
  artifactsDetected: string[];
}

export interface CadastralMergeStats {
  totalStudentsInClasses: number;
  matchedByRa: number;
  matchedByName: number;
  unmatchedStudentsInClasses: number;
  studentsUpdated: number;
  fieldsUpdatedCount: number;
  procedenciasDerivedCount: number;
  telefonesEnrichedCount: number;
  coordinatesFixedCount: number;
  unmatchedPessoaisCount: number;
  unmatchedMatriculasCount: number;
  sampleUnmatchedPessoais: Array<{ ra: string; nome: string }>;
  sampleChanges: Array<{
    studentName: string;
    ra: string;
    className: string;
    updatedFields: string[];
  }>;
}

const normalizeHeaderKey = (raw: unknown): string =>
  String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const normalizeRaCanonical = (raw: unknown): string => {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+/, '') || digits;
};

export const normalizeStudentNameMatch = (raw: unknown): string =>
  String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const cleanSedPlaceholder = (raw: unknown): string => {
  const str = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!str) return '';
  const lower = str.toLowerCase();
  if (
    lower === '-' ||
    lower === '--' ||
    lower === '—' ||
    lower === 'nan' ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower === 'n/a' ||
    lower === 'nao informado' ||
    lower === 'não informado'
  ) {
    return '';
  }
  return str;
};

const JS_MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

export const normalizeSedDate = (raw: unknown): string => {
  const clean = cleanSedPlaceholder(raw);
  if (!clean) return '';

  // Formato DD/MM/YYYY (ou DD/MM/YYYY, HH:MM:SS)
  const brMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*,?\s*(\d{2}:\d{2}(?::\d{2})?))?/);
  if (brMatch) {
    const dd = brMatch[1].padStart(2, '0');
    const mm = brMatch[2].padStart(2, '0');
    const yyyy = brMatch[3];
    return brMatch[4] ? `${dd}/${mm}/${yyyy}, ${brMatch[4]}` : `${dd}/${mm}/${yyyy}`;
  }

  // Formato ISO YYYY-MM-DD
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }

  // Formato JS Date.toString(): "Tue May 09 2017 00:00:00 GMT-0300 (...)"
  const jsMatch = clean.match(/^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})/);
  if (jsMatch) {
    const mm = JS_MONTH_MAP[jsMatch[1].toLowerCase()];
    if (mm) {
      return `${jsMatch[2].padStart(2, '0')}/${mm}/${jsMatch[3]}`;
    }
  }

  return clean;
};

export const normalizeSedDateOnly = (raw: unknown): string => {
  const norm = normalizeSedDate(raw);
  if (!norm) return '';
  const m = norm.match(/^(\d{2}\/\d{2}\/\d{4})/);
  return m ? m[1] : norm;
};

export const parseBrDateTimeToMs = (raw: unknown): number => {
  const norm = normalizeSedDate(raw);
  if (!norm) return 0;
  const m = norm.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:,\s*(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return 0;
  const dd = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10) - 1;
  const yyyy = parseInt(m[3], 10);
  const hh = parseInt(m[4] || '0', 10);
  const min = parseInt(m[5] || '0', 10);
  const sec = parseInt(m[6] || '0', 10);
  const dt = new Date(yyyy, mm, dd, hh, min, sec);
  return Number.isNaN(dt.getTime()) ? 0 : dt.getTime();
};

export const normalizeSedCep = (raw: unknown): string => {
  const clean = cleanSedPlaceholder(raw);
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 7) {
    const padded = digits.padStart(8, '0');
    return `${padded.slice(0, 5)}-${padded.slice(5)}`;
  }
  if (digits.length === 8) {
    return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  }
  return '';
};

export const normalizeSedCoordinate = (
  raw: unknown,
  kind: 'lat' | 'lng'
): { num: number; str: string } | null => {
  const clean = cleanSedPlaceholder(raw);
  if (!clean) return null;

  const isNegative = clean.includes('-');
  const dotCount = (clean.match(/\./g) || []).length;
  const commaCount = (clean.match(/,/g) || []).length;

  let val: number | null = null;
  if (dotCount <= 1 && commaCount === 0) {
    const parsed = Number(clean);
    if (!Number.isNaN(parsed)) val = parsed;
  } else if (commaCount === 1 && dotCount === 0) {
    const parsed = Number(clean.replace(',', '.'));
    if (!Number.isNaN(parsed)) val = parsed;
  }

  // Corrige artefatos de formatação de milhares da SED: "-231.701.087" -> -23.1701087
  if (val === null || Math.abs(val) > 90 || (kind === 'lng' && Math.abs(val) > 65)) {
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 2) {
      const candidate = Number(`${isNegative ? '-' : ''}${digits.slice(0, 2)}.${digits.slice(2)}`);
      if (!Number.isNaN(candidate)) {
        val = candidate;
      }
    }
  }

  if (val === null || Number.isNaN(val) || val === 0) return null;
  // Limites geográficos seguros para Estado de São Paulo / Região de Jundiaí
  if (kind === 'lat' && (val < -26 || val > -19)) return null;
  if (kind === 'lng' && (val < -54 || val > -43)) return null;

  const rounded = Number(val.toFixed(7));
  const str = rounded.toFixed(7).replace(/0+$/, '').replace(/\.$/, '');
  return { num: rounded, str };
};

export const normalizeSedGender = (raw: unknown): string => {
  const clean = cleanSedPlaceholder(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (!clean) return '';
  if (clean.startsWith('FEM') || clean === 'F') return 'FEMININO';
  if (clean.startsWith('MASC') || clean === 'M') return 'MASCULINO';
  return clean;
};

const formatBrazilianPhoneDigits = (digits: string): string => {
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 9) {
    return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  }
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return digits;
};

export const normalizeSingleSedPhoneEntry = (raw: unknown): string[] => {
  const clean = cleanSedPlaceholder(raw);
  if (!clean) return [];

  const leadingDdd = clean.match(/^(\(\d{2,3}\)\s*[\d\s.-]+)(?:\s*\(([^)]*)\))?/);
  let mainPart = clean;
  let parenNote = '';

  if (leadingDdd) {
    mainPart = leadingDdd[1].trim();
    parenNote = (leadingDdd[2] || '').trim();
  } else {
    const parenIdx = clean.indexOf('(');
    if (parenIdx > 0) {
      mainPart = clean.slice(0, parenIdx).trim();
      parenNote = clean.slice(parenIdx).replace(/[()]/g, '').trim();
    }
  }

  const out: string[] = [];
  const mainDigits = mainPart.replace(/\D/g, '');
  if (mainDigits.length >= 8 && mainDigits.length <= 13) {
    const formattedMain = formatBrazilianPhoneDigits(mainDigits);
    const noteDigits = parenNote.replace(/\D/g, '');
    const isParenSecondPhone =
      Boolean(parenNote) &&
      noteDigits.length >= 8 &&
      noteDigits.length <= 11 &&
      noteDigits.length >= parenNote.replace(/\s+/g, '').length - 2;

    if (parenNote && !isParenSecondPhone) {
      out.push(`${formattedMain} (${parenNote})`);
    } else {
      out.push(formattedMain);
      if (isParenSecondPhone && noteDigits !== mainDigits) {
        out.push(formatBrazilianPhoneDigits(noteDigits));
      }
    }
  } else {
    const fallbackDigits = clean.replace(/\D/g, '');
    if (fallbackDigits.length >= 8 && fallbackDigits.length <= 13) {
      out.push(formatBrazilianPhoneDigits(fallbackDigits));
    }
  }

  return out;
};

export const consolidateSedPhoneColumns = (rawValues: unknown[]): {
  phonesList: string[];
  joined: string;
} => {
  const seenDigits = new Set<string>();
  const phonesList: string[] = [];

  for (const val of rawValues) {
    const expanded = normalizeSingleSedPhoneEntry(val);
    for (const item of expanded) {
      const parenIdx = item.indexOf('(');
      const baseNumPart =
        item.startsWith('(')
          ? item.replace(/\(([^)]+)\)\s*$/, '').trim()
          : parenIdx > 0
          ? item.slice(0, parenIdx).trim()
          : item;
      const d = baseNumPart.replace(/\D/g, '') || item.replace(/\D/g, '');
      if (d.length < 8) continue;
      if (seenDigits.has(d)) continue;
      seenDigits.add(d);
      phonesList.push(item);
    }
  }

  return {
    phonesList,
    joined: phonesList.join(' / '),
  };
};

/**
 * Parser universal RFC-4180 para CSV (vírgula/ponto-e-vírgula) e TSV (tabulado do Google Sheets/SED).
 */
export const parseDelimitedTextToMatrix = (text: string): string[][] => {
  if (!text || typeof text !== 'string') return [];
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  // Detecta delimitador predominante na primeira linha (fora de aspas)
  let inQuotes = false;
  let commaCount = 0;
  let semicolonCount = 0;
  let tabCount = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') break;
      if (ch === '\t') tabCount++;
      else if (ch === ';') semicolonCount++;
      else if (ch === ',') commaCount++;
    }
  }

  const delimiter =
    tabCount >= Math.max(commaCount, semicolonCount) && tabCount > 0
      ? '\t'
      : semicolonCount > commaCount
      ? ';'
      : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
};

export const detectSedSheetKind = (rows: unknown[][]): SedSheetKind => {
  if (!Array.isArray(rows) || rows.length === 0) return 'unknown';
  const headerSet = new Set((rows[0] || []).map((h) => normalizeHeaderKey(h)));

  const pessoalSignals = [
    'filiacao 1',
    'certidao',
    'telefone 1',
    'loc diferenciada',
    'ultima atualizacao',
    'educacenso',
    'cartao sus',
  ].filter((sig) => headerSet.has(sig)).length;

  const matriculaSignals = [
    'ano letivo',
    'codigo matricula aluno',
    'codigo escola',
    'dt inicio matricula',
    'numero classe',
    'numeroclasse',
    'escola',
    'situacao',
    'transporte homologado',
    'transportehomologado',
  ].filter((sig) => headerSet.has(sig)).length;

  if (matriculaSignals >= 3 && matriculaSignals >= pessoalSignals) {
    return 'dados_matricula';
  }
  if (pessoalSignals >= 2) {
    return 'dados_pessoais';
  }
  return 'unknown';
};

const createHeaderLookup = (headerRow: unknown[]) => {
  const indexByNormalized = new Map<string, number>();
  headerRow.forEach((h, idx) => {
    const norm = normalizeHeaderKey(h);
    if (norm && !indexByNormalized.has(norm)) {
      indexByNormalized.set(norm, idx);
    }
  });

  return (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = indexByNormalized.get(normalizeHeaderKey(alias));
      if (idx !== undefined) return idx;
    }
    return -1;
  };
};

const isTrueString = (val: string): boolean => {
  const up = val.trim().toUpperCase();
  return up === 'TRUE' || up === 'VERDADEIRO' || up === 'SIM' || up === 'S' || up === '1';
};

const isFalseString = (val: string): boolean => {
  const up = val.trim().toUpperCase();
  return up === 'FALSE' || up === 'FALSO' || up === 'NÃO' || up === 'NAO' || up === 'N' || up === '0';
};

/**
 * Processa a aba/CSV `Dados Pessoais` (58 colunas da SED), limpando artefatos de raspagem,
 * deduplicando RAs por `Última Atualização` mais recente e normalizando documentos/contatos/geocoordenadas.
 */
export const parseDadosPessoaisMatrix = (
  rows: unknown[][]
): CadastralParseSummary<ParsedDadosPessoaisRecord> => {
  const recordsByRa = new Map<string, ParsedDadosPessoaisRecord>();
  const recordsByName = new Map<string, ParsedDadosPessoaisRecord>();
  const artifactsDetected: string[] = [];

  if (!Array.isArray(rows) || rows.length < 2) {
    return {
      kind: 'dados_pessoais',
      totalRowsRead: 0,
      uniqueRecordsCount: 0,
      duplicateRowsMerged: 0,
      recordsByRa,
      recordsByName,
      artifactsDetected,
    };
  }

  const col = createHeaderLookup(rows[0] || []);
  const idxRa = col(['RA']);
  const idxNome = col(['Nome', 'Nome do Aluno', 'Estudante']);
  const idxNomeSocial = col(['Nome Social']);
  const idxNomeAfetivo = col(['Nome Afetivo']);
  const idxDtNasc = col(['Data de Nascimento']);
  const idxSexo = col(['Sexo', 'Gênero', 'Genero']);
  const idxRaca = col(['Raça/Cor', 'Raca/Cor']);
  const idxSangue = col(['Tipo Sanguíneo', 'Tipo Sanguineo']);
  const idxFil1 = col(['Filiação 1', 'Filiacao 1']);
  const idxFil2 = col(['Filiação 2', 'Filiacao 2']);
  const idxIrmaos = col(['Irmão(s)', 'Irmao(s)', 'Irmãos']);
  const idxCep = col(['CEP']);
  const idxLogr = col(['Logradouro']);
  const idxNum = col(['N. Residencia', 'Nº Residencia', 'N Residencia', 'Numero Residencia']);
  const idxComp = col(['Complemento']);
  const idxBairro = col(['Bairro']);
  const idxCidade = col(['Cidade']);
  const idxUf = col(['UF']);
  const idxZona = col(['Zona']);
  const idxLocDif = col(['Loc. Diferenciada', 'Loc Diferenciada', 'Localizacao Diferenciada']);
  const idxLat = col(['Latitude']);
  const idxLng = col(['Longitude']);
  const phoneColIndices = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    .map((n) => col([`Telefone ${n}`]))
    .filter((i) => i >= 0);
  const idxTelGenerico = col(['Telefones', 'Telefone']);
  const idxEmailGoogle = col(['E-Mail Google', 'Email Google']);
  const idxEmailMs = col(['E-Mail Microsoft', 'Email Microsoft']);
  const idxCpf = col(['CPF']);
  const idxRg = col(['RG']);
  const idxDtRg = col(['Data Emissão RG', 'Data Emissao RG']);
  const idxSus = col(['Cartão SUS', 'Cartao SUS']);
  const idxNis = col(['NIS']);
  const idxCertidao = col(['Certidão', 'Certidao']);
  const idxDtCertidao = col(['Data de emissão (Certidão)', 'Data de emissao (Certidao)']);
  const idxEducacenso = col(['Educacenso']);
  const idxNee = col(['NEE']);
  const idxMobRed = col(['Mobilidade Reduzida']);
  const idxCuidador = col(['Cuidador']);
  const idxProfSaude = col(['Profissional de Saúde', 'Profissional de Saude']);
  const idxNacion = col(['Nacionalidade']);
  const idxPaisOrig = col(['País de Origem', 'Pais de Origem']);
  const idxMunNasc = col(['Município de Nascimento', 'Municipio de Nascimento']);
  const idxEstrang = col(['Estrangeiro']);
  const idxRefug = col(['Refugiado']);
  const idxQuilombola = col(['Quilombola']);
  const idxSigilo = col(['Sigilo']);
  const idxBolsaFam = col(['Bolsa Família', 'Bolsa Familia']);
  const idxInternet = col(['Internet em Casa']);
  const idxSmart = col(['Smartphone Pessoal']);
  const idxDtAlt = col(['Data de Alteração', 'Data de Alteracao']);
  const idxUltAtu = col(['Última Atualização', 'Ultima Atualizacao']);

  const readCell = (r: unknown[], i: number): string =>
    i >= 0 ? cleanSedPlaceholder(r[i]) : '';

  // Verifica se as colunas booleanas da SED possuem variância real (TRUE e FALSE) ou se são artefato uniforme de raspagem
  const analyzeBooleanColumnVariance = (idx: number): { hasVariance: boolean; trueCount: number } => {
    if (idx < 0) return { hasVariance: false, trueCount: 0 };
    let trueCount = 0;
    let falseCount = 0;
    for (let i = 1; i < rows.length; i++) {
      const val = readCell(rows[i], idx);
      if (!val) continue;
      if (isTrueString(val)) trueCount++;
      else if (isFalseString(val)) falseCount++;
    }
    return {
      hasVariance: falseCount > 0,
      trueCount,
    };
  };

  const varMob = analyzeBooleanColumnVariance(idxMobRed);
  const varRefug = analyzeBooleanColumnVariance(idxRefug);
  const varQuil = analyzeBooleanColumnVariance(idxQuilombola);
  const varBolsa = analyzeBooleanColumnVariance(idxBolsaFam);
  const varInternet = analyzeBooleanColumnVariance(idxInternet);
  const varSmart = analyzeBooleanColumnVariance(idxSmart);
  const varSigilo = analyzeBooleanColumnVariance(idxSigilo);

  if (
    rows.length > 10 &&
    !varMob.hasVariance &&
    !varRefug.hasVariance &&
    !varQuil.hasVariance &&
    varMob.trueCount > Math.floor((rows.length - 1) * 0.5)
  ) {
    artifactsDetected.push(
      'Colunas booleanas padrão da SED (Mobilidade Reduzida / Refugiado / Quilombola / Bolsa Família) sem variância FALSE filtradas com segurança.'
    );
  }

  let totalRowsRead = 0;
  let duplicateRowsMerged = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length < 2) continue;

    const ra = readCell(r, idxRa);
    const raCanonical = normalizeRaCanonical(ra);
    const nome = readCell(r, idxNome);
    if (!raCanonical && !nome) continue;

    totalRowsRead++;

    const rawPhones = [
      ...phoneColIndices.map((idx) => r[idx]),
      ...(idxTelGenerico >= 0 ? [r[idxTelGenerico]] : []),
    ];
    const { phonesList, joined: telefones } = consolidateSedPhoneColumns(rawPhones);

    const parsedLat = normalizeSedCoordinate(readCell(r, idxLat), 'lat');
    const parsedLng = normalizeSedCoordinate(readCell(r, idxLng), 'lng');
    const locDif = readCell(r, idxLocDif);
    const nacionalidadeRaw = readCell(r, idxNacion);
    const paisOrigemRaw = readCell(r, idxPaisOrig);
    const nisRaw = readCell(r, idxNis);
    const neeRaw = readCell(r, idxNee);

    const resolveSafeFlag = (
      rawVal: string,
      hasVariance: boolean,
      corroborated: boolean
    ): string | undefined => {
      if (!rawVal) return undefined;
      if (hasVariance) {
        if (isTrueString(rawVal)) return 'SIM';
        if (isFalseString(rawVal)) return 'NÃO';
        return rawVal;
      }
      return corroborated ? 'SIM' : undefined;
    };

    const isForeignByOrigin =
      Boolean(paisOrigemRaw && !paisOrigemRaw.toUpperCase().includes('BRASIL')) ||
      Boolean(nacionalidadeRaw && !nacionalidadeRaw.toUpperCase().includes('BRASIL'));
    const isQuilombolaLoc = locDif.toLowerCase().includes('quilomb');
    const isMobilityNee = /mobilidade|cadeira|f[ií]sica|paralisia|motora/i.test(neeRaw);

    const mobilidadeReduzida = resolveSafeFlag(
      readCell(r, idxMobRed),
      varMob.hasVariance,
      isMobilityNee
    );
    const refugiado = resolveSafeFlag(readCell(r, idxRefug), varRefug.hasVariance, false);
    const quilombola = resolveSafeFlag(
      readCell(r, idxQuilombola),
      varQuil.hasVariance,
      isQuilombolaLoc
    );
    const sigilo = resolveSafeFlag(readCell(r, idxSigilo), varSigilo.hasVariance, false);
    const bolsaFamiliaSed = nisRaw
      ? 'SIM'
      : resolveSafeFlag(readCell(r, idxBolsaFam), varBolsa.hasVariance, false);
    const internetEmCasa = resolveSafeFlag(
      readCell(r, idxInternet),
      varInternet.hasVariance,
      false
    );
    const smartphonePessoal = resolveSafeFlag(
      readCell(r, idxSmart),
      varSmart.hasVariance,
      false
    );
    const estrangeiro =
      readCell(r, idxEstrang) || (isForeignByOrigin ? 'SIM' : undefined);

    const ultimaAtualizacaoSed = normalizeSedDate(readCell(r, idxUltAtu)) || undefined;
    const ultimaAtualizacaoMs = parseBrDateTimeToMs(ultimaAtualizacaoSed);

    const rec: ParsedDadosPessoaisRecord = {
      ra,
      raCanonical,
      nome: nome.toUpperCase(),
      nomeSocial: readCell(r, idxNomeSocial).toUpperCase() || undefined,
      nomeAfetivo: readCell(r, idxNomeAfetivo).toUpperCase() || undefined,
      dataNascimento: normalizeSedDateOnly(readCell(r, idxDtNasc)) || undefined,
      genero: normalizeSedGender(readCell(r, idxSexo)) || undefined,
      racaCor: readCell(r, idxRaca).toUpperCase() || undefined,
      tipoSanguineo: readCell(r, idxSangue).toUpperCase() || undefined,
      filiacao1: readCell(r, idxFil1).toUpperCase() || undefined,
      filiacao2: readCell(r, idxFil2).toUpperCase() || undefined,
      irmaosQtd: readCell(r, idxIrmaos) || undefined,
      cep: normalizeSedCep(readCell(r, idxCep)) || undefined,
      logradouro: readCell(r, idxLogr).toUpperCase() || undefined,
      numeroResidencia: readCell(r, idxNum) || undefined,
      complemento: readCell(r, idxComp).toUpperCase() || undefined,
      bairro: readCell(r, idxBairro).toUpperCase() || undefined,
      cidade: readCell(r, idxCidade).toUpperCase() || undefined,
      uf: readCell(r, idxUf).toUpperCase() || undefined,
      zonaResidencial: readCell(r, idxZona) || undefined,
      localizacaoDiferenciada:
        locDif && !locDif.toLowerCase().startsWith('não está em área') ? locDif : undefined,
      lat: parsedLat?.num,
      lng: parsedLng?.num,
      latitude: parsedLat?.str,
      longitude: parsedLng?.str,
      telefonesList: phonesList,
      telefones: telefones || undefined,
      emailGoogle: readCell(r, idxEmailGoogle) || undefined,
      emailMicrosoft: readCell(r, idxEmailMs) || undefined,
      cpf: readCell(r, idxCpf) || undefined,
      rg: readCell(r, idxRg) || undefined,
      dataEmissaoRg: normalizeSedDateOnly(readCell(r, idxDtRg)) || undefined,
      cartaoSus: readCell(r, idxSus) || undefined,
      nis: nisRaw || undefined,
      certidao: readCell(r, idxCertidao) || undefined,
      dataEmissaoCertidao: normalizeSedDateOnly(readCell(r, idxDtCertidao)) || undefined,
      educacenso: readCell(r, idxEducacenso) || undefined,
      nee: neeRaw || undefined,
      mobilidadeReduzida,
      cuidador: readCell(r, idxCuidador) || undefined,
      profissionalSaude: readCell(r, idxProfSaude) || undefined,
      nacionalidade: nacionalidadeRaw ? nacionalidadeRaw.toUpperCase() : undefined,
      paisOrigem: paisOrigemRaw ? paisOrigemRaw.toUpperCase() : undefined,
      municipioNascimento: readCell(r, idxMunNasc).toUpperCase() || undefined,
      estrangeiro,
      refugiado,
      quilombola,
      sigilo,
      bolsaFamiliaSed,
      internetEmCasa,
      smartphonePessoal,
      dataAlteracaoSed: normalizeSedDateOnly(readCell(r, idxDtAlt)) || undefined,
      ultimaAtualizacaoSed,
      ultimaAtualizacaoMs,
      populatedCount: 0,
    };

    rec.populatedCount = Object.entries(rec).filter(
      ([k, v]) =>
        k !== 'populatedCount' &&
        k !== 'ultimaAtualizacaoMs' &&
        k !== 'telefonesList' &&
        v !== undefined &&
        v !== ''
    ).length;

    const existing = raCanonical ? recordsByRa.get(raCanonical) : undefined;
    if (existing) {
      duplicateRowsMerged++;
      const preferNew =
        rec.ultimaAtualizacaoMs > existing.ultimaAtualizacaoMs ||
        (rec.ultimaAtualizacaoMs === existing.ultimaAtualizacaoMs &&
          rec.populatedCount >= existing.populatedCount);

      const primary = preferNew ? rec : existing;
      const secondary = preferNew ? existing : rec;

      // Mescla campos faltantes do registro duplicado mais antigo
      const merged: ParsedDadosPessoaisRecord = {
        ...secondary,
        ...primary,
        telefonesList:
          primary.telefonesList.length >= secondary.telefonesList.length
            ? primary.telefonesList
            : secondary.telefonesList,
        telefones: primary.telefones || secondary.telefones,
        lat: primary.lat ?? secondary.lat,
        lng: primary.lng ?? secondary.lng,
        latitude: primary.latitude || secondary.latitude,
        longitude: primary.longitude || secondary.longitude,
      };
      if (raCanonical) recordsByRa.set(raCanonical, merged);
      const normName = normalizeStudentNameMatch(merged.nome);
      if (normName) recordsByName.set(normName, merged);
    } else {
      if (raCanonical) recordsByRa.set(raCanonical, rec);
      const normName = normalizeStudentNameMatch(rec.nome);
      if (normName) recordsByName.set(normName, rec);
    }
  }

  return {
    kind: 'dados_pessoais',
    totalRowsRead,
    uniqueRecordsCount: recordsByRa.size || recordsByName.size,
    duplicateRowsMerged,
    recordsByRa,
    recordsByName,
    artifactsDetected,
  };
};

const isInformationalRouteNoise = (raw: string): boolean => {
  const lower = raw.toLowerCase();
  return (
    lower.includes('na fila de geração') ||
    lower.includes('na fila de geracao') ||
    lower.includes('dados inválidos') ||
    lower.includes('dados invalidos')
  );
};

const shortenSchoolName = (name: string): string =>
  name
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Processa a aba/CSV `Dados de Matrícula` (35 colunas longitudinais por RA/Ano/Classe),
 * derivando automaticamente `procedenciaEscolar`, histórico completo, código de matrícula e transporte.
 */
export const parseDadosMatriculaMatrix = (
  rows: unknown[][]
): CadastralParseSummary<ParsedDadosMatriculaSummary> => {
  const recordsByRa = new Map<string, ParsedDadosMatriculaSummary>();
  const recordsByName = new Map<string, ParsedDadosMatriculaSummary>();
  const artifactsDetected: string[] = [];

  if (!Array.isArray(rows) || rows.length < 2) {
    return {
      kind: 'dados_matricula',
      totalRowsRead: 0,
      uniqueRecordsCount: 0,
      duplicateRowsMerged: 0,
      recordsByRa,
      recordsByName,
      artifactsDetected,
    };
  }

  const col = createHeaderLookup(rows[0] || []);
  const idxRa = col(['RA']);
  const idxNome = col(['Nome do Aluno', 'Nome', 'Estudante']);
  const idxAno = col(['Ano Letivo']);
  const idxBarreira = col(['Barreira']);
  const idxBoletim = col(['Boletim']);
  const idxCodMat = col(['Codigo Matrícula Aluno', 'Codigo Matricula Aluno']);
  const idxCodAluno = col(['CodigoAluno', 'Codigo Aluno']);
  const idxCodTransp = col(['CodigoAlunoTransporte', 'Codigo Aluno Transporte']);
  const idxCompat = col(['Compatibilizado']);
  const idxCompRes = col(['ComprovanteResidencial', 'Comprovante Residencial']);
  const idxCodEscola = col(['Código Escola', 'Codigo Escola']);
  const idxDefic = col(['Deficiente']);
  const idxDist = col(['Distância', 'Distancia']);
  const idxDtFim = col(['Dt Fim Matrícula', 'Dt Fim Matricula']);
  const idxDtIni = col(['Dt Início Matrícula', 'Dt Inicio Matricula']);
  const idxEscola = col(['Escola']);
  const idxExecTransp = col(['ExecutorTransporte', 'Executor Transporte']);
  const idxHab = col(['Hab.', 'Hab']);
  const idxJustComp = col(['JustificativaFaltaComprovante', 'Justificativa Falta Comprovante']);
  const idxMunEsc = col(['Município Escola', 'Municipio Escola']);
  const idxDir = col(['Nome Diretoria']);
  const idxChamada = col(['Nr Chamada']);
  const idxNrClasse = col(['Nr Classe']);
  const idxNumeroClasse = col(['NumeroClasse', 'Numero Classe']);
  const idxRede = col(['Rede de Ensino']);
  const idxRend = col(['Rendimento']);
  const idxRota = col(['Rota do Aluno']);
  const idxSituacao = col(['Situação', 'Situacao']);
  const idxStatusTransp = col(['StatusTransporte', 'Status Transporte']);
  const idxSerie = col(['Série/Termo', 'Serie/Termo']);
  const idxTipoEnsino = col(['Tipo Ensino']);
  const idxTranspHomol = col(['TransporteHomologado', 'Transporte Homologado']);
  const idxTurma = col(['Turma']);
  const idxTurno = col(['Turno']);
  const idxZona = col(['Zona']);

  const readCell = (r: unknown[], i: number): string =>
    i >= 0 ? cleanSedPlaceholder(r[i]) : '';

  const groupedRaw = new Map<string, ParsedMatriculaEntry[]>();
  let totalRowsRead = 0;
  let duplicateRowsMerged = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length < 3) continue;

    const ra = readCell(r, idxRa);
    const raCanonical = normalizeRaCanonical(ra);
    const nome = readCell(r, idxNome);
    if (!raCanonical && !nome) continue;

    totalRowsRead++;
    const anoLetivo = parseInt(readCell(r, idxAno), 10) || 0;
    const codigoEscola = readCell(r, idxCodEscola);
    const numeroClasseSed = readCell(r, idxNumeroClasse) || readCell(r, idxNrClasse);
    const codigoMatriculaAluno = readCell(r, idxCodMat);
    const escola = readCell(r, idxEscola).toUpperCase();

    const entry: ParsedMatriculaEntry = {
      ra,
      raCanonical,
      nome: nome.toUpperCase(),
      anoLetivo,
      barreira: readCell(r, idxBarreira) || undefined,
      boletim: readCell(r, idxBoletim) || undefined,
      codigoMatriculaAluno: codigoMatriculaAluno || undefined,
      codigoAlunoSed: readCell(r, idxCodAluno) || undefined,
      codigoAlunoTransporte: readCell(r, idxCodTransp) || undefined,
      compatibilizado: readCell(r, idxCompat) || undefined,
      comprovanteResidencial: readCell(r, idxCompRes) || undefined,
      codigoEscola,
      deficiente: readCell(r, idxDefic) || undefined,
      distanciaEscola: readCell(r, idxDist) || undefined,
      dtFimMatricula: normalizeSedDateOnly(readCell(r, idxDtFim)) || undefined,
      dtInicioMatricula: normalizeSedDateOnly(readCell(r, idxDtIni)) || undefined,
      escola,
      executorTransporte: readCell(r, idxExecTransp) || undefined,
      habilitadoTransporte: readCell(r, idxHab) || undefined,
      justificativaFaltaComprovante: readCell(r, idxJustComp) || undefined,
      municipioEscola: readCell(r, idxMunEsc).toUpperCase() || undefined,
      nomeDiretoria: readCell(r, idxDir).toUpperCase() || undefined,
      nrChamada: readCell(r, idxChamada) || undefined,
      nrClasse: readCell(r, idxNrClasse) || undefined,
      numeroClasseSed: numeroClasseSed || undefined,
      redeEnsino: readCell(r, idxRede).toUpperCase() || undefined,
      rendimento: readCell(r, idxRend) || undefined,
      rotaAluno: readCell(r, idxRota) || undefined,
      situacao: readCell(r, idxSituacao) || undefined,
      statusTransporte: readCell(r, idxStatusTransp) || undefined,
      serieTermo: readCell(r, idxSerie) || undefined,
      tipoEnsino: readCell(r, idxTipoEnsino) || undefined,
      transporteHomologado: readCell(r, idxTranspHomol) || undefined,
      turma: readCell(r, idxTurma).toUpperCase() || undefined,
      turno: readCell(r, idxTurno) || undefined,
      zona: readCell(r, idxZona) || undefined,
    };

    const groupKey = raCanonical || `NAME:${normalizeStudentNameMatch(nome)}`;
    const list = groupedRaw.get(groupKey) || [];

    // Deduplica linhas idênticas (ex: duplicata SED diferindo apenas em Rendimento 'nan' vs vazio)
    const dedupIdx = list.findIndex(
      (e) =>
        e.anoLetivo === entry.anoLetivo &&
        (e.numeroClasseSed || e.codigoMatriculaAluno || '') ===
          (entry.numeroClasseSed || entry.codigoMatriculaAluno || '') &&
        (e.codigoEscola || e.escola) === (entry.codigoEscola || entry.escola)
    );

    if (dedupIdx >= 0) {
      duplicateRowsMerged++;
      const prev = list[dedupIdx];
      list[dedupIdx] = {
        ...prev,
        ...entry,
        rendimento: entry.rendimento || prev.rendimento,
        deficiente: entry.deficiente || prev.deficiente,
        rotaAluno: entry.rotaAluno || prev.rotaAluno,
        distanciaEscola: entry.distanciaEscola || prev.distanciaEscola,
      };
    } else {
      list.push(entry);
    }

    groupedRaw.set(groupKey, list);
  }

  if (duplicateRowsMerged > 0) {
    artifactsDetected.push(
      `${duplicateRowsMerged} linha(s) duplicada(s) de matrícula (mesmo RA/Ano/Classe) consolidada(s).`
    );
  }

  const isCandelarioEntry = (e: ParsedMatriculaEntry): boolean =>
    e.codigoEscola === EMEB_CANDELARIO_SCHOOL_CODE ||
    e.escola.includes('JOAQUIM CANDELARIO');

  groupedRaw.forEach((rawEntries) => {
    const entries = [...rawEntries].sort((a, b) => {
      if (a.anoLetivo !== b.anoLetivo) return a.anoLetivo - b.anoLetivo;
      const msA = parseBrDateTimeToMs(a.dtInicioMatricula);
      const msB = parseBrDateTimeToMs(b.dtInicioMatricula);
      return msA - msB;
    });

    const candEntries = entries.filter(isCandelarioEntry);
    const activeCand = [...candEntries]
      .reverse()
      .find((e) => (e.situacao || '').toUpperCase().includes('ATIV'));
    const latestCand = candEntries.length > 0 ? candEntries[candEntries.length - 1] : undefined;
    const activeOverall = [...entries]
      .reverse()
      .find((e) => (e.situacao || '').toUpperCase().includes('ATIV'));
    const activeOrLatest =
      activeCand || latestCand || activeOverall || entries[entries.length - 1];

    // Procedência Escolar: última escola diferente do Candelário antes da matrícula atual
    const priorExternal = entries.filter((e) => {
      if (isCandelarioEntry(e)) return false;
      if (!activeOrLatest) return true;
      return e.anoLetivo <= activeOrLatest.anoLetivo;
    });

    let procedenciaEscolar: string | undefined;
    if (priorExternal.length > 0) {
      const lastPrev = priorExternal[priorExternal.length - 1];
      const periodText =
        lastPrev.dtInicioMatricula && lastPrev.dtFimMatricula
          ? ` (${lastPrev.anoLetivo} · ${lastPrev.dtInicioMatricula} a ${lastPrev.dtFimMatricula})`
          : ` (${lastPrev.anoLetivo})`;
      procedenciaEscolar = `${shortenSchoolName(lastPrev.escola)}${periodText}`;
    }

    const historicoLines = entries.map((e) => {
      const sitShort = (e.situacao || '').replace(/\(Conversão do Abandono\)/i, '(Transf.)').trim();
      return `${e.anoLetivo}: ${shortenSchoolName(e.escola)}${e.turma ? ` [${e.turma}]` : ''}${
        sitShort ? ` (${sitShort})` : ''
      }`;
    });

    const cleanDist =
      activeOrLatest?.distanciaEscola && !isInformationalRouteNoise(activeOrLatest.distanciaEscola)
        ? activeOrLatest.distanciaEscola
        : undefined;

    const rotaCandidates = [
      activeOrLatest?.rotaAluno,
      ...candEntries.map((c) => c.rotaAluno),
    ].filter((v): v is string => Boolean(v && !isInformationalRouteNoise(v)));

    const isTransferredSituacao = Boolean(
      activeOrLatest?.situacao &&
        /transf|bxtr|reman|abandono|cessad/i.test(activeOrLatest.situacao)
    );

    const anyDeficienteTrue = entries.some(
      (e) => (e.deficiente || '').toLowerCase() === 'true'
    );

    const ra = activeOrLatest?.ra || entries[0]?.ra || '';
    const raCanonical = activeOrLatest?.raCanonical || entries[0]?.raCanonical || '';
    const nome = activeOrLatest?.nome || entries[0]?.nome || '';

    const summary: ParsedDadosMatriculaSummary = {
      ra,
      raCanonical,
      nome,
      entries,
      activeOrLatestEntry: activeOrLatest,
      procedenciaEscolar,
      dataMatriculaSed: activeOrLatest?.dtInicioMatricula || undefined,
      dataMovimentacao: isTransferredSituacao ? activeOrLatest?.dtFimMatricula : undefined,
      situacao: activeOrLatest?.situacao || undefined,
      codigoMatriculaAluno: activeOrLatest?.codigoMatriculaAluno,
      codigoAlunoSed:
        activeOrLatest?.codigoAlunoSed && !/^(sim|nao|não)$/i.test(activeOrLatest.codigoAlunoSed)
          ? activeOrLatest.codigoAlunoSed
          : undefined,
      numeroClasseSed: activeOrLatest?.numeroClasseSed,
      distanciaEscola: cleanDist,
      statusTransporte: activeOrLatest?.statusTransporte,
      transporteHomologado:
        activeOrLatest?.transporteHomologado === 'true'
          ? 'SIM'
          : activeOrLatest?.transporteHomologado === 'false'
          ? 'NÃO'
          : activeOrLatest?.transporteHomologado,
      executorTransporte:
        activeOrLatest?.executorTransporte && activeOrLatest.executorTransporte !== '0'
          ? activeOrLatest.executorTransporte
          : undefined,
      rotaOnibus: rotaCandidates[0],
      barreira:
        activeOrLatest?.barreira && activeOrLatest.barreira.toLowerCase() !== 'não'
          ? activeOrLatest.barreira
          : activeOrLatest?.barreira,
      comprovanteResidencial:
        activeOrLatest?.comprovanteResidencial && activeOrLatest.comprovanteResidencial !== '0'
          ? activeOrLatest.comprovanteResidencial
          : undefined,
      deficienteFlag: anyDeficienteTrue,
      historicoMatriculasResumo: historicoLines.join(' · '),
      dadosMatriculasAnoLetivo: activeOrLatest?.anoLetivo ? String(activeOrLatest.anoLetivo) : undefined,
    };

    if (raCanonical) recordsByRa.set(raCanonical, summary);
    const normName = normalizeStudentNameMatch(nome);
    if (normName) recordsByName.set(normName, summary);
  });

  return {
    kind: 'dados_matricula',
    totalRowsRead,
    uniqueRecordsCount: recordsByRa.size || recordsByName.size,
    duplicateRowsMerged,
    recordsByRa,
    recordsByName,
    artifactsDetected,
  };
};

const isWeakDefaultValue = (field: keyof Student, currentVal: unknown): boolean => {
  const str = String(currentVal ?? '').trim();
  if (!str || str === '—' || str === '-') return true;
  if (field === 'cep' && (str === '13.214-000' || str === '13214-000' || str.length < 8)) {
    return true;
  }
  if (field === 'dataMatriculaSed' && str === '10/02/2027') return true;
  if (field === 'municipioNascimento' && str === 'JUNDIAI - SP') return true;
  if (field === 'situacao' && str.toUpperCase() === 'ATIVO') return false;
  return false;
};

/**
 * Integra os registros deduplicados de `Dados Pessoais` e `Dados de Matrícula`
 * às turmas e estudantes existentes no app, casando por RA (e nome único como fallback).
 */
export const mergeCadastralDataIntoClasses = (
  classes: ClassGroup[],
  pessoais?: CadastralParseSummary<ParsedDadosPessoaisRecord> | null,
  matriculas?: CadastralParseSummary<ParsedDadosMatriculaSummary> | null,
  options?: { mode?: CadastralMergeMode }
): { updatedClasses: ClassGroup[]; stats: CadastralMergeStats } => {
  const mode: CadastralMergeMode = options?.mode || 'fill_missing';
  const nowMs = Date.now();

  // Contagem de nomes na escola inteira para só usar fallback por nome quando for único
  const nameFrequency = new Map<string, number>();
  classes.forEach((cls) => {
    cls.students.forEach((st) => {
      const k = normalizeStudentNameMatch(st.estudante || st.name);
      if (k) nameFrequency.set(k, (nameFrequency.get(k) || 0) + 1);
    });
  });

  const matchedPessoaisKeys = new Set<string>();
  const matchedMatriculaKeys = new Set<string>();

  const stats: CadastralMergeStats = {
    totalStudentsInClasses: 0,
    matchedByRa: 0,
    matchedByName: 0,
    unmatchedStudentsInClasses: 0,
    studentsUpdated: 0,
    fieldsUpdatedCount: 0,
    procedenciasDerivedCount: 0,
    telefonesEnrichedCount: 0,
    coordinatesFixedCount: 0,
    unmatchedPessoaisCount: 0,
    unmatchedMatriculasCount: 0,
    sampleUnmatchedPessoais: [],
    sampleChanges: [],
  };

  type StudentStringKey = {
    [K in keyof Student]-?: Student[K] extends string | undefined ? K : never;
  }[keyof Student];

  const pickNextValue = (
    field: StudentStringKey,
    currentVal: string,
    incomingVal: string
  ): string => {
    if (!incomingVal) return currentVal;
    if (mode === 'overwrite_sed') return incomingVal;
    return isWeakDefaultValue(field, currentVal) ? incomingVal : currentVal;
  };

  const updatedClasses = classes.map((cls) => {
    let classTouched = false;

    const nextStudents = cls.students.map((st) => {
      stats.totalStudentsInClasses++;
      const raKey = normalizeRaCanonical(st.ra);
      const nameKey = normalizeStudentNameMatch(st.estudante || st.name);
      const isUniqueName = Boolean(nameKey && (nameFrequency.get(nameKey) || 0) === 1);

      let pRec: ParsedDadosPessoaisRecord | undefined;
      let mRec: ParsedDadosMatriculaSummary | undefined;
      let matchedVia: 'ra' | 'name' | null = null;

      if (raKey) {
        pRec = pessoais?.recordsByRa.get(raKey);
        mRec = matriculas?.recordsByRa.get(raKey);
        if (pRec || mRec) matchedVia = 'ra';
      }

      if (!matchedVia && isUniqueName) {
        if (!pRec) pRec = pessoais?.recordsByName.get(nameKey);
        if (!mRec) mRec = matriculas?.recordsByName.get(nameKey);
        if (pRec || mRec) matchedVia = 'name';
      }

      if (!pRec && !mRec) {
        stats.unmatchedStudentsInClasses++;
        return st;
      }

      if (matchedVia === 'ra') stats.matchedByRa++;
      else stats.matchedByName++;

      if (pRec) matchedPessoaisKeys.add(pRec.raCanonical || normalizeStudentNameMatch(pRec.nome));
      if (mRec) matchedMatriculaKeys.add(mRec.raCanonical || normalizeStudentNameMatch(mRec.nome));

      const next: Student = { ...st };
      const changedFields: string[] = [];

      const applyField = (field: StudentStringKey, incoming: string | undefined) => {
        if (incoming === undefined || incoming === '') return;
        const currentVal = typeof next[field] === 'string' ? (next[field] as string) : '';
        const nextVal = pickNextValue(field, currentVal, incoming);
        if (nextVal !== currentVal) {
          (next as unknown as Record<string, unknown>)[field] = nextVal;
          changedFields.push(String(field));
        }
      };

      if (pRec) {
        applyField('nomeSocial', pRec.nomeSocial);
        applyField('nomeAfetivo', pRec.nomeAfetivo);
        applyField('dataNascimento', pRec.dataNascimento);
        applyField('genero', pRec.genero);
        applyField('racaCor', pRec.racaCor);
        applyField('tipoSanguineo', pRec.tipoSanguineo);
        applyField('filiacao1', pRec.filiacao1);
        applyField('filiacao2', pRec.filiacao2);
        applyField('irmaosQtd', pRec.irmaosQtd);
        applyField('cep', pRec.cep);
        applyField('logradouro', pRec.logradouro);
        applyField('numeroResidencia', pRec.numeroResidencia);
        applyField('complemento', pRec.complemento);
        applyField('bairro', pRec.bairro);
        applyField('cidade', pRec.cidade);
        applyField('uf', pRec.uf);
        applyField('zonaResidencial', pRec.zonaResidencial);
        applyField('localizacaoDiferenciada', pRec.localizacaoDiferenciada);

        if (pRec.lat !== undefined && pRec.lng !== undefined) {
          const hadLat = next.lat !== undefined && next.lng !== undefined;
          if (!hadLat || mode === 'overwrite_sed') {
            if (next.lat !== pRec.lat || next.lng !== pRec.lng) {
              next.lat = pRec.lat;
              next.lng = pRec.lng;
              next.latitude = pRec.latitude;
              next.longitude = pRec.longitude;
              changedFields.push('coordenadas');
              stats.coordinatesFixedCount++;
            }
          }
        }

        if (pRec.telefones) {
          const prevPhones = (next.telefones || next.guardianPhone || '').trim();
          if (!prevPhones || mode === 'overwrite_sed') {
            if (next.telefones !== pRec.telefones) {
              next.telefones = pRec.telefones;
              next.guardianPhone = pRec.telefones;
              changedFields.push('telefones');
              stats.telefonesEnrichedCount++;
            }
          } else {
            // Acrescenta números novos da SED que ainda não constam no telefone atual
            const { joined: mergedPhones } = consolidateSedPhoneColumns([
              prevPhones,
              ...pRec.telefonesList,
            ]);
            if (mergedPhones && mergedPhones !== prevPhones) {
              next.telefones = mergedPhones;
              next.guardianPhone = mergedPhones;
              changedFields.push('telefones');
              stats.telefonesEnrichedCount++;
            }
          }
        }

        applyField('emailGoogle', pRec.emailGoogle);
        applyField('emailMicrosoft', pRec.emailMicrosoft);
        applyField('cpf', pRec.cpf);
        applyField('rg', pRec.rg);
        applyField('dataEmissaoRg', pRec.dataEmissaoRg);
        applyField('cartaoSus', pRec.cartaoSus);
        applyField('nis', pRec.nis);
        applyField('certidao', pRec.certidao);
        applyField('dataEmissaoCertidao', pRec.dataEmissaoCertidao);
        applyField('educacenso', pRec.educacenso);
        applyField('nee', pRec.nee);
        if (pRec.nee && !cleanSedPlaceholder(next.deficiencia)) {
          applyField('deficiencia', pRec.nee);
        }
        applyField('mobilidadeReduzida', pRec.mobilidadeReduzida);
        applyField('cuidador', pRec.cuidador);
        applyField('profissionalSaude', pRec.profissionalSaude);
        applyField('nacionalidade', pRec.nacionalidade);
        applyField('paisOrigem', pRec.paisOrigem);
        applyField('municipioNascimento', pRec.municipioNascimento);
        applyField('estrangeiro', pRec.estrangeiro);
        applyField('refugiado', pRec.refugiado);
        applyField('quilombola', pRec.quilombola);
        applyField('sigilo', pRec.sigilo);
        applyField('bolsaFamiliaSed', pRec.bolsaFamiliaSed);
        applyField('internetEmCasa', pRec.internetEmCasa);
        applyField('smartphonePessoal', pRec.smartphonePessoal);
        applyField('dataAlteracaoSed', pRec.dataAlteracaoSed);
        applyField('ultimaAtualizacaoSed', pRec.ultimaAtualizacaoSed);

        if (next.filiacao1 && !next.guardianName) {
          next.guardianName = next.filiacao1;
        }
      }

      if (mRec) {
        const hadProcedencia = Boolean(cleanSedPlaceholder(next.procedenciaEscolar));
        applyField('procedenciaEscolar', mRec.procedenciaEscolar);
        if (!hadProcedencia && next.procedenciaEscolar) {
          stats.procedenciasDerivedCount++;
        }

        applyField('dataMatriculaSed', mRec.dataMatriculaSed);
        applyField('dataMovimentacao', mRec.dataMovimentacao);
        applyField('codigoMatriculaAluno', mRec.codigoMatriculaAluno);
        applyField('codigoAlunoSed', mRec.codigoAlunoSed);
        applyField('numeroClasseSed', mRec.numeroClasseSed);
        applyField('distanciaEscola', mRec.distanciaEscola);
        applyField('statusTransporte', mRec.statusTransporte);
        applyField('transporteHomologado', mRec.transporteHomologado);
        applyField('executorTransporte', mRec.executorTransporte);
        applyField('rotaOnibus', mRec.rotaOnibus);
        applyField('barreira', mRec.barreira);
        applyField('comprovanteResidencial', mRec.comprovanteResidencial);
        applyField('historicoMatriculasResumo', mRec.historicoMatriculasResumo);
        applyField('dadosMatriculasAnoLetivo', mRec.dadosMatriculasAnoLetivo);

        if (
          mRec.deficienteFlag &&
          !cleanSedPlaceholder(next.deficiencia) &&
          !cleanSedPlaceholder(next.nee)
        ) {
          applyField('deficiencia', 'Sim (Censo / Matrícula SED)');
        }
      }

      if (changedFields.length > 0) {
        next.updatedAtMs = Math.max(next.updatedAtMs || 0, nowMs);
        classTouched = true;
        stats.studentsUpdated++;
        stats.fieldsUpdatedCount += changedFields.length;
        if (stats.sampleChanges.length < 25) {
          stats.sampleChanges.push({
            studentName: next.name,
            ra: next.ra || pRec?.ra || mRec?.ra || '',
            className: cls.name,
            updatedFields: changedFields,
          });
        }
      }

      return next;
    });

    if (!classTouched) return cls;
    return {
      ...cls,
      updatedAtMs: Math.max(cls.updatedAtMs || 0, nowMs),
      students: nextStudents,
    };
  });

  if (pessoais) {
    pessoais.recordsByRa.forEach((rec) => {
      const k = rec.raCanonical || normalizeStudentNameMatch(rec.nome);
      if (!matchedPessoaisKeys.has(k)) {
        stats.unmatchedPessoaisCount++;
        if (stats.sampleUnmatchedPessoais.length < 15) {
          stats.sampleUnmatchedPessoais.push({ ra: rec.ra, nome: rec.nome });
        }
      }
    });
  }

  if (matriculas) {
    matriculas.recordsByRa.forEach((rec) => {
      const k = rec.raCanonical || normalizeStudentNameMatch(rec.nome);
      if (!matchedMatriculaKeys.has(k)) {
        stats.unmatchedMatriculasCount++;
      }
    });
  }

  return { updatedClasses, stats };
};
