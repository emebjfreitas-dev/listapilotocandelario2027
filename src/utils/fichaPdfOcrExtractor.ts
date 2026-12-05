import type { Student } from '../types';

export interface ExtractedFichaField {
  key: keyof Student;
  label: string;
  extractedValue: string;
  currentValue: string;
  confidence: 'alta' | 'media';
  alreadyMatches: boolean;
}

export interface FichaOcrExtractionResult {
  method: 'pdf_text' | 'ocr_local';
  pagesProcessed: number;
  totalPages: number;
  rawText: string;
  fields: ExtractedFichaField[];
  elapsedMs: number;
}

export interface FichaOcrProgressInfo {
  stage: string;
  progressPct: number;
}

export const CORE_FICHA_FIELD_DEFS: Array<{ key: keyof Student; label: string }> = [
  { key: 'dataNascimento', label: 'Data de Nascimento' },
  { key: 'cartaoSus', label: 'Cartão SUS' },
  { key: 'cpf', label: 'CPF do Estudante' },
  { key: 'rg', label: 'RG do Estudante' },
  { key: 'nis', label: 'NIS (Bolsa Família)' },
  { key: 'ra', label: 'RA (Registro do Aluno)' },
  { key: 'digRa', label: 'Dígito do RA' },
  { key: 'racaCor', label: 'Raça / Cor' },
  { key: 'filiacao1', label: 'Mãe / Filiação 1' },
  { key: 'filiacao2', label: 'Pai / Filiação 2' },
  { key: 'telefones', label: 'Telefones / WhatsApp' },
  { key: 'cep', label: 'CEP' },
  { key: 'logradouro', label: 'Endereço (Logradouro)' },
  { key: 'numeroResidencia', label: 'Número' },
  { key: 'complemento', label: 'Complemento' },
  { key: 'bairro', label: 'Bairro' },
  { key: 'cidade', label: 'Cidade' },
  { key: 'tipoSanguineo', label: 'Tipo Sanguíneo' },
  { key: 'deficiencia', label: 'Deficiência / AEE' },
];

const MAX_PAGES_TO_SCAN = 3;
const MIN_NATIVE_TEXT_ALNUM_CHARS = 55;

function sanitizeExtractedValue(value: string, maxLen = 160): string {
  return value
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeForCompare(value?: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function isValidBrazilianCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits)) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let rev = 11 - (sum % 11);
  if (rev >= 10) rev = 0;
  if (rev !== Number(digits[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  rev = 11 - (sum % 11);
  if (rev >= 10) rev = 0;
  return rev === Number(digits[10]);
}

function formatCpf(digits: string): string {
  if (digits.length !== 11) return digits;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

function formatCep(digits: string): string {
  if (digits.length !== 8) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5, 8)}`;
}

function formatBrazilianPhone(rawDigits: string): string {
  let d = rawDigits.replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    d = d.slice(2);
  }
  if (d.length === 8 || d.length === 9) {
    d = `11${d}`;
  }
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7, 11)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6, 10)}`;
  }
  return '';
}

/**
 * Aplica máscara inteligente ao digitar campos numéricos manualmente no painel OCR lado a lado
 * sem bloquear backspace/edição livre.
 */
