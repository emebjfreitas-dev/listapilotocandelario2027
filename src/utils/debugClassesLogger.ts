import { ClassGroup } from '../types';
import { DataSourceOrigin } from '../services/db';

export interface ClassDebugAnalysis {
  turma: string;
  id: string;
  totalAlunos: number;
  anoLetivoOficial: number;
  matriculas2027: number;
  matriculas2026: number;
  outrosAnosMatricula: number;
  historicoProcedencia2026: number;
  alunosCom2026: string[];
}

export function analyzeClassesYearAndOrigin(
  classesList: ClassGroup[],
  source: DataSourceOrigin
): {
  totalTurmas: number;
  totalAlunos: number;
  anoLetivoEsperado: number;
  origem: DataSourceOrigin;
  analiseTurmas: ClassDebugAnalysis[];
  resumo2026: {
    totalAlunosComMatricula2026: number;
    totalAlunosComProcedencia2026: number;
    motivoExibicao2026: string[];
  };
} {
  const totalTurmas = classesList.length;
  let totalAlunos = 0;
  let totalAlunosComMatricula2026 = 0;
  let totalAlunosComProcedencia2026 = 0;
  const motivos: string[] = [];

  const analiseTurmas: ClassDebugAnalysis[] = classesList.map((cls) => {
    const students = Array.isArray(cls.students) ? cls.students : [];
    totalAlunos += students.length;

    let matriculas2027 = 0;
    let matriculas2026 = 0;
    let outrosAnosMatricula = 0;
    let historicoProcedencia2026 = 0;
    const alunosCom2026: string[] = [];

    students.forEach((s) => {
      const mat = (s.dataMatriculaSed || '').trim();
      const procedencia = (s.procedenciaEscolar || '').trim();

      const matYearMatch = mat.match(/\b(202[0-9])\b/);
      const matYear = matYearMatch ? matYearMatch[1] : null;

      if (matYear === '2027') {
        matriculas2027++;
      } else if (matYear === '2026') {
        matriculas2026++;
        alunosCom2026.push(`${s.name} (Matrícula: ${mat})`);
      } else if (matYear) {
        outrosAnosMatricula++;
      }

      if (procedencia.includes('2026')) {
        historicoProcedencia2026++;
        if (!alunosCom2026.some((x) => x.startsWith(s.name))) {
          alunosCom2026.push(`${s.name} (Procedência 2026: ${procedencia.slice(0, 45)}...)`);
        }
      }
    });

    totalAlunosComMatricula2026 += matriculas2026;
    totalAlunosComProcedencia2026 += historicoProcedencia2026;

    return {
      turma: cls.name,
      id: cls.id,
      totalAlunos: students.length,
      anoLetivoOficial: 2027,
      matriculas2027,
      matriculas2026,
      outrosAnosMatricula,
      historicoProcedencia2026,
      alunosCom2026,
    };
  });

  if (totalAlunosComProcedencia2026 > 0) {
    motivos.push(
      `[HISTÓRICO ESCOLAR] ${totalAlunosComProcedencia2026} aluno(s) possuem menção ao ano de 2026 na coluna PROCEDÊNCIA ESCOLAR (ex: "[PERÍODO] 03/02/2026 a 18/12/2026"). Isso é apenas o histórico de onde a criança veio em 2026, mas a turma atual no app pertence ao ano letivo de 2027.`
    );
  }
  if (totalAlunosComMatricula2026 > 0) {
    motivos.push(
      `[DATA DE MATRÍCULA] ${totalAlunosComMatricula2026} aluno(s) possuem data de matrícula original no SED com ano 2026 (matrícula antecipada efetuada em 2026 para início em 2027).`
    );
  }
  if (source === 'Cache IDB') {
    motivos.push(
      `[ORIGEM DOS DADOS] Os dados foram lidos do "Cache IDB" (localStorage/IndexedDB do navegador). Caso haja dados residuais de versões anteriores, clique em "Sincronizar Agora" no topo para recarregar diretamente da planilha oficial LISTA PILOTO 2027.`
    );
  }
  if (source === 'memória') {
    motivos.push(
      `[ORIGEM DOS DADOS] Os dados estão no cache em memória (RAM) da sessão ativa do navegador.`
    );
  }

  return {
    totalTurmas,
    totalAlunos,
    anoLetivoEsperado: 2027,
    origem: source,
    analiseTurmas,
    resumo2026: {
      totalAlunosComMatricula2026,
      totalAlunosComProcedencia2026,
      motivoExibicao2026: motivos,
    },
  };
}

export function logClassesGroupDebug(
  classesList: ClassGroup[],
  source: DataSourceOrigin
): void {
  const analysis = analyzeClassesYearAndOrigin(classesList, source);
  const isDev = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  if (!isDev) return;

  console.group(
    `%c[CARREGAMENTO DE TURMAS]%c Origem: %c${source}%c | Turmas: ${analysis.totalTurmas} | Alunos: ${analysis.totalAlunos} | Ano Letivo: 2027`,
    'color: #0057B8; font-weight: bold; font-size: 13px;',
    'color: inherit; font-size: 13px;',
    'color: #00843D; font-weight: bold; font-size: 13px; text-decoration: underline;',
    'color: inherit; font-size: 13px;'
  );

  console.log('📍 Origem dos Dados (dataSource):', source);
  console.log('📅 Ano Letivo Oficial Esperado:', 2027);
  console.log('⏰ Horário da Leitura:', new Date().toLocaleTimeString('pt-BR'));
  console.log('📊 Quantidade Total de Turmas:', analysis.totalTurmas);
  console.log('👥 Quantidade Total de Estudantes:', analysis.totalAlunos);

  const tableData = analysis.analiseTurmas.map((t) => ({
    Turma: t.turma,
    ID: t.id,
    'Total Alunos': t.totalAlunos,
    'Ano Letivo': t.anoLetivoOficial,
    'Matrículas 2027': t.matriculas2027,
    'Matrículas 2026': t.matriculas2026,
    'Procedência (Histórico 2026)': t.historicoProcedencia2026,
  }));
  console.table(tableData);

  console.groupCollapsed('🧐 Diagnóstico: Por que anos/registros de 2026 aparecem?');
  if (analysis.resumo2026.motivoExibicao2026.length > 0) {
    analysis.resumo2026.motivoExibicao2026.forEach((m, idx) => {
      console.log(`${idx + 1}. ${m}`);
    });
  } else {
    console.log('✓ Todos os registros de estudantes e turmas estão 100% alinhados ao Ano Letivo de 2027.');
  }

  const turmasCom2026 = analysis.analiseTurmas.filter((t) => t.alunosCom2026.length > 0);
  if (turmasCom2026.length > 0) {
    console.log(
      'Exemplos de estudantes com menções a 2026 (Procedência ou Matrícula):',
      turmasCom2026.slice(0, 5).map((t) => ({
        turma: t.turma,
        exemplos: t.alunosCom2026.slice(0, 3),
      }))
    );
  }
  console.groupEnd();

  console.groupEnd();
}