export function formatFichaFieldInput(
  key: keyof Student,
  nextValue: string,
  prevValue = ''
): string {
  // Não interfere quando o usuário está apagando caracteres
  if (nextValue.length < prevValue.length) {
    return nextValue;
  }

  if (key === 'dataNascimento') {
    if (!/^[\d/.\-\s]*$/.test(nextValue)) return nextValue;
    const d = nextValue.replace(/\D/g, '').slice(0, 8);
    if (d.length <= 2) return d;
    if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
    return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4, 8)}`;
  }

  if (key === 'cartaoSus') {
    if (!/^[\d\s.-]*$/.test(nextValue)) return nextValue;
    const d = nextValue.replace(/\D/g, '').slice(0, 15);
    const parts = [d.slice(0, 3), d.slice(3, 7), d.slice(7, 11), d.slice(11, 15)].filter(Boolean);
    return parts.join(' ');
  }

  if (key === 'cep') {
    if (!/^[\d.-]*$/.test(nextValue)) return nextValue;
    const d = nextValue.replace(/\D/g, '').slice(0, 8);
    if (d.length <= 5) return d;
    return `${d.slice(0, 5)}-${d.slice(5, 8)}`;
  }

  if (key === 'cpf') {
    if (!/^[\d.\-\s]*$/.test(nextValue)) return nextValue;
    const d = nextValue.replace(/\D/g, '').slice(0, 11);
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
    if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9, 11)}`;
  }

  if (key === 'telefones') {
    // Formata automaticamente quando o usuário digita apenas um número contínuo sem separador "/"
    if (!nextValue.includes('/') && !nextValue.includes(',') && /^[\d()\s-]*$/.test(nextValue)) {
      const d = nextValue.replace(/\D/g, '').slice(0, 11);
      if (d.length === 0) return nextValue;
      if (d.length <= 4) return d;
      if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4, 8)}`;
      if (d.length === 9) return `${d.slice(0, 5)}-${d.slice(5, 9)}`;
      if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6, 10)}`;
      if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7, 11)}`;
    }
    return nextValue;
  }

  return nextValue;
}

function cleanPersonOrFieldCapture(raw: string): string {
  const stopTokens =
    /\b(?:CPF|RG|RA|NIS|SUS|CNS|CADASTRO\s+SUS|CEP|COMPLEMENTO|TEL(?:EFONE)?|CEL(?:ULAR)?|WHATS(?:APP)?|CONTATO|RESPONS[AÁ]VEL|COM\s+QUEM\s+MORA|ENDERE[CÇ]O|N[UÚ]MERO|BAIRRO|CIDADE|MUNIC[IÍ]PIO|UF|ESTADO|DATA\s+DE\s+NASC|NASCIMENTO|E-?MAIL|PROFISS[AÃ]O|LOCAL\s+DE\s+TRABALHO)\b\s*[:\-]?/i;
  const cutIdx = raw.search(stopTokens);
  const clipped = cutIdx > 2 ? raw.slice(0, cutIdx) : raw;
  return sanitizeExtractedValue(
    clipped.replace(/^[\s:\-|•.]+/, '').replace(/[\s:\-|•,;]+$/, ''),
    120
  );
}

const PERSON_NOISE_WORDS = new Set([
  'SEES',
  'ORAS',
  'HORAS',
  'TRABALHO',
  'PROFISSAO',
  'TELEFONE',
  'CONTATO',
  'ENDERECO',
  'COMPLEMENTO',
  'CONVENIO',
  'MEDICO',
  'PROGRAMA',
  'BOLSA',
  'FAMILIA',
  'AUTORIZACAO',
  'AUTORIZACOES',
  'POSTINHO',
  'SAUDE',
  'CADASTRO',
  'RESPONSAVEL',
  'NAO',
  'CONSTA',
  'DECLARADO',
  'INFORMADO',
  'EMEB',
  'JUNDIAI',
]);

function isLikelyRealPersonName(cleaned: string): boolean {
  if (!cleaned || cleaned.length < 6) return false;
  // Nomes de pessoas não contêm parênteses, colchetes, barras ou dígitos
  if (/[()\[\]{}=/\\0-9@#$%*]/.test(cleaned)) return false;
  // Pontuação solta como "AURA CAPO . ATENA" indica ruído de leitura cursiva
  if (/\s\.\s/.test(cleaned) || cleaned.startsWith('.')) return false;

  const normalized = cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return false;

  // Pelo menos 2 palavras reais (>= 3 letras) e sem maioria de letras isoladas ("N AS")
  const realWords = tokens.filter((t) => /^[A-Z]{3,}$/.test(t));
  const singleLetters = tokens.filter((t) => /^[A-Z]\.?$/.test(t));
  if (realWords.length < 2) return false;
  if (singleLetters.length >= 2) return false;
  if (tokens.some((t) => PERSON_NOISE_WORDS.has(t.replace(/\.$/, '')))) return false;

  return true;
}

function getCurrentFieldString(student: Student | null | undefined, key: keyof Student): string {
  if (!student) return '';
  if (key === 'filiacao1') {
    return sanitizeExtractedValue(String(student.filiacao1 || student.guardianName || ''), 160);
  }
  if (key === 'telefones') {
    return sanitizeExtractedValue(String(student.telefones || student.guardianPhone || ''), 160);
  }
  const val = student[key];
  if (val === undefined || val === null) return '';
  return sanitizeExtractedValue(String(val), 160);
}

/**
 * Interpreta texto extraído (nativo de PDF ou OCR local) da Ficha Informativa do Estudante
 * retornando candidatos estruturados prontos para conferência humana antes de salvar.
 */
export function parseFichaInformativaText(
  rawText: string,
  currentStudent?: Student | null
): ExtractedFichaField[] {
  const normalizedText = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalizedText
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const fields: ExtractedFichaField[] = [];
  const seenKeys = new Set<keyof Student>();

  const pushField = (
    key: keyof Student,
    label: string,
    rawVal: string,
    confidence: 'alta' | 'media'
  ) => {
    const cleanVal = sanitizeExtractedValue(rawVal, 150);
    if (!cleanVal || seenKeys.has(key)) return;
    seenKeys.add(key);
    const currentValue = getCurrentFieldString(currentStudent, key);
    const alreadyMatches =
      Boolean(currentValue) &&
      normalizeForCompare(currentValue) === normalizeForCompare(cleanVal);
    fields.push({
      key,
      label,
      extractedValue: cleanVal,
      currentValue,
      confidence,
      alreadyMatches,
    });
  };

  // 1. CPF (preferência para rótulo explícito + validação mod-11)
  const cpfMatches: Array<{ formatted: string; valid: boolean; labeled: boolean }> = [];
  const labeledCpfRegex = /\bCPF(?:\s+DO\s+(?:ALUNO|ESTUDANTE|CRIAN[CÇ]A))?\s*[:\-]?\s*([0-9.\s-]{11,16})/gi;
  let m: RegExpExecArray | null;
  while ((m = labeledCpfRegex.exec(normalizedText)) !== null) {
    const digits = m[1].replace(/\D/g, '');
    if (digits.length === 11 && !/^(\d)\1{10}$/.test(digits)) {
      cpfMatches.push({
        formatted: formatCpf(digits),
        valid: isValidBrazilianCpf(digits),
        labeled: true,
      });
    }
  }
  const formattedCpfRegex = /\b(\d{3}\.\d{3}\.\d{3}-\d{2})\b/g;
  while ((m = formattedCpfRegex.exec(normalizedText)) !== null) {
    const digits = m[1].replace(/\D/g, '');
    if (isValidBrazilianCpf(digits)) {
      cpfMatches.push({
        formatted: formatCpf(digits),
        valid: true,
        labeled: false,
      });
    }
  }
  const bestCpf =
    cpfMatches.find((c) => c.labeled && c.valid) ||
    cpfMatches.find((c) => c.valid) ||
    cpfMatches.find((c) => c.labeled);
  if (bestCpf) {
    pushField('cpf', 'CPF do Estudante', bestCpf.formatted, bestCpf.valid ? 'alta' : 'media');
  }

  // 2. RG
  const rgMatch = normalizedText.match(
    /\bRG(?:\s+DO\s+(?:ALUNO|ESTUDANTE|CRIAN[CÇ]A))?\s*[:\-]?\s*([0-9]{1,3}(?:[.\s]?[0-9]{3}){2}[-\s]?[0-9Xx])/i
  );
  if (rgMatch && rgMatch[1]) {
    pushField('rg', 'RG do Estudante', rgMatch[1].replace(/\s+/g, ''), 'alta');
  }

  // 3. Cartão / Cadastro SUS (CNS — 15 dígitos, inclusive "CADASTRO SUS (Postinho de Saúde)")
  const susMatch =
    normalizedText.match(
      /\b(?:CART[AÃ]O\s*(?:DO\s*)?SUS|CADASTRO\s+SUS|CNS|SUS)(?:\s*\([^)]{0,45}\))?\s*[:\-]?\s*([0-9\s.-]{15,24})/i
    ) ||
    normalizedText.match(/\b([789]\d{2}[\s.-]\d{4}[\s.-]\d{4}[\s.-]\d{4})\b/);
  if (susMatch && susMatch[1]) {
    const susDigits = susMatch[1].replace(/\D/g, '');
    if (susDigits.length === 15) {
      pushField(
        'cartaoSus',
        'Cartão SUS',
        `${susDigits.slice(0, 3)} ${susDigits.slice(3, 7)} ${susDigits.slice(7, 11)} ${susDigits.slice(11, 15)}`,
        'alta'
      );
    }
  }

  // 4. NIS
  const nisMatch = normalizedText.match(
    /\b(?:NIS|PIS\/PASEP)\s*[:\-]?\s*([0-9.\s-]{11,16})/i
  );
  if (nisMatch && nisMatch[1]) {
    const nisDigits = nisMatch[1].replace(/\D/g, '');
    if (nisDigits.length === 11) {
      pushField('nis', 'NIS (Bolsa Família)', nisDigits, 'alta');
    }
  }

  // 5. Data de Nascimento (suporta dd/mm/aaaa, dd/mm/aa e rótulos parcialmente cortados pelo OCR)
  const birthMatch = normalizedText.match(
    /\b(?:DATA\s+DE\s+NASC[A-ZÀ-ÿ.]{0,10}|NASCIM[A-ZÀ-ÿ.]{0,8}|DT\.?\s*NASC\.?|NASCIDO\s+EM)\s*[:\-]?\s*(\d{2})[\/\-.](\d{2})[\/\-.](\d{2,4})/i
  );
  if (birthMatch && birthMatch[1] && birthMatch[2] && birthMatch[3]) {
    let yearPart = birthMatch[3];
    if (yearPart.length === 2) {
      const yy = Number(yearPart);
      yearPart = yy <= 39 ? `20${yearPart}` : `19${yearPart}`;
    }
    pushField('dataNascimento', 'Data de Nascimento', `${birthMatch[1]}/${birthMatch[2]}/${yearPart}`, 'alta');
  }

  // 6. RA / Dígito RA
  const raMatch = normalizedText.match(/\bR\.?\s*A\.?\s*[:\-]?\s*(\d{7,12})(?:\s*[-/]\s*([0-9Xx]))?/i);
  if (raMatch && raMatch[1]) {
    pushField('ra', 'RA (Registro do Aluno)', raMatch[1], 'alta');
    if (raMatch[2]) {
      pushField('digRa', 'Dígito do RA', raMatch[2].toUpperCase(), 'alta');
    }
  }

  // 7. Filiação 1 (Mãe / Responsável 1) e Filiação 2 (Pai / Responsável 2)
  for (const line of lines) {
    if (!seenKeys.has('filiacao1')) {
      const motherMatch = line.match(
        /\b(?:FILIA[CÇ][AÃ]O\s*1|NOME\s+DA\s+M[AÃ]E|M[AÃ]E)\s*[:\-]\s*(.+)$/i
      );
      if (motherMatch && motherMatch[1]) {
        const cleaned = cleanPersonOrFieldCapture(motherMatch[1]);
        if (isLikelyRealPersonName(cleaned)) {
          pushField('filiacao1', 'Mãe / Filiação 1', cleaned.toUpperCase(), 'media');
        }
      }
    }
    if (!seenKeys.has('filiacao2')) {
      const fatherMatch = line.match(
        /\b(?:FILIA[CÇ][AÃ]O\s*2|NOME\s+DO\s+PAI|PAI)\s*[:\-]\s*(.+)$/i
      );
      if (fatherMatch && fatherMatch[1]) {
        const cleaned = cleanPersonOrFieldCapture(fatherMatch[1]);
        if (isLikelyRealPersonName(cleaned)) {
          pushField('filiacao2', 'Pai / Filiação 2', cleaned.toUpperCase(), 'media');
        }
      }
    }
  }

  // 8. Telefones / WhatsApp (coleta todos os telefones válidos encontrados, com ou sem DDD)
  const phoneCandidates = new Set<string>();
  const blockedDigitFragments = new Set<string>();
  if (bestCpf) blockedDigitFragments.add(bestCpf.formatted.replace(/\D/g, ''));
  if (susMatch?.[1]) blockedDigitFragments.add(susMatch[1].replace(/\D/g, ''));
  if (nisMatch?.[1]) blockedDigitFragments.add(nisMatch[1].replace(/\D/g, ''));
  if (raMatch?.[1]) blockedDigitFragments.add(raMatch[1].replace(/\D/g, ''));

  const fullPhoneRegex =
    /(?:\+?55\s*)?(?:\(\s*\d{2}\s*\)\s*|\b\d{2}[\s.-]+)(?:9\s*\d{4}|\d{4})[\s.-]*\d{4}\b/g;
  while ((m = fullPhoneRegex.exec(normalizedText)) !== null) {
    const rawDigits = m[0].replace(/\D/g, '');
    const isFragmentOfId = Array.from(blockedDigitFragments).some(
      (blk) => blk && (blk.includes(rawDigits) || rawDigits.includes(blk))
    );
    if (isFragmentOfId) continue;
    const formatted = formatBrazilianPhone(rawDigits);
    if (formatted) phoneCandidates.add(formatted);
  }

  // Celulares de 9 dígitos com separador (ex: "97193-4570" comum em fichas de Jundiaí sem DDD)
  const localMobileRegex = /\b(9\d{4}[\s.-]\d{4})\b/g;
  while ((m = localMobileRegex.exec(normalizedText)) !== null) {
    const rawDigits = m[1].replace(/\D/g, '');
    const isFragmentOfId = Array.from(blockedDigitFragments).some(
      (blk) => blk && (blk.includes(rawDigits) || rawDigits.includes(blk))
    );
    if (isFragmentOfId) continue;
    const formatted = formatBrazilianPhone(rawDigits);
    if (formatted) phoneCandidates.add(formatted);
  }

  // Também aceita telefones fixos com 8 dígitos após rótulo Telefone/Celular/WhatsApp/Recado
  for (const line of lines) {
    if (!/\b(?:TEL(?:EFONE)?|CEL(?:ULAR)?|WHATS(?:APP)?|FONE|CONTATO|RECADO)\b/i.test(line)) {
      continue;
    }
    const shortMatches = line.match(/(?:\(?\d{2}\)?\s*)?(?:9\s*)?\d{4}[\s.-]\d{4}/g) || [];
    for (const sm of shortMatches) {
      const digits = sm.replace(/\D/g, '');
      const isFragmentOfId = Array.from(blockedDigitFragments).some(
        (blk) => blk && (blk.includes(digits) || digits.includes(blk))
      );
      if (isFragmentOfId) continue;
      const formatted = formatBrazilianPhone(digits);
      if (formatted) phoneCandidates.add(formatted);
    }
  }

  if (phoneCandidates.size > 0) {
    pushField(
      'telefones',
      'Telefones / WhatsApp',
      Array.from(phoneCandidates).slice(0, 4).join(' / '),
      'alta'
    );
  }

  // 9. CEP & Endereço (aceita 13214-203 e 13.214-203)
  const cepMatch =
    normalizedText.match(/\bCEP\s*[:\-]?\s*(\d{2}\.?\d{3}[-\s]?\d{3})\b/i) ||
    normalizedText.match(/\b(\d{2}\.\d{3}-\d{3}|\d{5}-\d{3})\b/);
  if (cepMatch && cepMatch[1]) {
    const cepDigits = cepMatch[1].replace(/\D/g, '');
    if (cepDigits.length === 8) {
      pushField('cep', 'CEP', formatCep(cepDigits), 'alta');
    }
  }

  for (const line of lines) {
    if (!seenKeys.has('logradouro')) {
      const addrMatch = line.match(
        /\b(?:ENDERE[CÇ]O|LOGRADOURO|RUA\/AV\.?|RESID[EÊ]NCIA)\s*[:\-]\s*(.+)$/i
      );
      if (addrMatch && addrMatch[1]) {
        const rawAddr = cleanPersonOrFieldCapture(addrMatch[1]);
        // Separa número no final se vier junto (ex: "RUA DAS FLORES, 123" ou "Rua João Manoel nº 69")
        const numSplit = rawAddr.match(
          /^(.+?)[,\s]+(?:(?:N[UÚ]MERO|N[º°o.])\s*[:\-]?\s*)(\d{1,5}[A-Za-z]?)$/i
        ) || rawAddr.match(/^(.+?)[,\s]+(\d{1,5}[A-Za-z]?)$/);
        if (numSplit) {
          pushField('logradouro', 'Endereço (Logradouro)', numSplit[1].replace(/[,\s]+$/, '').trim(), 'media');
          if (!seenKeys.has('numeroResidencia')) {
            pushField('numeroResidencia', 'Número', numSplit[2].trim(), 'media');
          }
        } else if (rawAddr.length >= 5 && !/[()=0-9]/.test(rawAddr)) {
          pushField('logradouro', 'Endereço (Logradouro)', rawAddr, 'media');
        }
      }
    }

    if (
      !seenKeys.has('numeroResidencia') &&
      !/\bLEI\b/i.test(line) &&
      /\b(?:ENDERE[CÇ]O|LOGRADOURO|RUA|AV\.?|AVENIDA|ALAMEDA|TRAVESSA|ESTRADA|RODOVIA)\b/i.test(line)
    ) {
      const numMatch = line.match(/\b(?:N[UÚ]MERO|N[º°])\s*[:.\-]?\s*(\d{1,5}[A-Za-z]?)(?![.\d/])\b/i);
      if (numMatch && numMatch[1]) {
        pushField('numeroResidencia', 'Número', numMatch[1], 'media');
      }
    }

    if (!seenKeys.has('complemento')) {
      const compMatch = line.match(/\bCOMPLEMENTO\s*[:\-]\s*(.+)$/i);
      if (compMatch && compMatch[1]) {
        const cleaned = cleanPersonOrFieldCapture(compMatch[1]);
        if (
          cleaned.length >= 2 &&
          cleaned.length <= 45 &&
          !/[()\[\]{}=*]/.test(cleaned) &&
          !/^(NOME|TELEFONE|CIDADE|CEP|N[ÃA]O|NENHUM|-|—)$/i.test(cleaned)
        ) {
          pushField('complemento', 'Complemento', cleaned, 'media');
        }
      }
    }

    if (!seenKeys.has('bairro')) {
      const bairroMatch = line.match(/\bBAIRRO\s*[:\-]\s*(.+)$/i);
      if (bairroMatch && bairroMatch[1]) {
        const cleaned = cleanPersonOrFieldCapture(bairroMatch[1]);
        if (cleaned.length >= 3) {
          pushField('bairro', 'Bairro', cleaned, 'media');
        }
      }
    }

    if (!seenKeys.has('cidade')) {
      const cityMatch = line.match(/\b(?:CIDADE|MUNIC[IÍ]PIO)\s*[:\-]\s*(.+)$/i);
      if (cityMatch && cityMatch[1]) {
        const cleaned = cleanPersonOrFieldCapture(cityMatch[1]);
        if (cleaned.length >= 3 && !/NASCIMENTO/i.test(line)) {
          pushField('cidade', 'Cidade', cleaned, 'media');
        }
      }
    }
  }

  // 10. Raça / Cor declarada (ex: "(X) branca", "(X) parda", "Raça/cor: BRANCA")
  const normalizeRacaValue = (token: string): string => {
    const t = token
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim();
    if (t.startsWith('BRAN')) return 'BRANCA';
    if (t.startsWith('NEGR') || t.startsWith('PRET')) return 'PRETA';
    if (t.startsWith('PARD')) return 'PARDA';
    if (t.startsWith('AMAR')) return 'AMARELA';
    if (t.startsWith('IND')) return 'INDÍGENA';
    if (t.includes('DECLARAD')) return 'NÃO DECLARADA';
    return '';
  };

  const racaCheckedMatch = normalizedText.match(
    /(?:\(\s*[xX✓✔]\s*\)|\[\s*[xX✓✔]\s*\])\s*(BRAN[A-ZÀ-ÿ]{1,4}|NEGR[A-ZÀ-ÿ]{0,3}|PRET[A-ZÀ-ÿ]{0,3}|PARD[A-ZÀ-ÿ]{0,3}|AMAREL[A-ZÀ-ÿ]{0,3}|IND[IÍ]GEN[A-ZÀ-ÿ]{0,3}|N[AÃ]O\s+DECLARAD[A-ZÀ-ÿ]{0,3})\b/i
  );
  if (racaCheckedMatch?.[1]) {
    const val = normalizeRacaValue(racaCheckedMatch[1]);
    if (val) pushField('racaCor', 'Raça / Cor', val, 'alta');
  } else {
    const racaLabelMatch = normalizedText.match(
      /\bRA[CÇ]A\s*\/?\s*COR(?:\s+DECLARADA)?\s*[:\-]\s*(BRANCA|NEGRA|PRETA|PARDA|AMARELA|IND[IÍ]GENA|N[AÃ]O\s+DECLARADA)\b/i
    );
    if (racaLabelMatch?.[1]) {
      const val = normalizeRacaValue(racaLabelMatch[1]);
      if (val) pushField('racaCor', 'Raça / Cor', val, 'alta');
    }
  }

  // 11. Tipo Sanguíneo
  const bloodMatch = normalizedText.match(
    /\b(?:TIPO\s+SANGU[IÍ]NEO|GRUPO\s+SANGU[IÍ]NEO|SANGUE)\s*[:\-]?\s*((?:AB|A|B|O)\s*[+-])/i
  );
  if (bloodMatch && bloodMatch[1]) {
    pushField('tipoSanguineo', 'Tipo Sanguíneo', bloodMatch[1].replace(/\s+/g, '').toUpperCase(), 'alta');
  }

  // 12. Deficiência / AEE
  for (const line of lines) {
    if (seenKeys.has('deficiencia')) break;
    const defMatch = line.match(
      /\b(?:DEFICI[EÊ]NCIA|NECESSIDADE\s+ESPECIAL|PNE|AEE|LAUDO\s+M[EÉ]DICO)\s*[:\-]\s*(.+)$/i
    );
    if (defMatch && defMatch[1]) {
      const cleaned = cleanPersonOrFieldCapture(defMatch[1]);
      if (
        cleaned.length >= 3 &&
        !/^(N[ÃA]O|NENHUMA|N[ÃA]O\s+POSSUI|N\/A|SEM\s+DEFICI[EÊ]NCIA|-|—)$/i.test(cleaned)
      ) {
        pushField('deficiencia', 'Deficiência / AEE', cleaned, 'media');
      }
    }
  }

  return fields;
}

interface OcrWordBox {
  text: string;
  norm: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface OcrLineBox {
  text: string;
  norm: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  words: OcrWordBox[];
}

interface AnchorCropTask {
  kind: 'birth' | 'sus' | 'numero' | 'cep' | 'phone';
  left: number;
  top: number;
  width: number;
  height: number;
}

function normalizeOcrToken(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function collectOcrLineBoxes(blocks: any[] | null | undefined): OcrLineBox[] {
  if (!Array.isArray(blocks)) return [];
  const lines: OcrLineBox[] = [];
  for (const block of blocks) {
    const paragraphs = Array.isArray(block?.paragraphs) ? block.paragraphs : [];
    for (const para of paragraphs) {
      const paraLines = Array.isArray(para?.lines) ? para.lines : [];
      for (const ln of paraLines) {
        const rawWords = Array.isArray(ln?.words) ? ln.words : [];
        const words: OcrWordBox[] = rawWords
          .filter((w: any) => w?.bbox && typeof w.text === 'string' && w.text.trim())
          .map((w: any) => ({
            text: String(w.text).trim(),
            norm: normalizeOcrToken(String(w.text)),
            x0: Number(w.bbox.x0 || 0),
            y0: Number(w.bbox.y0 || 0),
            x1: Number(w.bbox.x1 || 0),
            y1: Number(w.bbox.y1 || 0),
          }));
        if (words.length === 0) continue;
        const x0 = Number(ln?.bbox?.x0 ?? Math.min(...words.map((w) => w.x0)));
        const y0 = Number(ln?.bbox?.y0 ?? Math.min(...words.map((w) => w.y0)));
        const x1 = Number(ln?.bbox?.x1 ?? Math.max(...words.map((w) => w.x1)));
        const y1 = Number(ln?.bbox?.y1 ?? Math.max(...words.map((w) => w.y1)));
        lines.push({
          text: words.map((w) => w.text).join(' '),
          norm: normalizeOcrToken(words.map((w) => w.text).join(' ')),
          x0,
          y0,
          x1,
          y1,
          words,
        });
      }
    }
  }
  return lines;
}

function buildAnchorNumericCropTasks(
  lines: OcrLineBox[],
  canvasWidth: number,
  canvasHeight: number
): AnchorCropTask[] {
  const tasks: AnchorCropTask[] = [];
  const clampRect = (
    kind: AnchorCropTask['kind'],
    left: number,
    top: number,
    right: number,
    bottom: number
  ) => {
    const l = Math.max(0, Math.round(left));
    const t = Math.max(0, Math.round(top));
    const r = Math.min(canvasWidth, Math.round(right));
    const b = Math.min(canvasHeight, Math.round(bottom));
    const w = r - l;
    const h = b - t;
    if (w >= 40 && h >= 14) {
      tasks.push({ kind, left: l, top: t, width: w, height: h });
    }
  };

  let hasBirthTask = false;
  let hasSusTask = false;
  let hasNumeroTask = false;
  let hasCepTask = false;
  let hasRecadoTask = false;

  for (const ln of lines) {
    const lineH = Math.max(18, ln.y1 - ln.y0);
    const bandTop = ln.y0 - lineH * 0.45;
    const bandBottom = ln.y1 + lineH * 0.55;

    // 1. Data de Nascimento + CADASTRO SUS (mesma faixa horizontal na Ficha de Jundiaí)
    if (!hasBirthTask && /\bNASC/i.test(ln.norm)) {
      const nascWord = ln.words.find((w) => /NASC/.test(w.norm));
      const dataWord = ln.words.find((w) => w.norm === 'DATA');
      const susStartWord = ln.words.find(
        (w) => w.norm === 'CADASTRO' || w.norm === 'SUS' || /POSTINHO/.test(w.norm)
      );
      if (nascWord) {
        const hasMergedDigits = /\d/.test(nascWord.text);
        const startX = hasMergedDigits
          ? dataWord
            ? dataWord.x1 + lineH * 5.2
            : nascWord.x0 + lineH * 3.8
          : nascWord.x1 + 2;
        const endX = susStartWord ? susStartWord.x0 - 4 : startX + canvasWidth * 0.24;
        clampRect('birth', startX, bandTop, endX, bandBottom);
        hasBirthTask = true;
      }
    }

    if (!hasSusTask && (/\bSUS\b/.test(ln.norm) || /SAUDE/.test(ln.norm) || /CADASTRO/.test(ln.norm))) {
      const saudeWord = ln.words.find((w) => /SAUDE/.test(w.norm));
      const susWord = ln.words.find((w) => w.norm === 'SUS');
      if (saudeWord) {
        clampRect('sus', saudeWord.x1 + 2, bandTop, canvasWidth * 0.96, bandBottom);
        hasSusTask = true;
      } else if (susWord) {
        clampRect('sus', susWord.x1 + lineH * 8.5, bandTop, canvasWidth * 0.96, bandBottom);
        hasSusTask = true;
      }
    }

    // 2. Número do endereço (apenas na linha de Endereço, nunca na linha "Lei nº 16.785")
    if (
      !hasNumeroTask &&
      !/\bLEI\b/.test(ln.norm) &&
      (/\bENDERE/.test(ln.norm) || /\bRUA\b/.test(ln.norm) || /\bLOGRADOURO\b/.test(ln.norm))
    ) {
      const numLabel = ln.words.find(
        (w) => w.x0 > canvasWidth * 0.38 && /^(N[O°º.]?|NUM|NUMERO)[:.]?$/i.test(w.norm)
      );
      if (numLabel) {
        clampRect('numero', numLabel.x1 + 2, bandTop, numLabel.x1 + canvasWidth * 0.16, bandBottom);
        hasNumeroTask = true;
      }
    }

    // 3. CEP (entre "CEP:" e "Complemento:")
    if (!hasCepTask && /\bCEP\b/.test(ln.norm)) {
      const cepWord = ln.words.find((w) => /^CEP[:.]?$/.test(w.norm));
      const compWord = ln.words.find((w) => /COMPLEMENTO/.test(w.norm));
      if (cepWord) {
        const endX = compWord ? compWord.x0 - 6 : cepWord.x1 + canvasWidth * 0.26;
        clampRect('cep', cepWord.x1 + 2, bandTop, endX, bandBottom);
        hasCepTask = true;
      }
    }

    // 4. Telefone: (linhas de Mãe, Pai e outros campos individuais)
    for (const w of ln.words) {
      if (/^TELEFONE[:.]?$|^FONE[:.]?$|^CELULAR[:.]?$/.test(w.norm) && w.x0 > canvasWidth * 0.35) {
        clampRect('phone', w.x1 + 2, bandTop, canvasWidth * 0.96, bandBottom);
      }
    }

    // 5. Telefones para recado: o número fica na linha logo abaixo do rótulo
    if (!hasRecadoTask && /RECADO/.test(ln.norm)) {
      const belowTop = ln.y1 - 2;
      const belowBottom = ln.y1 + lineH * 2.15;
      clampRect('phone', Math.max(0, ln.x0 - 12), belowTop, Math.min(canvasWidth * 0.56, ln.x0 + canvasWidth * 0.44), belowBottom);
      hasRecadoTask = true;
    }
  }

  return tasks;
}

/**
 * Cria um recorte ampliado com margem branca e remove automaticamente linhas horizontais/sublinhados
 * contínuos (bordas de tabela e traços "_____") para maximizar a precisão numérica do Tesseract.
 */
function buildCleanNumericCropCanvas(
  sourceCanvas: HTMLCanvasElement,
  task: AnchorCropTask
): HTMLCanvasElement {
  const upsample = task.height < 52 ? 1.65 : 1.35;
  const pad = 16;
  const innerW = Math.max(1, Math.round(task.width * upsample));
  const innerH = Math.max(1, Math.round(task.height * upsample));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = innerW + pad * 2;
  cropCanvas.height = innerH + pad * 2;
  const ctx = cropCanvas.getContext('2d');
  if (!ctx) return cropCanvas;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
  ctx.drawImage(
    sourceCanvas,
    task.left,
    task.top,
    task.width,
    task.height,
    pad,
    pad,
    innerW,
    innerH
  );

  try {
    const imgData = ctx.getImageData(0, 0, cropCanvas.width, cropCanvas.height);
    const px = imgData.data;
    const w = cropCanvas.width;
    const h = cropCanvas.height;
    const minHorizontalLineRun = Math.max(26, Math.round(innerW * 0.14));

    // Remove traços horizontais contínuos (sublinhados e bordas de tabela) preservando dígitos
    for (let y = pad; y < h - pad; y++) {
      let runStart = -1;
      for (let x = pad; x <= w - pad; x++) {
        const idx = (y * w + x) * 4;
        const isDark = x < w - pad && px[idx] < 165;
        if (isDark) {
          if (runStart === -1) runStart = x;
        } else if (runStart !== -1) {
          const runLen = x - runStart;
          if (runLen >= minHorizontalLineRun) {
            for (let rx = runStart; rx < x; rx++) {
              // Preserva o pixel caso haja traço vertical de dígito atravessando acima E abaixo
              const aboveDark = y > 1 && px[((y - 2) * w + rx) * 4] < 145;
              const belowDark = y < h - 2 && px[((y + 2) * w + rx) * 4] < 145;
              if (!aboveDark || !belowDark) {
                const rIdx = (y * w + rx) * 4;
                px[rIdx] = 255;
                px[rIdx + 1] = 255;
                px[rIdx + 2] = 255;
              }
            }
          }
          runStart = -1;
        }
      }
    }

    // Remove eventuais bordas verticais próximas às extremidades esquerda/direita
    const edgeBand = 12;
    for (let x = pad; x < w - pad; x++) {
      if (x > pad + edgeBand && x < w - pad - edgeBand) continue;
      let darkCount = 0;
      for (let y = pad; y < h - pad; y++) {
        if (px[(y * w + x) * 4] < 155) darkCount++;
      }
      if (darkCount >= innerH * 0.62) {
        for (let y = pad; y < h - pad; y++) {
          const idx = (y * w + x) * 4;
          px[idx] = 255;
          px[idx + 1] = 255;
          px[idx + 2] = 255;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  } catch {
    // fallback silencioso
  }

  return cropCanvas;
}

function formatTargetedCropResult(kind: AnchorCropTask['kind'], rawCropText: string): string {
  const cleaned = rawCropText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  if (kind === 'birth') {
    const compact = cleaned.replace(/\s*([/.-])\s*/g, '$1');
    const dateMatch = compact.match(/(\d{2})[/.-](\d{2})[/.-](\d{2,4})/);
    if (dateMatch) {
      return `DATA DE NASCIMENTO: ${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}`;
    }
    const onlyDigits = cleaned.replace(/\D/g, '');
    if (onlyDigits.length === 8) {
      return `DATA DE NASCIMENTO: ${onlyDigits.slice(0, 2)}/${onlyDigits.slice(2, 4)}/${onlyDigits.slice(4, 8)}`;
    }
    return '';
  }

  if (kind === 'sus') {
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length === 15) {
      return `CADASTRO SUS: ${digits}`;
    }
    return '';
  }

  if (kind === 'cep') {
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length === 8) {
      return `CEP: ${digits.slice(0, 5)}-${digits.slice(5, 8)}`;
    }
    return '';
  }

  if (kind === 'numero') {
    const m = cleaned.match(/\b(\d{1,5})\b/);
    if (m && m[1] && Number(m[1]) > 0) {
      return `ENDEREÇO NÚMERO: ${m[1]}`;
    }
    return '';
  }

  if (kind === 'phone') {
    const compact = cleaned.replace(/\s*([-()])\s*/g, '$1');
    const phoneDigits = compact.replace(/\D/g, '');
    if (phoneDigits.length >= 8 && phoneDigits.length <= 13) {
      return `TELEFONE: ${compact}`;
    }
    const matchChunk = compact.match(/(?:\(?\d{2}\)?\s*)?9?\d{4}[-.]?\d{4}/);
    if (matchChunk) {
      return `TELEFONE: ${matchChunk[0]}`;
    }
    return '';
  }

  return '';
}

/**
 * Executa extração local (sem tokens de IA e sem envio externo):
 * 1) Tenta leitura nativa de texto via `pdfjs-dist` (instantânea para PDFs digitais).
 * 2) Caso a ficha seja escaneada (imagem), renderiza as páginas em Canvas e roda OCR local via `tesseract.js` (idioma `por`),
 *    com segunda passada cirúrgica em zonas numéricas ancoradas (Data de Nascimento, SUS, CEP, Telefones e Nº).
 */
export async function extractFichaInformativaFromPdfBytes(
  pdfBytes: Uint8Array,
  currentStudent?: Student | null,
  onProgress?: (info: FichaOcrProgressInfo) => void
): Promise<FichaOcrExtractionResult> {
  const startedAt = performance.now();

  onProgress?.({ stage: 'Carregando motor local de PDF...', progressPct: 5 });

  const [pdfjsLib, workerUrlModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  if (pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlModule.default;
  }

  // Clona o buffer pois o worker do pdf.js pode transferir/desatachar o ArrayBuffer original
  const dataCopy = new Uint8Array(pdfBytes);
  const loadingTask = pdfjsLib.getDocument({ data: dataCopy });
  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;
  const pagesToRead = Math.min(totalPages, MAX_PAGES_TO_SCAN);

  onProgress?.({ stage: `Analisando texto nativo (${pagesToRead} pág.)...`, progressPct: 18 });

  const nativePageTexts: string[] = [];
  for (let pageNum = 1; pageNum <= pagesToRead; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();

    // Agrupa itens por coordenada Y para preservar linhas visuais de tabelas e formulários
    const rows: Array<{ y: number; items: Array<{ x: number; str: string }> }> = [];
    for (const item of textContent.items) {
      if (!('str' in item) || !item.str) continue;
      const x = Array.isArray(item.transform) ? Number(item.transform[4] || 0) : 0;
      const y = Array.isArray(item.transform) ? Number(item.transform[5] || 0) : 0;
      const existingRow = rows.find((r) => Math.abs(r.y - y) <= 4.5);
      if (existingRow) {
        existingRow.items.push({ x, str: item.str });
      } else {
        rows.push({ y, items: [{ x, str: item.str }] });
      }
    }

    rows.sort((a, b) => b.y - a.y);
    const pageLines = rows.map((row) =>
      row.items
        .sort((a, b) => a.x - b.x)
        .map((it) => it.str.trim())
        .filter(Boolean)
        .join(' ')
    );
    nativePageTexts.push(pageLines.join('\n'));
  }

  const combinedNativeText = nativePageTexts.join('\n').trim();
  const nativeAlnumLen = combinedNativeText.replace(/[^a-zA-Z0-9À-ÿ]/g, '').length;

  if (nativeAlnumLen >= MIN_NATIVE_TEXT_ALNUM_CHARS) {
    try {
      await pdfDoc.cleanup();
      await loadingTask.destroy();
    } catch {
      // ignore cleanup error
    }
    const fields = parseFichaInformativaText(combinedNativeText, currentStudent);
    onProgress?.({ stage: 'Texto nativo extraído com sucesso!', progressPct: 100 });
    return {
      method: 'pdf_text',
      pagesProcessed: pagesToRead,
      totalPages,
      rawText: combinedNativeText,
      fields,
      elapsedMs: Math.round(performance.now() - startedAt),
    };
  }

  // Caso seja PDF escaneado (imagem), executa OCR local em português sem tokens
  onProgress?.({
    stage: 'PDF escaneado detectado — iniciando OCR local (Português)...',
    progressPct: 26,
  });

  const { createWorker } = await import('tesseract.js');
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  const ocrPageTexts: string[] = [];
  const anchorNumericLines: string[] = [];

  try {
    worker = await createWorker('por', 1, {
      logger: (msg) => {
        if (msg?.status === 'recognizing text' && typeof msg.progress === 'number') {
          const pct = Math.min(92, Math.round(35 + msg.progress * 50));
          onProgress?.({
            stage: `Executando OCR local no navegador (${Math.round(msg.progress * 100)}%)...`,
            progressPct: pct,
          });
        } else if (msg?.status) {
          onProgress?.({
            stage: 'Preparando dicionário local de português (cache do navegador)...',
            progressPct: 30,
          });
        }
      },
    });

    for (let pageNum = 1; pageNum <= pagesToRead; pageNum++) {
      onProgress?.({
        stage: `Lendo página ${pageNum} de ${pagesToRead} via OCR local...`,
        progressPct: Math.min(92, 32 + Math.round(((pageNum - 1) / pagesToRead) * 55)),
      });

      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(2.4, Math.max(1.6, 2200 / Math.max(1, baseViewport.width)));
      const viewport = page.getViewport({ scale: targetScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;

      // Realce de contraste para melhorar leitura de números e dígitos manuscritos à caneta
      try {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = imgData.data;
        for (let i = 0; i < px.length; i += 4) {
          const gray = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          const boosted = gray < 168 ? Math.max(0, gray * 0.72) : Math.min(255, gray * 1.12);
          px[i] = boosted;
          px[i + 1] = boosted;
          px[i + 2] = boosted;
        }
        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Fallback seguro sem alteração de pixels
      }

      const result = await worker.recognize(canvas, undefined, { blocks: true, text: true });
      if (result?.data?.text) {
        ocrPageTexts.push(result.data.text);
      }

      // Passada 2 (página 1): leitura direcionada apenas de dígitos nas zonas ancoradas da Ficha
      if (pageNum === 1 && result?.data?.blocks) {
        const lineBoxes = collectOcrLineBoxes(result.data.blocks);
        const cropTasks = buildAnchorNumericCropTasks(lineBoxes, canvas.width, canvas.height);
        if (cropTasks.length > 0) {
          onProgress?.({
            stage: `Refinando leitura numérica em ${cropTasks.length} campos da ficha...`,
            progressPct: 94,
          });
          try {
            await worker.setParameters({
              tessedit_pageseg_mode: '7' as any,
              tessedit_char_whitelist: '0123456789/.-() ',
            });
            for (const task of cropTasks) {
              const cropCanvas = buildCleanNumericCropCanvas(canvas, task);
              try {
                const cropRes = await worker.recognize(cropCanvas);
                const formattedLine = formatTargetedCropResult(task.kind, cropRes?.data?.text || '');
                if (formattedLine) {
                  anchorNumericLines.push(formattedLine);
                }
              } finally {
                cropCanvas.width = 0;
                cropCanvas.height = 0;
              }
            }
          } finally {
            await worker.setParameters({
              tessedit_pageseg_mode: '3' as any,
              tessedit_char_whitelist: '',
            });
          }
        }
      }

      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // ignore termination cleanup
      }
    }
    try {
      await pdfDoc.cleanup();
      await loadingTask.destroy();
    } catch {
      // ignore destroy cleanup
    }
  }

  const combinedOcrText = [...anchorNumericLines, ...ocrPageTexts].join('\n').trim();
  const fields = parseFichaInformativaText(combinedOcrText, currentStudent);
  onProgress?.({ stage: 'Leitura OCR concluída!', progressPct: 100 });

  return {
    method: 'ocr_local',
    pagesProcessed: pagesToRead,
    totalPages,
    rawText: combinedOcrText,
    fields,
    elapsedMs: Math.round(performance.now() - startedAt),
  };
}
