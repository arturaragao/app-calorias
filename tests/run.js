// tests/run.js — testes sem framework: node tests/run.js
import { readFileSync } from 'node:fs';
import { tmbMifflin, tdee, ajusteDiario, metaCalorica, pctParaGramas, gramasParaPct, gkgParaGramas, gramasParaGkg,
  kcalDeMacros, resolverConjunto, novoConjunto, metaDoDia, registrarHistorico, metasIniciais, somaPct } from '../js/goals.js';
import { criarItem, alterarQuantidade, adicionarItem, removerItem, totalDia, totalRefeicao, diaVazio, gramasDaPorcao } from '../js/diary.js';
import { chaveData, somarDias, diaSemana, fmtData, idadeEm, lerNumero, normalizar, fmtMacro, fmtKcal } from '../js/utils.js';
import { criarIndice, buscar, porcoesDe } from '../js/foods.js';
import { migrar, SCHEMA_VERSION } from '../js/db.js';

let ok = 0, falhas = [];
const perto = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const pendentes = [];
function t(nome, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      // testes assíncronos: só contam depois de terminar (antes a falha escapava sem aparecer)
      pendentes.push(r.then(() => { ok++; }, (e) => { falhas.push(`${nome}: ${e?.message || e}`); }));
    } else ok++;
  } catch (e) { falhas.push(`${nome}: ${e.message}`); }
}
function eq(a, b, msg = '') { if (a !== b) throw new Error(`${msg} esperado ${JSON.stringify(b)}, obtido ${JSON.stringify(a)}`); }
function aprox(a, b, tol = 1e-6, msg = '') { if (!perto(a, b, tol)) throw new Error(`${msg} esperado ≈${b}, obtido ${a}`); }

// ---------- TMB / TDEE / ritmo / piso ----------
t('TMB homem referência (30a, 80kg, 180cm) = 1780', () => eq(tmbMifflin({ sexo: 'M', peso: 80, altura: 180, idade: 30 }), 1780));
t('TMB mulher = homem − 166', () => eq(tmbMifflin({ sexo: 'F', peso: 80, altura: 180, idade: 30 }), 1614));
t('TDEE moderado 1780 × 1,55 = 2759', () => aprox(tdee(1780, 'moderado'), 2759));
t('TDEE fatores', () => { aprox(tdee(1000, 'sedentario'), 1200); aprox(tdee(1000, 'leve'), 1375); aprox(tdee(1000, 'intenso'), 1725); aprox(tdee(1000, 'muito'), 1900); });
t('Ajuste 0,5 kg/sem perder = −550', () => aprox(ajusteDiario('perder', 0.5), -550));
t('Ajuste ganhar positivo, manter zero', () => { aprox(ajusteDiario('ganhar', 0.25), 275); eq(ajusteDiario('manter', 1), 0); });
t('Piso homem 1500', () => {
  const m = metaCalorica({ sexo: 'M', peso: 55, altura: 160, idade: 60, atividade: 'sedentario', objetivo: 'perder', ritmo: 1 });
  eq(m.abaixoPiso, true); eq(m.kcal, 1500);
});
t('Piso mulher 1200', () => {
  const m = metaCalorica({ sexo: 'F', peso: 50, altura: 155, idade: 60, atividade: 'sedentario', objetivo: 'perder', ritmo: 1 });
  eq(m.kcal, 1200);
});
t('Meta sem piso', () => {
  const m = metaCalorica({ sexo: 'M', peso: 80, altura: 180, idade: 30, atividade: 'moderado', objetivo: 'perder', ritmo: 0.5 });
  aprox(m.kcal, 2209); eq(m.abaixoPiso, false);
});

// ---------- Conversões de macros ----------
t('% → g (2000 kcal, 25/45/30)', () => {
  const g = pctParaGramas(2000, { prot: 25, carb: 45, gord: 30 });
  aprox(g.prot, 125); aprox(g.carb, 225); aprox(g.gord, 66.6666667, 1e-6);
});
t('g → % ida e volta', () => {
  const p = gramasParaPct(pctParaGramas(2000, { prot: 25, carb: 45, gord: 30 }));
  aprox(p.prot, 25); aprox(p.carb, 45); aprox(p.gord, 30);
});
t('g/kg ↔ g', () => {
  const g = gkgParaGramas({ prot: 2, carb: 3, gord: 1 }, 80);
  eq(g.prot, 160); eq(g.carb, 240); eq(g.gord, 80);
  aprox(gramasParaGkg(g, 80).prot, 2);
});
t('kcal de macros 4/4/9', () => eq(kcalDeMacros({ prot: 200, carb: 250, gord: 70 }), 2430));
t('Soma de %', () => eq(somaPct({ prot: 30, carb: 40, gord: 30 }), 100));
t('Modo gramas: P e G definem o carb residual e meta efetiva = planejada', () => {
  const c = { ...novoConjunto(2500), macroModo: 'g', g: { prot: 200, carb: 999, gord: 70 } };
  const r = resolverConjunto(c, 80);
  eq(r.kcal, 2500); eq(r.diferenca, 0); eq(r.prot, 200); eq(r.gord, 70);
  aprox(r.carb, (2500 - 4 * 200 - 9 * 70) / 4);
  eq(r.carbNegativo, false);
});
t('Modo g/kg usa peso e fecha calorias planejadas', () => {
  const c = { ...novoConjunto(2500), macroModo: 'gkg', gkg: { prot: 2, carb: 9, gord: 1 } };
  const r = resolverConjunto(c, 80);
  eq(r.prot, 160); eq(r.gord, 80); eq(r.kcal, 2500); eq(r.diferenca, 0);
  aprox(r.carb, (2500 - 4 * 160 - 9 * 80) / 4);
});
t('Modo %: kcal é a meta', () => { const r = resolverConjunto(novoConjunto(2000), 80); eq(r.kcal, 2000); aprox(r.prot, 125); });

// ---------- Metas por dia da semana e histórico ----------
t('Metas por dia da semana', () => {
  const metas = metasIniciais({ sexo: 'M', peso: 80, altura: 180, idade: 30, atividade: 'moderado', objetivo: 'manter' }, '2026-01-01');
  metas.modo = 'semana';
  metas.semana[5].kcal = 3000;                              // sábado
  const m2 = registrarHistorico(metas, '2026-01-01');
  eq(metaDoDia(m2, '2026-10-10', 80).kcal, 3000);            // 10/10/2026 = sábado
  eq(metaDoDia(m2, '2026-10-12', 80).kcal, 2759);            // segunda
});
t('Histórico: dia antigo mantém meta antiga', () => {
  let metas = metasIniciais({ sexo: 'M', peso: 80, altura: 180, idade: 30, atividade: 'moderado', objetivo: 'manter' }, '2026-01-01');
  metas = { ...metas, base: { ...metas.base, kcal: 2000 } };
  metas = registrarHistorico(metas, '2026-06-01');
  eq(metaDoDia(metas, '2026-03-01', 80).kcal, 2759);
  eq(metaDoDia(metas, '2026-06-01', 80).kcal, 2000);
  eq(metaDoDia(metas, '2025-12-01', 80).kcal, 2759, 'antes do 1º registro usa o mais antigo');
});
t('Alternar modo não perde dados', () => {
  const metas = metasIniciais({ sexo: 'M', peso: 80, altura: 180, idade: 30, atividade: 'moderado', objetivo: 'manter' }, '2026-01-01');
  metas.semana[2].kcal = 1800; metas.modo = 'iguais'; metas.modo = 'semana';
  eq(metas.semana[2].kcal, 1800);
});

// ---------- Diário: itens, porções e totais ----------
const arroz = { id: 'taco-3', nome: 'Arroz, tipo 1, cozido', kcal: 128, prot: 2.5, carb: 28.1, gord: 0.2, fibra: 1.6, sodio_mg: 1 };
const frango = { id: 'x', nome: 'Frango', kcal: 159, prot: 32, carb: 0, gord: 2.5, fibra: null, sodio_mg: 50 };
t('Item por gramas', () => { const it = criarItem(arroz, 150); aprox(it.n.kcal, 192); aprox(it.n.prot, 3.75); });
t('Item por porção caseira', () => {
  const g = gramasDaPorcao({ nome: 'colher de sopa cheia', g: 25 }, 4);
  const it = criarItem(arroz, g, { nome: 'colher de sopa cheia', g: 25, qtd: 4 });
  eq(it.g, 100); aprox(it.n.kcal, 128);
});
t('Valor ausente conta 0 e fica marcado', () => { const it = criarItem(frango, 100); eq(it.n.fibra, 0); eq(it.falta.includes('fibra'), true); });
t('Snapshot: editar alimento não muda item', () => {
  const f = { ...arroz }; const it = criarItem(f, 100); f.kcal = 999; aprox(it.n.kcal, 128);
  aprox(alterarQuantidade(it, 200).n.kcal, 256);
});
t('Totais por refeição e dia (sem arredondar)', () => {
  let d = diaVazio('2026-10-08');
  d = adicionarItem(d, 'almoco', 'Almoço', criarItem(arroz, 133));
  d = adicionarItem(d, 'almoco', 'Almoço', criarItem(frango, 120));
  d = adicionarItem(d, 'jantar', 'Jantar', criarItem(arroz, 77));
  aprox(totalRefeicao(d, 'almoco').kcal, 1.28 * 133 + 1.59 * 120);
  aprox(totalDia(d).kcal, 1.28 * 210 + 1.59 * 120);
  aprox(totalDia(d).prot, 0.025 * 210 + 0.32 * 120);
});
t('Remover item', () => {
  let d = adicionarItem(diaVazio('2026-10-08'), 'cafe', 'Café', criarItem(arroz, 100));
  const id = d.refeicoes.cafe[0].id;
  const r = removerItem(d, 'cafe', id);
  eq(r.dia.refeicoes.cafe.length, 0); eq(d.refeicoes.cafe.length, 1, 'original intacto (para desfazer)');
});

// ---------- Datas locais e formatação ----------
t('Chave de data local (não UTC)', () => eq(chaveData(new Date(2026, 0, 1, 23, 59)), '2026-01-01'));
t('Chave de data de madrugada', () => eq(chaveData(new Date(2026, 2, 5, 0, 5)), '2026-03-05'));
t('Somar dias atravessando mês/ano', () => { eq(somarDias('2026-12-31', 1), '2027-01-01'); eq(somarDias('2026-03-01', -1), '2026-02-28'); });
t('Semana começa na segunda', () => { eq(diaSemana('2026-10-12'), 0); eq(diaSemana('2026-10-11'), 6); });
t('dd/mm/aaaa', () => eq(fmtData('2026-10-08'), '08/10/2026'));
t('Idade', () => { eq(idadeEm('1996-10-09', '2026-10-08'), 29); eq(idadeEm('1996-10-08', '2026-10-08'), 30); });
t('Ler número com milhar pt-BR', () => { eq(lerNumero('2.759'), 2759); eq(lerNumero('2.759,5'), 2759.5); eq(lerNumero('0.5'), 0.5); });
t('Ler número com vírgula', () => { eq(lerNumero('12,5'), 12.5); eq(Number.isNaN(lerNumero('abc')), true); eq(Number.isNaN(lerNumero('')), true); });
t('Formatação pt-BR', () => { eq(fmtMacro(12.345), '12,3'); eq(fmtKcal(1780.6), '1.781'); });

// ---------- Busca ----------
const base = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));
const idx = criarIndice(base);
t('Base TACO + TBCA (6000+ itens, ids únicos, ids TACO preservados)', () => {
  if (base.filter((f) => f.fonte === 'TBCA').length < 5600) throw new Error('TBCA incompleta');
  eq(new Set(base.map((f) => f.id)).size, base.length, 'ids repetidos');
  eq(base.filter((f) => f.id.startsWith('taco-')).length, 597, 'id TACO perdido');
});
t('TBCA: valores, micronutrientes e nome limpo (lentilha crua C0019T)', () => {
  const l = base.find((f) => f.id === 'tbca-C0019T');
  eq(l.kcal, 314); eq(l.prot, 23.5); eq(l.carb, 61); eq(l.fibra, 18.7); eq(l.mic.ferro_mg, 7.06);
  if (/,$/.test(l.nome)) throw new Error('vírgula final no nome');
});
t('Busca: TACO antes da TBCA; ingredientes entre parênteses não casam', () => {
  if (buscar(idx, 'banana prata')[0].fonte !== 'TACO') throw new Error('banana');
  if (buscar(idx, 'tutu')[0]?.nome.startsWith('Tutu') !== true) throw new Error('tutu');
  if (buscar(idx, 'mandioca cozida').some((f) => f.nome.startsWith('Tutu'))) throw new Error('ingrediente casou');
});
t('Normalização sem acento/caixa', () => eq(normalizar('FEIJÃO, Carioca'), 'feijao carioca'));
t('Busca sem acento encontra "Feijão"', () => { const r = buscar(idx, 'feijao'); if (!r.length || !normalizar(r[0].nome).startsWith('feijao')) throw new Error(r[0]?.nome); });
t('Ranking: começa com antes de contém', () => {
  const r = buscar(idx, 'arroz');
  if (!normalizar(r[0].nome).startsWith('arroz')) throw new Error(r[0].nome);
});
t('Busca por palavras fora de ordem', () => { const r = buscar(idx, 'cozido arroz'); if (!r.some((f) => f.nome === 'Arroz, tipo 1, cozido')) throw new Error('não achou'); });
t('Busca < 100 ms (média de 50)', () => {
  const t0 = performance.now(); for (let i = 0; i < 50; i++) buscar(idx, 'fra gre'); const ms = (performance.now() - t0) / 50;
  if (ms > 100) throw new Error(`${ms.toFixed(1)} ms`);
});
t('Porções: regra específica, grupo e do usuário', () => {
  const tab = JSON.parse(readFileSync(new URL('../porcoes.json', import.meta.url), 'utf8'));
  eq(porcoesDe(arroz, tab)[0].nome, 'colher de sopa cheia');
  eq(porcoesDe({ id: 'z', nome: 'Pão, trigo, francês', grupo: '' }, tab)[0].g, 50);
  eq(porcoesDe({ id: 'z', nome: 'Pitanga, crua', grupo: 'Frutas e derivados' }, tab)[0].nome, 'unidade média');
  eq(porcoesDe(arroz, tab, { 'taco-3': [{ nome: 'minha', g: 80 }] })[0].g, 80);
});

// ---------- Migração de esquema ----------
t('Migração 0 → atual define schemaVersion', () => {
  const e = migrar({ kv: { perfil: { peso: 80 } } }, 0);
  eq(e.kv.meta.schemaVersion, SCHEMA_VERSION); eq(e.kv.perfil.peso, 80);
});
t('Migração ausente gera erro', () => { let erro = false; try { migrar({ kv: {} }, 0, 99); } catch { erro = true; } eq(erro, true); });

// ---------- Etapa 2: personalizados, receitas, rápida, cópia, CSV, fotos ----------
const { paraPor100, avisoKcalMacros, alimentoDaReceita, atualizarRecentes } = await import('../js/custom.js');
const { criarItemRapido, copiarPara } = await import('../js/diary.js');
const { analisarCSV, lerPorcoes } = await import('../js/csv.js');
const { dimensoes } = await import('../js/photos.js');

t('Alimento personalizado: valores por porção → por 100 g', () => {
  const r = paraPor100({ kcal: 120, prot: 24, carb: 3, gord: 1.5, fibra: null, sodio_mg: 90 }, 30);
  aprox(r.kcal, 400); aprox(r.prot, 80); eq(r.fibra, null); aprox(r.sodio_mg, 300);
});
t('Aviso kcal × macros (só aviso)', () => {
  eq(avisoKcalMacros({ kcal: 400, prot: 80, carb: 10, gord: 5 }), '');
  eq(avisoKcalMacros({ kcal: 100, prot: 80, carb: 10, gord: 5 }) !== '', true);
});
const rec = { id: 'r-1', nome: 'Arroz com frango', porcoes: 4, ingredientes: [
  { foodId: 'taco-3', nome: 'Arroz', g: 400, por100: arroz },
  { foodId: 'x', nome: 'Frango', g: 200, por100: frango }] };
t('Receita: total e por 100 g pela soma dos ingredientes', () => {
  const f = alimentoDaReceita(rec);
  aprox(f.total.kcal, 512 + 318); aprox(f.peso, 600); aprox(f.kcal, (830 * 100) / 600);
  aprox(f.porcoes[0].g, 150);
});
t('Receita: peso final cozido redistribui (escala correta)', () => {
  const f = alimentoDaReceita({ ...rec, pesoFinal: 500 });
  aprox(f.kcal, 166); aprox(f.porcoes[0].g, 125);
  // lançar 1 porção = 1/4 da receita, qualquer que seja o peso final
  aprox((f.kcal * f.porcoes[0].g) / 100, 830 / 4);
});
t('Receita usa o alimento atual quando existe (resolver)', () => {
  const f = alimentoDaReceita(rec, (id) => (id === 'x' ? { ...frango, kcal: 200 } : null));
  aprox(f.total.kcal, 512 + 400);
});
t('Recentes: sobe para o topo, sem repetir, com limite', () => {
  eq(atualizarRecentes(['a', 'b', 'c'], 'b').join(), 'b,a,c');
  eq(atualizarRecentes(['a', 'b'], 'z', 2).join(), 'z,a');
});
t('Adição rápida: soma no total do dia', () => {
  let d = adicionarItem(diaVazio('2026-10-08'), 'almoco', 'Almoço', criarItemRapido({ kcal: 650, prot: 40, carb: 70, gord: 20 }));
  d = adicionarItem(d, 'almoco', 'Almoço', criarItem(arroz, 100));
  aprox(totalDia(d).kcal, 778); eq(d.refeicoes.almoco[0].rapido, true);
});
t('Copiar refeição e dia anterior (ids novos, acrescenta)', () => {
  let ontem = adicionarItem(diaVazio('2026-10-07'), 'cafe', 'Café', criarItem(arroz, 100));
  ontem = adicionarItem(ontem, 'jantar', 'Jantar', criarItem(frango, 100));
  const hoje = adicionarItem(diaVazio('2026-10-08'), 'cafe', 'Café', criarItem(arroz, 50));
  const r1 = copiarPara(hoje, ontem, 'cafe');
  eq(r1.n, 1); eq(r1.dia.refeicoes.cafe.length, 2);
  if (r1.dia.refeicoes.cafe[1].id === ontem.refeicoes.cafe[0].id) throw new Error('id repetido');
  const r2 = copiarPara(hoje, ontem);
  eq(r2.n, 2); aprox(totalDia(r2.dia).kcal, 64 + 128 + 159);
});
t('CSV com ; e vírgula decimal, cabeçalho e porções', () => {
  const r = analisarCSV('nome;kcal;proteina;carboidrato;gordura;fibra;sodio;porcoes\nPão X;250;10;45;3,5;6;450;fatia=30|unidade=50\n');
  eq(r.linhas.length, 1); eq(r.linhas[0].erros.length, 0);
  aprox(r.linhas[0].food.gord, 3.5); eq(r.linhas[0].food.porcoes[1].g, 50);
});
t('CSV com , sem cabeçalho e erros/duplicatas', () => {
  const r = analisarCSV('Whey,400,80,8,6,0,300\n,100,1,1,1\nOvo X,-5,1,1,1\nwhey,400,80,8,6\n', new Set(['ovo y']));
  eq(r.linhas[0].erros.length, 0); eq(r.linhas[1].erros[0], 'sem nome');
  eq(r.linhas[2].erros.includes('kcal negativo'), true); eq(r.linhas[3].duplicata, true);
  eq(r.linhas[3].food.falta.join(), 'fibra,sodio_mg');
});
t('CSV marca nome já existente', () => {
  const r = analisarCSV('nome;kcal\nArroz, tipo 1, cozido;128', new Set([normalizar('Arroz, tipo 1, cozido')]));
  eq(r.linhas[0].duplicata, true);
});
t('Porções do CSV', () => eq(lerPorcoes('scoop=30|x=abc').length, 1));
t('Foto: redimensiona para 1280 px no maior lado', () => {
  const d = dimensoes(4000, 3000); eq(d.w, 1280); eq(d.h, 960);
  eq(dimensoes(800, 600).w, 800);
});
const { produtoParaAlimento, limparCodigo, variantesCodigo } = await import('../js/off.js');
t('Open Food Facts: produto → por 100 g (sódio g→mg, porção)', () => {
  const f = produtoParaAlimento({ product_name: 'Leite Condensado', brands: 'Moça, Nestlé', serving_size: '20 g', serving_quantity: 20,
    nutriments: { 'energy-kcal_100g': 325, proteins_100g: 7, carbohydrates_100g: 55, fat_100g: 8, sodium_100g: 0.11 } }, '7891000100103');
  eq(f.kcal, 325); aprox(f.sodio_mg, 110); eq(f.fibra, null); eq(f.falta.join(), 'fibra');
  eq(f.porcoes[0].g, 20); eq(f.nome, 'Leite Condensado — Moça'); eq(f.codigo, '7891000100103');
});
t('Open Food Facts: kJ → kcal e sal → sódio', () => {
  const f = produtoParaAlimento({ product_name: 'X', nutriments: { energy_100g: 418.4, salt_100g: 1 } }, '12345678');
  aprox(f.kcal, 100); aprox(f.sodio_mg, 400); eq(f.prot, null);
});
t('Código de barras: limpeza e variantes UPC/EAN', () => {
  eq(limparCodigo('789 1000-100103'), '7891000100103'); eq(limparCodigo('123'), '');
  eq(variantesCodigo('012345678905').includes('0012345678905'), true);
});
// ---------- Etapa 3: composição corporal (referências calculadas à mão em DECISOES/PROGRESSO) ----------
const { calcularDobras, siri, coefDW, PROTOCOLOS, diferencas, pesoDoDia, foraDaFaixa, mediaMovel } = await import('../js/body.js');
const pessoa = (sexo, idade, peso = 80) => ({ sexo, idade, peso });
const valoresIguais = (prot, sexo, soma) => {
  const s = PROTOCOLOS[prot].sitios(sexo);
  return Object.fromEntries(s.map((k) => [k, soma / s.length]));
};
t('Siri: DC 1,0653532 → 14,63%', () => aprox(siri(1.0653532), 14.6346, 1e-3));
t('Parrillo 9: soma 90 mm, 80 kg → 13,78%', () => {
  const r = calcularDobras('parrillo', valoresIguais('parrillo', 'M', 90), pessoa('M', 30, 80));
  aprox(r.pct, 13.7779, 1e-3); aprox(r.mGorda, 80 * 0.137779, 1e-3); aprox(r.mMagra + r.mGorda, 80);
});
t('Pollock 7 homem: soma 100, 30 anos → DC 1,06535; 14,63%', () => {
  const r = calcularDobras('pollock7', valoresIguais('pollock7', 'M', 100), pessoa('M', 30));
  aprox(r.dc, 1.0653532, 1e-7); aprox(r.pct, 14.6346, 1e-3);
});
t('Pollock 7 mulher: soma 100, 30 anos → 20,63%', () => aprox(calcularDobras('pollock7', valoresIguais('pollock7', 'F', 100), pessoa('F', 30)).pct, 20.6305, 1e-3));
t('Pollock 3 homem (peitoral/abdominal/coxa): soma 60 → 17,95%', () => {
  eq(PROTOCOLOS.pollock3.sitios('M').join(), 'peitoral,abdominal,coxa');
  aprox(calcularDobras('pollock3', valoresIguais('pollock3', 'M', 60), pessoa('M', 30)).pct, 17.9453, 1e-3);
});
t('Pollock 3 mulher (tríceps/suprailíaca/coxa): soma 60 → 24,13%', () => {
  eq(PROTOCOLOS.pollock3.sitios('F').join(), 'triceps,suprailiaca,coxa');
  aprox(calcularDobras('pollock3', valoresIguais('pollock3', 'F', 60), pessoa('F', 30)).pct, 24.1279, 1e-3);
});
t('Durnin-Womersley: homem 25a soma 40 → 16,17%; mulher 35a → 25,48%', () => {
  aprox(calcularDobras('durnin', valoresIguais('durnin', 'M', 40), pessoa('M', 25)).pct, 16.1676, 1e-3);
  aprox(calcularDobras('durnin', valoresIguais('durnin', 'F', 40), pessoa('F', 35)).pct, 25.4816, 1e-3);
});
t('Durnin-Womersley: faixas etárias', () => {
  eq(coefDW('M', 19).c, 1.1620); eq(coefDW('M', 45).m, 0.0700); eq(coefDW('F', 60).c, 1.1339); eq(coefDW('M', 15).c, 1.1620);
});
t('Personalizado: só soma, sem %G', () => {
  const r = calcularDobras('personalizado', { triceps: 10, coxa: 15 }, pessoa('M', 30), ['triceps', 'coxa']);
  eq(r.soma, 25); eq(r.pct, null); eq(r.mGorda, null);
});
t('Dobra faltando gera erro', () => { let e = ''; try { calcularDobras('pollock3', { peitoral: 10 }, pessoa('M', 30)); } catch (x) { e = x.message; } eq(e.startsWith('Faltam'), true); });
t('Faixas de confirmação', () => { eq(foraDaFaixa('dobra', 81), true); eq(foraDaFaixa('peso', 29), true); eq(foraDaFaixa('circ', 90), false); });
t('Peso do dia = último registro', () => eq(pesoDoDia([{ ts: 2, kg: 80 }, { ts: 1, kg: 81 }, { ts: 3, kg: 79.5 }]), 79.5));
t('Circunferências: diferença vs medição anterior da mesma medida', () => {
  const r = diferencas([{ data: '1', valores: { cintura: 90, braco: 35 } }, { data: '2', valores: { cintura: 88 } }, { data: '3', valores: { braco: 36, cintura: 87.5 } }]);
  eq(r[1].dif.cintura, -2); eq(r[2].dif.braco, 1); eq(r[2].dif.cintura, -0.5); eq(r[0].dif.cintura, undefined);
});
t('Média móvel', () => { const m = mediaMovel([1, 2, 3, 4], 2); eq(m.join(), '1,1.5,2.5,3.5'); });

// ---------- Etapa 4: progresso e backup ----------
const P = await import('../js/progress.js');
const { validarBackup, migrarBackup } = await import('../js/backup.js');
const dd = (data, kcal, meta = 2000) => ({ data, tot: { kcal, prot: 100, carb: 200, gord: 50, fibra: 20, sodio_mg: 1500 }, meta: { kcal: meta, prot: 150, carb: 250, gord: 60 } });
t('Média móvel de 7 dias por calendário (não por posição)', () => {
  const m = P.mediaMovelDias([{ data: '2026-10-01', y: 80 }, { data: '2026-10-07', y: 79 }, { data: '2026-10-08', y: 78 }]);
  eq(m[0], 80); eq(m[1], 79.5); eq(m[2], 78.5);           // 08/10: janela 02–08 exclui 01/10
});
t('Semanas começam na segunda; média só dos dias registrados', () => {
  eq(P.inicioSemana('2026-10-11'), '2026-10-05'); eq(P.inicioSemana('2026-10-12'), '2026-10-12');
  const s = P.semanas([dd('2026-10-05', 1800), dd('2026-10-07', 2200), dd('2026-10-12', 2500, 2500)]);
  eq(s.length, 2); eq(s[0].kcal, 2000); eq(s[0].n, 2); eq(s[1].meta, 2500);
});
t('Aderência ±10%', () => {
  const a = P.aderencia([dd('1', 2000), dd('2', 2199), dd('3', 2300), dd('4', 1700)]);
  eq(a.dentro, 2); eq(a.acima, 1); eq(a.abaixo, 1); eq(a.pct, 50);
  eq(P.aderencia([]).pct, null);
});
t('Médias de macros e % das kcal', () => {
  const m = P.mediasMacros([dd('1', 1800), dd('2', 2200)]);
  eq(m.consumo.kcal, 2000); eq(m.meta.prot, 150);
  aprox(m.pct.prot + m.pct.carb + m.pct.gord, 100); aprox(m.pct.gord, (50 * 900) / (400 + 800 + 450));
});
t('Período: últimos n dias inclusive', () => {
  const l = P.noPeriodo([{ data: '2026-09-01' }, { data: '2026-10-02' }, { data: '2026-10-08' }], 7, '2026-10-08');
  eq(l.length, 2); eq(P.noPeriodo([{ data: 'x' }], null, 'y').length, 1);
});
t('Dias seguidos: conta até hoje, ou até ontem se hoje está vazio', () => {
  const s = new Set(['2026-10-05', '2026-10-06', '2026-10-07']);
  eq(P.sequencia(s, '2026-10-07'), 3); eq(P.sequencia(s, '2026-10-08'), 3); eq(P.sequencia(s, '2026-10-09'), 0);
  s.add('2026-10-08'); eq(P.sequencia(s, '2026-10-08'), 4);
});
const bkOk = { app: 'app-calorias', schemaVersion: 1, stores: { kv: [['perfil', { peso: 80 }], ['metas', {}]], diary: [['2026-10-08', diaVazio('2026-10-08')]] } };
t('Backup válido: contagem', () => { const v = validarBackup(bkOk); eq(v.ok, true); eq(v.contagem.diary, 1); });
t('Backup inválido é recusado antes de gravar', () => {
  eq(validarBackup(null).ok, false);
  eq(validarBackup({ ...bkOk, app: 'outro' }).ok, false);
  eq(validarBackup({ ...bkOk, schemaVersion: 99 }).erro.includes('mais nova'), true);
  eq(validarBackup({ ...bkOk, stores: { ...bkOk.stores, lixo: [] } }).ok, false);
  eq(validarBackup({ ...bkOk, stores: { kv: [['perfil', {}]], diary: [['a']] } }).ok, false);
  eq(validarBackup({ ...bkOk, stores: { kv: [] } }).erro, 'Backup sem perfil.');
});
t('Backup: ida e volta JSON preserva dados', () => {
  const volta = JSON.parse(JSON.stringify(bkOk));
  eq(validarBackup(volta).ok, true); eq(volta.stores.kv[0][1].peso, 80);
  eq(migrarBackup(volta).schemaVersion, SCHEMA_VERSION);
});
{
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const { VERSAO_APP } = await import('../js/versao.js');
  t('Versão do app igual à do service worker', () => eq(sw.match(/VERSAO = '([^']+)'/)[1], VERSAO_APP));
  t('Todo arquivo listado no service worker existe', () => {
    const { existsSync } = process.getBuiltinModule('node:fs');
    const lista = [...sw.matchAll(/'([^']+\.(?:js|css|json|html|png|webmanifest))'/g)].map((m) => m[1]);
    const faltam = lista.filter((a) => !existsSync(new URL('../' + a, import.meta.url)));
    if (faltam.length) throw new Error(faltam.join(', '));
  });
}
t('Service worker lista todos os módulos JS', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const { readdirSync } = process.getBuiltinModule('node:fs');
  const arqs = [...readdirSync(new URL('../js/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f),
    ...readdirSync(new URL('../js/views/', import.meta.url)).map((f) => 'js/views/' + f)];
  const faltando = arqs.filter((a) => !sw.includes(`'${a}'`));
  if (faltando.length) throw new Error('faltam no sw.js: ' + faltando.join(', '));
});

// ---------- Estimativa por foto (IA) e backup no Drive ----------
const { normalizarEstimativa, mensagemErro, chaveValida, limparChave } = await import('../js/ia.js');
t('IA: aceita chave antiga (AIza…), nova com ponto (AQ.…) e colada com espaços', () => {
  eq(chaveValida('AIzaSyD-abc_DEF1234567890abcdefghijk'), true);
  eq(chaveValida('AQ.Ab8RN6Kx_y-Z0123456789abcdefGHIJ'), true);
  eq(chaveValida(' AIzaSyD-abc_DEF12345\n67890abcdefghijk '), true);
  eq(limparChave(' "AQ.abc"\n'), 'AQ.abc');
  eq(chaveValida('curta'), false); eq(chaveValida('https://aistudio.google.com/apikey'), false);
});
t('IA: normaliza resposta, descarta inválidos e limita valores', () => {
  const r = normalizarEstimativa({ itens: [
    { nome: ' Arroz branco cozido ', gramas: 150, kcal: 192, prot: 3.8, carb: 42, gord: 0.3, fibra: 2.4 },
    { nome: '', gramas: 10, kcal: 50, prot: 1, carb: 1, gord: 1 },
    { nome: 'Feijão', gramas: -5, kcal: 'x', prot: 1, carb: 1, gord: 1 },
    { nome: 'Bife', gramas: 9999, kcal: 400, prot: 'abc', carb: 0, gord: 20 },
  ], observacao: 'ok' });
  eq(r.itens.length, 2); eq(r.itens[0].nome, 'Arroz branco cozido'); eq(r.itens[0].g, 150); eq(r.itens[0].fibra, 2.4);
  eq(r.itens[1].g, 5000); eq(r.itens[1].prot, 0); eq(r.itens[1].fibra, null); eq(r.obs, 'ok');
  eq(normalizarEstimativa(null).itens.length, 0);
});
t('IA: mensagens de erro (cota, chave)', () => {
  if (!/Cota gratuita/.test(mensagemErro(429))) throw new Error('429');
  if (!/inválida/.test(mensagemErro(400, 'API key not valid'))) throw new Error('400');
});
const { backupDevido, montarMultipart } = await import('../js/drive.js');
t('Drive: backup devido só se conectado, automático, alterado e após o intervalo', () => {
  const H = 3600000, st = { conectado: true, auto: true, ultimo: 100 * H };
  eq(backupDevido(st, 101 * H, 121 * H), true);
  eq(backupDevido(st, 101 * H, 110 * H), false, 'intervalo');
  eq(backupDevido(st, 99 * H, 130 * H), false, 'sem alteração');
  eq(backupDevido({ ...st, auto: false }, 101 * H, 130 * H), false, 'desligado');
  eq(backupDevido({ ...st, conectado: false }, 101 * H, 130 * H), false, 'desconectado');
  eq(backupDevido({ conectado: true, auto: true, ultimo: 0 }, 5, 6, 0), true, 'nunca enviado');
});
const { corDaBolinha, precisaSessaoWorker } = await import('../js/sync-estado.js');
t('Sync: cor da bolinha (verde, amarela, vermelha, cinza)', () => {
  eq(corDaBolinha({ estado: 'ok', ultimoOk: 1, pendentes: 0 }, 'novo').status, 'ok');
  eq(corDaBolinha({ estado: 'pendente', pendentes: 3 }, 'novo').status, 'sincronizando');
  eq(corDaBolinha({ estado: 'pendente', pendentes: 3 }, 'novo').txt, 'Sincronizando… 3 pendentes');
  eq(corDaBolinha({ estado: 'conectando' }, 'novo').status, 'sincronizando');
  eq(corDaBolinha({ estado: 'erro' }, 'novo').status, 'erro');
  eq(corDaBolinha({ estado: 'erro' }, 'novo').txt, 'Erro: toque para tentar');
  eq(corDaBolinha({ estado: 'ok' }, 'antigo').status, 'erro', 'modo antigo = sem servidor');
  eq(corDaBolinha(null, 'antigo').status, 'erro');
  eq(corDaBolinha({ estado: 'ok' }, 'novo', false).status, 'offline');
  eq(corDaBolinha({ estado: 'offline' }, 'novo').status, 'offline');
});
t('Sync: precisa obter a sessão do Worker sozinho?', () => {
  const D = 24 * 3600 * 1000, agora = 1e12, url = 'https://w.exemplo';
  eq(precisaSessaoWorker({ url, sessao: null, agora }), true, 'sem sessão');
  eq(precisaSessaoWorker({ url, sessao: { token: 'x', exp: agora + 5 * D }, agora }), true, 'vence em 5 dias');
  eq(precisaSessaoWorker({ url, sessao: { token: 'x', exp: agora + 20 * D }, agora }), false, 'sessão boa');
  eq(precisaSessaoWorker({ url: '', sessao: null, agora }), false, 'sem Worker');
  eq(precisaSessaoWorker({ url, sessao: null, agora, loginFeito: false }), false, 'sem login');
});
t('Drive: corpo multipart com metadados e conteúdo', () => {
  const { partes, tipo } = montarMultipart({ name: 'a.json' }, '{"x":1}', 'B');
  eq(tipo, 'multipart/related; boundary=B');
  eq(partes.join(''), ['--B', 'Content-Type: application/json; charset=UTF-8', '', '{"name":"a.json"}', '--B', 'Content-Type: application/json', '', '{"x":1}', '--B--'].join('\r\n'));
});

// ---------- Progresso: tendência, gasto real, projeção, relatório, calendário, origem ----------
t('Tendência de peso (EMA 0,1 com interpolação)', () => {
  const tr = P.tendenciaPeso([{ data: '2026-01-01', kg: 80 }, { data: '2026-01-03', kg: 82 }]);
  eq(tr.length, 3); aprox(tr[0].y, 80); aprox(tr[1].y, 80.1); aprox(tr[2].y, 80.29);
  eq(tr[1].real, false); eq(tr[2].real, true); eq(P.tendenciaPeso([]).length, 0);
});
t('Inclinação e ritmo semanal', () => {
  const pts = Array.from({ length: 10 }, (_, i) => ({ data: somarDias('2026-01-01', i), y: 80 - 0.1 * i }));
  aprox(P.inclinacao(pts), -0.1); aprox(P.ritmoSemanal(pts, '2026-01-10'), -0.7);
  eq(P.ritmoSemanal(pts.slice(0, 5), '2026-01-05'), null);
});
const tendSint = Array.from({ length: 28 }, (_, k) => ({ data: somarDias('2026-02-01', k), y: 80 - 0.05 * k }));
const diasSint = tendSint.map((p) => ({ data: p.data, tot: { kcal: 2000, prot: 150 }, meta: { kcal: 2000 } }));
t('Gasto real (TDEE adaptativo): consumo − Δtendência × 7700 / dias', () => {
  const r = P.tdeeAdaptativo(diasSint, tendSint, '2026-02-28');
  aprox(r.deltaKg, -1.35, 1e-9); aprox(r.tdee, 2000 + (1.35 * 7700) / 28, 1e-6); eq(r.confianca, 'alta'); eq(r.registrados, 28);
  eq(P.tdeeAdaptativo(diasSint.slice(0, 9), tendSint, '2026-02-28'), null, 'poucos dias registrados');
  eq(P.tdeeAdaptativo(diasSint, tendSint.slice(0, 10), '2026-02-10'), null, 'tendência curta');
  eq(P.metaSugerida(2371.25, -550, 1500), 1820); eq(P.metaSugerida(1700, -550, 1500), 1500, 'piso');
});
t('Projeção do peso-alvo e fração do caminho', () => {
  const p = P.projecao(80, 75, -0.5, '2026-01-01');
  aprox(p.semanas, 10); eq(p.data, '2026-03-12');
  eq(P.projecao(80, 75, 0.3, '2026-01-01'), null, 'direção errada');
  eq(P.projecao(75.02, 75, -0.5, '2026-01-01').atingido, true);
  aprox(P.fracaoAlvo(85, 80, 75), 0.5); eq(P.fracaoAlvo(85, 86, 75), 0); eq(P.fracaoAlvo(85, 70, 75), 1);
});
t('Comparação com o período anterior', () => {
  const c = P.compararPeriodos(diasSint, 14, '2026-02-28');
  eq(c.n[0], 14); eq(c.n[1], 14); aprox(c.kcal[0], 2000);
});
t('Relatório semanal', () => {
  const ds = [dd('2026-02-02', 2000), dd('2026-02-03', 2600), dd('2026-02-04', 1900), dd('2026-02-10', 1000)];
  const r = P.relatorioSemana(ds, tendSint, '2026-02-02');
  eq(r.registrados, 3); eq(r.melhor.data, '2026-02-02'); eq(r.pior.data, '2026-02-03'); eq(r.aderencia.dentro, 2);
  aprox(r.deltaPeso, -0.05 * 7, 1e-9);
});
t('Calendário: grade do mês começa na segunda e situação do dia', () => {
  const g = P.gradeMes(2026, 10);                       // 01/10/2026 é quinta-feira
  eq(g.length, 35); eq(g[2], null); eq(g[3], '2026-10-01'); eq(g[33], '2026-10-31');
  eq(P.situacaoDia(dd('x', 2050)), 'meta'); eq(P.situacaoDia(dd('x', 2300)), 'acima'); eq(P.situacaoDia(dd('x', 1700)), 'abaixo'); eq(P.situacaoDia(null), null);
});
t('De onde vêm as calorias (por refeição e por alimento)', () => {
  const it = (foodId, nome, kcal, prot) => ({ foodId, nome, n: { kcal, prot } });
  const ds = [
    { data: '1', nomes: { almoco: 'Almoço', cafe: 'Café' }, refeicoes: { almoco: [it('taco-3', 'Arroz', 300, 6), it(null, 'Feijão (≈100 g)', 100, 5)], cafe: [it('x', 'Pão', 100, 4)] } },
    { data: '2', nomes: { almoco: 'Almoço' }, refeicoes: { almoco: [it('taco-3', 'Arroz', 300, 6), it(null, 'Feijão (≈150 g)', 100, 5)] } },
  ];
  const o = P.origemCalorias(ds);
  eq(o.porRefeicao[0].id, 'almoco'); aprox(o.porRefeicao[0].kcal, 400); aprox(o.porRefeicao[0].pct, 800 / 900 * 100);
  eq(o.topKcal[0].nome, 'Arroz'); eq(o.topKcal[0].vezes, 2); eq(o.topKcal[1].nome, 'Feijão'); eq(o.topKcal[1].vezes, 2);
});

// ---------- Pacotes 2 e 3 ----------
const G2 = await import('../js/goals.js');
t('Dia de treino: soma o extra (vigente na data) em carboidratos', () => {
  const metas = G2.metasIniciais({ sexo: 'M', idade: 30, peso: 80, altura: 180, atividade: 'moderado', objetivo: 'manter', ritmo: 0 }, '2026-01-01');
  const comExtra = G2.registrarHistorico({ ...metas, treinoExtra: 300 }, '2026-02-01');
  const normal = G2.metaDoDia(comExtra, '2026-02-05', 80);
  const treino = G2.metaDoDia(comExtra, '2026-02-05', 80, { treino: true });
  aprox(treino.kcal - normal.kcal, 300); aprox(treino.carb - normal.carb, 75); aprox(treino.prot, normal.prot);
  const antes = G2.metaDoDia(comExtra, '2026-01-10', 80, { treino: true });
  aprox(antes.kcal, G2.metaDoDia(comExtra, '2026-01-10', 80).kcal, 1e-9, 'antes do extra existir');
});
const D2 = await import('../js/diary.js');
t('Refeições salvas: snapshot sem ids e lançamento com ids novos', () => {
  const it1 = D2.criarItem(arroz, 150), it2 = D2.criarItem(frango, 120);
  const s = D2.criarRefeicaoSalva('Almoço padrão', [it1, it2]);
  eq(s.itens.length, 2); eq(s.itens[0].id, undefined);
  const d = D2.lancarSalva(D2.diaVazio('2026-01-01'), 'almoco', 'Almoço', s);
  eq(d.refeicoes.almoco.length, 2); if (d.refeicoes.almoco[0].id === it1.id) throw new Error('id repetido');
  aprox(D2.totalDia(d).kcal, it1.n.kcal + it2.n.kcal);
});
t('Sugestões pela refeição: frequência ≥ 2, mais frequente primeiro', () => {
  const dia = (data, ids) => ({ data, nomes: {}, refeicoes: { cafe: ids.map((id) => ({ foodId: id, g: 50, porcao: null, n: { kcal: 1, prot: 0 } })) } });
  const s = D2.sugestoesRefeicao([dia('2026-01-01', ['pao', 'cafe']), dia('2026-01-02', ['pao', 'leite']), dia('2026-01-03', ['pao', 'cafe']), dia('2026-01-04', ['leite'])], 'cafe');
  eq(s.map((x) => x.foodId).join(','), 'pao,leite,cafe'); eq(s[0].vezes, 3);
  eq(D2.alvoProteinaRefeicao(80), 32);
});
t('Proteína por refeição e anotações do dia', () => {
  const it = (prot) => ({ n: { kcal: 100, prot } });
  const ds = [{ data: '2026-01-01', nomes: {}, refeicoes: { cafe: [it(10), it(15)], almoco: [it(40)] }, tags: ['treino'] },
    { data: '2026-01-02', nomes: {}, refeicoes: { cafe: [it(20)], almoco: [] }, nota: 'festa' }];
  const r = P.proteinaPorRefeicao(ds);
  aprox(r.find((x) => x.id === 'cafe').prot, 22.5); eq(r.find((x) => x.id === 'almoco').dias, 1);
  eq(P.anotacoesEntre(ds, '2026-01-01', '2026-01-07').length, 2);
});
const F2 = await import('../js/foods.js');
t('Correspondência IA → TACO (exata e por aproximação)', () => {
  const c1 = F2.correspondencias(idx, { nomeTaco: 'Arroz, tipo 1, cozido', nome: 'Arroz' });
  eq(c1.exata, true); eq(c1.opcoes[0].nome, 'Arroz, tipo 1, cozido');
  const c2 = F2.correspondencias(idx, { nomeTaco: 'Banana, prata, crua, xyzinexistente', nome: 'qwerty' });
  eq(c2.exata, false); if (!c2.opcoes[0]?.nome.startsWith('Banana, prata')) throw new Error('aproximação');
  eq(F2.correspondencias(idx, { nomeTaco: '', nome: 'zzzz' }).opcoes.length, 0);
});
const IA2 = await import('../js/ia.js');
t('Rótulo: por porção vira por 100 g; por 100 g mantém', () => {
  const a = IA2.rotuloParaAlimento({ nome: 'Whey', marca: 'Marca X', porcao_g: 30, porcao_desc: '1 scoop', base: 'porcao', kcal: 120, prot: 24, carb: 3, gord: 1.5, sodio_mg: 60 });
  aprox(a.kcal, 400); aprox(a.prot, 80); aprox(a.sodio_mg, 200); eq(a.nome, 'Whey — Marca X'); eq(a.porcoes[0].g, 30); eq(a.porcoes[0].nome, '1 scoop');
  eq(a.falta.join(','), 'fibra');
  const b = IA2.rotuloParaAlimento({ nome: 'Granola', base: '100g', kcal: 420, prot: 9 });
  aprox(b.kcal, 420); eq(b.porcoes.length, 0);
  eq(IA2.rotuloParaAlimento({ nome: 'x', base: 'porcao', kcal: 100 }), null, 'porção sem gramas');
  eq(IA2.rotuloParaAlimento({ nome: 'x' }), null, 'sem kcal');
});
t('IA: nome no estilo TACO é preservado', () => {
  eq(IA2.normalizarEstimativa({ itens: [{ nome: 'Arroz', nome_taco: 'Arroz, tipo 1, cozido', gramas: 100, kcal: 128, prot: 2.5, carb: 28, gord: 0.2 }] }).itens[0].nomeTaco, 'Arroz, tipo 1, cozido');
});

// ---------- Pacote 4 ----------
const OFF4 = await import('../js/off.js');
t('Código de barras: dígito verificador GTIN', () => {
  eq(OFF4.digitoOk('7891000100103'), true); eq(OFF4.digitoOk('7891000100104'), false);
  eq(OFF4.digitoOk('96385074'), true); eq(OFF4.digitoOk('036000291452'), true); eq(OFF4.digitoOk('123'), false);
});
const M4 = await import('../js/micros.js');
t('Micronutrientes: soma por gramas, cobertura e referência por sexo', () => {
  const ovo = { id: 'o', nome: 'Ovo', kcal: 146, prot: 13, carb: 0.6, gord: 9.5, fibra: 0, sodio_mg: 146, mic: { calcio_mg: 49, ferro_mg: 1.5 } };
  const it = D2.criarItem(ovo, 100);
  eq(it.por100.mic.calcio_mg, 49, 'snapshot guarda mic');
  eq(D2.alterarQuantidade(it, 50).por100.mic.ferro_mg, 1.5, 'mic sobrevive à edição');
  const rap = D2.criarItemRapido({ nome: 'x', kcal: 146 });
  const r = M4.somarMicros([D2.criarItem(ovo, 50), rap]);
  aprox(r.tot.calcio_mg, 24.5); aprox(r.cobertura, 73 / (73 + 146));
  const fe = M4.MICROS.find((m) => m[0] === 'ferro_mg'), mg = M4.MICROS.find((m) => m[0] === 'magnesio_mg');
  eq(M4.refMicro(fe, 'M'), 8); eq(M4.refMicro(fe, 'F'), 18); eq(M4.refMicro(mg, 'M', 35), 420);
});
const E4 = await import('../js/exportar.js');
t('CSV do diário: separador ;, vírgula decimal, aspas e BOM', () => {
  let d = D2.adicionarItem(D2.diaVazio('2026-10-08'), 'almoco', 'Almoço', D2.criarItem({ ...arroz, nome: 'Arroz; "tipo 1"' }, 150));
  d = { ...d, tags: ['treino'], nota: 'perna' };
  const c = E4.csvItens([d], { almoco: 'Almoço' }).split('\r\n');
  eq(c[0].charCodeAt(0), 0xFEFF); eq(c.length, 2);
  if (!c[1].startsWith('08/10/2026;Almoço;"Arroz; ""tipo 1""";150;;192;3,8')) throw new Error(c[1]);
  const t2 = E4.csvTotais([d], () => ({ kcal: 2000, prot: 150, carb: 200, gord: 60 })).split('\r\n');
  if (!t2[1].startsWith('08/10/2026;192;2000;3,8;150')) throw new Error(t2[1]);
  if (!t2[1].endsWith(';treino;perna')) throw new Error(t2[1]);
});
t('Base TACO traz micronutrientes (ex.: ovo cozido, laranja)', () => {
  const ovo = base.find((f) => f.id === 'taco-488'), lar = base.find((f) => f.id === 'taco-210');
  eq(ovo.mic.colest_mg, 397); eq(ovo.mic.vita_ug, 32); eq(lar.mic.vitc_mg, 34.7);
  if (base.filter((f) => f.mic).length < 500) throw new Error('poucos alimentos com micronutrientes');
});

// ---------- Pacote 5 ----------
const C5 = await import('../js/cores.js');
t('Cores: padrão não gera CSS; personalizadas geram claro e escuro', () => {
  eq(C5.cssCores({}), '');
  eq(C5.cssCores({ ...C5.CORES_PADRAO }), '');
  const css = C5.cssCores({ prot: '#123456' });
  if (!css.includes('--prot:#123456') || !css.includes('[data-tema="escuro"]') || css.includes('--acento')) throw new Error(css);
  const a = C5.cssCores({ acento: '#2f5f9e' });
  if (!a.includes('--acento:#2f5f9e') || !a.includes('--bg:') || !a.includes('prefers-color-scheme: dark')) throw new Error(a);
});
t('Parcela das refeições: padrão soma 100%, personalizada e refeição nova', () => {
  const refs = [{ id: 'cafe' }, { id: 'almoco' }, { id: 'lanche' }, { id: 'jantar' }, { id: 'ceia' }];
  const d = D2.distribuicaoRefeicoes(refs);
  aprox(d.cafe, 0.25); aprox(d.almoco, 0.35); aprox(Object.values(d).reduce((s, v) => s + v, 0), 1);
  const d2 = D2.distribuicaoRefeicoes([...refs, { id: 'pre' }], {});          // padrão já soma 100 → nova ganha parte igual e tudo é normalizado
  aprox(Object.values(d2).reduce((s, v) => s + v, 0), 1); aprox(d2.pre, 1 / 7);
  const d3 = D2.distribuicaoRefeicoes([{ id: 'a' }, { id: 'b' }]);           // sem referência: divide igual
  aprox(d3.a, 0.5);
  const d4 = D2.distribuicaoRefeicoes(refs, { cafe: 30, almoco: 33.3, lanche: 9.5, jantar: 23.8, ceia: 3.4 });
  aprox(d4.cafe, 0.3);
});
const U5 = await import('../js/utils.js');
t('Gramas sem casas decimais só na exibição', () => {
  eq(U5.fmtG(38.2), '38'); eq(U5.fmtG(38.6), '39'); eq(U5.fmtG(null), '—');
});

// ---------- Pacote 6 ----------
const L6 = await import('../js/layout-ordem.js');
t('Layout: sem ordem salva = padrão; ids desconhecidos e repetidos saem', () => {
  eq(L6.mesclarOrdem(['a', 'b', 'c']).join(), 'a,b,c');
  eq(L6.mesclarOrdem(['a', 'b', 'c'], ['c', 'x', 'a', 'c', 'b']).join(), 'c,a,b');
});
t('Layout: bloco novo (versão futura) entra na posição padrão', () => {
  eq(L6.mesclarOrdem(['a', 'novo', 'b', 'c'], ['c', 'b', 'a']).join(), 'c,novo,b,a');
  eq(L6.mesclarOrdem(['a', 'b', 'fim'], ['b', 'a']).join(), 'b,a,fim');
});
t('Layout: ordenar elementos pela ordem (desconhecidos no fim, estável, sem mutar)', () => {
  const els = [{ b: 'agua' }, { b: '?' }, { b: 'semana' }, { b: 'resumo' }];
  const r = L6.ordenarPorOrdem(els, ['semana', 'resumo', 'agua'], (e) => e.b);
  eq(r.map((e) => e.b).join(), 'semana,resumo,agua,?'); eq(els[0].b, 'agua');
  eq(L6.ordenarPorOrdem(['x', 'y', 'b', 'a'], ['a', 'b']).join(), 'a,b,x,y');
});
t('Layout: blocos padrão sem ids repetidos em cada tela', () => {
  for (const [tela, l] of Object.entries(L6.BLOCOS)) eq(new Set(l.map(([id]) => id)).size, l.length, tela);
});
const F6 = await import('../js/foods.js');
t('ehLiquido: bebidas sim; pó, condensado e sólidos não', () => {
  eq(F6.ehLiquido({ nome: 'Leite, de vaca, integral', grupo: 'Leite e derivados' }), true);
  eq(F6.ehLiquido({ nome: 'Suco de laranja', grupo: '' }), true);
  eq(F6.ehLiquido({ nome: 'Café, infusão 10%', grupo: '' }), true);
  eq(F6.ehLiquido({ nome: 'Qualquer', grupo: 'Bebidas (alcoólicas e não alcoólicas)' }), true);
  eq(F6.ehLiquido({ nome: 'Leite, de vaca, integral, pó', grupo: '' }), false);
  eq(F6.ehLiquido({ nome: 'Leite, condensado', grupo: '' }), false);
  eq(F6.ehLiquido({ nome: 'Arroz, tipo 1, cozido', grupo: 'Cereais' }), false);
  eq(F6.ehLiquido({ nome: 'Chocolate, ao leite', grupo: '' }), false);
});
t('Densidade mL→g: porcoes.json (leite 1,03, óleo/azeite 0,92, mel 1,42), campo próprio e padrão 1', () => {
  const tab = JSON.parse(readFileSync(new URL('../porcoes.json', import.meta.url), 'utf8'));
  if (!tab.densidades?.fonte) throw new Error('densidades sem fonte citada');
  aprox(F6.densidadeDe({ nome: 'Leite, de vaca, integral' }, tab), 1.03);
  aprox(F6.densidadeDe({ nome: 'Óleo, de soja' }, tab), 0.92);
  aprox(F6.densidadeDe({ nome: 'Azeite, de oliva, extra virgem' }, tab), 0.92);
  aprox(F6.densidadeDe({ nome: 'Mel, de abelha' }, tab), 1.42);
  aprox(F6.densidadeDe({ nome: 'Melancia, crua' }, tab), 1);
  aprox(F6.densidadeDe({ nome: 'Leite, de vaca, integral, pó' }, tab), 1);
  aprox(F6.densidadeDe({ nome: 'Leite, condensado' }, tab), 1);
  aprox(F6.densidadeDe({ nome: 'Suco de uva' }, tab), 1);
  aprox(F6.densidadeDe({ nome: 'Meu leite', densidade: 1.035 }, tab), 1.035);
  aprox(F6.densidadeDe({ nome: 'Leite' }, {}), 1);
});

// ---------- Pacote 7 ----------
const I7 = await import('../js/inteligencia.js');
const fArroz = { id: 'arroz', nome: 'Arroz cozido', kcal: 128, prot: 2.5, carb: 28.1, gord: 0.2 };
const fFrango = { id: 'frango', nome: 'Frango grelhado', kcal: 159, prot: 32, carb: 0, gord: 2.5 };
const fAzeite = { id: 'azeite', nome: 'Azeite', kcal: 884, prot: 0, carb: 0, gord: 100 };
const fLeite = { id: 'leite', nome: 'Leite integral', kcal: null };
const itemDe = (f, g) => ({ foodId: f.id, nome: f.nome, g, n: { kcal: (f.kcal || 0) * g / 100 } });
const diaCom = (data, ref, ...its) => ({ data, refeicoes: { [ref]: its } });
t('Candidatos: frequência, mediana dos gramas, favoritos e sem kcal fora', () => {
  const ds = [diaCom('2026-01-01', 'almoco', itemDe(fArroz, 100), itemDe(fFrango, 120)), diaCom('2026-01-02', 'almoco', itemDe(fArroz, 200)),
    diaCom('2026-01-03', 'almoco', itemDe(fArroz, 150), itemDe(fLeite, 200))];
  const por = { arroz: fArroz, frango: fFrango, azeite: fAzeite, leite: fLeite };
  const c = I7.candidatosFrequentes(ds, (id) => por[id], { favoritos: ['azeite'], ultimaQtd: { azeite: { g: 10 } } });
  eq(c.map((x) => x.food.id).join(), 'arroz,azeite,frango');
  eq(c[0].gTipico, 150); eq(c.find((x) => x.food.id === 'azeite').gTipico, 10);
  eq(I7.candidatosFrequentes(ds, (id) => por[id], { refId: 'cafe' }).length, 0);
  eq(I7.candidatosFrequentes(ds, (id) => por[id], { refId: 'almoco' }).length, 2);
});
t('O que comer agora: combinações próximas do restante, distintas, dentro dos limites de porção', () => {
  const cands = [{ food: fArroz, gTipico: 150, vezes: 5 }, { food: fFrango, gTipico: 120, vezes: 4 }, { food: fAzeite, gTipico: 10, vezes: 2 }];
  const r = { kcal: 600, prot: 45, carb: 60, gord: 10 };
  const combos = I7.sugerirCombinacoes(r, cands);
  if (!combos.length || combos.length > 3) throw new Error('n combos ' + combos.length);
  const melhor = combos[0];
  if (Math.abs(melhor.tot.kcal - 600) > 120) throw new Error('kcal longe: ' + melhor.tot.kcal);
  for (const c of combos) for (const it of c.itens) {
    const ct = cands.find((x) => x.food === it.food);
    if (it.g < ct.gTipico * 0.5 - 5 || it.g > ct.gTipico * 2 + 5 || it.g % 5) throw new Error('porção fora: ' + it.food.id + ' ' + it.g);
  }
  eq(new Set(combos.map((c) => c.itens.map((i) => i.food.id).sort().join())).size, combos.length);
  for (let i = 1; i < combos.length; i++) if (combos[i].erro < combos[i - 1].erro) throw new Error('ordem');
});
t('O que comer agora: meta batida ou sem candidatos = nenhuma sugestão', () => {
  eq(I7.sugerirCombinacoes({ kcal: 30, prot: 0, carb: 0, gord: 0 }, [{ food: fArroz, gTipico: 100 }]).length, 0);
  eq(I7.sugerirCombinacoes({ kcal: 500, prot: 30, carb: 50, gord: 10 }, []).length, 0);
  eq(I7.erroCombinacao({ kcal: 500, prot: 30, carb: 50, gord: 10 }, { kcal: 500, prot: 30, carb: 50, gord: 10 }), 0);
  if (!(I7.erroCombinacao({ kcal: 600, prot: 30, carb: 50, gord: 10 }, { kcal: 500, prot: 30, carb: 50, gord: 10 })
    > I7.erroCombinacao({ kcal: 400, prot: 30, carb: 50, gord: 10 }, { kcal: 500, prot: 30, carb: 50, gord: 10 }))) throw new Error('passar deve pesar mais');
});
t('Próxima refeição: parcela entre as refeições vazias a partir dela', () => {
  const ordem = ['cafe', 'almoco', 'lanche', 'jantar', 'ceia'], dist = { cafe: 0.25, almoco: 0.35, lanche: 0.1, jantar: 0.25, ceia: 0.05 };
  aprox(I7.fracaoProximaRefeicao('lanche', ordem, new Set(['lanche', 'jantar', 'ceia']), dist), 0.25);
  aprox(I7.fracaoProximaRefeicao('jantar', ordem, new Set(['jantar']), dist), 1);
  aprox(I7.fracaoProximaRefeicao('almoco', ordem, new Set(['jantar']), dist), 0.35 / 0.6);   // almoço já tem itens: conta ele + vazias seguintes
  aprox(I7.fracaoProximaRefeicao('x', ordem, new Set(), dist), 1);
});
t('Refeição de sempre: alimentos em ≥ 40% dos dias (mín. 3 dias), item mais recente', () => {
  const pao = { id: 'pao', nome: 'Pão' }, cafe = { id: 'cafe', nome: 'Café' }, ovo = { id: 'ovo', nome: 'Ovo' };
  const ds = [diaCom('2026-01-01', 'cafe', itemDe(pao, 50), itemDe(cafe, 100)), diaCom('2026-01-02', 'cafe', itemDe(pao, 50), itemDe(ovo, 50)),
    diaCom('2026-01-03', 'cafe', itemDe(pao, 60), itemDe(cafe, 120)), diaCom('2026-01-04', 'cafe', itemDe(pao, 70))];
  const s = I7.refeicaoDeSempre(ds, 'cafe');
  eq(s.map((i) => i.foodId).join(), 'pao,cafe'); eq(s[0].g, 70); eq(s[1].g, 120);
  eq(I7.refeicaoDeSempre(ds.slice(0, 2), 'cafe').length, 0);
  eq(I7.refeicaoDeSempre(ds, 'jantar').length, 0);
});
t('Lançamento suspeito: azeite em excesso, kcal enorme, muito acima do usual e do padrão', () => {
  if (!I7.avaliarSuspeito(fAzeite, 1000)) throw new Error('1000 g azeite');
  eq(I7.avaliarSuspeito(fAzeite, 13), null);
  if (!I7.avaliarSuspeito(fArroz, 2000)) throw new Error('arroz 2000 g');
  eq(I7.avaliarSuspeito(fArroz, 200), null);
  if (!I7.avaliarSuspeito(fArroz, 900, { gUsual: 150 })) throw new Error('6× o usual');
  eq(I7.avaliarSuspeito(fArroz, 300, { gUsual: 150 }), null);
  const hist = Array.from({ length: 40 }, (_, i) => 100 + i * 5);   // itens de 100 a 295 kcal
  if (!I7.avaliarSuspeito({ nome: 'x', kcal: 900 }, 100, { kcalItensUsuario: hist })) throw new Error('acima do padrão');
  eq(I7.avaliarSuspeito({ nome: 'x', kcal: 500 }, 100, { kcalItensUsuario: hist }), null);
  eq(I7.percentil([1, 2, 3, 4], 0.5), 2); eq(I7.percentil([], 0.5), null);
});

// ---------- Pacote 8 ----------
const Q8 = await import('../js/ia-cota.js');
const memoria = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
t('Cota da IA: conta por dia local, zera no dia seguinte, limite editável e com faixa', () => {
  const st = memoria();
  eq(Q8.limiteDiario(st), Q8.LIMITE_PADRAO); eq(Q8.restantesHoje(st, '2026-10-09'), Q8.LIMITE_PADRAO);
  Q8.registrarUso(st, '2026-10-09'); Q8.registrarUso(st, '2026-10-09');
  eq(Q8.usoHoje(st, '2026-10-09'), 2); eq(Q8.restantesHoje(st, '2026-10-09'), Q8.LIMITE_PADRAO - 2);
  eq(Q8.usoHoje(st, '2026-10-10'), 0);
  Q8.registrarUso(st, '2026-10-10'); eq(Q8.usoHoje(st, '2026-10-10'), 1);
  Q8.definirLimite(1, st); eq(Q8.restantesHoje(st, '2026-10-10'), 0);
  Q8.definirLimite(9999, st); eq(Q8.limiteDiario(st), Q8.LIMITE_PADRAO);
  eq(Q8.usoHoje(null, '2026-10-10'), 0);
});
const L8 = await import('../js/ia-local.js');
const dispLocal8 = await L8.localDisponivel();
t('IA do Chrome: esquema do Gemini vira JSON Schema; sem LanguageModel = indisponível', () => {
  const js = L8.paraJsonSchema({ type: 'OBJECT', properties: { a: { type: 'NUMBER' }, l: { type: 'ARRAY', items: { type: 'STRING' } },
    e: { type: 'STRING', enum: ['x'] }, n: { type: 'STRING', nullable: true } }, required: ['a'] });
  eq(js.type, 'object'); eq(js.properties.a.type, 'number'); eq(js.properties.l.items.type, 'string');
  eq(js.properties.e.enum[0], 'x'); eq(js.required[0], 'a'); eq(JSON.stringify(js.properties.n.type), '["string","null"]');
  eq(dispLocal8, false);
});
const IA8 = await import('../js/ia.js');
t('Coach: resposta limpa (até 3 observações + ação), inválida = null', () => {
  const r = IA8.normalizarCoach({ observacoes: [' a ', '', 'b', 'c', 'd'], acao: ' faça x ' });
  eq(r.observacoes.join('|'), 'a|b|c'); eq(r.acao, 'faça x');
  eq(IA8.normalizarCoach({ observacoes: [], acao: 'x' }), null); eq(IA8.normalizarCoach({ observacoes: ['a'] }), null); eq(IA8.normalizarCoach(null), null);
});
const C8 = await import('../js/coach.js');
t('Coach: só números agregados (sem nomes de alimentos nem notas), arredondados', () => {
  const rel = { inicio: '2026-09-28', fim: '2026-10-04', registrados: 6, aderencia: { dentro: 4, acima: 1, abaixo: 1 },
    medias: { consumo: { kcal: 2210.4, prot: 150.6, carb: 240.2, gord: 70.1, fibra: 25.5, sodio_mg: 2300.7 }, meta: { kcal: 2200, prot: 160, carb: 250, gord: 70 } },
    deltaPeso: -0.34, pesoFim: 79.66 };
  const relAnt = { registrados: 5, aderencia: { dentro: 2 }, medias: { consumo: { kcal: 2400 } } };
  const n = C8.numerosCoach({ rel, relAnt, perfil: { objetivo: 'perder', ritmo: 0.5, nome: 'Fulano' }, pesoKg: 80,
    tags: C8.contarEtiquetas([{ tags: ['treino'], nota: 'segredo' }, { tags: ['treino', 'festa'] }]) });
  eq(n.media_diaria.kcal, 2210); eq(n.media_diaria.proteina_g, 151); eq(n.proteina_g_por_kg, 1.9);
  eq(n.variacao_peso_semana_kg, -0.3); eq(n.peso_tendencia_kg, 79.7); eq(n.ritmo_planejado_kg_semana, 0.5);
  eq(n.semana_anterior.media_kcal, 2400); eq(n.etiquetas_dias.treino, 2); eq(n.etiquetas_dias.festa, 1);
  const txt = JSON.stringify(n);
  if (txt.includes('segredo') || txt.includes('Fulano')) throw new Error('vazou texto pessoal');
  eq(C8.numerosCoach({ rel: { ...rel, deltaPeso: null, pesoFim: null }, perfil: { objetivo: 'manter' } }).ritmo_planejado_kg_semana, 0);
});
t('Coach: cache por semana guarda as 12 mais recentes', () => {
  let c = {};
  for (let i = 1; i <= 14; i++) c = C8.guardarResposta(c, `2026-01-${String(i).padStart(2, '0')}`, { acao: String(i) });
  eq(Object.keys(c).length, 12); eq(c['2026-01-14'].acao, '14'); eq(c['2026-01-01'], undefined);
});

// ---------- Pacote 9 ----------
// Contraste WCAG 2.x (W3C, "relative luminance" e "contrast ratio") dos pares de cores usados com texto.
const hex = (h) => { const v = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)); };
const lumW = (rgb) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; const [r, g, b] = rgb.map(f); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contraste = (a, b) => { const l1 = lumW(a), l2 = lumW(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
const css9 = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const tokens = (bloco) => Object.fromEntries([...bloco.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], hex(m[2])]));
const claro9 = tokens(css9.slice(css9.indexOf(':root {'), css9.indexOf('@media (prefers-color-scheme: dark)')));
const escuro9 = tokens(css9.slice(css9.indexOf(':root[data-tema="escuro"]'), css9.indexOf('/* ---------- Base')));
t('Contraste AA (≥ 4,5) dos textos nos dois temas', () => {
  const pares = [['txt', 'bg'], ['txt', 'sup'], ['txt', 'sup2'], ['txt2', 'bg'], ['txt2', 'sup'], ['txt2', 'sup2'], ['acento-txt', 'acento'],
    ['acento', 'sup'], ['alerta', 'sup'], ['perigo', 'sup'], ['bg', 'acento'], ['bg', 'alerta'], ['bg', 'perigo']];
  for (const [nome, tk] of [['claro', claro9], ['escuro', escuro9]]) {
    for (const [a, b] of pares) {
      if (!tk[a] || !tk[b]) throw new Error(`${nome}: faltou --${!tk[a] ? a : b}`);
      const r = contraste(tk[a], tk[b]);
      if (r < 4.5) throw new Error(`${nome}: --${a} sobre --${b} = ${r.toFixed(2)}`);
    }
  }
  // calendário "abaixo": no claro o fundo é a água escurecida (78% + preto); no escuro, a própria água
  if (contraste(claro9.bg, claro9.agua.map((c) => c * 0.78)) < 4.5) throw new Error('claro: dia abaixo da meta');
  if (contraste(escuro9.bg, escuro9.agua) < 4.5) throw new Error('escuro: dia abaixo da meta');
});
const V9 = await import('../js/vazio.js');
t('Estado vazio: ilustração SVG decorativa + título + texto', () => {
  const h = V9.estadoVazio('estrela', 'Sem favoritos', 'Toque em ☆');
  if (!h.includes('<svg') || !h.includes('aria-hidden="true"') || !h.includes('Sem favoritos') || !h.includes('Toque em ☆')) throw new Error(h);
  if (!V9.estadoVazio('inexistente', 'x').includes('<svg')) throw new Error('fallback');
});

// ---------- Pacote 10: sistema de design ----------
{
  const { readdirSync } = process.getBuiltinModule('node:fs');
  const arqs10 = ['index.html', ...readdirSync(new URL('../js/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f),
    ...readdirSync(new URL('../js/views/', import.meta.url)).map((f) => 'js/views/' + f)];
  const fonte10 = Object.fromEntries(arqs10.map((a) => [a, readFileSync(new URL('../' + a, import.meta.url), 'utf8')]));
  // Emoji só em conteúdo digitado pelo usuário: nenhum na interface. Lista permitida (arquivo → caracteres), hoje vazia.
  const PERMITIDOS = {};
  t('Interface sem emoji (ícones só do sprite)', () => {
    const re = /[\p{Extended_Pictographic}★☆⇅✓✕✗↺▲▼]/gu;
    const achados = [];
    for (const [a, txt] of Object.entries(fonte10)) {
      txt.split('\n').forEach((l, i) => { for (const m of l.matchAll(re)) if (!(PERMITIDOS[a] || []).includes(m[0])) achados.push(`${a}:${i + 1} ${m[0]}`); });
    }
    if (achados.length) throw new Error(achados.join(', '));
  });
  t('Todo ícone usado existe no sprite e o sprite não tem sobra', () => {
    const sprite = readFileSync(new URL('../icons/sprite.svg', import.meta.url), 'utf8');
    const noSprite = new Set([...sprite.matchAll(/<symbol id="([a-z0-9-]+)"/g)].map((m) => m[1]));
    const usados = new Set();
    for (const txt of Object.values(fonte10)) {
      for (const m of txt.matchAll(/\bic\(\s*'([a-z0-9-]+)'/g)) usados.add(m[1]);
      for (const m of txt.matchAll(/sprite\.svg#([a-z0-9-]+)/g)) usados.add(m[1]);
    }
    const faltam = [...usados].filter((n) => !noSprite.has(n));
    if (faltam.length) throw new Error('faltam no sprite (rode node scripts/gerar_sprite.mjs): ' + faltam.join(', '));
    if (noSprite.size < usados.size) throw new Error('sprite menor que o usado');
  });
  t('Nenhum <svg> de ícone desenhado à mão nas telas (só sprite, gráficos e ilustrações)', () => {
    // permitidos: gráficos (chart.js, roscas, anel), ilustrações (vazio.js, tour.js) e o próprio helper
    const livres = ['js/chart.js', 'js/vazio.js', 'js/views/tour.js', 'js/views/detalhe-dia.js', 'js/views/diario.js', 'js/views/relatorio-pdf.js', 'js/views/progresso.js', 'js/icones.js'];
    const ruins = Object.entries(fonte10).filter(([a, txt]) => !livres.includes(a) && /<svg viewBox="0 0 24 24"/.test(txt)).map(([a]) => a);
    if (ruins.length) throw new Error(ruins.join(', '));
  });
  const { ic: ic10 } = await import('../js/icones.js');
  t('ic(): svg decorativo com <use> para o sprite', () => {
    const h = ic10('star', 'p cheio');
    if (!h.includes('aria-hidden="true"') || !h.includes('href="icons/sprite.svg#star"') || !h.includes('class="i p cheio"')) throw new Error(h);
  });
  t('DESIGN.md documenta os tokens usados no CSS', () => {
    const design = readFileSync(new URL('../DESIGN.md', import.meta.url), 'utf8');
    for (const tk of ['--fs-16', '--e4', '--r-m', '--elev-3', '--dur-m', '--curva-enfase', '--camada-press', '--escala-fonte']) {
      if (!css9.includes(tk + ':')) throw new Error('CSS sem ' + tk);
      if (!design.includes(tk)) throw new Error('DESIGN.md sem ' + tk);
    }
  });
}

// ---------- Pacote 11: Diário ----------
{
  const D11 = await import('../js/diary.js');
  const M11 = await import('../js/micros.js');
  const ts = (data, h, m) => new Date(`${data}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime();
  t('Horário do item: lançado no dia usa a hora; antigo/copiado usa o padrão da refeição', () => {
    if (D11.minutoDoItem({ ts: ts('2026-10-09', 8, 15) }, '2026-10-09', 'cafe') !== 495) throw new Error('hora do lançamento');
    if (D11.minutoDoItem({ ts: ts('2026-10-08', 8, 15) }, '2026-10-09', 'jantar') !== 20 * 60) throw new Error('outro dia → padrão');
    if (D11.minutoDoItem({}, '2026-10-09', 'almoco') !== 12 * 60 + 30) throw new Error('sem horário → padrão');
    if (D11.copiarItens([{ id: 'a', ts: 1, n: {} }])[0].ts !== undefined) throw new Error('cópia não leva o horário');
    const it = D11.criarItem({ id: 'x', nome: 'x', kcal: 100 }, 100);
    if (!(it.ts > 0)) throw new Error('item novo sem ts');
  });
  t('Linha do tempo ordena por horário entre refeições', () => {
    const dia = { data: '2026-10-09', nomes: {}, refeicoes: {
      almoco: [{ id: 'a', ts: ts('2026-10-09', 13, 0) }], cafe: [{ id: 'c' }], lanche: [{ id: 'l', ts: ts('2026-10-09', 10, 30) }] } };
    const ordem = D11.linhaDoTempo(dia, D11.REFEICOES_PADRAO).map((x) => x.item.id).join('');
    if (ordem !== 'cla') throw new Error(ordem);
  });
  t('Micronutrientes mais distantes da referência (sem colesterol)', () => {
    const itens = [{ g: 100, n: { kcal: 100 }, por100: { mic: { calcio_mg: 500, vitc_mg: 90, ferro_mg: 1 } } }];
    const r = M11.microsMaisDistantes(itens, 'M', 30, 3);
    if (r.length !== 3 || r.some((m) => m.campo === 'colest_mg') || r[0].frac > r[2].frac) throw new Error(JSON.stringify(r));
    if (r.some((m) => m.campo === 'vitc_mg')) throw new Error('vit C está na meta');
    if (M11.microsMaisDistantes([{ g: 100, n: { kcal: 100 } }], 'M', 30).length) throw new Error('sem dados → vazio');
  });
}

// ---------- Pacote 12: busca e frases ----------
{
  const F12 = await import('../js/foods.js');
  const FR12 = await import('../js/frase.js');
  const I12 = await import('../js/inteligencia.js');
  const { CASOS, HISTORICO } = await import('./frases.js');
  const foods12 = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));
  const tab12 = JSON.parse(readFileSync(new URL('../porcoes.json', import.meta.url), 'utf8'));
  const ind12 = F12.criarIndice(foods12);
  const nomes = (q, o = {}) => F12.buscar(ind12, q, { limite: 3, sinonimos: tab12.sinonimos, ...o }).map((f) => f.nome);
  t('Busca: sinônimos regionais (aipim, macaxeira, bergamota, jerimum, cacetinho)', () => {
    for (const [q, esp] of [['aipim', 'Mandioca'], ['macaxeira', 'Mandioca'], ['bergamota', 'Tangerina'], ['mexerica', 'Tangerina'], ['jerimum', 'Abóbora'], ['cacetinho', 'Pão, trigo, francês']]) {
      if (!nomes(q)[0]?.startsWith(esp)) throw new Error(`${q} → ${nomes(q)[0]}`);
    }
  });
  t('Busca: erro de digitação (1–2 letras) e plural', () => {
    if (!nomes('fejão')[0]?.startsWith('Feijão')) throw new Error('fejão → ' + nomes('fejão')[0]);
    if (!nomes('brocolis cozdo')[0]?.startsWith('Brócolis, cozido')) throw new Error('brocolis cozdo');
    if (!nomes('ovos')[0]?.startsWith('Ovo')) throw new Error('ovos → ' + nomes('ovos')[0]);
    if (!nomes('maçã')[0]?.startsWith('Maçã')) throw new Error('maçã → ' + nomes('maçã')[0]);
    if (F12.distancia('arroz', 'aroz', 2) !== 1 || F12.distancia('abc', 'xyzw', 1) !== 2) throw new Error('distância');
  });
  t('Busca: frequência/recência/horário e escolha anterior sobem o alimento', () => {
    const hoje = '2026-10-09';
    const diarios = [{ data: '2026-10-08', refeicoes: { almoco: [{ foodId: 'taco-561' }, { foodId: 'taco-561' }] } },
      { data: '2026-07-01', refeicoes: { cafe: [{ foodId: 'taco-560' }] } }, { data: '2026-10-08', refeicoes: { almoco: [{ foodId: 'taco-999', planejado: true }] } }];
    const b = I12.pesosBusca(diarios, { refId: 'almoco', hoje });
    if (!(b.get('taco-561') > b.get('taco-560'))) throw new Error('recente e frequente deve pesar mais');
    if (b.has('taco-999')) throw new Error('planejado não conta');
    if (b.get('taco-561') > 0.9) throw new Error('bônus acima de 0,9');
    if (nomes('feijao', { bonus: b })[0] !== 'Feijão, carioca, cozido') throw new Error(nomes('feijao', { bonus: b })[0]);
    if (nomes('arroz', { escolha: 'taco-4' })[0] !== foods12.find((f) => f.id === 'taco-4').nome) throw new Error('escolha');
  });
  t('Números por extenso e frações', () => {
    const d = (s) => FR12.numerosParaDigitos(s.split(' ')).join(' ');
    for (const [a, b] of [['duzentos e cinquenta', '250'], ['cento e vinte e cinco', '125'], ['um e meio', '1.5'], ['meia', '0.5'], ['um quarto', '0.25'], ['tres', '3'], ['2 e meia', '2.5']]) {
      if (d(a) !== b) throw new Error(`${a} → ${d(a)}`);
    }
  });
  const ctx12 = { indice: ind12, porcoesDe: (f) => F12.porcoesDe(f, tab12), densidade: (f) => F12.densidadeDe(f, tab12),
    sinonimos: tab12.sinonimos, escolhas: HISTORICO.escolhas, bonus: new Map(HISTORICO.bonus), ultimaQtd: {} };
  t(`Interpretador local: ${CASOS.length} frases reais`, () => {
    if (CASOS.length < 40) throw new Error('menos de 40 frases');
    const erros = [];
    for (const [frase, esperado] of CASOS) {
      const r = FR12.interpretar(frase, ctx12).map((i) => [i.food?.id ?? null, Math.round((i.g || 0) * 10) / 10, !!i.incerto]);
      if (JSON.stringify(r) !== JSON.stringify(esperado)) erros.push(`"${frase}": ${JSON.stringify(r)} ≠ ${JSON.stringify(esperado)}`);
    }
    if (erros.length) throw new Error(erros.join('\n    '));
  });
  t('Interpretador usa a última quantidade do alimento quando a frase não diz a medida', () => {
    const r = FR12.interpretar('2 bananas', { ...ctx12, ultimaQtd: { 'taco-182': { g: 100, porcao: { nome: 'unidade grande', g: 100, qtd: 1 } } } })[0];
    if (r.g !== 200 || r.porcao.nome !== 'unidade grande' || r.incerto) throw new Error(JSON.stringify(r));
  });
  const D12 = await import('../js/diary.js');
  t('Planejados: não somam, não marcam o dia, confirmam com horário', () => {
    const dia = { data: '2026-10-10', nomes: {}, refeicoes: { almoco: [{ id: 'a', n: { kcal: 300, prot: 20 }, planejado: true }, { id: 'b', n: { kcal: 100, prot: 5 } }] } };
    if (D12.totalDia(dia).kcal !== 100) throw new Error('planejado somou');
    if (!D12.temConsumo(dia) || D12.temConsumo({ refeicoes: { a: [{ planejado: true }] } })) throw new Error('temConsumo');
    const c = D12.confirmarPlanejado(dia, 'almoco', 'a');
    if (c.refeicoes.almoco[0].planejado || !(c.refeicoes.almoco[0].ts > 0) || D12.totalDia(c).kcal !== 400) throw new Error('confirmar');
    if (!dia.refeicoes.almoco[0].planejado) throw new Error('não pode alterar o original');
  });
  t('Copiar para vários dias: intervalo, dias da semana e cópia como planejada', () => {
    const ds = D12.datasNoIntervalo('2026-10-09', '2026-10-15', [0, 1, 2, 3, 4]);   // sex 09 → qui 15, só seg–sex
    if (ds.join() !== '2026-10-09,2026-10-12,2026-10-13,2026-10-14,2026-10-15') throw new Error(ds.join());
    if (D12.datasNoIntervalo('2026-01-01', '2026-12-31').length !== 62) throw new Error('limite de 62 datas');
    const origem = { data: '2026-10-09', nomes: { almoco: 'Almoço' }, refeicoes: { almoco: [{ id: 'x', ts: 5, n: { kcal: 500 } }] } };
    const { dia: d, n } = D12.copiarPara({ data: '2026-10-12', nomes: {}, refeicoes: {} }, origem, 'almoco', { planejado: true });
    const it = d.refeicoes.almoco[0];
    if (n !== 1 || !it.planejado || it.ts !== undefined || it.id === 'x' || D12.totalDia(d).kcal !== 0) throw new Error(JSON.stringify(it));
  });
  t('Receita: ingrediente cru preferido e o hábito do pronto passa para o cru', () => {
    const porId = (id) => foods12.find((f) => f.id === id);
    const r = FR12.interpretar('2 ovos', { ...ctx12, escolhas: {}, porId, preferirCru: true, bonus: new Map([['taco-488', 0.8]]) })[0];
    if (r.food.id !== foods12.find((f) => f.nome === 'Ovo, de galinha, inteiro, cru').id) throw new Error(r.food.nome);
    const r2 = FR12.interpretar('2 ovos', { ...ctx12, escolhas: {}, porId, bonus: new Map([['taco-488', 0.8]]) })[0];
    if (r2.food.id !== 'taco-488') throw new Error('na refeição, o hábito (cozido) vale: ' + r2.food.nome);
  });
  t('pareceFrase: só com número ou separador', () => {
    if (!FR12.pareceFrase('2 ovos') || !FR12.pareceFrase('arroz e feijão') || FR12.pareceFrase('arroz') || FR12.pareceFrase('feijão carioca')) throw new Error();
  });
}

// ---------- Pacote 14: inteligência prática ----------
{
  const CK = await import('../js/checkin.js');
  const PD = await import('../js/padroes.js');
  const NU = await import('../js/nutricao.js');
  const PG = await import('../js/perguntas.js');
  const hoje = '2026-10-12';                        // segunda-feira
  const dia = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  t('Check-in: gasto real → meta sugerida, texto sem julgamento, delta preserva dias', () => {
    // 28 dias comendo 2300 kcal e a tendência caindo 1 kg → gasto = 2300 + 7700/28 = 2575
    const dias = Array.from({ length: 28 }, (_, i) => ({ data: dia(hoje, -27 + i), tot: { kcal: 2300 } }));
    const tend = Array.from({ length: 28 }, (_, i) => ({ data: dia(hoje, -27 + i), y: 85 - i / 27 }));
    const metas = { modo: 'semana', base: { kcal: 2000, macroModo: 'pct' }, semana: Array.from({ length: 7 }, (_, i) => ({ kcal: 2000 + (i === 5 ? 300 : 0), macroModo: 'pct' })) };
    const c = CK.calcularCheckin({ dias, tend, hoje, perfil: { objetivo: 'perder', ritmo: 0.5 }, metas, mc: { ajuste: -550, piso: 1500 } });
    if (!c || Math.abs(c.tdee - 2575) > 1 || c.semana !== hoje) throw new Error(JSON.stringify(c));
    if (c.metaSugerida !== Math.round((c.tdee - 550) / 10) * 10 || c.emGramas) throw new Error('meta sugerida');
    const txt = CK.textoCheckin(c).join(' ');
    if (!/Gasto estimado/.test(txt) || /(falhou|ruim|errou|culpa)/i.test(txt)) throw new Error(txt);
    const m2 = CK.aplicarDeltaMetas(metas, 100);
    if (m2.semana[5].kcal - m2.semana[0].kcal !== 300 || m2.base.kcal !== 2100 || metas.base.kcal !== 2000) throw new Error('delta');
    if (CK.calcularCheckin({ dias: dias.slice(0, 5), tend: tend.slice(0, 5), hoje, perfil: {}, metas, mc: {} })) throw new Error('sem dados → null');
    const h = CK.registrarCheckin(CK.registrarCheckin([], { semana: 'a', x: 1 }), { semana: 'a', x: 2 });
    if (h.length !== 1 || h[0].x !== 2) throw new Error('histórico');
  });
  t('Padrões: fim de semana, proteína do café, sódio por etiqueta, café cedo', () => {
    const base = Array.from({ length: 21 }, (_, i) => {
      const data = dia('2026-09-21', i), sem = (new Date(data + 'T12:00').getDay() + 6) % 7;
      const ts = new Date(`${data}T${i % 2 ? '08' : '10'}:00:00`).getTime();
      const plantao = i % 4 === 0;
      return { data, tags: plantao ? ['plantao'] : [], meta: { kcal: 2000, sodio: 2000 },
        tot: { kcal: sem >= 5 ? 2600 : (i % 2 ? 2000 : 2500), sodio_mg: plantao ? 3000 : 1500 },
        refeicoes: { cafe: [{ ts, n: { prot: 10 } }] } };
    });
    const ps = PD.detectarPadroes(base, { peso: 80, nomesTags: { plantao: 'Plantão' } });
    const tipos = ps.map((p) => p.tipo);
    for (const tp of ['fds', 'prot-cafe', 'sodio-tag', 'cafe-cedo']) if (!tipos.includes(tp)) throw new Error('faltou ' + tp + ': ' + tipos);
    if (!ps.every((p) => /\d/.test(p.texto))) throw new Error('cada cartão precisa do número');
    if (PD.cartoesDaSemana(ps, ['fds']).some((p) => p.tipo === 'fds') || PD.cartoesDaSemana(ps).length !== 2) throw new Error('máx. 2 e ocultos');
  });
  t('Qualidade do dia: faixas, sem micros redistribui, sódio acima pesa', () => {
    const meta = { prot: 150, fibra: 30, sodio: 2000 };
    const boa = NU.qualidadeDia({ kcal: 2000, prot: 150, fibra: 30, sodio_mg: 1500 }, meta, []);
    if (boa.nota !== 100 || boa.faixa !== 'ótima' || boa.comMicros) throw new Error(JSON.stringify(boa));
    const ruim = NU.qualidadeDia({ kcal: 2000, prot: 30, fibra: 3, sodio_mg: 4000 }, meta, []);
    if (ruim.faixa !== 'baixa') throw new Error(JSON.stringify(ruim));
    if (NU.qualidadeDia({ kcal: 0 }, meta, []) !== null) throw new Error('dia vazio');
  });
  t('Lacuna de micronutriente e alimentos ricos por 100 kcal (preferindo os que você come)', () => {
    const itens = [{ g: 100, n: { kcal: 100 }, por100: { mic: { calcio_mg: 900, ferro_mg: 8, vitc_mg: 1 } } }];
    const l = NU.maiorLacuna(itens, 1, { sexo: 'M' });
    if (!l || l.frac > 0.2) throw new Error(JSON.stringify(l));
    const foods = [{ id: 'a', nome: 'Acerola, crua', grupo: 'Frutas e derivados', kcal: 50, mic: { vitc_mg: 50 } }, { id: 'b', nome: 'B', kcal: 300, mic: { vitc_mg: 60 } }, { id: 'c', nome: 'C', kcal: 2, mic: { vitc_mg: 9 } }, { id: 'd', nome: 'D', kcal: 40, mic: {} }, { id: 'e', nome: 'Fígado, cru', grupo: 'Carnes', kcal: 100, mic: { vitc_mg: 500 } }];
    const r = NU.alimentosRicos('vitc_mg', foods, new Set(['b']));
    if (r.seus[0]?.f.id !== 'b' || r.outros[0]?.f.id !== 'a' || r.outros.some((x) => ['c', 'd', 'e'].includes(x.f.id))) throw new Error(JSON.stringify(r));
  });
  t('Pergunte ao app: interpretação local e execução no aparelho', () => {
    const refs = [{ id: 'cafe', nome: 'Café da manhã' }, { id: 'jantar', nome: 'Jantar' }];
    const c = PG.interpretarPergunta('quanto de proteína comi no jantar nas últimas 2 semanas?', hoje, refs);
    if (c.nutriente !== 'prot' || c.refeicao !== 'jantar' || c.ini !== dia(hoje, -13) || c.agregacao !== 'media') throw new Error(JSON.stringify(c));
    const mx = PG.interpretarPergunta('maior sódio do mês', hoje, refs);
    if (mx.agregacao !== 'max' || mx.ini !== dia(hoje, -29)) throw new Error('max do mês');
    if (PG.interpretarPergunta('total de calorias ontem', hoje, refs).ini !== dia(hoje, -1)) throw new Error('ontem');
    if (PG.interpretarPergunta('como está o tempo', hoje, refs) !== null) throw new Error('sem nutriente → null');
    const diarios = [{ data: dia(hoje, -1), refeicoes: { jantar: [{ n: { prot: 40 } }, { n: { prot: 99 }, planejado: true }] } },
      { data: dia(hoje, -3), refeicoes: { jantar: [{ n: { prot: 20 } }], cafe: [{ n: { prot: 50 } }] } }];
    const r = PG.executarConsulta(c, diarios);
    if (r.total !== 60 || r.media !== 30 || r.dias !== 2) throw new Error(JSON.stringify(r));
    if (!/30 g/.test(PG.respostaTexto(c, r, 'Jantar'))) throw new Error(PG.respostaTexto(c, r, 'Jantar'));
    const n = PG.normalizarConsulta({ nutriente: 'veneno', dias: 3 }, hoje, refs);
    if (n !== null) throw new Error('nutriente inválido');
    const n2 = PG.normalizarConsulta({ nutriente: 'fibra', dias: 9999, refeicao: 'xx', agregacao: 'zz' }, hoje, refs);
    if (n2.refeicao !== null || n2.agregacao !== 'media' || n2.ini !== dia(hoje, -365)) throw new Error(JSON.stringify(n2));
  });
}

// ---------- Pacote 13: planejamento ----------
{
  const PL = await import('../js/planejamento.js');
  const foods13 = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));
  const by = (id) => foods13.find((f) => f.id === id);
  const pares = PL.paresCoccao(foods13);
  t('Fator de cocção pelo par cru/pronto da TACO (energia conservada)', () => {
    const r = PL.rendimento(by('taco-3'), pares);                                    // arroz tipo 1 cozido
    if (!r || r.cru.id !== 'taco-4' || Math.abs(r.fator - by('taco-4').kcal / by('taco-3').kcal) > 1e-9) throw new Error(JSON.stringify(r));
    if (PL.rendimento(by('taco-182'), pares)) throw new Error('banana não tem par');
    const p = PL.pesoProntoEstimado([{ foodId: 'taco-4', g: 100 }, { foodId: 'taco-182', g: 50 }], by, pares);
    if (p.comPar !== 1 || Math.abs(p.g - Math.round(100 * r.fator + 50)) > 1) throw new Error(JSON.stringify(p));
  });
  t('Lista de compras: soma, pronto → cru (≈), receita → ingredientes, agrupada', () => {
    const rec = { id: 'r-x', nome: 'Bolo', ingredientes: [{ foodId: 'taco-182', nome: 'Banana', g: 200 }, { foodId: 'taco-7', nome: 'Aveia', g: 100 }], pesoFinal: null };
    const l = PL.listaCompras([{ foodId: 'taco-3', g: 280 }, { foodId: 'taco-3', g: 280 }, { foodId: 'taco-182', g: 100 }, { foodId: 'r-x', g: 150 }, { foodId: null, g: 0 }],
      { porId: by, pares, receitas: new Map([['r-x', rec]]) });
    const itens = l.flatMap((g) => g.itens);
    const arroz = itens.find((i) => i.id === 'taco-4'), banana = itens.find((i) => i.id === 'taco-182'), aveia = itens.find((i) => i.id === 'taco-7');
    if (!arroz?.aprox || Math.abs(arroz.g - Math.round(560 / (by('taco-4').kcal / by('taco-3').kcal))) > 1) throw new Error('arroz ' + JSON.stringify(arroz));
    if (banana.g !== 200 || aveia.g !== 50) throw new Error(`banana ${banana.g} aveia ${aveia.g}`);
    if (l.map((g) => g.grupo).join() !== [...l.map((g) => g.grupo)].sort((a, b) => a.localeCompare(b, 'pt-BR')).join()) throw new Error('ordem');
    const txt = PL.textoCompras(l, new Set(['taco-182']));
    if (!txt.includes('[x] Banana') || !txt.includes('≈') || !txt.startsWith('*Lista de compras*')) throw new Error(txt);
  });
  t('Montar a semana: respeita ocupadas, alvo e variedade (máx. repetições)', () => {
    const refs = [{ id: 'almoco', nome: 'Almoço' }, { id: 'jantar', nome: 'Jantar' }];
    const datas = ['2026-10-12', '2026-10-13', '2026-10-14'];
    const cands = [by('taco-3'), by('taco-561'), by('taco-410'), by('taco-377'), by('taco-88')].map((f) => ({ food: f, gTipico: 120, gMin: 60, gMax: 240 }));
    const alvos = () => ({ kcal: 600, prot: 40, carb: 70, gord: 15 });
    const plano = PL.montarSemana({ datas, refs, alvos, candidatos: () => cands, ocupadas: new Set(['2026-10-12|almoco']), maxRepeticoes: 1 });
    if (plano.some((x) => x.data === '2026-10-12' && x.refId === 'almoco')) throw new Error('não pode preencher refeição ocupada');
    if (plano.length < 4) throw new Error('planejou pouco: ' + plano.length);
    const chaves = plano.filter((x) => x.refId === 'jantar').map((x) => x.itens.map((i) => i.foodId).sort().join('+'));
    if (new Set(chaves).size !== chaves.length) throw new Error('repetiu além do permitido');
    for (const x of plano) {
      const kcal = x.itens.reduce((s, i) => s + (i.food.kcal * i.g) / 100, 0);
      if (kcal < 300 || kcal > 900) throw new Error('fora do alvo: ' + kcal);
    }
    const salva = { nome: 'PF', itens: [{ foodId: 'a', n: { kcal: 610 } }] };
    const p2 = PL.montarSemana({ datas: datas.slice(0, 1), refs: refs.slice(0, 1), alvos, candidatos: () => cands, salvas: [salva] });
    if (p2[0]?.origem !== 'salva') throw new Error('refeição salva que cabe no alvo vem primeiro');
  });
}

// ---------- O que comer agora: priorizar o que faz bem ----------
{
  const IN = await import('../js/inteligencia.js');
  const fx = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));
  const nome = (n) => fx.find((f) => f.nome === n);
  t('Saúde do alimento: verduras/leguminosas altas, embutido e frito baixos, doces = guloseima (batata-doce não)', () => {
    const s = (n) => IN.saudeAlimento(nome(n));
    if (!(s('Brócolis, cozido').nota > 0.8 && s('Feijão, carioca, cozido').nota > 0.8)) throw new Error('básicos');
    if (!(s('Lingüiça, porco, frita').nota < 0.3)) throw new Error('embutido frito');
    if (!s('Chocolate, ao leite').guloseima || !s('Refrigerante, tipo cola').guloseima) throw new Error('guloseima');
    if (s('Batata, doce, cozida').guloseima) throw new Error('batata-doce não é doce');
    for (const lista of Object.values(IN.BASICOS)) for (const n of lista) if (!nome(n)) throw new Error('básico inexistente na TACO: ' + n);
  });
  t('Sugestões: as primeiras sem guloseima e no máximo um agrado (só se o usuário come doce)', () => {
    const c = (n, g, habitual = true) => ({ food: nome(n), gTipico: g, vezes: 5, habitual });
    const cands = [c('Chocolate, ao leite', 30), c('Biscoito, doce, recheado com chocolate', 40), c('Arroz, tipo 1, cozido', 150),
      c('Feijão, carioca, cozido', 140), c('Frango, peito, sem pele, grelhado', 120), c('Brócolis, cozido', 80, false), c('Banana, prata, crua', 90)];
    const alvo = { kcal: 600, prot: 40, carb: 70, gord: 15 };
    const r = IN.sugerirSaudaveis(alvo, cands, { n: 3 });
    const gul = (x) => x.itens.some((i) => IN.saudeAlimento(i.food).guloseima);
    if (r.filter(gul).length > 1) throw new Error('mais de um agrado');
    if (gul(r[0]) || r[0].tipo !== 'saudavel') throw new Error('a 1ª tem de ser nutritiva');
    if (r.some(gul) && r.find(gul).tipo !== 'agrado') throw new Error('agrado sem rótulo');
    const semDoce = IN.sugerirSaudaveis(alvo, cands.map((x) => ({ ...x, habitual: IN.saudeAlimento(x.food).guloseima ? false : x.habitual })), { n: 3 });
    if (semDoce.some(gul)) throw new Error('não oferece doce a quem não come doce');
  });
}

// ---------- Pacote 15: jejum e atalhos ----------
{
  const JJ = await import('../js/jejum.js');
  const ts = (k, h, m = 0) => new Date(`${k}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime();
  const diarios = [
    { data: '2026-10-07', refeicoes: { jantar: [{ ts: ts('2026-10-07', 20) }] } },
    { data: '2026-10-08', refeicoes: { cafe: [{ ts: ts('2026-10-08', 10) }], jantar: [{ ts: ts('2026-10-08', 21, 30) }, { planejado: true, ts: ts('2026-10-08', 23) }] } },
    { data: '2026-10-09', refeicoes: { cafe: [{ ts: ts('2026-10-09', 9, 30) }, { n: {} }] } },
  ];
  t('Jejum: atual desde o último lançamento com horário; noites entre dias seguidos; planejado não conta', () => {
    const j = JJ.jejumAtual(diarios, ts('2026-10-09', 13, 30));
    if (j.desde !== ts('2026-10-09', 9, 30) || Math.abs(j.horas - 4) > 1e-9) throw new Error(JSON.stringify(j));
    const h = JJ.historicoJejum(diarios);
    if (h.length !== 2 || Math.abs(h[0].horas - 12) > 1e-9 || Math.abs(h[1].horas - 14) > 1e-9) throw new Error(JSON.stringify(h));
    if (JJ.fmtDuracao(13.34) !== '13 h 20 min' || JJ.jejumAtual([], 1) !== null) throw new Error('formato/vazio');
  });
  t('Manifest: atalhos apontam para endereços que o app trata e têm ícone', () => {
    const m = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
    if (m.shortcuts.length < 4 || m.shortcuts[0].short_name !== 'Falar') throw new Error('Falar primeiro');
    for (const s of m.shortcuts) {
      if (!/^\.\/#(adicionar|diario|registros|plano)/.test(s.url)) throw new Error(s.url);
      readFileSync(new URL('../' + s.icons[0].src, import.meta.url));
    }
    if (m.share_target?.method !== 'POST' || !m.share_target.params.files?.length) throw new Error('share_target');
  });
}

// ---------- Pacote 16: onboarding e integridade ----------
{
  const PR = await import('../js/progress.js');
  const IS = await import('../js/instantaneos.js');
  t('Onboarding: projeção até o peso-alvo (direção, ritmo e limite de 3 anos)', () => {
    const p = PR.projecaoInicial(84, 78, 'perder', 0.5, '2026-10-09');
    if (!p || p.semanas !== 12 || p.data !== '2027-01-01') throw new Error(JSON.stringify(p));
    if (PR.projecaoInicial(84, 90, 'perder', 0.5, '2026-10-09')) throw new Error('alvo acima ao perder');
    if (PR.projecaoInicial(84, 78, 'manter', 0.5, '2026-10-09')) throw new Error('manter não projeta');
    if (PR.projecaoInicial(150, 60, 'perder', 0.25, '2026-10-09')) throw new Error('> 156 semanas');
  });
  t('Cópias automáticas: ficam as 7 mais recentes', () => {
    const datas = Array.from({ length: 10 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
    const fora = IS.sobrando(datas);
    if (fora.length !== 3 || fora.includes('2026-10-10') || !fora.includes('2026-10-01')) throw new Error(fora.join());
    if (IS.sobrando(datas.slice(0, 3)).length) throw new Error('com poucas, não apaga');
  });
  const BK = readFileSync(new URL('../js/backup.js', import.meta.url), 'utf8');
  t('Cópia automática não marca "último backup" (só a exportação marca)', () => {
    const corpo = BK.slice(BK.indexOf('export async function montarBackup'), BK.indexOf('export async function exportar'));
    if (/ultimoBackup/.test(corpo)) throw new Error('montarBackup não pode mexer no lembrete de backup');
  });
}

// ---------- v29: Aba Treino, fadiga granular, anilhas, progressão e migração ----------
{
  const DB = await import('../js/db.js');
  const BK = await import('../js/backup.js');
  const EX = await import('../js/exercicios.js');
  const TR = await import('../js/treino.js');
  const MM = await import('../js/mapa-muscular.js');

  t('Migração v1 -> v2 adiciona equipamentosCasa preservando config e perfil', () => {
    const v1 = { kv: { meta: { schemaVersion: 1 }, perfil: { peso: 80 }, config: { tema: 'escuro' } } };
    const v2 = DB.migrar(v1, 1, 2);
    if (v2.kv.meta.schemaVersion !== 2) throw new Error('schemaVersion esperado 2');
    if (v2.kv.config.tema !== 'escuro' || v2.kv.perfil.peso !== 80) throw new Error('perdeu dados existentes');
    if (!v2.kv.config.equipamentosCasa.includes('barra_olimpica')) throw new Error('equipamentosCasa ausente');
    if (!DB.STORES.includes('workouts') || !DB.STORES.includes('routines')) throw new Error('stores ausentes');
  });

  t('Backup v1 (sem workouts/routines) continua válido e migra para v2', () => {
    const oldBk = { app: 'app-calorias', schemaVersion: 1, exportadoEm: '2026-10-09T00:00:00Z', comFotos: false, stores: { kv: [['perfil', { peso: 80 }]] } };
    const val = BK.validarBackup(oldBk);
    if (!val.ok) throw new Error(val.erro);
    const mig = BK.migrarBackup(oldBk);
    if (mig.schemaVersion !== DB.SCHEMA_VERSION) throw new Error('não migrou backup');
  });

  t('1RM (Epley) e calculadora de anilhas por lado', () => {
    if (TR.calcular1RM(100, 1) !== 100) throw new Error('1RM de 1 rep');
    if (TR.calcular1RM(100, 10) !== 133.3) throw new Error('1RM esperado 133.3, veio ' + TR.calcular1RM(100, 10));
    const an = TR.calcularAnilhas(105, 20, [20, 15, 10, 5, 2.5, 1.25]);
    if (an.pesoPorLado !== 42.5 || an.sobraKg !== 0) throw new Error(JSON.stringify(an));
    if (an.porLado.map((x) => `${x.qtd}x${x.kg}`).join('+') !== '2x20+1x2.5') throw new Error(JSON.stringify(an.porLado));
    const soBarra = TR.calcularAnilhas(20, 20);
    if (soBarra.porLado.length !== 0 || soBarra.totalAlcancado !== 20) throw new Error('só barra');
  });

  t('Catálogo granular: sub-músculos válidos, pesos 0.1–1.0 e rotinas padrão íntegras', () => {
    if (EX.EXERCICIOS.length < 70) throw new Error('poucos exercícios: ' + EX.EXERCICIOS.length);
    for (const ex of EX.EXERCICIOS) {
      if (!ex.submusculos || !Object.keys(ex.submusculos).length) throw new Error('sem submusculos: ' + ex.id);
      for (const [subId, peso] of Object.entries(ex.submusculos)) {
        if (!EX.SUBMUSCULO_POR_ID[subId]) throw new Error(`sub-músculo inválido ${subId} em ${ex.id}`);
        if (!(peso > 0 && peso <= 1)) throw new Error(`peso inválido ${peso} em ${ex.id}`);
      }
    }
    for (const rot of EX.ROTINAS_PADRAO) {
      for (const it of rot.exercicios) if (!EX.EXERCICIO_POR_ID[it.id]) throw new Error('exercício inexistente na rotina: ' + it.id);
    }
  });

  t('Fadiga granular diferencia peitoral superior × inferior e decai com o tempo', () => {
    const agora = Date.parse('2026-12-19T12:00:00Z');
    const sesRecente = {
      id: 'w1', inicioMs: agora - 2 * 3600000, fimMs: agora - 2 * 3600000,
      exercicios: [{ id: 'supino-inclinado-barra', series: Array.from({ length: 5 }, () => ({ tipo: 'trabalho', kg: 80, reps: 8, rir: 1, feita: true })) }],
    };
    const fAgora = TR.calcularFadigaSubmusculos([sesRecente], agora, EX.EXERCICIOS);
    if (!(fAgora.peito_sup.fadiga > fAgora.peito_med.fadiga && fAgora.peito_med.fadiga > fAgora.peito_inf.fadiga)) {
      throw new Error(`ordem esperada sup>med>inf: ${fAgora.peito_sup.fadiga}/${fAgora.peito_med.fadiga}/${fAgora.peito_inf.fadiga}`);
    }
    const fDepois = TR.calcularFadigaSubmusculos([sesRecente], agora + 72 * 3600000, EX.EXERCICIOS);
    if (!(fDepois.peito_sup.recuperacao > fAgora.peito_sup.recuperacao)) throw new Error('decaimento temporal falhou');
    if (fAgora.isquiotibiais.series7d !== 0 || !fAgora.isquiotibiais.negligenciado) throw new Error('isquiotibiais deveria estar negligenciado');
  });

  t('Progressão dupla sobe carga ao bater topo da faixa sem falha dura', () => {
    const ses = [{
      id: 'w1', inicioMs: 1000, fimMs: 2000,
      exercicios: [{ id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 80, reps: 10, rir: 1, feita: true }, { tipo: 'trabalho', kg: 80, reps: 10, rir: 1, feita: true }] }],
    }];
    const sug = TR.sugerirProximaCarga('supino-reto-barra', ses, [6, 10], 2.5);
    if (sug.acao !== 'subir_carga' || sug.kg !== 82.5 || sug.reps !== 6) throw new Error(JSON.stringify(sug));
    const ses2 = [{
      id: 'w2', inicioMs: 3000, fimMs: 4000,
      exercicios: [{ id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 80, reps: 8, rir: 1, feita: true }, { tipo: 'trabalho', kg: 80, reps: 8, rir: 1, feita: true }] }],
    }];
    const sug2 = TR.sugerirProximaCarga('supino-reto-barra', ses2, [6, 10], 2.5);
    if (sug2.acao !== 'subir_reps' || sug2.kg !== 80 || sug2.reps !== 9) throw new Error(JSON.stringify(sug2));
  });

  t('Detector de negligenciados, gerador inteligente e mapa SVG funcionam', () => {
    const agora = Date.parse('2026-12-19T12:00:00Z');
    const fad = TR.calcularFadigaSubmusculos([], agora, EX.EXERCICIOS);
    const negl = TR.detectarNegligenciados(fad, EX.EQUIPAMENTOS_PADRAO, EX.EXERCICIOS, 4);
    if (negl.length !== 4 || !negl[0].sugeridos.length) throw new Error('sem sugestões');
    const sugTreino = TR.gerarSugestaoTreino([], EX.EQUIPAMENTOS_PADRAO, EX.EXERCICIOS, { qtdExercicios: 5, agoraMs: agora });
    if (sugTreino.length !== 5) throw new Error('esperava 5 exercícios');
    const svg = MM.renderMapaMuscular(fad);
    if (!svg.includes('data-sub="peito_sup"') || !svg.includes('data-sub="latissimo"')) throw new Error('mapa SVG incompleto');
  });

  t('Importador de CSV do Hevy agrupa sessões e casa exercícios', () => {
    const csv = [
      'title,start_time,end_time,exercise_title,superset_id,set_index,set_type,weight_kg,reps,rpe',
      'Push Day,2026-12-18 10:00:00,2026-12-18 11:00:00,Incline Bench Press (Barbell),,0,warmup,40,10,',
      'Push Day,2026-12-18 10:00:00,2026-12-18 11:00:00,Incline Bench Press (Barbell),,1,normal,80,8,9',
      'Push Day,2026-12-18 10:00:00,2026-12-18 11:00:00,Exercicio Inventado XYZ,,0,normal,20,12,8',
    ].join('\n');
    const res = TR.importarHevyCSV(csv, EX.EXERCICIOS);
    if (res.sessoes.length !== 1) throw new Error('deveria gerar 1 sessão');
    if (res.sessoes[0].exercicios[0].id !== 'supino-inclinado-barra') throw new Error('não casou supino inclinado: ' + res.sessoes[0].exercicios[0].id);
    if (res.sessoes[0].exercicios[0].series[0].tipo !== 'aquec') throw new Error('warmup deveria virar aquec');
    if (res.sessoes[0].exercicios[0].series[1].rir !== 1) throw new Error('RPE 9 deveria virar RIR 1');
    if (res.customizados.length !== 1) throw new Error('deveria criar 1 exercício customizado');
    // reimportar com linha extra antes não pode mudar ID determinístico da sessão
    const csv2 = csv + '\nLeg Day,2026-12-19 10:00:00,2026-12-19 11:00:00,Bench Press (Dumbbell),,0,normal,30,10,8';
    const res2 = TR.importarHevyCSV(csv2, EX.EXERCICIOS);
    const pushAntes = res.sessoes[0].id;
    const pushDepois = res2.sessoes.find((s) => s.nome === 'Push Day')?.id;
    if (pushAntes !== pushDepois) throw new Error(`ID mudou na reimportação: ${pushAntes} vs ${pushDepois}`);
    const leg = res2.sessoes.find((s) => s.nome === 'Leg Day');
    if (leg?.exercicios[0]?.id !== 'supino-reto-halter') throw new Error('esperava supino-reto-halter, veio ' + leg?.exercicios[0]?.id);
  });

  t('Casos extremos: barraKg=0 e peso corporal em progressão dupla', () => {
    const an = TR.calcularAnilhas(20, 0, [10, 5]);
    if (an.pesoPorLado !== 10 || an.totalAlcancado !== 20) throw new Error(JSON.stringify(an));
    const sesBw = [{ id: 'wb', inicioMs: 1000, fimMs: 2000, exercicios: [{ id: 'flexao-braco', series: [{ tipo: 'trabalho', kg: 0, reps: 20, rir: 1, feita: true }] }] }];
    const sug = TR.sugerirProximaCarga('flexao-braco', sesBw, [10, 20], 2.5);
    if (sug.kg !== 0 || sug.reps !== 21) throw new Error(JSON.stringify(sug));
  });
}

// ---------- v30: Nutrição 2.0, Projetos Integrados e paletas Kit UI v3 ----------
{
  const DB = await import('../js/db.js');
  const BK = await import('../js/backup.js');
  const NP = await import('../js/nutri-plus.js');
  const PJ = await import('../js/projetos.js');
  const CO = await import('../js/cores.js');
  const EX = await import('../js/exercicios.js');
  const TR = await import('../js/treino.js');

  t('Migração v1 -> v3 e v2 -> v3 preservam dados e criam stores pantry/evaluations', () => {
    const v1 = { kv: { meta: { schemaVersion: 1 }, perfil: { peso: 80 }, config: { tema: 'escuro' } } };
    const v3 = DB.migrar(v1, 1, 3);
    if (v3.kv.meta.schemaVersion !== 3) throw new Error('esperava v3');
    if (v3.kv.config.tema !== 'escuro' || !v3.kv.config.equipamentosCasa?.length) throw new Error('perdeu config v2');
    if (typeof v3.kv.config.porcoesAprendidas !== 'object') throw new Error('porcoesAprendidas ausente');
    if (!DB.STORES.includes('pantry') || !DB.STORES.includes('evaluations')) throw new Error('stores v3 ausentes');
    const bkV2 = { app: 'app-calorias', schemaVersion: 2, exportadoEm: '2026-12-19T00:00:00Z', comFotos: false, stores: { kv: [['perfil', { peso: 80 }]] } };
    if (!BK.validarBackup(bkV2).ok || BK.migrarBackup(bkV2).schemaVersion !== DB.SCHEMA_VERSION) throw new Error('backup v2 falhou');
  });

  t('Memória de porções: média móvel exponencial 0,7/0,3', () => {
    let m = NP.atualizarPorcaoAprendida({}, 'taco-3', 100);
    if (NP.consultarPorcaoAprendida(m, 'taco-3').g !== 100) throw new Error('1ª gravação');
    m = NP.atualizarPorcaoAprendida(m, 'taco-3', 200);
    if (NP.consultarPorcaoAprendida(m, 'taco-3').g !== 130 || NP.consultarPorcaoAprendida(m, 'taco-3').vezes !== 2) throw new Error(JSON.stringify(m));
  });

  t('Nutricionista: razão K/Na, fibra/1000 kcal, proteína/refeição e dicas', () => {
    const diarios = [{
      data: '2026-12-18',
      refeicoes: {
        cafe: [{ nome: 'Pão', n: { kcal: 300, prot: 8, carb: 50, gord: 4, fibra: 2, sodio_mg: 400 }, g: 100, por100: { mic: { potassio_mg: 100, magnesio_mg: 20 } } }],
        almoco: [{ nome: 'Frango com arroz', n: { kcal: 700, prot: 42, carb: 80, gord: 15, fibra: 4, sodio_mg: 800 }, g: 300, por100: { mic: { potassio_mg: 200, magnesio_mg: 30 } } }],
      },
    }];
    const a = NP.analisarSaudePeriodo(diarios, [['2026-12-18', { itens: [{ ml: 1500 }] }]], () => ({ kcal: 2000, prot: 150, fibra: 28, sodio: 2000 }), { sexo: 'M', idade: 30, peso: 80 });
    if (a.nDias !== 1 || a.fibraPor1000 !== 6) throw new Error('fibra/1000 incorreta: ' + a.fibraPor1000);
    if (a.pctProtRef !== 50) throw new Error('pctProtRef esperado 50, veio ' + a.pctProtRef);
    if (a.razaoKNa == null || a.razaoKNa >= 1.5) throw new Error('razaoKNa esperada baixa: ' + a.razaoKNa);
    if (!a.dicas.length || a.aguaMediaMl !== 1500) throw new Error('dicas/agua falharam');
  });

  t('Despensa: compras inteligentes e gerador offline de refeições', () => {
    const foods = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));
    const desp = [
      { id: '1', nome: 'Peito de frango', foodId: foods.find((f) => /frango, peito.*grelhado/i.test(f.nome))?.id, categoria: 'Proteínas', status: 'tem' },
      { id: '2', nome: 'Arroz cozido', foodId: foods.find((f) => /arroz, tipo 1, cozido/i.test(f.nome))?.id, categoria: 'Carboidratos', status: 'tem' },
      { id: '3', nome: 'Aveia', foodId: null, categoria: 'Carboidratos', status: 'acabando' },
    ];
    const comp = NP.sugerirComprasInteligentes(desp, [{ campo: 'magnesio_mg', nome: 'Magnésio', un: 'mg', pct: 40 }], foods);
    if (comp.faltando.length !== 1 || comp.faltando[0].nome !== 'Aveia') throw new Error('faltando incorreto');
    if (!comp.sugeridosSaude.length) throw new Error('deveria sugerir alimentos ricos em magnésio');
    const sugs = NP.sugerirRefeicoesDespensa({ kcal: 500, prot: 40 }, desp, foods, { n: 2 });
    if (!sugs.length || !sugs[0].itens.length) throw new Error('gerador offline vazio');
  });

  t('Projetos integrados e prioridade muscular no gerador de treino', () => {
    const p = PJ.criarProjeto({ fase: 'cutting', inicio: '2026-12-01', duracaoSemanas: 12, pesoInicial: 85, pesoAlvo: 79, prioridades: ['delt_post', 'peito_sup'] });
    const pr = PJ.progressoProjeto(p, '2026-12-19', 83.2);
    if (pr.semanaAtual !== 3 || pr.deltaPeso !== -1.8) throw new Error(JSON.stringify(pr));
    const fad = TR.calcularFadigaSubmusculos([], Date.parse('2026-12-19T12:00:00Z'), EX.EXERCICIOS);
    const negl = TR.detectarNegligenciados(fad, EX.EQUIPAMENTOS_PADRAO, EX.EXERCICIOS, 4, ['delt_post']);
    if (negl[0].id !== 'delt_post' || !negl[0].prioritario) throw new Error('prioridade não ficou em 1º: ' + negl[0].id);
  });

  t('Paletas vibrantes mapeadas corretamente em cores.js', () => {
    if (CO.paletaKitParaCor('#0066dc') !== 'azul') throw new Error('azul');
    if (CO.paletaKitParaCor('#10b981') !== 'esmeralda') throw new Error('esmeralda');
    if (CO.paletaKitParaCor('#6366f1') !== 'indigo') throw new Error('indigo');
  });
}

// ---------- v31: Funções PRO (RP Hypertrophy, Hevy Pro, Strength Score, Cronometer Gold) ----------
{
  const TP = await import('../js/treino-pro.js');
  const NP = await import('../js/nutri-plus.js');

  t('Mesociclo RP: RIR progressivo e semana final de Deload', () => {
    const m = TP.criarMesociclo({ nome: 'Teste', semanasAcumulo: 4, inicio: '2026-12-01' });
    const s1 = TP.mesocicloStatus(m, '2026-12-02');
    const s3 = TP.mesocicloStatus(m, '2026-12-16');
    const deload = TP.mesocicloStatus(m, '2026-12-30');
    const fim = TP.mesocicloStatus(m, '2027-01-10');
    if (s1.semana !== 1 || s1.rirAlvo !== '3' || s1.ehDeload) throw new Error(JSON.stringify(s1));
    if (s3.semana !== 3 || s3.rirAlvo !== '1') throw new Error(JSON.stringify(s3));
    if (!deload.ehDeload || deload.rirAlvo !== '4') throw new Error(JSON.stringify(deload));
    if (!fim.concluido || fim.ehDeload || fim.rirAlvo !== '') throw new Error('concluído não pode ficar em deload: ' + JSON.stringify(fim));
  });

  t('Feedback RP cobre os 4 cenários (proteger, reduzir, aumentar, manter)', () => {
    if (TP.avaliarFeedbackRP({ dorArticular: 3 }).acao !== 'proteger') throw new Error('proteger');
    if (TP.avaliarFeedbackRP({ dorMuscular: 3, dorArticular: 1 }).deltaSeries !== -1) throw new Error('reduzir');
    if (TP.avaliarFeedbackRP({ dorMuscular: 1, esforco: 1, pump: 1, dorArticular: 1 }).deltaSeries !== 1) throw new Error('aumentar');
    if (TP.avaliarFeedbackRP({ dorMuscular: 1, esforco: 1, pump: 1, dorArticular: 2 }).deltaSeries !== 0) throw new Error('dor articular leve não pode aumentar série');
    if (TP.avaliarFeedbackRP({ dorMuscular: 2, esforco: 2, pump: 2 }).deltaSeries !== 0) throw new Error('manter');
  });

  t('Histórico por exercício, gráfico SVG, Strength Score e consistência 12 semanas', () => {
    const ses = [
      { id: 'w1', data: '2026-12-10', inicioMs: Date.parse('2026-12-10T10:00:00Z'), exercicios: [{ id: 'agachamento-livre', series: [{ tipo: 'trabalho', kg: 100, reps: 5, feita: true }] }] },
      { id: 'w2', data: '2026-12-18', inicioMs: Date.parse('2026-12-18T10:00:00Z'), exercicios: [{ id: 'agachamento-livre', series: [{ tipo: 'trabalho', kg: 110, reps: 5, feita: true }] }] },
    ];
    const h = TP.historicoExercicio('agachamento-livre', ses);
    if (h.length !== 2 || !(h[1].melhor1RM > h[0].melhor1RM)) throw new Error(JSON.stringify(h));
    const svg = TP.graficoExercicioSVG(h, 'melhor1RM', 'kg');
    if (!svg.includes('<svg') || !svg.includes('Pico:')) throw new Error('SVG inválido');
    const fr = TP.avaliarForcaRelativa(ses, 80, 'M');
    if (!(fr.scoreGeral > 50 && fr.levantamentos.length === 1)) throw new Error(JSON.stringify(fr));
    const gr = TP.gradeConsistenciaTreino(ses, '2026-12-19', 12);
    if (gr.dias.length !== 84 || gr.totalPeriodo !== 2 || gr.sequenciaSemanas < 2) throw new Error(JSON.stringify(gr));
  });

  t('Cronometer Gold: razões clínicas e Oráculo de Nutrientes multi-déficit', () => {
    const analise = {
      nDias: 7, kcalMedia: 2000, protMedia: 160, fibraPor1000: 15, razaoKNa: 2.2,
      micros: [{ campo: 'calcio_mg', media: 900 }, { campo: 'magnesio_mg', media: 400 }],
    };
    const rz = NP.calcularRazoesClinicas(analise);
    if (rz.length !== 4 || rz[0].status !== 'ok' || rz[1].status !== 'ok') throw new Error(JSON.stringify(rz));
    const foods = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));
    const orac = NP.oraculoNutrientes([
      { campo: 'magnesio_mg', nome: 'Magnésio', ref: 400 },
      { campo: 'potassio_mg', nome: 'Potássio', ref: 3400 },
      { campo: 'ferro_mg', nome: 'Ferro', ref: 8 },
    ], foods, { n: 5 });
    if (!orac.length || orac[0].qtdCobertos < 2) throw new Error('oráculo não encontrou alimentos multi-déficit');
  });

  t('Integridade de módulos JS: todo import nomeado existe no arquivo exportador', () => {
    const { readdirSync } = process.getBuiltinModule('node:fs');
    const { join, dirname, resolve } = process.getBuiltinModule('node:path');
    const { fileURLToPath } = process.getBuiltinModule('node:url');
    const jsDir = fileURLToPath(new URL('../js', import.meta.url));
    const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = join(d, e.name);
      return e.isDirectory() ? walk(p) : (e.name.endsWith('.js') ? [p] : []);
    });
    const files = walk(jsDir);
    const expsMap = new Map();
    for (const f of files) {
      const txt = readFileSync(f, 'utf8');
      const s = new Set();
      for (const m of txt.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) s.add(m[1]);
      for (const m of txt.matchAll(/export\s*\{([^}]+)\}/g)) {
        for (const part of m[1].split(',')) {
          const tok = part.trim().split(/\s+as\s+/);
          const nm = (tok[1] || tok[0]).trim();
          if (nm) s.add(nm);
        }
      }
      expsMap.set(resolve(f), s);
    }
    const erros = [];
    for (const f of files) {
      const txt = readFileSync(f, 'utf8');
      for (const m of txt.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)) {
        const alvo = resolve(dirname(f), m[2]);
        const s = expsMap.get(alvo);
        if (!s) { erros.push(`${f} -> ${m[2]} (inexistente)`); continue; }
        for (const part of m[1].split(',')) {
          const nm = part.trim().split(/\s+as\s+/)[0].trim();
          if (nm && !s.has(nm)) erros.push(`${f} importa '${nm}' ausente em ${m[2]}`);
        }
      }
    }
    if (erros.length) throw new Error(erros.join('\n'));
  });
}

// ---------- v34: Auth allowlist por hash + mídia dos 95 exercícios + recordes por repetição ----------
{
  const AU = await import('../js/auth.js');
  const EM = await import('../js/exercicios-midia.js');
  const EX = await import('../js/exercicios.js');
  const TP = await import('../js/treino-pro.js');

  t('Auth: hashes configurados e exigeLogin respeita Client ID', async () => {
    eq(AU.HASHES_AUTORIZADOS.length, 2);
    if (AU.HASHES_AUTORIZADOS.some((h) => !/^[0-9a-f]{64}$/.test(h))) throw new Error('hash inválido');
    eq(await AU.emailAutorizado('intruso@exemplo.com'), false);
    eq(AU.exigeLogin('', null), false);
    eq(AU.exigeLogin('abc.apps.googleusercontent.com', null), true);
    eq(AU.exigeLogin('abc.apps.googleusercontent.com', { autorizado: true, hash: AU.HASHES_AUTORIZADOS[0] }), false);
    eq(AU.exigeLogin('abc.apps.googleusercontent.com', { autorizado: true, hash: '0'.repeat(64) }), true);
  });

  t('Mídia: todos os exercícios têm imagem/vídeo verificado e instruções em português', () => {
    const semFoto = EX.EXERCICIOS.filter((e) => {
      const m = EM.imagensExercicio(e.id);
      const temMidia = m && m.thumb && m.thumb.startsWith('https://') && (m.video || m.repcountSlug || m.frames.length === 2);
      return !temMidia;
    });
    if (semFoto.length) throw new Error('sem mídia: ' + semFoto.map((e) => e.id).join(', '));
    const passos = EM.instrucoesExercicio(EX.EXERCICIOS[0]);
    if (passos.length < 3) throw new Error('poucos passos');
  });

  t('Modalidades de treino e limite de 1 vs 2 halteres', () => {
    eq(Object.keys(EX.MODALIDADES_TREINO).length, 3);
    const supH = EX.buscarExercicio('supino-reto-halter');
    const gob = EX.buscarExercicio('agachamento-goblet');
    const leg = EX.buscarExercicio('leg-press-45');
    const par = EX.buscarExercicio('paralelas-peito');
    eq(EX.compativelComEquipamentos(leg, EX.MODALIDADES_TREINO.academia_casa.equipamentos), false);
    eq(EX.compativelComEquipamentos(leg, EX.MODALIDADES_TREINO.academia_completa.equipamentos), true);
    eq(EX.compativelComEquipamentos(par, EX.MODALIDADES_TREINO.academia_casa.equipamentos), true);
    eq(EX.compativelComEquipamentos(supH, EX.MODALIDADES_TREINO.halteres_corpo.equipamentos, { qtdHalteres: 1 }), false);
    eq(EX.compativelComEquipamentos(gob, EX.MODALIDADES_TREINO.halteres_corpo.equipamentos, { qtdHalteres: 1 }), true);
    eq(EX.compativelComEquipamentos(supH, ['halteres', 'banco'], { qtdHalteres: 2 }), true);
    eq(EX.formatarNomeExercicio('supino inclinado com barra'), 'Supino Inclinado com Barra');
    eq(EX.formatarNomeExercicio('desenvolvimento militar (ohp)'), 'Desenvolvimento Militar (OHP)');
  });

  t('v35: extrairRotinasDoHistorico pega a sessão mais recente de cada nome', async () => {
    const TR = await import('../js/treino.js');
    const ses = [
      { id: '1', nome: 'Costas e Bíceps', data: '2026-12-01', inicioMs: 1000, fimMs: 2000, exercicios: [
        { id: 'barra-fixa-pronada', nome: 'Barra Fixa Pronada', series: [{ tipo: 'trabalho', kg: 6, reps: 8 }] },
        { id: 'rosca-direta-barra', nome: 'Rosca Direta', series: [{ tipo: 'trabalho', kg: 20, reps: 10 }] },
      ] },
      { id: '2', nome: 'Costas e Bíceps', data: '2026-12-10', inicioMs: 5000, fimMs: 6000, exercicios: [
        { id: 'barra-fixa-peso', nome: 'Barra Fixa com Peso', series: [{ tipo: 'trabalho', kg: 10, reps: 8 }, { tipo: 'trabalho', kg: 10, reps: 7 }] },
        { id: 'rosca-direta-barra', nome: 'Rosca Direta', series: [{ tipo: 'trabalho', kg: 22, reps: 10 }] },
      ] },
    ];
    const rots = TR.extrairRotinasDoHistorico(ses, EX.EXERCICIOS);
    eq(rots.length, 1);
    eq(rots[0].dataBase, '2026-12-10');
    eq(rots[0].exercicios[0].id, 'barra-fixa-peso');
    eq(rots[0].exercicios[0].series, 2);
  });

  t('v35: Projeto Integrado aceita grupos integrados e até 16 sub-regiões', async () => {
    const PJ = await import('../js/projetos.js');
    const prios = [...PJ.GRUPOS_PRIORIDADE.find((g) => g.id === 'ombros').subs,
      ...PJ.GRUPOS_PRIORIDADE.find((g) => g.id === 'biceps').subs];
    const p = PJ.criarProjeto({ fase: 'bulking', prioridades: prios });
    eq(p.prioridades.length, 6);
    const r = PJ.resumoIntegradoProjeto('bulking', 80, 2600, p.prioridades);
    eq(r.kcalAlvo, 2850);
    eq(r.protG, 152);
  });

  t('Recordes por repetição e histórico detalhado (Hevy)', () => {
    const ses = [
      { id: 'w1', nome: 'Costas', data: '2026-12-01', inicioMs: Date.parse('2026-12-01T18:00:00Z'), exercicios: [
        { id: 'barra-fixa-pronada', series: [
          { tipo: 'trabalho', kg: 10, reps: 8, feita: true },
          { tipo: 'trabalho', kg: 12, reps: 6, feita: true },
        ] },
      ] },
      { id: 'w2', nome: 'Costas B', data: '2026-12-10', inicioMs: Date.parse('2026-12-10T18:00:00Z'), exercicios: [
        { id: 'barra-fixa-pronada', series: [
          { tipo: 'trabalho', kg: 12, reps: 8, feita: true },
          { tipo: 'trabalho', kg: 10, reps: 10, feita: true },
        ] },
      ] },
    ];
    const r = TP.recordesPorRepeticao('barra-fixa-pronada', ses);
    eq(r.maiorPeso.kg, 12);
    eq(r.melhorVolumeSerie.kg, 10);
    eq(r.melhorVolumeSerie.reps, 10);
    eq(r.porReps.find((x) => x.reps === 8).kg, 12);
    eq(r.porReps.find((x) => x.reps === 6).kg, 12);
    eq(r.porReps.find((x) => x.reps === 10).kg, 10);
    const h = TP.historicoDetalhadoExercicio('barra-fixa-pronada', ses);
    eq(h.length, 2);
    eq(h[0].nome, 'Costas B');
    eq(h[0].series.length, 2);
    const pts90 = TP.historicoExercicio('barra-fixa-pronada', ses, { diasPeriodo: 90, agoraMs: Date.parse('2026-12-19T12:00:00Z') });
    eq(pts90.length, 2);
  });

  t('v36: decodificação CSV (UTF-8, UTF-16LE BOM, Windows-1252) e limpeza de acentos', async () => {
    const TR = await import('../js/treino.js');
    // UTF-8 com acentos
    const u8 = new TextEncoder().encode('Costas e Bíceps,Peito e Tríceps').buffer;
    eq(TR.decodificarCsvBytes(u8), 'Costas e Bíceps,Peito e Tríceps');
    // UTF-16LE com BOM
    const s16 = 'Peito e Tríceps';
    const b16 = new Uint8Array(2 + s16.length * 2);
    b16[0] = 0xFF; b16[1] = 0xFE;
    for (let i = 0; i < s16.length; i++) { b16[2 + i * 2] = s16.charCodeAt(i); b16[3 + i * 2] = 0; }
    eq(TR.decodificarCsvBytes(b16.buffer), s16);
    // Windows-1252 ('Bíceps' = 42 ED 63 65 70 73)
    const w1252 = new Uint8Array([0x42, 0xED, 0x63, 0x65, 0x70, 0x73]).buffer;
    eq(TR.decodificarCsvBytes(w1252), 'Bíceps');
    eq(TR.limparTextoCorrompido('Costas e B\uFFFDceps'), 'Costas e Bíceps');
    eq(TR.limparTextoCorrompido('Peito e Tr\uFFFDceps'), 'Peito e Tríceps');
  });

  t('v36: extrairRotinasDoHistorico ignora títulos genéricos e sessões com <2 exercícios', async () => {
    const TR = await import('../js/treino.js');
    const ses = [
      { id: 'g1', nome: 'Treinamento de tarde', data: '2026-12-10', inicioMs: 5000, fimMs: 6000, exercicios: [
        { id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 60, reps: 8 }] },
        { id: 'remada-curvada-barra', series: [{ tipo: 'trabalho', kg: 60, reps: 8 }] },
      ] },
      { id: 'g2', nome: 'Treinamento noturno', data: '2026-12-11', inicioMs: 6000, fimMs: 7000, exercicios: [
        { id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 60, reps: 8 }] },
        { id: 'remada-curvada-barra', series: [{ tipo: 'trabalho', kg: 60, reps: 8 }] },
      ] },
      { id: 's1', nome: 'Só Bíceps', data: '2026-12-12', inicioMs: 7000, fimMs: 8000, exercicios: [
        { id: 'rosca-direta-barra', series: [{ tipo: 'trabalho', kg: 30, reps: 10 }] },
      ] },
      { id: 'ok1', nome: 'Peito e Tríceps', data: '2026-12-13', inicioMs: 8000, fimMs: 9000, exercicios: [
        { id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 70, reps: 8 }] },
        { id: 'paralelas-triceps', series: [{ tipo: 'trabalho', kg: 10, reps: 8 }] },
      ] },
    ];
    const rots = TR.extrairRotinasDoHistorico(ses, EX.EXERCICIOS);
    eq(rots.length, 1);
    eq(rots[0].nome, 'Peito e Tríceps');
  });

  t('v36: metas de volume, 4 treinos padrão inferior, Client ID e catálogo >=130', async () => {
    const DR = await import('../js/drive.js');
    if (!DR.CLIENT_ID_PADRAO.endsWith('.apps.googleusercontent.com')) throw new Error('CLIENT_ID_PADRAO inválido');
    eq(Object.keys(EX.METAS_VOLUME_PRESETS).length, 3);
    eq(EX.ROTINAS_PADRAO.length, 4);
    eq(EX.ROTINAS_PADRAO_INFERIOR.length, 4);
    for (const r of EX.ROTINAS_PADRAO_INFERIOR) {
      for (const it of r.exercicios) if (!EX.EXERCICIO_POR_ID[it.id]) throw new Error('id inválido em ROTINAS_PADRAO_INFERIOR: ' + it.id);
    }
    if (EX.EXERCICIOS.length < 130) throw new Error('esperado >=130 exercícios, veio ' + EX.EXERCICIOS.length);
  });

  t('v37: mesclarBackup junta diário, treinos, notas e mantém item confirmado', async () => {
    const BK = await import('../js/backup.js');
    const loc = {
      app: 'app-calorias', schemaVersion: 3, exportadoEm: '2026-12-19T18:00:00Z', comFotos: false,
      stores: {
        kv: [['perfil', { peso: 80 }], ['config', { tema: 'escuro', ultimaQtd: { a: { g: 100 } }, treino: { notasExercicios: { 'supino-reto-barra': 'banco 0' } } }]],
        diary: [['2026-12-19', { data: '2026-12-19', tags: ['treino'], refeicoes: {
          almoco: [{ id: 'it-1', ts: 100, nome: 'Arroz', planejado: true }, { id: 'it-loc', ts: 200, nome: 'Frango' }],
        } }]],
        workouts: [['w-1', { id: 'w-1', fimMs: 500, nome: 'Peito' }]],
        routines: [['r-loc', { id: 'r-loc', nome: 'Meu A' }]],
      },
    };
    const rem = {
      app: 'app-calorias', schemaVersion: 3, exportadoEm: '2026-12-19T18:05:00Z', comFotos: false,
      stores: {
        kv: [['perfil', { peso: 79.5 }], ['config', { tema: 'escuro', ultimaQtd: { b: { g: 200 } }, treino: { notasExercicios: { 'barra-fixa-peso': 'cinto 10kg' } } }]],
        diary: [['2026-12-19', { data: '2026-12-19', tags: ['foco'], refeicoes: {
          almoco: [{ id: 'it-1', ts: 150, nome: 'Arroz' }],
          jantar: [{ id: 'it-rem', ts: 300, nome: 'Ovo' }],
        } }]],
        workouts: [['w-1', { id: 'w-1', fimMs: 900, nome: 'Peito+' }], ['w-2', { id: 'w-2', fimMs: 800, nome: 'Costas' }]],
        routines: [['r-rem', { id: 'r-rem', nome: 'Meu B' }]],
      },
    };
    const m = BK.mesclarBackup(loc, rem);
    const d = new Map(m.stores.diary).get('2026-12-19');
    eq(d.refeicoes.almoco.length, 2);
    eq(!!d.refeicoes.almoco.find((x) => x.id === 'it-1').planejado, false);
    eq(d.refeicoes.jantar.length, 1);
    eq(d.tags.sort().join(','), 'foco,treino');
    const ws = new Map(m.stores.workouts);
    eq(ws.size, 2);
    eq(ws.get('w-1').nome, 'Peito+');
    eq(new Map(m.stores.routines).size, 2);
    const cfg = new Map(m.stores.kv).get('config');
    eq(cfg.ultimaQtd.a.g, 100);
    eq(cfg.ultimaQtd.b.g, 200);
    eq(cfg.treino.notasExercicios['supino-reto-barra'], 'banco 0');
    eq(cfg.treino.notasExercicios['barra-fixa-peso'], 'cinto 10kg');
  });

  t('v38: RepCount 3D slugs verificados e vídeos MP4 em imagensExercicio', async () => {
    const slugs = Object.keys(EM.REPCOUNT_SLUGS || {});
    if (slugs.length < 70) throw new Error('poucos slugs RepCount: ' + slugs.length);
    const ag = EM.imagensExercicio('agachamento-livre');
    if (!ag || !ag.thumb.startsWith('https://www.repcountapp.com/images/exercises/')) throw new Error('agachamento sem thumb RepCount');
    if (!ag.video || !ag.video.endsWith('.mp4')) throw new Error('agachamento sem video MP4 RepCount');
    if (!ag.frames.length) throw new Error('agachamento perdeu fallback free-exercise-db');
  });

  t('v38: memória integrada (dossiê longitudinal, deduplicação e histórico)', async () => {
    const CM = await import('../js/coach-memoria.js');
    const fatos = CM.mesclarFatosMemoria(['Dor no ombro direito', 'Treino 4x/semana'], ['dor no ombro direito', 'Lactose leve']);
    eq(fatos.length, 3);
    let hist = [];
    for (let i = 0; i < 25; i++) hist = CM.adicionarMensagemHistorico(hist, { papel: 'usuario', texto: 'msg ' + i }, 20);
    eq(hist.length, 20);
    eq(hist[0].texto, 'msg 5');
    const d = CM.montarDossieIntegrado({
      perfil: { sexo: 'M', altura: 178, peso: 80, objetivo: 'ganhar' },
      metas: { base: { kcal: 2700 } },
      config: { equipamentosCasa: ['barra_olimpica', 'halteres'], projeto: { fase: 'bulking', prioridades: ['delt_lat'] } },
      dias: [['2026-12-19', { data: '2026-12-19', refeicoes: { almoco: [{ n: { kcal: 800, prot: 60, carb: 90, gord: 20, fibra: 8, sodio_mg: 700, potassio_mg: 900 } }] } }]],
      aguas: [['2026-12-19', { itens: [{ ml: 500 }, { ml: 500 }] }]],
      pesos: [['2026-12-10', { kg: 79.2 }], ['2026-12-19', { kg: 80.0 }]],
      despensa: [['p1', { nome: 'Ovo', status: 'tem' }]],
      sessoes: [{ id: 'w1', fimMs: Date.now() - 3600000, exercicios: [{ id: 'supino-reto-barra', nome: 'Supino Reto com Barra', series: [{ tipo: 'trabalho', kg: 80, reps: 8, feita: true }] }] }],
      rotinas: [{ nome: 'Peito e Tríceps' }],
      fadiga: { peito_med: { series7d: 6, mev: 6, status: 'recuperando', recuperacao: 60, negligenciado: false } },
      catalogo: EX.EXERCICIOS,
      memoriaLonga: fatos,
    });
    eq(d.perfil.pesoKg, 80);
    eq(d.perfil.variacao14dKg, 0.8);
    eq(d.dieta14d.mediaAguaMl, 1000);
    eq(d.dieta14d.despensaEmCasa[0], 'Ovo');
    eq(d.treino28d.topPRs.length, 1);
    eq(d.memoriaLonga.length, 3);
  });

  t('v39: db.replaceStore em transação única e biblioteca RepCount extra', async () => {
    const { readFileSync } = await import('node:fs');
    const extras = JSON.parse(readFileSync(new URL('../exercicios-repcount.json', import.meta.url), 'utf8'));
    if (!Array.isArray(extras) || extras.length < 200) throw new Error('exercicios-repcount.json pequeno: ' + extras?.length);
    for (const x of extras.slice(0, 10)) {
      if (!x.id?.startsWith('rc-') || !x.n || !x.s) throw new Error('item inválido em exercicios-repcount.json: ' + JSON.stringify(x));
    }
    const m = EM.imagensExercicio(extras[0].id);
    if (!m || !m.thumb.startsWith('https://www.repcountapp.com/images/exercises/')) throw new Error('imagensExercicio falhou para rc-');
    const DB = await import('../js/db.js');
    await DB.iniciarDB();
    await DB.db.replaceStore('workouts', [['a', { id: 'a' }], ['b', { id: 'b' }]]);
    eq((await DB.db.getAll('workouts')).length, 2);
    await DB.db.replaceStore('workouts', [['c', { id: 'c' }]]);
    eq((await DB.db.getAll('workouts')).length, 1);
  });

  t('v40: limparTextoCorrompido, graficoExercicioSVG interativo e sw.js sem cache opaco', async () => {
    const { readFileSync } = await import('node:fs');
    const TR = await import('../js/treino.js');
    const TP = await import('../js/treino-pro.js');
    eq(TR.limparTextoCorrompido('Peito e Tr铆ceps'), 'Peito e Tríceps');
    eq(TR.limparTextoCorrompido('Costas e B铆ceps'), 'Costas e Bíceps');
    eq(TR.limparTextoCorrompido('Peito e TrÃ­ceps'), 'Peito e Tríceps');
    eq(TR.limparTextoCorrompido('SÃ©rie de GlÃºteo'), 'Série de Glúteo');
    const hist = TP.historicoDetalhadoExercicio('supino-reto-barra', [{
      id: 's1', nome: 'Peito e Tr铆ceps', data: '2026-12-10', inicioMs: 1000,
      exercicios: [{ id: 'supino-reto-barra', series: [{ kg: 60, reps: 8, tipo: 'trabalho', feita: true }] }],
    }]);
    eq(hist[0].nome, 'Peito e Tríceps');
    const svg = TP.graficoExercicioSVG([
      { data: '2026-11-01', melhorVolumeSerie: 480 },
      { data: '2026-12-01', melhorVolumeSerie: 560 },
    ], 'melhorVolumeSerie', 'kg');
    if (!svg.includes('data-i="0"') || !svg.includes('data-i="1"') || !svg.includes('tp-tip')) {
      throw new Error('graficoExercicioSVG sem pontos/tooltip interativos');
    }
    const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
    if (!sw.includes("const VERSAO = 'v66'")) throw new Error('sw.js não está em v66');
    if (/caches\.open\([^)]*midia/.test(sw) || sw.includes("resp.type === 'opaque'")) {
      throw new Error('sw.js ainda faz cache opaco pesado!');
    }
    if (!sw.includes("CACHE_DADOS = 'calorias-dados-v1'") || !sw.includes('k !== CACHE_DADOS')) {
      throw new Error('sw.js sem cache de dados separado persistente');
    }
    const appJs = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
    if (!appJs.includes('data-rota="adicionar"')) throw new Error('app.js não liga long-press no botão Adicionar');
    if (!appJs.includes('let navSeq = 0;') || !appJs.includes('treinoEmCurso')) {
      throw new Error('app.js sem proteção contra corrida de abas ou reload durante treino');
    }
    const diarioJs = readFileSync(new URL('../js/views/diario.js', import.meta.url), 'utf8');
    if (diarioJs.includes('data-treino')) throw new Error('diario.js ainda tem botão manual data-treino');

    // v42: filtro rigoroso de equipamentos e auto-cura de exercícios customizados
    const soHalteres = ['halteres', 'peso_corporal'];
    eq(EX.compativelComEquipamentos({ id: 'x1', nome: 'Tríceps Polia Corda', equipamentos: [] }, soHalteres), false);
    eq(EX.compativelComEquipamentos({ id: 'x2', nome: 'Elevação Lateral no Cabo', equipamentos: ['peso_corporal'] }, soHalteres), false);
    eq(EX.compativelComEquipamentos({ id: 'x3', nome: 'Puxada Frontal Máquina', equipamentos: [] }, soHalteres), false);
    eq(EX.compativelComEquipamentos({ id: 'x4', nome: 'Rosca Alternada com Halteres', equipamentos: [] }, soHalteres), true);

    const catCurado = EX.montarCatalogo([
      { id: 'c1', nome: 'Eleva铆ao Lateral', equipamentos: [], submusculos: {} },
      { id: 'c2', nome: 'Tr铆ceps na Polia', equipamentos: [], submusculos: {} },
    ]);
    const c1 = catCurado.find((x) => x.id === 'c1');
    const c2 = catCurado.find((x) => x.id === 'c2');
    eq(c1.nome, 'Elevação Lateral');
    eq(c1.categoria, 'Ombros');
    if (!c1.submusculos?.delt_lat) throw new Error('c1 sem submusculo delt_lat');
    eq(c2.nome, 'Tríceps na Polia');
    eq(c2.categoria, 'Braços');
    if (!c2.equipamentos.includes('polia_cabo')) throw new Error('c2 deveria exigir polia_cabo');

    // v43: contagem científica de séries por grupo (3 séries de remada = 3 Costas, nunca 8.4)
    const sesCostas = {
      id: 'w-costas', data: '2026-12-19', inicioMs: Date.now(),
      exercicios: [{
        id: 'remada-curvada-barra',
        series: [
          { tipo: 'trabalho', kg: 60, reps: 8, feita: true },
          { tipo: 'trabalho', kg: 60, reps: 8, feita: true },
          { tipo: 'trabalho', kg: 60, reps: 8, feita: true },
        ],
      }],
    };
    const grpCostas = TR.contarSeriesPorGrupo(sesCostas, EX.EXERCICIOS);
    eq(grpCostas.Costas, 3);
    eq(grpCostas.Braços, 1.5);

    // v43: progressão respeita teto do halter (24 kg -> sobe reps em vez de sugerir 26 kg)
    const sugTeto = TR.sugerirProximaCarga('rosca-alternada-halter', [{
      id: 'w-h', data: '2026-12-18', inicioMs: Date.now() - 86400000,
      exercicios: [{
        id: 'rosca-alternada-halter',
        series: [
          { tipo: 'trabalho', kg: 24, reps: 12, feita: true },
          { tipo: 'trabalho', kg: 24, reps: 12, feita: true },
        ],
      }],
    }], [8, 12], { equipamentos: ['halteres'], maxHalterKg: 24 });
    eq(sugTeto.acao, 'subir_reps');
    eq(sugTeto.kg, 24);
    eq(sugTeto.reps, 13);

    const treinoView = readFileSync(new URL('../js/views/treino.js', import.meta.url), 'utf8');
    if (!treinoView.includes('propagarParaProximasSeries') || !treinoView.includes("db.put('kv', CHAVE_ATIVO")) {
      throw new Error('views/treino.js sem replicação automática ou espelho IndexedDB');
    }
    if (treinoView.includes('id="tr-vol"')) throw new Error('views/treino.js ainda exibe volume na barra limpa');
  });
}

// ---------- v44: correções da auditoria e treino esquecido ----------
{
  const IA = await import('../js/ia.js');
  const WC = await import('../js/worker-cli.js');
  const WK = await import('../worker/src/index.js');
  const TR = await import('../js/treino.js');
  const DR = await import('../js/diary.js');
  const EX = await import('../js/exercicios.js');

  await (async () => {
    // A2: motorIA reconhece Worker conectado mesmo sem chave local; 401 do Worker dá mensagem de sessão expirada
    const lsAntes = globalThis.localStorage;
    const mem = new Map();
    globalThis.localStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { mem.set(k, String(v)); },
      removeItem: (k) => { mem.delete(k); },
    };
    try {
      WC.salvarWorkerUrl('https://dieta-api.exemplo.workers.dev');
      WC.salvarSessaoWorker('tok-teste', Date.now() + 60000);
      const m = await IA.motorIA();
      if (m !== 'gemini') throw new Error(`A2: esperado 'gemini', obtido ${m}`);
      ok++;
    } catch (e) { falhas.push(`A2 motorIA com Worker: ${e.message}`); }
    finally { globalThis.localStorage = lsAntes; }
  })();

  t('A2: mensagemErro 401 do Worker orienta reconectar em Configurações › IA', () => {
    const msg = IA.mensagemErro(401, '', { viaWorker: true });
    eq(msg, 'Sua sessão da IA expirou: entre de novo em Configurações › IA');
    if (IA.mensagemErro(401, '', { viaWorker: false }).includes('sessão da IA')) {
      throw new Error('401 sem Worker não deve falar em sessão do Worker');
    }
  });

  t('A3/A4/A5/A8: checagens em views/treino.js e treino.js', () => {
    const tv = readFileSync(new URL('../js/views/treino.js', import.meta.url), 'utf8');
    if (tv.includes("maxHalterKg: selecionados.has('halteres') ? 24 : null")) {
      throw new Error('A3: ainda força maxHalterKg 24');
    }
    if (!tv.includes("modSel === 'academia_completa' ? null")) {
      throw new Error('A3: academia_completa deve zerar maxHalterKg');
    }
    if (tv.includes("$('#tr-crono')")) {
      throw new Error('A4: ainda referencia #tr-crono antigo');
    }
    if (!tv.includes('sessoesCache.some((w) => w.id === sessaoAtiva.id)')) {
      throw new Error('A8: falta proteção contra ressuscitar treino já salvo');
    }
    const ocorrenciasSug = (tv.match(/sugerirProximaCarga\([^)]+\)/g) || []);
    for (const call of ocorrenciasSug) {
      if (!call.includes('maxHalterKg')) throw new Error(`A5: chamada sem maxHalterKg: ${call}`);
    }
    const tm = readFileSync(new URL('../js/treino.js', import.meta.url), 'utf8');
    if (!tm.includes('sugerirProximaCarga(ex.id, sessoes, ex.faixaReps, { equipamentos:')) {
      throw new Error('A5: js/treino.js não passa equipamentos/maxHalterKg');
    }
    // Verifica que gerarSugestaoTreino respeita o teto do halter na prática
    const ses = [{
      id: 'w-sug', data: '2026-12-18', inicioMs: Date.now() - 86400000 * 3,
      exercicios: [{ id: 'rosca-alternada-halter', series: [{ tipo: 'trabalho', kg: 24, reps: 12, feita: true }, { tipo: 'trabalho', kg: 24, reps: 12, feita: true }] }],
    }];
    const sug = TR.gerarSugestaoTreino(ses, ['halteres', 'peso_corporal'], EX.EXERCICIOS, { foco: 'Braços', maxHalterKg: 24, qtdExercicios: 5 });
    for (const ex of sug) {
      for (const s of ex.series) if (s.kg > 24) throw new Error(`A5: ${ex.id} sugeriu ${s.kg} kg > 24 kg`);
    }
  });

  t('A9: origemPermitida, validarPayloadGemini, workerUrlValida', () => {
    eq(WK.origemPermitida(''), '');
    eq(WK.origemPermitida('https://arturaragao.github.io'), 'https://arturaragao.github.io');
    eq(WK.origemPermitida('https://malicioso.com'), '');
    eq(WK.validarPayloadGemini({ contents: [{ parts: [{ text: 'oi' }] }], generationConfig: {}, systemInstruction: {} }).ok, true);
    eq(WK.validarPayloadGemini({ contents: [{ parts: [{ text: 'oi' }] }], tools: [{ functionDeclarations: [] }] }).ok, false);
    eq(WK.validarPayloadGemini({ contents: [{ parts: [{ text: 'oi' }] }], tools: [{ url_context: {} }] }).ok, true);
    eq(WK.validarPayloadGemini({ contents: [{ parts: [{ text: 'oi' }] }], extra: 1 }).ok, false);
    eq(WK.validarPayloadGemini({ contents: [] }).ok, false);
    eq(WC.workerUrlValida('https://dieta-api.exemplo.workers.dev'), true);
    eq(WC.workerUrlValida('http://localhost:8787'), true);
    eq(WC.workerUrlValida('http://127.0.0.1:8787'), true);
    eq(WC.workerUrlValida('http://inseguro.com'), false);
  });

  await (async () => {
    try {
      const store = new Map();
      const kv = {
        get: async (k) => store.get(k) || null,
        put: async (k, v, opts) => { store.set(k, v); if (opts?.expirationTtl !== 172800) throw new Error('TTL deve ser 2 dias'); },
      };
      const dt = new Date(Date.UTC(2026, 11, 20, 14, 0, 0));
      eq(WK.chaveCotaDiaria('Artur@Exemplo.com', dt), 'cota:artur@exemplo.com:2026-12-20');
      eq((await WK.consumirCotaDiaria(kv, 'artur@exemplo.com', 2, dt)).ok, true);
      eq((await WK.consumirCotaDiaria(kv, 'artur@exemplo.com', 2, dt)).ok, true);
      eq((await WK.consumirCotaDiaria(kv, 'artur@exemplo.com', 2, dt)).ok, false);
      ok++;
    } catch (e) { falhas.push(`A9 cota diária KV: ${e.message}`); }
  })();

  t('A12: diaTeveTreino compartilhado', () => {
    eq(DR.diaTeveTreino({ tags: ['treino'] }, '2026-12-20', []), true);
    eq(DR.diaTeveTreino({ tags: [] }, '2026-12-20', [['w1', { data: '2026-12-20' }]]), true);
    eq(DR.diaTeveTreino({ tags: [] }, '2026-12-20', [['w1', { data: '2026-12-19' }]]), false);
  });

  t('B2: calcularFimSugerido antes e depois de 30 min', () => {
    const ini = Date.UTC(2026, 11, 20, 10, 0, 0);
    const s1 = { inicioMs: ini, ultimaAtividadeMs: ini + 20 * 60000, exercicios: [{ series: [{ feita: true, feitaEm: ini + 20 * 60000 }] }] };
    const r1 = TR.calcularFimSugerido(s1, ini + 35 * 60000);
    eq(r1.esquecido, false);
    eq(r1.fimMs, ini + 35 * 60000);

    const ultSerie = ini + 40 * 60000;
    const s2 = { inicioMs: ini, ultimaAtividadeMs: ini + 42 * 60000, exercicios: [{ series: [{ feita: true, feitaEm: ultSerie }] }] };
    const r2 = TR.calcularFimSugerido(s2, ini + 90 * 60000);
    eq(r2.esquecido, true);
    eq(r2.fimMs, ultSerie + 3 * 60000);

    const s3 = { inicioMs: ini, ultimaAtividadeMs: ini + 10 * 60000, exercicios: [{ series: [{ feita: false }] }] };
    const r3 = TR.calcularFimSugerido(s3, ini + 60 * 60000);
    eq(r3.esquecido, true);
    eq(r3.fimMs, ini + 13 * 60000);
  });

  t('B6: corrigirDuracaoDataAlvo altera só 2026-12-19 > 4h', () => {
    const ini19 = new Date(2026, 11, 19, 10, 0, 0).getTime();
    const ini18 = new Date(2026, 11, 18, 10, 0, 0).getTime();
    const ws = [
      ['w-longo', { id: 'w-longo', data: '2026-12-19', inicioMs: ini19, fimMs: ini19 + 6 * 3600000 }],
      ['w-ok', { id: 'w-ok', data: '2026-12-19', inicioMs: ini19, fimMs: ini19 + 50 * 60000 }],
      ['w-outro-dia', { id: 'w-outro-dia', data: '2026-12-18', inicioMs: ini18, fimMs: ini18 + 6 * 3600000 }],
    ];
    const corr = TR.corrigirDuracaoDataAlvo(ws, '2026-12-19');
    eq(corr.length, 1);
    eq(corr[0].id, 'w-longo');
    eq(corr[0].fimMs, ini19 + 45 * 60000);
  });
}

// ---------- Sincronização v45 (servidor + cliente, testes assíncronos) ----------
await Promise.all(pendentes);
{
  const pend = [];
  const ta = (nome, fn) => pend.push([nome, fn]);
  const { testes: testesServidor } = await import('./sync-servidor.test.js');
  const { testes: testesCliente } = await import('./sync-cliente.test.js');
  // comparação profunda (objetos/listas por JSON) para os testes de sync
  const eqProfundo = (a, b, msg = '') => {
    if (a && typeof a === 'object' || b && typeof b === 'object') {
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} esperado ${JSON.stringify(b)}, obtido ${JSON.stringify(a)}`);
    } else eq(a, b, msg);
  };
  await testesServidor(ta, eqProfundo);
  await testesCliente(ta, eqProfundo);
  const { testes: testesMesclar } = await import('./sync-mesclar.test.js');
  await testesMesclar(ta, eqProfundo);
  for (const [nome, fn] of pend) {
    try { await fn(); ok++; } catch (e) { falhas.push(`sync: ${nome}: ${e.message}`); }
  }
}
// ---------- v46: gráficos, lote, sugestões por horário e check-in semanal ----------
{
  const PR = await import('../js/progress.js');
  const DR = await import('../js/diary.js');
  const CK = await import('../js/checkin.js');

  t('v46: interpolarLinear e tendenciaPeso preenchem dias sem pesagem', () => {
    const interp = PR.interpolarLinear([
      { data: '2026-12-01', y: 80 },
      { data: '2026-12-03', y: 78 },
    ]);
    eq(interp.length, 3);
    eq(interp[0].real, true);
    eq(interp[1].data, '2026-12-02');
    eq(interp[1].real, false);
    eq(interp[1].y, 79);
    eq(interp[2].real, true);

    const tend = PR.tendenciaPeso([
      { data: '2026-12-01', kg: 80 },
      { data: '2026-12-04', kg: 77 },
    ]);
    eq(tend.length, 4);
    eq(tend[0].real, true);
    eq(tend[1].real, false);
    eq(tend[2].real, false);
    eq(tend[3].real, true);
    if (!(tend[3].y < tend[0].y)) throw new Error('tendência deveria cair');
  });

  t('v46: mudancasJanela calcula 3, 7 e 14 dias', () => {
    const serie = [];
    for (let i = 0; i <= 20; i++) {
      const d = String(i + 1).padStart(2, '0');
      serie.push({ data: `2026-12-${d}`, y: 80 - i * 0.1 });
    }
    const m = PR.mudancasJanela(serie, [3, 7, 14], '2026-12-21');
    eq(m.length, 3);
    if (Math.abs(m[0].delta - (-0.3)) > 0.01) throw new Error('delta 3d inválido: ' + m[0].delta);
    if (Math.abs(m[1].delta - (-0.7)) > 0.01) throw new Error('delta 7d inválido: ' + m[1].delta);
    if (Math.abs(m[2].delta - (-1.4)) > 0.01) throw new Error('delta 14d inválido: ' + m[2].delta);
    eq(m[0].pontos.length, 4);
    eq(m[1].pontos.length, 8);
    eq(m[2].pontos.length, 15);
  });

  t('v46: sugestoesPorHorario respeita janela ±1h, virada 23h–01h e últimos 30 dias', () => {
    const ts = (data, h) => new Date(`${data}T${String(h).padStart(2, '0')}:15:00`).getTime();
    const diarios = [
      { data: '2026-12-19', refeicoes: { cafe: [
        { foodId: 'ovo', ts: ts('2026-12-19', 9) },
        { foodId: 'ovo', ts: ts('2026-12-19', 10) },
        { foodId: 'banana', ts: ts('2026-12-19', 11) },
        { foodId: 'arroz', ts: ts('2026-12-19', 13) }, // fora da janela de 10h
        { foodId: 'cha', ts: ts('2026-12-19', 23) },
      ] } },
      { data: '2026-12-18', refeicoes: { cafe: [
        { foodId: 'ovo', ts: ts('2026-12-18', 10) },
        { foodId: 'leite', ts: ts('2026-12-18', 0) },
        { foodId: 'cafe', ts: ts('2026-12-18', 1) },
        { foodId: 'plan', planejado: true, ts: ts('2026-12-18', 10) },
      ] } },
      { data: '2026-10-01', refeicoes: { cafe: [ // fora dos 30 dias
        { foodId: 'antigo', ts: ts('2026-10-01', 10) },
      ] } },
    ];
    const r10 = DR.sugestoesPorHorario(diarios, 10, { janelaH: 1, diasMax: 30, hoje: '2026-12-20' });
    eq(r10[0].foodId, 'ovo');
    eq(r10[0].vezes, 3);
    eq(r10.some((x) => x.foodId === 'banana'), true);
    eq(r10.some((x) => x.foodId === 'arroz'), false);
    eq(r10.some((x) => x.foodId === 'plan'), false);
    eq(r10.some((x) => x.foodId === 'antigo'), false);

    const r0 = DR.sugestoesPorHorario(diarios, 0, { janelaH: 1, diasMax: 30, hoje: '2026-12-20' });
    eq(r0.some((x) => x.foodId === 'cha'), true);
    eq(r0.some((x) => x.foodId === 'leite'), true);
    eq(r0.some((x) => x.foodId === 'cafe'), true);
  });

  t('v46: resumoLote e aplicarLoteNoDia somam e gravam todos de uma vez', () => {
    const f1 = { id: 'f1', nome: 'Whey', kcal: 400, prot: 80, carb: 10, gord: 4 };
    const f2 = { id: 'f2', nome: 'Banana', kcal: 100, prot: 1, carb: 25, gord: 0 };
    const r = DR.resumoLote([{ food: f1, g: 30, porcao: null }, { food: f2, g: 90, porcao: null }]);
    eq(r.count, 2);
    eq(Math.round(r.kcal), 210);
    eq(Math.round(r.prot * 10) / 10, 24.9);
    const d0 = DR.diaVazio('2026-12-20');
    const d1 = DR.aplicarLoteNoDia(d0, 'lanche', 'Lanche', r.itens);
    eq(d0.refeicoes.lanche, undefined);
    eq(d1.refeicoes.lanche.length, 2);
    eq(d1.nomes.lanche, 'Lanche');
  });

  t('v46: checkinDisponivel respeita dia configurado e semana resolvida', () => {
    const ck = { semana: '2026-12-14', tdee: 2500 };
    // 2026-12-14 = segunda (0), 2026-12-16 = quarta (2)
    eq(CK.checkinDisponivel({ checkin: ck, feitos: [], hoje: '2026-12-14', diaConfig: 0 }), true);
    eq(CK.checkinDisponivel({ checkin: ck, feitos: [], hoje: '2026-12-14', diaConfig: 2 }), false);
    eq(CK.checkinDisponivel({ checkin: ck, feitos: [], hoje: '2026-12-16', diaConfig: 2 }), true);
    eq(CK.checkinDisponivel({ checkin: ck, feitos: [{ semana: '2026-12-14' }], hoje: '2026-12-16', diaConfig: 0 }), false);
    eq(CK.checkinDisponivel({ checkin: null, feitos: [], hoje: '2026-12-16', diaConfig: 0 }), false);
  });

  t('v46: serieGastoDiario gera faixa de variação ao redor do TDEE', () => {
    const pesos = [];
    const dias = [];
    for (let i = 0; i < 32; i++) {
      const dt = new Date('2026-11-19T12:00');
      dt.setDate(dt.getDate() + i);
      const ch = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      pesos.push({ data: ch, kg: 80 - i * 0.05 });
      dias.push({ data: ch, tot: { kcal: 2100 + (i % 3) * 100 } });
    }
    const tend = PR.tendenciaPeso(pesos);
    const serie = PR.serieGastoDiario(dias, tend, '2026-12-20', { maxDias: 60, janela: 28 });
    if (!serie.length) throw new Error('serieGastoDiario vazia');
    const ult = serie.at(-1);
    if (!(ult.low < ult.y && ult.y < ult.high && ult.spread >= 35)) {
      throw new Error('faixa inválida: ' + JSON.stringify(ult));
    }
  });

  t('v47: serieGastoDiario (janelas por busca binária) dá o mesmo que o cálculo direto', () => {
    const pesos = [], dias = [];
    for (let i = 0; i < 90; i++) {
      const ch = new Date(Date.UTC(2026, 8, 20 + i)).toISOString().slice(0, 10);
      pesos.push({ data: ch, kg: 82 - i * 0.04 });
      if (i % 7 !== 3) dias.push({ data: ch, tot: { kcal: 1900 + ((i * 37) % 5) * 120 } });
    }
    const tend = PR.tendenciaPeso(pesos), hoje = '2026-12-20';
    const serie = PR.serieGastoDiario(dias, tend, hoje, { maxDias: 60, janela: 28 });
    if (serie.length < 30) throw new Error('série curta: ' + serie.length);
    for (const p of serie) {
      const de = new Date(Date.parse(p.data + 'T00:00:00Z') - 27 * 86400000).toISOString().slice(0, 10);
      const ds = dias.filter((d) => d.data >= de && d.data <= p.data);
      const g = PR.tdeeAdaptativo(ds, tend.filter((x) => x.data >= de && x.data <= p.data), p.data, 28);
      if (!g || Math.round(g.tdee) !== p.y) throw new Error('TDEE diferente em ' + p.data);
      const jan = dias.filter((d) => d.data >= g.ini && d.data <= g.fim);
      const dv = jan.length > 2 ? Math.sqrt(jan.reduce((s, d) => s + (d.tot.kcal - g.mediaKcal) ** 2, 0) / jan.length) : 180;
      const sp = Math.round(Math.max(35, Math.min(240, 35 + (1 - Math.min(1, g.cobertura)) * 180 + dv * 0.14)));
      if (sp !== p.spread) throw new Error(`faixa diferente em ${p.data}: ${sp} x ${p.spread}`);
    }
  });
}

// ---------- Rascunhos e recarga segura ----------
{
  const RS = await import('../js/rascunhos.js');
  const mem = new Map();
  RS.usarBackend({ get: async (k) => (mem.has(k) ? mem.get(k) : null), set: async (k, v) => { mem.set(k, v); } });
  const livre = { folhaAberta: false, focoEmCampo: false, treinoAtivo: false, formularioSujo: false, voltouHaMs: 60000 };
  t('podeRecarregar: tela livre', () => eq(RS.podeRecarregar(livre), true));
  t('podeRecarregar: bloqueia por folha/foco/treino/form sujo', () => {
    for (const k of ['folhaAberta', 'focoEmCampo', 'treinoAtivo', 'formularioSujo']) eq(RS.podeRecarregar({ ...livre, [k]: true }), false, k);
  });
  t('podeRecarregar: bloqueia < 10 s após voltar, libera em 10 s', () => {
    eq(RS.podeRecarregar({ ...livre, voltouHaMs: 9999 }), false);
    eq(RS.podeRecarregar({ ...livre, voltouHaMs: 10000 }), true);
    eq(RS.podeRecarregar({ ...livre, voltouHaMs: Infinity }), true);
  });
  t('rascunho: salva, lê, expira em 24 h e apaga', async () => {
    const t0 = 1_000_000;
    await RS.salvarRascunho('a', { x: '1' }, t0);
    eq(JSON.stringify(await RS.lerRascunho('a', t0 + 1000)), '{"x":"1"}');
    eq(await RS.lerRascunho('a', t0 + RS.TTL_RASCUNHO + 1), null);
    eq(mem.get('rascunho:a'), null, 'vencido apagado');
    await RS.salvarRascunho('b', { y: 2 }, t0);
    await RS.apagarRascunho('b');
    eq(await RS.lerRascunho('b', t0), null);
  });
  t('rascunho: folha aberta pendente e foto', async () => {
    await RS.marcarFolhaAberta({ id: 'f', rota: '#/dia', titulo: 'T' }, 5000);
    eq((await RS.rascunhoPendente(6000)).id, 'f');
    await RS.limparFolhaAberta();
    eq(await RS.rascunhoPendente(6000), null);
    await RS.salvarRascunhoFoto('BLOB', { n: 1 }, 5000);
    eq((await RS.lerRascunhoFoto(6000)).blob, 'BLOB');
    eq(await RS.lerRascunhoFoto(5000 + RS.TTL_RASCUNHO + 1), null);
    await RS.apagarRascunhoFoto();
    eq(await RS.lerRascunhoFoto(6000), null);
  });
}

// ---------- v47: Ler rótulo (até 3 fotos), validação estrita, separação impresso × estimado e rascunho kv ----------
{
  const IA = await import('../js/ia.js');
  const DR = await import('../js/diary.js');
  const MC = await import('../js/micros.js');

  t('v47: normalizarRotuloMulti rejeita números absurdos e preserva válidos', () => {
    const r = IA.normalizarRotuloMulti(JSON.stringify({
      nome: 'Presunto cozido',
      marca: 'Exemplo',
      porcao_g: 40,
      porcao_desc: '2 fatias',
      por_100g: { kcal: 5000, prot: 18, carb: -5, gord: 150, fibra: 0, sodio_mg: 980, gord_trans_g: 0.4 },
      ingredientes: ['Carne suína', 'água', 'sal', 'nitrito de sódio (INS 250)', 'xarope de glicose', 'corante carmim'],
      aditivos: [{ nome: 'Nitrito de sódio', codigo: 'INS 250' }],
      nova: { grupo: 4, motivo: 'Embutido com aditivos industriais.' },
      avaliacao: 'Consumo eventual; embutido com sódio alto e nitrito.',
      micros_estimados: { ferro_mg: 1.2, calcio_mg: 99999, zinco_mg: -2, potassio_mg: 220 },
    }));
    eq(r.food.kcal, null);
    eq(r.food.prot, 18);
    eq(r.food.carb, null);
    eq(r.food.gord, null);
    eq(r.food.sodio_mg, 980);
    eq(r.food.nova.grupo, 4);
    eq(r.food.fonte, 'rotulo');
    eq(r.descartados.includes('kcal'), true);
    eq(r.descartados.includes('carb'), true);
    eq(r.descartados.includes('gord'), true);
    eq(r.descartados.includes('micro_calcio_mg'), true);
    eq(r.descartados.includes('micro_zinco_mg'), true);
    // Alertas baseados em evidência garantidos
    const tits = r.alertas.map((a) => a.titulo.toLowerCase()).join(' | ');
    if (!tits.includes('sódio')) throw new Error('faltou alerta de sódio: ' + tits);
    if (!tits.includes('nitrito')) throw new Error('faltou alerta de nitrito: ' + tits);
    if (!tits.includes('trans')) throw new Error('faltou alerta de gordura trans: ' + tits);
    if (!tits.includes('açúcar') && !tits.includes('xarope')) throw new Error('faltou alerta de açúcar/xarope: ' + tits);
    const corante = r.alertas.find((a) => /corante/i.test(a.titulo));
    if (!corante || corante.evidencia !== 'fraca') throw new Error('alerta de corante deveria ter evidência fraca');
    // Separação: microsEstimados separados e sem absurdos
    eq(r.food.mic, undefined);
    aprox(r.microsEstimados.ferro_mg, 1.2);
    aprox(r.microsEstimados.potassio_mg, 220);
    eq(r.microsEstimados.calcio_mg, undefined);
    eq(r.microsEstimados.zinco_mg, undefined);
  });

  t('v47: normalizarRotuloMulti converte porção quando por_100g está vazio', () => {
    const r = IA.normalizarRotuloMulti({
      nome: 'Whey',
      porcao_g: 30,
      porcao_desc: '1 scoop',
      base: 'porcao',
      por_100g: {},
      kcal: 120,
      prot: 24,
      carb: 3,
      gord: 1.5,
      sodio_mg: 60,
    });
    aprox(r.food.kcal, 400);
    aprox(r.food.prot, 80);
    eq(r.food.porcoes[0].g, 30);
    eq(r.food.microsEstimados, null);
  });

  t('v47: separação dado impresso × estimado em criarItem e somarMicros', () => {
    const impresso = { id: 't1', nome: 'Arroz', kcal: 128, prot: 2.5, carb: 28, gord: 0.2, fibra: 1.6, sodio_mg: 1, mic: { ferro_mg: 0.5, calcio_mg: 4 } };
    const rotulo = {
      id: 'c-rot', nome: 'Queijo rótulo', kcal: 300, prot: 20, carb: 2, gord: 24, fibra: 0, sodio_mg: 500,
      mic: { calcio_mg: 600 },
      microsEstimados: { calcio_mg: 999, ferro_mg: 0.8, potassio_mg: 90 },
    };
    const i1 = DR.criarItem(impresso, 100);
    const i2 = DR.criarItem(rotulo, 100);
    eq(i1.por100.micEstimado, undefined);
    eq(i2.por100.mic.calcio_mg, 600);
    eq(i2.por100.micEstimado.potassio_mg, 90);

    const soImpresso = MC.somarMicros([i1]);
    eq(soImpresso.temEstimativa, false);
    aprox(soImpresso.tot.ferro_mg, 0.5);

    const misto = MC.somarMicros([i1, i2]);
    eq(misto.temEstimativa, true);
    // cálcio do rótulo usa o impresso (600), nunca o estimado (999)
    aprox(misto.tot.calcio_mg, 604);
    eq(misto.estimados.calcio_mg, 0);
    // ferro e potássio usam estimativa só onde falta dado impresso
    aprox(misto.tot.ferro_mg, 1.3);
    aprox(misto.estimados.ferro_mg, 0.8);
    aprox(misto.tot.potassio_mg, 90);
    aprox(misto.estimados.potassio_mg, 90);

    const dist = MC.microsMaisDistantes([i1, i2], 'M', 30, 5);
    eq(dist[0].temEstimativa, true);
  });

  t('v47: rascunho de rótulo salva, restaura e limpa em kv', async () => {
    const mapa = new Map();
    const store = {
      get: async (s, k) => mapa.get(`${s}:${k}`),
      put: async (s, k, v) => { mapa.set(`${s}:${k}`, structuredClone(v)); },
      del: async (s, k) => { mapa.delete(`${s}:${k}`); },
    };
    eq(await IA.lerRascunhoRotulo(store), null);
    eq(IA.rascunhoTemConteudo({ fotos: {}, campos: {} }), false);

    const salvo = await IA.salvarRascunhoRotulo(store, {
      etapa: 'revisao',
      codigo: '7891000100103',
      fotos: { tabela: 'data:image/jpeg;base64,AAA', frente: 'data:image/jpeg;base64,BBB', ingredientes: null },
      campos: { nome: 'Iogurte natural', kcal: '61' },
      resultado: { nova: { grupo: 1, motivo: 'Sem aditivos.' } },
    });
    eq(salvo.etapa, 'revisao');
    eq(mapa.has(`kv:${IA.CHAVE_RASCUNHO_ROTULO}`), true);

    const lido = await IA.lerRascunhoRotulo(store);
    eq(lido.campos.nome, 'Iogurte natural');
    eq(lido.fotos.tabela, 'data:image/jpeg;base64,AAA');
    eq(lido.fotos.frente, 'data:image/jpeg;base64,BBB');
    eq(lido.fotos.ingredientes, null);
    eq(lido.resultado.nova.grupo, 1);
    eq(IA.rascunhoTemConteudo(lido), true);

    await IA.limparRascunhoRotulo(store);
    eq(await IA.lerRascunhoRotulo(store), null);
    // tombstone permanece em kv para sincronizar a exclusão com outros dispositivos
    const tomb = mapa.get(`kv:${IA.CHAVE_RASCUNHO_ROTULO}`);
    eq(tomb.apagadoEm > 0, true);
    eq(IA.rascunhoTemConteudo(tomb), false);
  });

  t('v58: rascMidia:<id> salva 1 chave por rascunho, valida anti-XSS, limita a 6 / 3 fotos e sincroniza', async () => {
    const DB = await import('../js/db.js');
    eq(DB.sincronizavel('kv', IA.chaveRascunhoMidia('abc')), true);
    eq(DB.sincronizavel('kv', IA.CHAVE_RASCUNHO_ROTULO), true);
    eq(IA.limparDataUrlImagem('data:image/jpeg" onerror="alert(1)'), null);
    eq(IA.limparDataUrlImagem('data:image/svg+xml;base64,PHN2Zz4='), null);
    eq(IA.limparDataUrlImagem('data:image/jpeg;base64,QUJD'), 'data:image/jpeg;base64,QUJD');

    const mapa = new Map();
    const store = {
      get: async (s, k) => mapa.get(`${s}:${k}`),
      put: async (s, k, v) => { mapa.set(`${s}:${k}`, structuredClone(v)); },
      del: async (s, k) => { mapa.delete(`${s}:${k}`); },
      getAll: async (s) => [...mapa.entries()].filter(([k]) => k.startsWith(`${s}:`)).map(([k, v]) => [k.slice(s.length + 1), v]),
    };

    const s1 = await IA.salvarRascunhoMidia(store, {
      id: 'p1',
      tipo: 'prato',
      titulo: 'Foto do prato',
      fotos: [
        'data:image/jpeg;base64,MQ==',
        'data:image/png;base64,Mg==',
        'data:image/jpeg" onerror="x',
        'data:image/svg+xml;base64,AAA',
        'data:image/webp;base64,Mw==',
        'data:image/jpeg;base64,NA==',
      ],
      meta: { dica: 'arroz e frango' },
    });
    eq(s1.fotos.length, 3);
    eq(mapa.has('kv:rascMidia:p1'), true);
    for (let i = 2; i <= 7; i++) {
      await new Promise((r) => setTimeout(r, 2));
      await IA.salvarRascunhoMidia(store, {
        id: `p${i}`,
        tipo: i % 2 === 0 ? 'cardapio' : 'exame',
        titulo: `Item ${i}`,
        fotos: [`data:image/jpeg;base64,QUJD`],
      });
    }
    const lista = await IA.lerRascunhosMidia(store);
    eq(lista.itens.length, IA.MAX_RASCUNHOS_MIDIA);

    await IA.removerRascunhoMidia(store, 'p7');
    const apos = await IA.lerRascunhosMidia(store);
    eq(apos.itens.some((x) => x.id === 'p7'), false);
    const tomb = mapa.get('kv:rascMidia:p7');
    eq(tomb.apagadoEm > 0, true);
    eq(tomb.fotos.length, 0);
  });

  t('v58: mesclarBackup mescla rascMidia:<id> e rascunhoRotulo com desempate e tombstones', async () => {
    const BK = await import('../js/backup.js');
    const t0 = Date.now() - 10000;
    const loc = {
      app: BK.APP_ID,
      schemaVersion: 4,
      exportadoEm: new Date(t0 + 6000).toISOString(),
      stores: {
        kv: [
          ['perfil', {}],
          ['rascunhoRotulo', { etapa: 'captura', fotos: { tabela: 'data:image/jpeg;base64,OLD' }, atualizadoEm: t0 + 1000 }],
          ['rascMidia:a', { id: 'a', tipo: 'prato', fotos: ['data:image/jpeg;base64,A'], atualizadoEm: t0 + 1000 }],
          ['rascMidia:b', { id: 'b', tipo: 'restaurante', fotos: ['data:image/jpeg;base64,B'], atualizadoEm: t0 + 3000 }],
          ['rascMidia:c', { id: 'c', tipo: 'cupom', fotos: [], apagadoEm: t0 + 5000, atualizadoEm: t0 + 5000 }],
          ['rascMidia:d', { id: 'd', tipo: 'prato', fotos: ['data:image/jpeg;base64,DLOC'], atualizadoEm: t0 + 4000 }],
        ],
      },
    };
    const rem = {
      app: BK.APP_ID,
      schemaVersion: 4,
      exportadoEm: new Date(t0 + 5000).toISOString(),
      stores: {
        kv: [
          ['perfil', {}],
          ['rascunhoRotulo', { etapa: 'captura', fotos: {}, apagadoEm: t0 + 2000, atualizadoEm: t0 + 2000 }],
          ['rascMidia:a', { id: 'a', tipo: 'prato', fotos: ['data:image/jpeg;base64,ATWO'], atualizadoEm: t0 + 4000 }],
          ['rascMidia:c', { id: 'c', tipo: 'cupom', fotos: ['data:image/jpeg;base64,C'], atualizadoEm: t0 + 2000 }],
          ['rascMidia:d', { id: 'd', tipo: 'prato', fotos: ['data:image/jpeg;base64,DREM'], atualizadoEm: t0 + 4000 }],
        ],
      },
    };
    const mescl = BK.mesclarBackup(loc, rem);
    const kv = Object.fromEntries(mescl.stores.kv);
    eq(kv.rascunhoRotulo.apagadoEm, t0 + 2000);
    eq(kv['rascMidia:c'].apagadoEm, t0 + 5000);
    eq(kv['rascMidia:a'].fotos[0], 'data:image/jpeg;base64,ATWO');
    eq(kv['rascMidia:b'].fotos[0], 'data:image/jpeg;base64,B');
    // empate em atualizadoEm -> vence exportadoEm mais recente (loc)
    eq(kv['rascMidia:d'].fotos[0], 'data:image/jpeg;base64,DLOC');
  });

  t('v58: montarBackup(false) omite rascMidia:* e rascunhoRotulo', async () => {
    const bkSrc = readFileSync(new URL('../js/backup.js', import.meta.url), 'utf8');
    if (!bkSrc.includes("!incluirFotos") || !bkSrc.includes("rascMidia:")) {
      throw new Error('montarBackup(false) não filtra rascunhos de imagem');
    }
  });

  t('v58: banner de rascunhos não usa classe .nota e renderiza miniatura real escapada', async () => {
    const FI = await import('../js/views/foto-ia.js');
    const html = FI.bannersRascunhosIAHtml(
      { etapa: 'captura', fotos: { tabela: 'data:image/jpeg;base64,ROT' }, atualizadoEm: 10 },
      { itens: [{ id: 'm1', tipo: 'prato', titulo: 'Foto do prato', fotos: ['data:image/jpeg;base64,PRT'], erro: 'falha', atualizadoEm: 20 }] },
    );
    if (html.includes('class="nota') || html.includes('nota rot-draft-banner')) throw new Error('Banner ainda usa classe .nota');
    if (!html.includes('draft-card')) throw new Error('Falta classe .draft-card');
    if (!html.includes('data:image/jpeg;base64,ROT')) throw new Error('Falta miniatura do rótulo');
    if (!html.includes('data:image/jpeg;base64,PRT')) throw new Error('Falta miniatura do prato');
    if (!html.includes('Reenviar')) throw new Error('Falta CTA Reenviar para item com erro');
  });
}

// ---------- v47: IA de saúde (princípios, distribuição, água EFSA, exames e análise crítica) ----------
{
  const IA = await import('../js/ia.js');
  const D = await import('../js/diary.js');
  const NP = await import('../js/nutri-plus.js');
  const CM = await import('../js/coach-memoria.js');

  t('v47 saúde: princípios únicos em todos os prompts de IA', () => {
    const p = IA.PRINCIPIOS_SAUDE_IA;
    const termos = [
      'Guia Alimentar', '2 g/dia', 'saturada', 'trans', '25–38 g/dia',
      '30 tipos', '1,6–2,2 g/kg/dia', '0,3–0,4 g/kg', 'crononutrição', 'fermentados', 'EFSA',
      'sem moralismo', 'LDL',
    ];
    for (const termo of termos) {
      if (!p.toLowerCase().includes(termo.toLowerCase())) throw new Error(`Falta princípio: ${termo}`);
    }
    const pChef = IA.montarPromptChef({
      restante: { kcal: 900, prot: 60, carb: 90, gord: 25 },
      metaRefeicao: { kcal: 700, prot: 45, carb: 70, gord: 20 },
      distribuicao: { cafe: 0.25, almoco: 0.35, lanche: 0.2, jantar: 0.2 },
      despensa: [{ nome: 'Frango', status: 'tem' }, { nome: 'Aveia', status: 'acabou' }],
      refeicao: 'Almoço',
      exames: ['LDL acima da faixa: 155 mg/dL'],
    });
    if (!pChef.includes('PRINCÍPIOS FIXOS') || !pChef.includes('Frango') || pChef.includes('Aveia') || !pChef.includes('700 kcal')) {
      throw new Error('Prompt do Chef incompleto');
    }
    const pAgora = IA.montarPromptComerAgora({
      dossie: { exames: { ultimos: { ldl: { valor: 155 } } } },
      despensa: [{ nome: 'Ovos', status: 'tem' }],
      restante: { kcal: 600, prot: 40, carb: 60, gord: 18 },
      refeicao: 'Jantar',
    });
    if (!pAgora.includes('PRINCÍPIOS FIXOS') || !pAgora.includes('Ovos') || !pAgora.includes('155')) {
      throw new Error('Prompt de O que comer agora incompleto');
    }
    const pComp = IA.montarPromptCompras({
      despensa: [{ nome: 'Iogurte natural', categoria: 'Laticínios', status: 'tem' }],
      exames: ['LDL acima da faixa'],
    });
    if (!pComp.includes('PRINCÍPIOS FIXOS') || !pComp.includes('Iogurte natural') || !pComp.includes('LDL')) {
      throw new Error('Prompt de Compras incompleto');
    }
  });

  t('v47 saúde: distribuição por refeição (25/35/20/20 + ceia opcional) e porções', () => {
    eq(D.DIST_PADRAO.cafe, 25);
    eq(D.DIST_PADRAO.almoco, 35);
    eq(D.DIST_PADRAO.lanche, 20);
    eq(D.DIST_PADRAO.jantar, 20);
    eq(D.DIST_PADRAO.ceia, 0);
    const refs = D.REFEICOES_PADRAO;
    const dist = D.distribuicaoRefeicoes(refs);
    aprox(dist.cafe, 0.25);
    aprox(dist.almoco, 0.35);
    aprox(dist.lanche, 0.2);
    aprox(dist.jantar, 0.2);
    aprox(dist.ceia, 0);
    const prox1 = D.proximaRefeicao(D.diaVazio('2026-12-20'), refs, { hora: 12, dist });
    eq(prox1.id, 'almoco');
    const diaComAlmoco = { data: '2026-12-20', refeicoes: { almoco: [{ id: '1', n: { kcal: 500 } }] } };
    const prox2 = D.proximaRefeicao(diaComAlmoco, refs, { hora: 12, dist });
    eq(prox2.id, 'lanche');
    const alvo = D.alvoRefeicao({ kcal: 2000, prot: 160, carb: 200, gord: 60 }, refs, dist, 'almoco');
    eq(alvo.pct, 35);
    eq(alvo.cheia.kcal, 700);
    aprox(alvo.cheia.prot, 56);
    aprox(alvo.cheia.carb, 70);
    aprox(alvo.cheia.gord, 21);
  });

  t('v47 saúde: meta de água EFSA com ~20% alimentos, peso, treino e calor', () => {
    const h = NP.metaAguaEFSA({ sexo: 'M', pesoKg: 70 });
    eq(h.totalMl, 2500);
    eq(h.alimentosMl, 500);
    eq(h.metaBebidaMl, 2000);
    const m = NP.metaAguaEFSA({ sexo: 'F', pesoKg: 60 });
    eq(m.totalMl, 2000);
    eq(m.alimentosMl, 400);
    eq(m.metaBebidaMl, 1600);
    const hTC = NP.metaAguaEFSA({ sexo: 'M', pesoKg: 80, treino: true, calor: true });
    if (!(hTC.metaBebidaMl > h.metaBebidaMl)) throw new Error('Esperava meta maior com peso/treino/calor');
    eq(hTC.ajusteTreinoMl, 500);
    eq(hTC.ajusteCalorMl, 400);
    if (!hTC.explicacao.includes('EFSA') || !hTC.explicacao.includes('20%')) throw new Error('Falta explicação EFSA');
  });

  t('v47 saúde: cadastro, validação, alertas e série de exames (20 analitos)', () => {
    eq(NP.ANALITOS_EXAMES.length, 20);
    eq(NP.normalizarRegistroExame({ data: '2026-13-40', valores: { ldl: '120' } }).ok, false);
    eq(NP.normalizarRegistroExame({ data: '2026-12-20', valores: {} }).ok, false);
    eq(NP.normalizarRegistroExame({ data: '2026-12-20', valores: { ldl: '9999' } }).ok, false);
    eq(NP.normalizarRegistroExame({ data: '2026-12-20', valores: { ldl: { valor: '120', refMin: '150', refMax: '100' } } }).ok, false);

    const ex1 = NP.normalizarRegistroExame({
      data: '2026-06-01',
      valores: {
        ldl: { valor: '148', unidade: 'mg/dL', refMin: null, refMax: 130 },
        vitamina_d: { valor: '17', unidade: 'ng/mL', refMin: 20, refMax: 60 },
      },
    }, 'M');
    eq(ex1.ok, true);
    const ex2 = NP.normalizarRegistroExame({
      data: '2026-12-10',
      valores: {
        ldl: { valor: '162', unidade: 'mg/dL', refMin: null, refMax: 130 },
        hba1c: { valor: '5,3', unidade: '%', refMin: 4, refMax: 5.6 },
      },
    }, 'M');
    eq(ex2.ok, true);
    const regs = [ex1.registro, ex2.registro];
    const ult = NP.ultimosValoresExames(regs, 'M');
    eq(ult.ldl.valor, 162);
    eq(ult.ldl.status, 'alto');
    eq(ult.vitamina_d.status, 'baixo');
    eq(ult.hba1c.status, 'normal');
    const alertas = NP.alertasExames(regs, 'M');
    if (!alertas.some((a) => a.id === 'ldl' && a.acao.toLowerCase().includes('fibra solúvel'))) {
      throw new Error('Esperava alerta de LDL com recomendação de fibra solúvel');
    }
    const serie = NP.serieAnalitoExames(regs, 'ldl', 'M');
    eq(serie.pontos.length, 2);
    eq(serie.pontos[0].valor, 148);
    eq(serie.pontos[1].valor, 162);

    // Dossiê integrado recebe exames, meta EFSA e distribuição
    const dossie = CM.montarDossieIntegrado({ perfil: { sexo: 'M', peso: 80 }, exames: regs });
    eq(dossie.exames.ultimos.ldl.valor, 162);
    if (!dossie.dieta14d.aguaMetaEfsaMl || !dossie.dieta14d.distribuicaoRefeicoesPct) {
      throw new Error('Dossiê sem meta de água EFSA ou distribuição');
    }

    // Análise de saúde calcula saturada, trans, NOVA, plantas, proteína e trocas locais
    const analise = NP.analisarSaudePeriodo(
      [{
        data: '2026-12-19',
        refeicoes: {
          almoco: [
            { foodId: 'f1', nome: 'Presunto cozido', g: 100, nova: { grupo: 4 }, n: { kcal: 200, prot: 15, carb: 2, gord: 14, fibra: 0, sodio_mg: 1200 }, por100: { gord_sat_g: 5, gord_trans_g: 0.3, sodio_mg: 1200, nova: { grupo: 4 } } },
            { foodId: 'f2', nome: 'Brócolis, cozido', g: 150, n: { kcal: 40, prot: 3, carb: 6, gord: 0.5, fibra: 5, sodio_mg: 20 }, por100: { gord_sat_g: 0, gord_trans_g: 0, sodio_mg: 13 } },
            { foodId: 'f3', nome: 'Feijão, carioca, cozido', g: 150, n: { kcal: 114, prot: 7, carb: 20, gord: 0.8, fibra: 12, sodio_mg: 3 }, por100: { gord_sat_g: 0, gord_trans_g: 0, sodio_mg: 2 } },
          ],
        },
      }],
      [['2026-12-19', { itens: [{ ml: 1500 }] }]],
      () => ({ kcal: 2000, prot: 140, fibra: 30, sodio: 2000 }),
      { sexo: 'M', peso: 80, exames: regs },
    );
    eq(analise.novaPctKcal != null, true);
    eq(analise.pctKcalGordSat != null, true);
    eq(analise.gordTransMediaG, 0.3);
    if (analise.plantasUnicas < 2) throw new Error('Esperava contar brócolis e feijão como plantas');
    if (!analise.trocasLocais.length) throw new Error('Esperava gerar troca local para presunto NOVA 4');
    if (!analise.alertasExames.some((a) => a.id === 'ldl')) throw new Error('Saúde não trouxe alerta de LDL');
  });
}

// ---------- v47-agy: teclado no celular, aviso no topo com X/swipe e Configurações retráteis ----------
{
  t('v47-agy: tecladoAberto, swipe do aviso e blocos retráteis de Configurações', async () => {
    const UI = await import('../js/ui.js');

    // Detecção de teclado (Android resizes-content, iOS resizes-visual, limiar ~75%)
    eq(UI.tecladoAberto({ vvHeight: 480, innerHeight: 480, alturaBase: 844, focoEditavel: true }), true, 'Android resizes-content');
    eq(UI.tecladoAberto({ vvHeight: 500, innerHeight: 844, alturaBase: 844, focoEditavel: true }), true, 'iOS resizes-visual');
    eq(UI.tecladoAberto({ vvHeight: 620, innerHeight: 844, alturaBase: 844, focoEditavel: true }), true, '73,5% < 75%');
    eq(UI.tecladoAberto({ vvHeight: 650, innerHeight: 844, alturaBase: 844, focoEditavel: true }), false, '77% >= 75%');
    eq(UI.tecladoAberto({ vvHeight: 480, innerHeight: 844, alturaBase: 844, focoEditavel: false }), false, 'sem foco editável');
    eq(UI.tecladoAberto({ vvHeight: 0, innerHeight: 0, alturaBase: 0, focoEditavel: true }), false, 'altura zero');

    // Swipe para dispensar aviso
    eq(UI.deveDispensarSwipe(30, 0.1, 360), false, 'arrasto curto e lento');
    eq(UI.deveDispensarSwipe(95, 0.1, 360), true, 'arrasto direita acima do limiar');
    eq(UI.deveDispensarSwipe(-95, 0.1, 360), true, 'arrasto esquerda acima do limiar');
    eq(UI.deveDispensarSwipe(40, -0.6, 360), true, 'gesto rápido esquerda');
    eq(UI.deveDispensarSwipe(-35, 0.5, 360), true, 'gesto rápido direita');

    // Persistência das seções retráteis em storage compatível com localStorage
    const mem = new Map();
    const fakeStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
    };
    eq(Object.keys(UI.lerSecoesAbertas(fakeStorage)).length, 0, 'padrão tudo fechado');
    UI.definirSecaoAberta('ia', true, fakeStorage);
    UI.definirSecaoAberta('treino', true, fakeStorage);
    eq(UI.lerSecoesAbertas(fakeStorage).ia, true);
    eq(UI.lerSecoesAbertas(fakeStorage).treino, true);
    UI.definirSecaoAberta('ia', false, fakeStorage);
    eq(Boolean(UI.lerSecoesAbertas(fakeStorage).ia), false);
    eq(UI.lerSecoesAbertas(fakeStorage).treino, true);
    mem.set(UI.CHAVE_SECOES_ABERTAS, '{json invalido');
    eq(Object.keys(UI.lerSecoesAbertas(fakeStorage)).length, 0, 'JSON inválido cai para {}');

    // HTML do bloco retrátil
    const fechado = UI.blocoRetratil({ chave: 'ia', icone: '<svg></svg>', titulo: 'IA', resumo: 'Gemini via Worker', idResumo: 'cfg-sum-ia', corpo: '<p>ok</p>' });
    if (/\bopen\b/.test(fechado.split('>')[0])) throw new Error('bloco deveria iniciar fechado');
    if (!fechado.includes('data-cfg-det="ia"') || !fechado.includes('Gemini via Worker') || !fechado.includes('cfg-det-seta')) {
      throw new Error('bloco retrátil sem atributos esperados');
    }
    const aberto = UI.blocoRetratil({ chave: 'sobre', icone: '<svg></svg>', titulo: 'Sobre', resumo: 'v46', aberto: true, inner: true, corpo: '<p>x</p>' });
    if (!aberto.includes(' open>') || !aberto.includes('cfg-det inner')) throw new Error('bloco aberto/inner incorreto');

    // Invariantes de CSS/JS para teclado, aviso no topo e Configurações
    const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
    if (!css.includes(':root.teclado-aberto .nav { display: none !important; }')) throw new Error('CSS não esconde .nav com teclado aberto');
    if (!css.includes(':root.teclado-aberto .add-dock { bottom: var(--kb-offset, 0px);')) throw new Error('CSS não posiciona .add-dock acima do teclado');
    const blocoAviso = css.slice(css.indexOf('.aviso {'), css.indexOf('.aviso-msg'));
    if (!blocoAviso.includes('top:') || !blocoAviso.includes('env(safe-area-inset-top)') || !blocoAviso.includes('bottom: auto')) {
      throw new Error('.aviso não está fixado no topo abaixo da área segura');
    }
    const uiSrc = readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8');
    if (!uiSrc.includes('ms = 3000') || !uiSrc.includes('data-aviso-fechar') || !uiSrc.includes('pointerdown') || !uiSrc.includes('pointermove')) {
      throw new Error('ui.js sem duração 3s, botão X ou pointer events no aviso');
    }
    const cfgSrc = readFileSync(new URL('../js/views/config.js', import.meta.url), 'utf8');
    for (const ch of ['treino', 'aparencia', 'organizar', 'refeicoes', 'dist', 'sync', 'drive', 'ia', 'ponte', 'worker', 'bkArq', 'copias', 'csv', 'arm', 'ajuda', 'sobre']) {
      if (!cfgSrc.includes(`chave: '${ch}'`)) throw new Error(`config.js sem bloco retrátil '${ch}'`);
    }
  });
}

// ---------- v48-agy: busca fixa com +, unidade padrão g/mL, qualidade/sódio/plantas e reabridores ----------
{
  t('v48-agy (1): lista de busca e OFF mantêm botão + fixo com reticências em nomes longos', () => {
    const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
    const addRow = css.slice(css.indexOf('.lista li.add-row'), css.indexOf('.add-check {'));
    if (!addRow.includes('grid-template-columns: minmax(0, 1fr) 44px')) throw new Error('.add-row sem grid com coluna fixa 44px');
    if (!addRow.includes('min-width: 0') || !addRow.includes('overflow: hidden') || !addRow.includes('text-overflow: ellipsis')) {
      throw new Error('.add-row sem min-width:0 / overflow:hidden / text-overflow:ellipsis');
    }
    const offRow = css.slice(css.indexOf('.lista li.off-row'), css.indexOf('.add-dock {'));
    if (!offRow.includes('grid-template-columns: minmax(0, 1fr) auto') || !offRow.includes('text-overflow: ellipsis')) {
      throw new Error('.off-row sem grid ou reticências');
    }
    const addSrc = readFileSync(new URL('../js/views/adicionar.js', import.meta.url), 'utf8');
    if (!addSrc.includes('class="nome-txt"') || !addSrc.includes('class="res-selos"') || !addSrc.includes('class="off-row"')) {
      throw new Error('adicionar.js sem estrutura nome-txt/res-selos/off-row');
    }
    if (!addSrc.includes('unidadePadraoAlimento')) throw new Error('adicionar.js não usa unidadePadraoAlimento');
    if (!addSrc.includes('verificarSodioAlto')) throw new Error('adicionar.js não verifica sódio alto');
  });

  t('v48-agy (2): unidade padrão sempre g (sólidos) ou mL (líquidos), nunca porção', async () => {
    const F = await import('../js/foods.js');
    const tab = JSON.parse(readFileSync(new URL('../porcoes.json', import.meta.url), 'utf8'));

    // Detecção de líquidos por unidade, porção, grupo e nome
    eq(F.ehLiquido({ nome: 'Bebida vegetal', unidade: 'ml' }), true, 'unidade ml');
    eq(F.ehLiquido({ nome: 'Vitamina X', porcoes: [{ nome: 'copo (200 ml)', g: 200 }] }), true, 'porção copo ml');
    eq(F.ehLiquido({ nome: 'Suco de uva integral', grupo: 'Bebidas (alcoólicas e não alcoólicas)' }), true, 'grupo Bebidas');
    eq(F.ehLiquido({ nome: 'Bolo de leite', grupo: 'Cereais e derivados' }), false, 'bolo de leite é sólido');
    eq(F.ehLiquido({ nome: 'Leite condensado', grupo: 'Leite e derivados' }), false, 'condensado é sólido');
    eq(F.ehLiquido({ nome: 'Pão de forma', grupo: 'Cereais e derivados' }), false, 'pão é sólido');

    // Sem histórico: 100 g (sólido) / 200 mL (líquido)
    const sol = F.unidadePadraoAlimento({ id: 's1', nome: 'Arroz cozido', grupo: 'Cereais', porcoes: [{ nome: 'fatia', g: 40 }] }, { tabela: tab });
    eq(sol.modo, 'g'); eq(sol.g, 100); eq(sol.porcao, null); eq(sol.rot, '100 g');
    const liq = F.unidadePadraoAlimento({ id: 'l1', nome: 'Leite, de vaca, integral', grupo: 'Leite e derivados' }, { tabela: tab });
    eq(liq.modo, 'ml'); eq(liq.qtd, 200); eq(liq.porcao.ml, true); eq(liq.rot, '200 mL'); aprox(liq.g, 206);

    // Com histórico em porção: converte para g (sólido) ou mL (líquido), nunca porção
    const solHist = F.unidadePadraoAlimento({ id: 's1', nome: 'Pão de forma' }, { ultima: { g: 75, porcao: { nome: 'fatia', g: 25, qtd: 3 } }, tabela: tab });
    eq(solHist.modo, 'g'); eq(solHist.g, 75); eq(solHist.porcao, null); eq(solHist.rot, '75 g');
    const liqHist = F.unidadePadraoAlimento({ id: 'l2', nome: 'Suco de laranja' }, { ultima: { g: 300, porcao: { nome: 'copo', g: 200, qtd: 1.5 } }, tabela: tab });
    eq(liqHist.modo, 'ml'); eq(liqHist.qtd, 300); eq(liqHist.porcao.ml, true); eq(liqHist.rot, '300 mL');
    const liqMlHist = F.unidadePadraoAlimento({ id: 'l3', nome: 'Leite, integral' }, { ultima: { g: 257.5, porcao: { nome: 'mL', g: 1.03, qtd: 250, ml: true } }, tabela: tab });
    eq(liqMlHist.modo, 'ml'); eq(liqMlHist.qtd, 250); eq(liqMlHist.rot, '250 mL');
  });

  t('v48-agy (3a): NOVA, % das calorias de ultraprocessados e qualidadeDia', async () => {
    const NU = await import('../js/nutricao.js');
    const { criarItem } = await import('../js/diary.js');

    const itUltra = criarItem({ id: 'c-1', nome: 'Biscoito recheado', fonte: 'rotulo', kcal: 500, prot: 5, carb: 70, gord: 22, fibra: 2, sodio_mg: 300, nova: { grupo: 4 } }, 100);
    eq(itUltra.por100.nova.grupo, 4, 'criarItem preserva nova');
    const itBanana = criarItem({ id: 'taco-10', nome: 'Banana, prata, crua', fonte: 'TACO', grupo: 'Frutas e derivados', kcal: 100, prot: 1.3, carb: 26, gord: 0.1, fibra: 2, sodio_mg: 0 }, 100);
    eq(itBanana.por100.grupo, 'Frutas e derivados', 'criarItem preserva grupo');
    const itSem = { id: 'r-1', rapido: true, nome: 'Almoço fora', n: { kcal: 400 } };
    const itPresuntoTaco = { id: 'taco-99', foodId: 'taco-99', fonte: 'TACO', grupo: 'Carnes e derivados', nome: 'Presunto, cozido', n: { kcal: 150 } };

    eq(NU.novaDoItem(itUltra), 4, 'NOVA explícito = 4');
    eq(NU.novaDoItem(itBanana), 1, 'TACO fruta in natura = NOVA 1');
    eq(NU.novaDoItem(itPresuntoTaco), null, 'TACO processado sem NOVA = null');
    eq(NU.novaDoItem(itSem), null, 'adição rápida sem NOVA = null');

    const u = NU.pctUltraprocessados([itUltra, itBanana, itSem, itPresuntoTaco]);
    eq(u.kcalUltra, 500);
    eq(u.kcalClassificada, 600, 'sem dado não entra no denominador');
    aprox(u.pct, 83.3, 0.1);
    const vazio = NU.pctUltraprocessados([itSem]);
    eq(vazio.pct, null);

    const q = NU.qualidadeDia({ kcal: 1000, prot: 100, fibra: 20, sodio_mg: 1000 }, { prot: 100, fibra: 20, sodio: 2000 }, [itUltra, itBanana]);
    aprox(q.ultra.pct, 83.3, 0.1);
  });

  t('v48-agy (3b): aviso discreto ao cruzar 2.000 mg de sódio no dia', async () => {
    const D = await import('../js/diary.js');
    const base = D.diaVazio('2026-12-20');
    const it1 = { id: '1', nome: 'Arroz cozido', n: { kcal: 200, sodio_mg: 1200 } };
    const it2 = { id: '2', nome: 'Macarrão instantâneo, tempero', n: { kcal: 380, sodio_mg: 950 } };
    const it3 = { id: '3', nome: 'Água', n: { kcal: 0, sodio_mg: 0 } };
    const d1 = D.adicionarItem(base, 'almoco', 'Almoço', it1);
    eq(D.verificarSodioAlto(base, d1, { adicionados: [it1] }), null, 'abaixo de 2000 mg');
    const d2 = D.adicionarItem(d1, 'jantar', 'Jantar', it2);
    const al = D.verificarSodioAlto(d1, d2, { adicionados: [it2] });
    eq(al?.passou, true); eq(al.total, 2150); eq(al.responsavel, 'Macarrão instantâneo');
    const msg = D.mensagemAlertaSodio(al);
    if (!msg.includes('2.150 mg') || !msg.includes('Macarrão instantâneo')) throw new Error('mensagem inesperada: ' + msg);
    // Já estava acima: não repete alerta de cruzamento
    const d3 = D.adicionarItem(d2, 'ceia', 'Ceia', it3);
    eq(D.verificarSodioAlto(d2, d3, { adicionados: [it3] }), null, 'já estava acima');
    // Lote: escolhe o maior responsável em sódio
    const dLote = D.aplicarLoteNoDia(d1, 'jantar', 'Jantar', [it3, it2]);
    eq(D.verificarSodioAlto(d1, dLote, { adicionados: [it3, it2] }).responsavel, 'Macarrão instantâneo');
  });

  t('v48-agy (3c): plantas diferentes na semana (meta 30, grupos TACO/TBCA, semana seg–dom)', async () => {
    const NP = await import('../js/nutri-plus.js');
    const foods = [
      { id: 'taco-1', nome: 'Banana, prata, crua', fonte: 'TACO', grupo: 'Frutas e derivados' },
      { id: 'taco-2', nome: 'Banana, nanica, crua', fonte: 'TACO', grupo: 'Frutas e derivados' },
      { id: 'taco-3', nome: 'Brócolis, cozido', fonte: 'TACO', grupo: 'Verduras, hortaliças e derivados' },
      { id: 'taco-4', nome: 'Feijão, carioca, cozido', fonte: 'TACO', grupo: 'Leguminosas e derivados' },
      { id: 'taco-5', nome: 'Aveia, flocos, crua', fonte: 'TACO', grupo: 'Cereais e derivados' },
      { id: 'taco-6', nome: 'Arroz, tipo 1, cozido', fonte: 'TACO', grupo: 'Cereais e derivados' },
      { id: 'taco-7', nome: 'Castanha-do-Brasil', fonte: 'TACO', grupo: 'Nozes e sementes' },
      { id: 'taco-8', nome: 'Semente de chia', fonte: 'TBCA', grupo: 'Nozes e sementes' },
      { id: 'taco-9', nome: 'Orégano, seco', fonte: 'TBCA', grupo: 'Miscelâneas' },
      { id: 'taco-10', nome: 'Frango, peito, grelhado', fonte: 'TACO', grupo: 'Carnes e derivados' },
    ];
    const mapa = new Map(foods.map((f) => [f.id, f]));
    const diarios = [
      { data: '2026-12-13', refeicoes: { cafe: [{ foodId: 'taco-8', nome: 'Semente de chia' }] } }, // domingo anterior (fora!)
      { data: '2026-12-14', refeicoes: { cafe: [{ foodId: 'taco-1', nome: 'Banana, prata, crua' }, { foodId: 'taco-2', nome: 'Banana, nanica, crua' }, { foodId: 'taco-5', nome: 'Aveia, flocos, crua' }] } }, // segunda
      { data: '2026-12-16', refeicoes: { almoco: [{ foodId: 'taco-3', nome: 'Brócolis, cozido' }, { foodId: 'taco-4', nome: 'Feijão, carioca, cozido' }, { foodId: 'taco-6', nome: 'Arroz, tipo 1, cozido' }, { foodId: 'taco-10', nome: 'Frango' }] } },
      { data: '2026-12-19', refeicoes: { lanche: [{ foodId: 'taco-7', nome: 'Castanha-do-Brasil' }, { foodId: 'taco-9', nome: 'Orégano, seco' }, { foodId: 'taco-8', nome: 'Semente de chia', planejado: true }] } },
    ];
    const pl = NP.plantasDaSemana(diarios, '2026-12-19', mapa); // semana 14/12 a 20/12
    eq(pl.ini, '2026-12-14'); eq(pl.fim, '2026-12-20');
    eq(pl.plantasUnicas, 6, 'banana deduplicada + aveia + brocolis + feijao + castanha + oregano; exclui arroz branco, frango, chia fora/planejada');
    eq(pl.metaSemana, 30);
    const dSrc = readFileSync(new URL('../js/views/diario.js', import.meta.url), 'utf8');
    if (!dSrc.includes('plantasDaSemana') || !dSrc.includes('Ultraprocessados')) throw new Error('diario.js sem plantasDaSemana ou Ultraprocessados');
  });

  t('v48-agy (4): quantidade e Ler rótulo registram reabridor com registrarReabridor', async () => {
    const R = await import('../js/rascunhos.js');
    const UI = await import('../js/ui.js');
    const mem = new Map();
    R.usarBackend({ get: async (k) => mem.get(k) ?? null, set: async (k, v) => { if (v == null) mem.delete(k); else mem.set(k, v); } });

    let chamou = null;
    UI.registrarReabridor('teste-reabrir', () => { chamou = true; });
    await R.marcarFolhaAberta({ id: 'teste-reabrir', rota: '#adicionar', titulo: 'Teste' });
    eq(await UI.reabrirPendente(), true);
    eq(chamou, true);
    await R.limparFolhaAberta();
    eq(await UI.reabrirPendente(), false);

    const qtdSrc = readFileSync(new URL('../js/views/quantidade.js', import.meta.url), 'utf8');
    if (!qtdSrc.includes('registrarReabridor(ID_FOLHA_QUANTIDADE') || !qtdSrc.includes('id: ID_FOLHA_QUANTIDADE')) {
      throw new Error('quantidade.js não registra reabridor ou não passa id');
    }
    const rotSrc = readFileSync(new URL('../js/views/foto-ia.js', import.meta.url), 'utf8');
    if (!rotSrc.includes('registrarReabridor(ID_FOLHA_ROTULO') || !rotSrc.includes('marcarFolhaAberta')) {
      throw new Error('foto-ia.js não registra reabridor ou não marca folha aberta');
    }
  });

  // ---------- v48-agy: micronutrientes via equivalente TBCA/TACO ----------
  t('v48-agy (tbca 1): escolha de candidatos (Pão de forma integral Marca X, sinônimos e ingredientes)', async () => {
    const EQ = await import('../js/micros.js');
    const foodsReal = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));
    const porcoesReal = JSON.parse(readFileSync(new URL('../porcoes.json', import.meta.url), 'utf8'));
    const base = { foods: foodsReal, porcoes: porcoesReal, indice: criarIndice(foodsReal), porId: new Map(foodsReal.map((f) => [f.id, f])) };

    const pao = EQ.sugerirEquivalentes({ nome: 'Pão de forma integral Marca X', kcal: 250, prot: 9, carb: 43, gord: 3 }, base);
    eq(pao.length, 3, '3 candidatos para pão integral');
    if (!/p[aã]o.*integral/i.test(pao[0].food.nome) || /sandu[ií]che/i.test(pao[0].food.nome)) {
      throw new Error('1º candidato inesperado para pão integral: ' + pao[0].food.nome);
    }

    const aipim = EQ.sugerirEquivalentes({ nome: 'Aipim cozido', kcal: 125, prot: 0.6, carb: 30, gord: 0.3 }, base);
    if (!/mandioca/i.test(aipim[0].food.nome)) {
      throw new Error('sinônimo aipim → mandioca falhou: ' + aipim[0].food.nome);
    }

    const ing = EQ.sugerirEquivalentes({ nome: 'Snack proteico X', ingredientes: ['pasta de amendoim', 'cacau em pó'], kcal: 380, prot: 28, carb: 30, gord: 15 }, base);
    if (!ing.length) throw new Error('busca por ingredientes deveria retornar candidatos');
  });

  t('v48-agy (tbca 2): escala por macros (gordura → lipossolúveis, proteína preserva cálcio em laticínio, ±5% = 1)', async () => {
    const EQ = await import('../js/micros.js');
    const eqLeite = {
      id: 'tbca-leite-int', fonte: 'TBCA', nome: 'Leite, integral',
      kcal: 60, prot: 3.2, carb: 4.8, gord: 3.2,
      mic: { vita_ug: 40, colest_mg: 10, calcio_mg: 120, fosforo_mg: 90, potassio_mg: 150, vitc_mg: 1 },
    };
    // Metade da gordura, mesma proteína, ~75% da kcal
    const prod = { kcal: 45, prot: 3.2, carb: 4.8, gord: 1.6 };
    const esc = EQ.escalarMicrosPorMacros(eqLeite, prod);
    aprox(esc.mic.vita_ug, 20, 1e-6, 'vit A proporcional à gordura (0,5×)');
    aprox(esc.mic.colest_mg, 5, 1e-6, 'colesterol proporcional à gordura (0,5×)');
    aprox(esc.mic.calcio_mg, 120, 1e-6, 'cálcio preservado pela proteína (1×)');
    aprox(esc.mic.fosforo_mg, 90, 1e-6, 'fósforo preservado pela proteína (1×)');
    aprox(esc.mic.potassio_mg, 150 * 0.75, 1e-6, 'potássio escalado pela energia (0,75×)');
    eq(esc.fatores.calcio_mg, 1);
    if (!esc.resumoEscala.some((s) => s.includes('gordura'))) throw new Error('resumoEscala deveria citar gordura');

    // Diferença pequena (< 5%): não escala
    const escPerto = EQ.escalarMicrosPorMacros(eqLeite, { kcal: 61, prot: 3.3, gord: 3.1 });
    eq(escPerto.fatores.vita_ug, 1);
    eq(escPerto.fatores.potassio_mg, 1);
    eq(EQ.rotuloOrigemEq(eqLeite), 'da TBCA: Leite, integral');
    eq(EQ.rotuloOrigemEq({ fonte: 'TACO', nome: 'Arroz, integral' }), 'da TACO: Arroz, integral');
  });

  t('v48-agy (tbca 3): prioridade de origem (impresso > equivalente TBCA/TACO > estimado por IA)', async () => {
    const EQ = await import('../js/micros.js');
    const M = await import('../js/micros.js');
    const D = await import('../js/diary.js');
    const food = {
      id: 'c-teste-prio', nome: 'Pão integral X', fonte: 'rotulo', kcal: 250, prot: 9, carb: 43, gord: 3,
      mic: { calcio_mg: 80 }, // impresso vence tudo
      micEq: { calcio_mg: 200, ferro_mg: 2.5, magnesio_mg: 60 }, // equivalente vence IA
      equivalenteRef: { id: 'tbca-C0155A', nome: 'Pão, trigo, integral, forma', fonte: 'TBCA' },
      microsEstimados: { calcio_mg: 500, ferro_mg: 9, zinco_mg: 1.8 }, // IA só preenche o vazio
    };
    const res = EQ.resolverMicrosComOrigem(food);
    eq(res.valores.calcio_mg, 80, 'impresso vence equivalente e IA');
    eq(res.origens.calcio_mg, 'impresso');
    eq(res.valores.ferro_mg, 2.5, 'equivalente vence IA');
    eq(res.origens.ferro_mg, 'equivalente');
    eq(res.valores.zinco_mg, 1.8, 'IA entra quando impresso e eq estão ausentes');
    eq(res.origens.zinco_mg, 'estimado');

    const item = D.criarItem(food, 100);
    const s = M.somarMicros([item]);
    aprox(s.tot.calcio_mg, 80, 1e-6, 'total cálcio impresso');
    aprox(s.equivalentes.calcio_mg, 0, 1e-6, 'cálcio não vem de eq');
    aprox(s.tot.ferro_mg, 2.5, 1e-6, 'total ferro eq');
    aprox(s.equivalentes.ferro_mg, 2.5, 1e-6, 'ferro registrado em equivalentes');
    aprox(s.estimados.ferro_mg, 0, 1e-6, 'ferro não vem de IA');
    aprox(s.tot.zinco_mg, 1.8, 1e-6, 'total zinco IA');
    aprox(s.estimados.zinco_mg, 1.8, 1e-6, 'zinco registrado em estimados');
    eq(s.temEquivalente, true);
    eq(s.temEstimativa, true);
    eq(s.fontesEq.length, 1);

    const dist = M.microsMaisDistantes([item], 'M', 30, 13);
    const dFerro = dist.find((x) => x.campo === 'ferro_mg');
    const dZinco = dist.find((x) => x.campo === 'zinco_mg');
    const dCalcio = dist.find((x) => x.campo === 'calcio_mg');
    eq(dCalcio.origem, 'impresso');
    eq(dFerro.origem, 'equivalente');
    eq(dZinco.origem, 'estimado');
  });

  t('v48-agy (tbca 4): totais com marcação e escolha por IA validada nos candidatos', async () => {
    const MUI = await import('../js/views/micros-ui.js');
    const IA = await import('../js/ia.js');
    eq(MUI.textoTagOrigensMicros(false, false), '');
    eq(MUI.textoTagOrigensMicros(true, false), 'inclui equivalentes');
    eq(MUI.textoTagOrigensMicros(false, true), 'inclui estimativas');
    eq(MUI.textoTagOrigensMicros(true, true), 'inclui equivalentes/estimativas');

    const cands = [
      { food: { id: 'tbca-1', fonte: 'TBCA', nome: 'Pão integral', kcal: 250 } },
      { food: { id: 'taco-2', fonte: 'TACO', nome: 'Pão francês', kcal: 300 } },
    ];
    eq(IA.validarEscolhaEquivalente({ id: 'tbca-1', motivo: 'mesmo tipo' }, cands).id, 'tbca-1');
    eq(IA.validarEscolhaEquivalente({ id: 'inventado-999' }, cands), null, 'rejeita id fora dos candidatos');

    const escIA = await IA.escolherEquivalenteIA(
      { nome: 'Pão de forma integral Marca X' },
      cands,
      { chamarFn: async () => ({ id: 'tbca-1', motivo: 'Ambos são pães integrais.' }) },
    );
    eq(escIA.id, 'tbca-1');
    let falhou = false;
    try {
      await IA.escolherEquivalenteIA({ nome: 'X' }, cands, { chamarFn: async () => ({ id: 'fora-da-lista' }) });
    } catch { falhou = true; }
    eq(falhou, true, 'lança erro se IA devolver fora dos candidatos');
  });

  t('v48-agy (tbca 5): persistência no store kv (equivalentesMicros) e integração nas views', async () => {
    const EQ = await import('../js/micros.js');
    const mem = new Map();
    const fakeStore = {
      get: async (s, k) => mem.get(`${s}:${k}`) ?? null,
      put: async (s, k, v) => { mem.set(`${s}:${k}`, v); },
    };
    EQ.limparEquivalentesCache();
    await EQ.salvarEquivalenteKv(fakeStore, 'c-abc', { id: 'tbca-1', nome: 'Pão integral', fonte: 'TBCA', micEq: { ferro_mg: 2 } });
    EQ.limparEquivalentesCache();
    const lido = await EQ.lerEquivalentesKv(fakeStore);
    eq(lido['c-abc'].id, 'tbca-1');
    eq(lido['c-abc'].micEq.ferro_mg, 2);
    eq(mem.has(`kv:${EQ.CHAVE_KV_EQUIVALENTES}`), true);

    const addSrc = readFileSync(new URL('../js/views/adicionar.js', import.meta.url), 'utf8');
    if (!addSrc.includes('Completar micronutrientes')) throw new Error('adicionar.js sem ação Completar micronutrientes');
    const rotSrc = readFileSync(new URL('../js/views/foto-ia.js', import.meta.url), 'utf8');
    if (!rotSrc.includes('rot-eq-slot')) throw new Error('foto-ia.js sem sugestão de equivalente no Ler rótulo');
  });
}

{
  t('v48.1: Worker aceita o ID OAuth do app e o do Worker, recusa outros', async () => {
    const WK = await import('../worker/src/index.js');
    const env = { GOOGLE_CLIENT_ID: 'worker-id.apps.googleusercontent.com' };
    eq(WK.audienciaOk({ aud: WK.CLIENT_ID_APP }, env), true, 'app');
    eq(WK.audienciaOk({ azp: 'worker-id.apps.googleusercontent.com' }, env), true, 'worker');
    eq(WK.audienciaOk({ aud: 'outro-app.apps.googleusercontent.com' }, env), false, 'outro');
    eq(WK.audienciaOk({ aud: 'extra.apps' }, { ...env, GOOGLE_CLIENT_IDS: 'extra.apps, x' }), true, 'lista extra');
  });
}


t('v49: colar histórico lê blocos de dobras e medidas', async () => {
  const B = await import('../js/body.js');
  const r = B.lerHistoricoTexto('Dobras 15/02/2026 peso 88,9\nBíceps 4\nPicanha 28\nAxilar 10\nAbdominal inferior 15\n\nMedidas 9/1/2026\nCintura 86\nBraço D relaxado 33,5\nlixo');
  eq(r.dobras.length, 1); eq(r.dobras[0].data, '2026-02-15'); eq(r.dobras[0].peso, 88.9);
  eq(B.sitioPorNome('Picanha'), 'lombar'); eq(B.sitioPorNome('Suprailíaca'), 'suprailiaca'); eq(B.sitioPorNome('Axilar'), 'axilar');
  eq(B.sitioPorNome('Abdominal inferior'), null);
  eq(r.medidas[0].data, '2026-01-09'); eq(r.medidas[0].linhas[1].v, 33.5); eq(r.erros.length, 1);
  eq(B.circPorNome('Braço D relaxado', B.CIRC_PADRAO), 'bracoDRel'); eq(B.circPorNome('Coxa D (junto ao glúteo)', B.CIRC_PADRAO), 'coxaD');
});


t('v50: service worker procura só no cache do Dieta, sem varrer os caches do Rádio e do Pato', async () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  if (/caches\.match\(/.test(sw) || /ignoreSearch/.test(sw.replace(/\/\/.*$/gm, ''))) throw new Error('sw.js ainda usa caches.match global ou ignoreSearch');
  const A = await import('../js/armazenamento.js');
  eq(A.donoDoNome('calorias-v50'), 'Dieta'); eq(A.donoDoNome('bcbr-img'), 'Rádio'); eq(A.donoDoNome('pato-v3'), 'Pato'); eq(A.donoDoNome('xyz'), 'Outros sites');
});

// ---------- v50-a: metas carb auto, ciclo treino, massa magra, lote despensa/cupom, abas e arrastar ----------
t('v50-a: cálculo do carboidrato residual (normal e negativo)', async () => {
  const G = await import('../js/goals.js');
  const okRes = G.calcularCarbResidual(2400, 150, 80); // 600 + 720 = 1320 -> sobram 1080 kcal -> 270 g
  eq(okRes.carbNegativo, false); aprox(okRes.carb, 270); eq(okRes.excessoKcal, 0);
  const negRes = G.calcularCarbResidual(1500, 200, 100); // 800 + 900 = 1700 -> excesso 200 kcal -> carb 0
  eq(negRes.carbNegativo, true); eq(negRes.carb, 0); aprox(negRes.excessoKcal, 200);
  const rNeg = G.resolverConjunto({ ...G.novoConjunto(1500), macroModo: 'g', g: { prot: 200, carb: 100, gord: 100 } }, 80);
  eq(rNeg.carb, 0); eq(rNeg.carbNegativo, true); eq(rNeg.kcal, 1500); eq(rNeg.diferenca, 0);
});

t('v50-a: migração da meta preserva 1,7 g/kg de proteína e 1 g/kg de gordura', async () => {
  const G = await import('../js/goals.js');
  const antiga = {
    modo: 'iguais',
    base: { kcal: 2300, macroModo: 'gkg', pct: { prot: 25, carb: 45, gord: 30 }, g: { prot: 136, carb: 200, gord: 80 }, gkg: { prot: 1.7, carb: 2.5, gord: 1 }, fibra: 30, sodio: 2000 },
    semana: [],
    historico: [{ desde: '2026-01-01', modo: 'iguais', base: { kcal: 2200 } }],
  };
  const migrada = G.migrarMetas(antiga, 80);
  eq(migrada.base.gkg.prot, 1.7); eq(migrada.base.gkg.gord, 1);
  eq(migrada.base.carbAuto, true);
  eq(migrada.semana.length, 7);
  eq(migrada.historico.length, 1);
  const r = G.resolverConjunto(migrada.base, 80);
  eq(r.kcal, 2300); eq(r.diferenca, 0);
  aprox(r.prot, 136); aprox(r.gord, 80);
  aprox(r.carb, (2300 - 4 * 136 - 9 * 80) / 4);
});

t('v50-a: ciclo treino × descanso mantém média semanal e proteína por massa magra', async () => {
  const G = await import('../js/goals.js');
  const c = G.calcularCicloTreino(2300, 4, 350);
  aprox((c.kcalTreino * c.diasTreino + c.kcalDescanso * c.diasDescanso) / 7, 2300, 1);
  eq(c.kcalTreino - c.kcalDescanso, 350);
  const metas = {
    modo: 'treino',
    treinoCiclo: { mediaSemanal: 2300, diasTreino: 4, difKcal: 350 },
    base: { ...G.novoConjunto(2100), macroModo: 'gkg', protBase: 'massa_magra', gkg: { prot: 2.2, carb: 0, gord: 0.9 } },
    semana: [], historico: [],
  };
  const mDesc = G.metaDoDia(metas, '2026-10-12', 80, { treino: false, massaMagra: 65 });
  const mTreino = G.metaDoDia(metas, '2026-10-12', 80, { treino: true, massaMagra: 65 });
  aprox(mDesc.prot, 65 * 2.2); aprox(mTreino.prot, 65 * 2.2);
  aprox(mDesc.gord, 80 * 0.9); aprox(mTreino.kcal - mDesc.kcal, 350);
  const at = G.aplicarAtalhoMacros(metas.base, 'mais_carbo', 80, 65);
  eq(at.gkg.gord, 0.6); eq(at.gkg.prot, 2.2);
});

t('v50-a: parser do texto de itens e mesclagem sem duplicar', async () => {
  const N = await import('../js/nutri-plus.js');
  const itens = N.parsearListaItensTexto('2 kg arroz, leite, 6 ovos\n1,5 L leite integral\n- 500 g peito de frango\n1 kg arroz');
  eq(itens.length, 5, 'arroz deve somar');
  const arrozIt = itens.find((i) => i.nome.toLowerCase() === 'arroz');
  eq(arrozIt.quantidade, 3); eq(arrozIt.unidade, 'kg'); eq(arrozIt.categoria, 'Carboidratos');
  const leiteInt = itens.find((i) => i.nome.toLowerCase().includes('integral'));
  eq(leiteInt.quantidade, 1.5); eq(leiteInt.unidade, 'L'); eq(leiteInt.categoria, 'Laticínios');
  const ovos = itens.find((i) => i.nome.toLowerCase() === 'ovos');
  eq(ovos.quantidade, 6); eq(ovos.unidade, 'un'); eq(ovos.categoria, 'Proteínas');
  const atual = [{ id: 'p-1', nome: 'Arroz', categoria: 'Carboidratos', status: 'acabando', quantidade: 1, unidade: 'kg' }];
  const m = N.mesclarRegistroDespensa(atual, { nome: 'arroz', quantidade: 2, unidade: 'kg' }, { destino: 'despensa' });
  eq(m.atualizado, true); eq(m.item.quantidade, 3); eq(m.item.status, 'tem');
});

t('v50-a: normalização do retorno da foto de cupom', async () => {
  const IA = await import('../js/ia.js');
  const res = IA.normalizarItensCupom({
    itens: [
      { nome: '001 - Leite integral 1 L 7891000100103 R$ 5,49', quantidade: 2, unidade: 'lt' },
      { nome: 'Leite integral 1 L', quantidade: 1, unidade: 'L' },
      { nome: 'SUBTOTAL', quantidade: 1, unidade: 'un' },
      { nome: 'Sacola', quantidade: 1, unidade: 'un' },
      { nome: 'Peito de frango 18,90', quantidade: '1,25', unidade: 'kg' },
    ],
    observacao: 'cupom legível',
  });
  eq(res.itens.length, 2);
  eq(res.itens[0].nome, 'Leite integral 1 L'); eq(res.itens[0].quantidade, 3); eq(res.itens[0].unidade, 'L');
  eq(res.itens[1].nome, 'Peito de frango'); eq(res.itens[1].quantidade, 1.25); eq(res.itens[1].unidade, 'kg');
});

t('v50-a: ordem das abas (padrão Chef e ordem salva)', async () => {
  const L = await import('../js/layout-ordem.js');
  const padraoNutri = L.BLOCOS.nutriAbas.map(([id]) => id);
  eq(L.primeiraDaOrdem(padraoNutri), 'chef');
  eq(L.primeiraDaOrdem(padraoNutri, ['compras', 'chef', 'despensa']), 'compras');
  eq(L.primeiraDaOrdem(padraoNutri, ['compras', 'chef', 'despensa', 'nutri', 'ia'], ['compras']), 'chef');
});

t('v50-a: lógica pura do arrastar (moverIndice)', async () => {
  const { moverIndice } = await import('../js/arrastar.js');
  const orig = ['a', 'b', 'c', 'd'];
  eq(moverIndice(orig, 0, 2).join(','), 'b,c,a,d');
  eq(moverIndice(orig, 3, 1).join(','), 'a,d,b,c');
  eq(moverIndice(orig, 1, 1).join(','), 'a,b,c,d');
  eq(moverIndice(orig, -1, 2).join(','), 'a,b,c,d');
  eq(moverIndice(orig, 0, 99).join(','), 'a,b,c,d');
  eq(orig.join(','), 'a,b,c,d', 'não pode mutar o original');
});
// ---------- v50-b: Treino de hoje, mapa muscular sem tela preta, ordem das abas/cartões ----------
{
  const TH = await import('../js/treino-hoje.js');
  const AR = await import('../js/arrastar.js');
  const MM = await import('../js/mapa-muscular.js');

  t('v50-b: escolha do próximo treino (rotação, wrap-around, esquecido e sem rotina)', () => {
    const rotinas = [
      { id: 'r-a', nome: 'Treino A - Peito', exercicios: [] },
      { id: 'r-b', nome: 'Treino B - Costas', exercicios: [] },
      { id: 'r-c', nome: 'Treino C - Pernas', exercicios: [] },
    ];
    const r0 = TH.escolherProximoTreino([], [], { hoje: '2026-12-20' });
    eq(r0.rotina, null);
    eq(r0.motivo, 'sem_rotina');

    const r1 = TH.escolherProximoTreino(rotinas, [], { hoje: '2026-12-20' });
    eq(r1.rotina.id, 'r-a');
    eq(r1.motivo, 'inicio');

    const sessA = [{ id: 'w1', rotinaId: 'r-a', nome: 'Treino A - Peito', data: '2026-12-19', fimMs: Date.parse('2026-12-19T18:00:00Z') }];
    const r2 = TH.escolherProximoTreino(rotinas, sessA, { hoje: '2026-12-20' });
    eq(r2.rotina.id, 'r-b');
    eq(r2.motivo, 'sequencia');
    eq(r2.diasSemTreinar, 1);

    // Wrap-around após o último treino + correspondência por nome sem rotinaId
    const sessC = [
      { id: 'w0', rotinaId: 'r-a', nome: 'Treino A - Peito', data: '2026-12-05', fimMs: Date.parse('2026-12-05T18:00:00Z') },
      { id: 'w2', nome: 'treino c - pernas', data: '2026-12-18', fimMs: Date.parse('2026-12-18T18:00:00Z') },
    ];
    const r3 = TH.escolherProximoTreino(rotinas, sessC, { hoje: '2026-12-20' });
    eq(r3.rotina.id, 'r-a');
    eq(r3.esquecidas.length, 1);
    eq(r3.esquecidas[0].id, 'r-a');
    eq(r3.esquecidas[0].dias, 15);
  });

  t('v50-b: ranking dos músculos para focar (descansados + abaixo do MEV + prioridades, separa fadigados)', () => {
    const fadiga = {
      peito_med: { id: 'peito_med', curto: 'Peito', nome: 'Peitoral médio', recuperacao: 35, fadiga: 65, status: 'fadigado', series7d: 1, mev: 6 },
      latissimo: { id: 'latissimo', curto: 'Dorsal', nome: 'Latíssimo', recuperacao: 98, fadiga: 2, status: 'fresco', series7d: 0, mev: 8 },
      delt_lat: { id: 'delt_lat', curto: 'Ombro lat.', nome: 'Deltoide lateral', recuperacao: 95, fadiga: 5, status: 'fresco', series7d: 2, mev: 8 },
      quad_reto: { id: 'quad_reto', curto: 'Quad.', nome: 'Reto femoral', recuperacao: 92, fadiga: 8, status: 'fresco', series7d: 10, mev: 6 },
    };
    const r = TH.ranquearMusculosFoco(fadiga, { limite: 2, prioridades: ['delt_lat'] });
    eq(r.evitar.length, 1);
    eq(r.evitar[0].id, 'peito_med');
    eq(r.focar.length, 2);
    if (r.focar.some((m) => m.id === 'peito_med')) throw new Error('não deveria sugerir músculo fadigado');
    eq(r.focar[0].id, 'delt_lat');
    eq(r.focar[1].id, 'latissimo');
    eq(r.totalAbaixoMev, 3);
  });

  t('v50-b: recomendação local (sem IA) e chips de problemas atuais', () => {
    const res = TH.calcularTreinoHoje({
      rotinas: [
        { id: 'r-a', nome: 'Peito', exercicios: [] },
        { id: 'r-b', nome: 'Costas', exercicios: [] },
      ],
      sessoes: [
        { id: 'w1', rotinaId: 'r-a', nome: 'Peito', data: '2026-12-14', fimMs: Date.parse('2026-12-14T18:00:00Z') },
        { id: 'w0', rotinaId: 'r-b', nome: 'Costas', data: '2026-12-08', fimMs: Date.parse('2026-12-08T18:00:00Z') },
      ],
      estadoFadiga: {
        peito_med: { id: 'peito_med', curto: 'Peito', recuperacao: 40, fadiga: 60, status: 'fadigado', series7d: 2, mev: 6 },
        latissimo: { id: 'latissimo', curto: 'Dorsal', recuperacao: 96, fadiga: 4, status: 'fresco', series7d: 0, mev: 8 },
        delt_lat: { id: 'delt_lat', curto: 'Ombro lat.', recuperacao: 95, fadiga: 5, status: 'fresco', series7d: 0, mev: 6 },
      },
      feedbacksRP: { 'supino-reto-barra': { dorArticular: 3 } },
      memoriaFatos: ['Desconforto no ombro direito'],
      hoje: '2026-12-20',
      agoraMs: Date.parse('2026-12-20T18:00:00Z'),
    });
    if (!/Evite repetir Peito/i.test(res.recomendacao)) throw new Error('faltou aviso de fadiga: ' + res.recomendacao);
    if (!/6 dias/i.test(res.recomendacao)) throw new Error('faltou aviso de dias sem treinar: ' + res.recomendacao);
    if (res.recomendacao.length > 320) throw new Error('recomendação longa demais: ' + res.recomendacao.length);
    const tipos = res.problemas.map((p) => p.tipo);
    for (const tp of ['articulacao', 'fadiga', 'pausa', 'volume']) {
      if (!tipos.includes(tp)) throw new Error('faltou chip ' + tp + ' em ' + tipos.join(','));
    }
    const sig1 = TH.assinaturaTreinoHoje({ rotinas: [{ id: 'r-a', nome: 'A' }], sessoes: [], hoje: '2026-12-20' });
    const sig2 = TH.assinaturaTreinoHoje({ rotinas: [{ id: 'r-a', nome: 'A' }], sessoes: [{ id: 'w1', fimMs: 1 }], hoje: '2026-12-20' });
    if (sig1 === sig2) throw new Error('assinatura deveria mudar quando entra treino novo');
  });

  t('v50-b: ordem das abas/cartões do Treino e moverIndice do arrastar.js', () => {
    eq(TH.mesclarOrdemTreino(TH.ABAS_TREINO_PADRAO, ['corpo', 'rotinas', 'corpo', 'invalida']).join(','), 'corpo,rotinas,personal,historico');
    eq(TH.mesclarOrdemTreino(TH.CARTOES_TREINOS_PADRAO, ['rotinas', 'hoje']).join(','), 'rotinas,acoes,hoje');
    eq(AR.moverIndice(['rotinas', 'corpo', 'personal', 'historico'], 3, 0).join(','), 'historico,rotinas,corpo,personal');
    eq(AR.moverIndice(['a', 'b', 'c'], 1, 99).join(','), 'a,b,c');
    eq(AR.moverIndice(['a', 'b', 'c'], 1, 1).join(','), 'a,b,c');
  });

  t('v50-b: mapa muscular sem feGaussianBlur em multiply e com silhueta fallback', () => {
    const html = MM.renderMapaMuscular({
      peito_med: { status: 'fadigado', recuperacao: 40, series7d: 3 },
    }, { compacto: true, semLegenda: true, interativo: false });
    if (/feGaussianBlur|<filter/i.test(html)) throw new Error('mapa não pode ter <filter>/feGaussianBlur dentro de multiply');
    if (!html.includes('mm-silhueta')) throw new Error('faltou silhueta fallback');
    if (!html.includes('mm-overlay')) throw new Error('faltou camada de cor');
    const htmlInt = MM.renderMapaMuscular({ latissimo: { status: 'fresco', recuperacao: 95, series7d: 4 } });
    if (!htmlInt.includes('mm-hits') || !htmlInt.includes('data-sub="latissimo"')) throw new Error('faltou camada interativa separada');
  });
}

// ---------- v52: regressão layout.js (navIniciada), arraste, faixa semanal e limite de halteres ----------
{
  const { aplicarLayout } = await import('../js/layout.js');
  const { estado } = await import('../js/state.js');

  t('v52: aplicarLayout não lança navIniciada is not defined e reordena/oculta blocos', () => {
    const prevDoc = globalThis.document;
    const prevConfig = estado.config;
    const fazerNo = (bloco = null) => {
      const no = {
        dataset: bloco ? { bloco } : {},
        hidden: false,
        parentElement: null,
        replaceWith(novo) {
          const p = this.parentElement;
          const idx = p.children.indexOf(this);
          if (idx >= 0) {
            p.children[idx] = novo;
            novo.parentElement = p;
          }
        },
      };
      return no;
    };
    const pai = { children: [] };
    const bSemana = fazerNo('semana');
    const bJejum = fazerNo('jejum');
    const bAgua = fazerNo('agua');
    for (const el of [bSemana, bJejum, bAgua]) {
      el.parentElement = pai;
      pai.children.push(el);
    }
    const raiz = { querySelectorAll: () => [bSemana, bJejum, bAgua] };
    globalThis.document = {
      querySelector: () => null,
      createComment: () => fazerNo(null),
    };
    estado.config = { layout: { diario: { ordem: ['agua', 'semana'], ocultos: ['jejum'] } } };
    try {
      aplicarLayout(raiz, 'diario');
      aplicarLayout(raiz, 'diario');
      const ordem = pai.children.map((el) => el.dataset.bloco);
      if (ordem.indexOf('agua') > ordem.indexOf('semana')) {
        throw new Error(`ordem incorreta: ${ordem.join(',')}`);
      }
      eq(bJejum.hidden, true, 'jejum oculto');
      eq(bAgua.hidden, false, 'agua visível');
    } finally {
      if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
      estado.config = prevConfig;
    }
  });

  t('v52: limpeza de arraste entre rotas, faixa semanal com workouts e maxHalterKg ao salvar modalidade', () => {
    const appSrc = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
    if (!/function limparHandlers[\s\S]*?_desligarArrastar\?\.\(\)/.test(appSrc)) {
      throw new Error('limparHandlers em js/app.js precisa chamar _desligarArrastar?.()');
    }
    const corpoSrc = readFileSync(new URL('../js/views/corpo.js', import.meta.url), 'utf8');
    if (!/function limpar\([\s\S]*?_desligarArrastar\?\.\(\)/.test(corpoSrc)) {
      throw new Error('limpar em js/views/corpo.js precisa chamar _desligarArrastar?.()');
    }
    const treinoSrc = readFileSync(new URL('../js/views/treino.js', import.meta.url), 'utf8');
    if (/selecionados\.has\('halteres'\)\s*\?\s*\(cfgTreino\(\)\.maxHalterKg/.test(treinoSrc)) {
      throw new Error('js/views/treino.js não pode reusar cfgTreino().maxHalterKg ao sair de academia_completa');
    }
    const diarioSrc = readFileSync(new URL('../js/views/diario.js', import.meta.url), 'utf8');
    if (!/situacoesSemana[\s\S]*?diaTeveTreino\(d,\s*c,\s*workouts\)/.test(diarioSrc)) {
      throw new Error('situacoesSemana em js/views/diario.js precisa usar diaTeveTreino(d, c, workouts)');
    }
  });
}

// ---------- v53: as 8 melhorias (recorrentes, aquecimento, saldo semanal, TDEE resiliente, equivalentes, prontidão, pulsos proteicos e modo plantão) ----------
{
  const D53 = await import('../js/diary.js');
  const P53 = await import('../js/progress.js');
  const CK53 = await import('../js/checkin.js');
  const TR53 = await import('../js/treino.js');
  const TH53 = await import('../js/treino-hoje.js');
  const NP53 = await import('../js/nutri-plus.js');
  const CM53 = await import('../js/coach-memoria.js');
  const BK53 = await import('../js/backup.js');

  t('v53: itens recorrentes (criação, filtro por dia da semana, jaLancado e sync)', () => {
    const baseItem = { id: 'it1', nome: 'Creatina', foodId: 'f-crea', g: 5, n: { kcal: 0, prot: 0, carb: 0, gord: 0, fibra: 0, sodio_mg: 0 }, rapido: true };
    const rec = D53.criarRecorrenteDeItem(baseItem, { refId: 'cafe', diasSemana: [0, 2, 4] });
    // 2026-12-21 = segunda (diaSemana === 0); 2026-12-22 = terça (diaSemana === 1)
    const seg = D53.recorrentesDoDia([rec], '2026-12-21', D53.diaVazio('2026-12-21'));
    eq(seg.length, 1);
    eq(seg[0].jaLancado, false);
    const ter = D53.recorrentesDoDia([rec], '2026-12-22', D53.diaVazio('2026-12-22'));
    eq(ter.length, 0);
    const dia = D53.adicionarItem(D53.diaVazio('2026-12-21'), 'cafe', 'Café da manhã', D53.criarItemDeRecorrente(rec));
    const segApos = D53.recorrentesDoDia([rec], '2026-12-21', dia);
    eq(segApos[0].jaLancado, true);

    // mesclarBackup preserva recorrentes de ambos aparelhos, respeita tombstone e prontidao mais recente
    const loc = { schemaVersion: 4, exportadoEm: '2026-12-20T10:00:00Z', stores: { kv: [['config', { recorrentes: [{ ...rec, id: 'r1', ts: 10 }, { ...rec, id: 'r3', ts: 10 }], _recorrentesApagados: { r3: 25 } }]], diary: [['2026-12-20', { data: '2026-12-20', nomes: {}, refeicoes: {}, prontidao: { sono: 'ruim', plantao: true, dor: 'ombro', ts: 20 } }]] } };
    const rem = { schemaVersion: 4, exportadoEm: '2026-12-20T11:00:00Z', stores: { kv: [['config', { recorrentes: [{ ...rec, id: 'r2', ts: 15 }, { ...rec, id: 'r3', ts: 12 }] }]], diary: [['2026-12-20', { data: '2026-12-20', nomes: {}, refeicoes: {}, prontidao: { sono: 'bom', plantao: false, dor: '', ts: 5 } }]] } };
    const m = BK53.mesclarBackup(loc, rem);
    const cfgM = new Map(m.stores.kv).get('config');
    eq(cfgM.recorrentes.length, 2);
    if (cfgM.recorrentes.some((x) => x.id === 'r3')) throw new Error('recorrente excluído ressuscitou no merge');
    const dM = new Map(m.stores.diary).get('2026-12-20');
    eq(dM.prontidao.sono, 'ruim');
    eq(dM.prontidao.plantao, true);
  });

  t('v53: gerador de séries de aquecimento (barra, halteres e peso corporal)', () => {
    const barra = TR53.gerarSeriesAquecimento(100, { equipamentos: ['barra_olimpica'], barraKg: 20, anilhas: [25, 20, 15, 10, 5, 3, 2, 1] });
    eq(barra.length, 3);
    if (!barra.every((s) => s.tipo === 'aquec' && s.kg < 100 && Array.isArray(s.anilhasPorLado))) throw new Error('barra inválida');
    if (!(barra[0].kg < barra[1].kg && barra[1].kg < barra[2].kg)) throw new Error('rampas devem subir');
    const halt = TR53.gerarSeriesAquecimento(24, { equipamentos: ['halteres'], maxHalterKg: 24, passoHalterKg: 2 });
    if (!halt.length || !halt.every((s) => s.kg < 24 && s.kg % 2 === 0)) throw new Error('halter inválido: ' + JSON.stringify(halt));
    const corp = TR53.gerarSeriesAquecimento(80, { equipamentos: ['peso_corporal'] });
    eq(corp.length, 0);
  });

  t('v53: saldo semanal (banco da semana)', () => {
    const diarios = [
      { data: '2026-12-14', tot: { kcal: 1800, prot: 150 } },
      { data: '2026-12-15', tot: { kcal: 2100, prot: 170 } },
    ];
    const s = P53.saldoSemanal(diarios, () => ({ kcal: 2000, prot: 160 }), '2026-12-16', { hoje: '2026-12-16' });
    eq(s.diasRegistrados, 2);
    eq(s.kcalSaldo, 100);
    eq(s.protSaldo, 0);
    eq(s.diasRestantes, 4);
    eq(s.ajusteDiarioRestante, 25);
  });

  t('v53: TDEE resiliente a lacunas e oscilação hídrica + check-in seguro', () => {
    const hoje = '2026-12-20';
    const tend = Array.from({ length: 28 }, (_, i) => ({ data: somarDias(hoje, -(27 - i)), y: 80 - i * 0.02 }));
    // Lacuna de 5 dias (há 6..2 dias atrás) com apenas 1 dia retomado (hoje)
    const diasGap = tend
      .filter((_, i) => i < 22 || i === 27)
      .map((p) => ({ data: p.data, tot: { kcal: 2000, prot: 150 } }));
    const gGap = P53.tdeeAdaptativo(diasGap, tend, hoje);
    eq(gGap.pausado, true);
    if (gGap.diasParaRetomar < 1) throw new Error('deveria indicar diasParaRetomar');
    const metasTeste = { modo: 'iguais', base: novoConjunto(2200), semana: Array.from({ length: 7 }, () => novoConjunto(2200)), historico: [] };
    const ckGap = CK53.calcularCheckin({
      dias: diasGap, tend, hoje,
      perfil: { objetivo: 'perder', ritmo: 0.5 },
      metas: metasTeste,
      mc: { ajuste: -550, piso: 1500, tdee: 2500 },
    });
    eq(ckGap.pausado, true);
    eq(ckGap.diferenca, 0);
    if (!CK53.textoCheckin(ckGap)[0].toLowerCase().includes('pausado')) throw new Error('texto check-in pausado inválido');

    // Oscilação hídrica por ciclo menstrual nos últimos 5 dias
    const diasCiclo = tend.map((p, i) => ({
      data: p.data,
      tot: { kcal: 2000, prot: 150 },
      prontidao: i === 26 ? { ciclo: 'menstrual' } : null,
    }));
    const gCiclo = P53.tdeeAdaptativo(diasCiclo, tend, hoje);
    eq(gCiclo.oscilacaoHidrica, true);
    eq(gCiclo.motivoOscilacao, 'ciclo');
    const ckCiclo = CK53.calcularCheckin({
      dias: diasCiclo, tend, hoje,
      perfil: { objetivo: 'perder', ritmo: 0.5 },
      metas: metasTeste,
      mc: { ajuste: -550, piso: 1500, tdee: 2500 },
    });
    eq(ckCiclo.oscilacaoHidrica, true);
    eq(ckCiclo.diferenca, 0);
    eq(gCiclo.confianca, 'baixa');

    // Retomada após 3 dias fechados completos mesmo com hoje ainda aberto -> não pausa
    const diasRetomados = tend
      .filter((_, i) => i < 20 || (i >= 24 && i <= 26))
      .map((p) => ({ data: p.data, tot: { kcal: 2000, prot: 150 } }));
    const gRet = P53.tdeeAdaptativo(diasRetomados, tend, hoje);
    eq(gRet.pausado, false);

    // Plantão em dia sem comida passado via opts.plantaoDatas -> detecta oscilacaoHidrica e rebaixa confiança
    const diasSemTag = tend.map((p) => ({ data: p.data, tot: { kcal: 2000, prot: 150 } }));
    const gOpt = P53.tdeeAdaptativo(diasSemTag, tend, hoje, 28, { plantaoDatas: [somarDias(hoje, -1)] });
    eq(gOpt.oscilacaoHidrica, true);
    eq(gOpt.motivoOscilacao, 'plantao');
    eq(gOpt.confianca, 'baixa');
  });

  t('v53: troca rápida por equivalente compatível com equipamentos de casa', () => {
    const equivs = TR53.equivalentesExercicio('supino-reto-barra', ['halteres', 'banco_inclinavel'], undefined, { maxHalterKg: 24, qtdHalteres: 2, limite: 5 });
    if (!equivs.length) throw new Error('deveria encontrar equivalente para supino com halteres');
    if (equivs.some((x) => x.exercicio.id === 'supino-reto-barra')) throw new Error('não pode sugerir o próprio exercício');
    if (!equivs.every((x) => x.exercicio.equipamentos.every((eqId) => ['halteres', 'banco_inclinavel', 'peso_corporal'].includes(eqId)))) {
      throw new Error('sugeriu equipamento indisponível');
    }
  });

  t('v53: prontidão no Treino de hoje e dossiê integrado', () => {
    const res = TH53.calcularTreinoHoje({
      rotinas: [{ id: 'r1', nome: 'Superior', exercicios: [] }],
      sessoes: [],
      estadoFadiga: {},
      prontidaoRecente: [{ data: '2026-12-20', sono: 'ruim', plantao: true, dor: 'ombro' }],
      hoje: '2026-12-20',
    });
    if (!res.problemas.some((p) => p.tipo === 'prontidao')) throw new Error('faltou chip de prontidão');
    if (!/plantão|sono/i.test(res.recomendacao)) throw new Error('recomendação deveria citar plantão/sono: ' + res.recomendacao);
    const dossie = CM53.montarDossieIntegrado({
      dias: [{ data: '2026-12-20', refeicoes: {}, tags: ['plantao'], prontidao: { sono: 'ruim', plantao: true, dor: 'ombro', ciclo: 'lutea' } }],
      agoraMs: Date.parse('2026-12-20T15:00:00Z'),
    });
    eq(dossie.prontidao7d.diasPlantao, 1);
    eq(dossie.prontidao7d.noitesSonoRuim, 1);
    eq(dossie.prontidao7d.cicloAtual, 'lutea');
  });

  t('v53: pulsos proteicos (limiar de leucina) e modo Dia de Plantão no Chef', () => {
    const dia = {
      data: '2026-12-20',
      tags: ['plantao'],
      prontidao: { plantao: true },
      refeicoes: {
        cafe: [{ id: '1', n: { prot: 30 } }],
        almoco: [{ id: '2', n: { prot: 40 } }],
        lanche: [{ id: '3', n: { prot: 15 } }],
        jantar: [{ id: '4', n: { prot: 32 }, planejado: true }],
      },
    };
    const p = D53.calcularPulsosProteicos(dia, D53.REFEICOES_PADRAO, { pesoKg: 80, metaProt: 160 });
    eq(p.limiarG, 28);
    eq(p.atingidos, 2); // jantar é planejado, lanche < 28g
    const prox = D53.proximaRefeicao(dia, D53.REFEICOES_PADRAO, { hora: 22, modoPlantao: true });
    eq(prox.id, 'jantar'); // ignora horário fixo e pega próxima vazia

    const foods = [
      { id: 'f1', nome: 'Carne bovina cozida', kcal: 210, prot: 30, carb: 0, gord: 9 },
      { id: 'f2', nome: 'Whey protein concentrado', kcal: 400, prot: 80, carb: 10, gord: 5 },
      { id: 'f3', nome: 'Arroz branco cozido', kcal: 130, prot: 2, carb: 28, gord: 0.2 },
    ];
    const desp = [
      { nome: 'Carne bovina cozida', foodId: 'f1', status: 'tem' },
      { nome: 'Whey protein concentrado', foodId: 'f2', status: 'tem' },
      { nome: 'Arroz branco cozido', foodId: 'f3', status: 'tem' },
    ];
    const sugs = NP53.sugerirRefeicoesDespensa({ kcal: 400, prot: 35 }, desp, foods, { n: 2, modoPlantao: true });
    eq(sugs[0].itens[0].food.id, 'f2'); // whey portátil vem antes em dia de plantão
    eq(sugs[0].portatil, true);
  });
}

// ---------- v54: câmera traseira direta, IA rápida/resiliente, múltiplas chaves e plano B externo ----------
{
  const { readdirSync } = await import('node:fs');
  const { LIMITE_PADRAO } = await import('../js/ia-cota.js');
  const IA54 = await import('../js/ia.js');
  const WK54 = await import('../worker/src/index.js');

  t('v54: LIMITE_PADRAO = 60 e chavesGeminiEnv (1 chave, 3 chaves e deduplicação)', () => {
    eq(LIMITE_PADRAO, 60);
    eq(WK54.chavesGeminiEnv({ GEMINI_API_KEY: 'k1' }).join(','), 'k1');
    eq(WK54.chavesGeminiEnv({ GEMINI_API_KEYS: 'k1, k2\nk3; k2', GEMINI_API_KEY: 'k1' }).join(','), 'k1,k2,k3');
    eq(WK54.chavesGeminiEnv({}).length, 0);
  });

  t('v54: parsearJsonExterno e promptExternoRotulo', () => {
    const p = IA54.promptExternoRotulo('pacote de 500 g');
    if (!p.includes('pacote de 500 g') || !p.includes('"base": "100g"')) throw new Error('prompt inválido');
    eq(IA54.parsearJsonExterno('{"nome":"Aveia","kcal":380}').nome, 'Aveia');
    eq(IA54.parsearJsonExterno('Nota {exemplo}:\n```json\n{"nome":"Whey","kcal":400}\n```\nPronto!').nome, 'Whey');
    const porcao = IA54.parsearJsonExterno('{"nome":"Pão","porcao_g":50,"por_100g":false,"kcal":120,"acucar_g":2}');
    eq(porcao.base, 'porcao');
    eq(porcao.acucares_adicionados_g, 2);
    const norm = IA54.normalizarRotuloMulti(porcao);
    eq(norm.food.kcal, 240); // 120 kcal em 50 g -> 240 kcal / 100 g
    let falhou = false;
    try { IA54.parsearJsonExterno('sem json nenhum'); } catch { falhou = true; }
    eq(falhou, true, 'deveria rejeitar texto sem JSON');
  });

  t('v54: zero capture="user" nas views, thinkingBudget 0 e retry real em 429/503', () => {
    const dir = new URL('../js/views/', import.meta.url);
    for (const nome of readdirSync(dir)) {
      if (!nome.endsWith('.js')) continue;
      const src = readFileSync(new URL(nome, dir), 'utf8');
      if (src.includes('capture="user"')) throw new Error(`capture="user" ainda existe em js/views/${nome}`);
    }
    const iaSrc = readFileSync(new URL('../js/ia.js', import.meta.url), 'utf8');
    if (!iaSrc.includes('thinkingBudget: 0')) throw new Error('faltou thinkingBudget: 0 em js/ia.js');
    if (!/STATUS_RETRY_MODELO\s*=\s*new Set\(\[404,\s*429,\s*500,\s*502,\s*503,\s*504\]\)/.test(iaSrc)) {
      throw new Error('faltou retry real em 429/500/502/503/504 em js/ia.js');
    }
    const swSrc = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
    if (!swSrc.includes("'js/views/camera.js'")) throw new Error('faltou js/views/camera.js no sw.js');
    const cfgSrc = readFileSync(new URL('../js/views/config.js', import.meta.url), 'utf8');
    if (!cfgSrc.includes('iaChaves') || !cfgSrc.includes('lerSessaoWorker')) {
      throw new Error('config.js precisa exibir status real do Worker (iaChaves + lerSessaoWorker)');
    }
    if (cfgSrc.includes('IA do Chrome não disponível')) {
      throw new Error('config.js não deve exibir "IA do Chrome não disponível"');
    }
    const [ponteSrc, nucleoSrc] = ['ponte-ia', 'ponte-nucleo'].map((n) => readFileSync(new URL('../scripts/' + n + '.mjs', import.meta.url), 'utf8'));
    if (/child_process/.test(ponteSrc) || !nucleoSrc.includes("'--tools', ''") || !/^tools: \[\]$/m.test(nucleoSrc) || !nucleoSrc.includes("'acp'")) {
      throw new Error('a ponte só abre motores pelo núcleo: claude sem ferramentas e agy por acp com agente de tools: []');
    }
    const fotoIaSrc = readFileSync(new URL('../js/views/foto-ia.js', import.meta.url), 'utf8');
    if (!fotoIaSrc.includes('rotMotor') || !fotoIaSrc.includes('verificarPonteRapido')) {
      throw new Error('foto-ia.js precisa do seletor de motor/modelo Tailscale');
    }
  });
}

const IAponte = await import('../js/ia.js');
t('Ponte: com agy pausado o app pede ao Claude; sem pausa mantém a escolha', () => {
  const m = IAponte.motorPonteEfetivo;
  eq(m('agy', { pausados: { agy: 'x' } }), 'claude');
  eq(m('auto', { pausados: { agy: 'x' } }), 'claude');
  eq(m('agy', { pausados: {} }), 'agy');
  eq(m('claude', null), 'claude');
  eq([['agy', 'claude'], ['agy', 'agy'], ['claude', 'claude'], ['auto', 'claude']].map((p) => !!IAponte.avisoTrocaMotor(...p)).join(), 'true,false,false,false');
});

// ---------- v61: semelhantes biomecânicos, reordenação no treino ativo e mídias auditadas ----------
{
  const TR61 = await import('../js/treino.js');
  const EX61 = await import('../js/exercicios.js');
  const EM61 = await import('../js/exercicios-midia.js');

  t('v61: semelhantes respeitam músculo principal e padrão biomecânico (sem falsos positivos por categoria)', () => {
    const eqCasa = EX61.EQUIPAMENTOS_PADRAO;
    // Panturrilha nunca pode sugerir agachamento, glúteo ou abdutora
    const pant = TR61.equivalentesExercicio('panturrilha-pe-halter', eqCasa, EX61.EXERCICIOS, { limite: 8 });
    if (!pant.length) throw new Error('panturrilha deveria achar equivalentes');
    if (pant.some((x) => !/panturrilha/i.test(x.exercicio.nome))) {
      throw new Error('panturrilha sugeriu exercício não relacionado: ' + pant.map((x) => x.exercicio.nome).join(', '));
    }
    // Rosca bíceps não pode sugerir tríceps nem colocar barra fixa na frente de outras roscas
    const rosca = TR61.equivalentesExercicio('rosca-direta-barra', eqCasa, EX61.EXERCICIOS, { limite: 6 });
    if (!rosca.length || rosca.some((x) => /tríceps|barra fixa/i.test(x.exercicio.nome))) {
      throw new Error('rosca sugeriu exercício errado: ' + rosca.map((x) => x.exercicio.nome).join(', '));
    }
    // Tríceps testa não pode sugerir bíceps
    const tric = TR61.equivalentesExercicio('triceps-testa-barra', eqCasa, EX61.EXERCICIOS, { limite: 6 });
    if (!tric.length || tric.some((x) => /rosca|bíceps/i.test(x.exercicio.nome))) {
      throw new Error('tríceps sugeriu exercício errado: ' + tric.map((x) => x.exercicio.nome).join(', '));
    }
    if (tric[0].exercicio.id !== 'triceps-testa-halter') {
      throw new Error('1º equivalente de tríceps testa barra deveria ser com halteres, veio: ' + tric[0].exercicio.id);
    }
    // Exercício customizado sem ID no catálogo ainda encontra semelhantes pelo nome
    const customEq = TR61.equivalentesExercicio('custom-999', eqCasa, EX61.EXERCICIOS, {
      exercicioAlvo: { nome: 'Supino inclinado no banco' },
      limite: 4,
    });
    if (!customEq.length || !/supino|flexão|crucifixo/i.test(customEq[0].exercicio.nome)) {
      throw new Error('fallback customizado falhou: ' + customEq.map((x) => x.exercicio.nome).join(', '));
    }
    // ignorarEquipamentos: true inclui máquinas mesmo quando o usuário só tem equipamentos de casa
    const todosPant = TR61.equivalentesExercicio('panturrilha-pe-halter', ['halteres'], EX61.EXERCICIOS, {
      ignorarEquipamentos: true,
      limite: 6,
    });
    if (!todosPant.some((x) => x.exercicio.id === 'panturrilha-leg-press')) {
      throw new Error('ignorarEquipamentos deveria incluir panturrilha-leg-press');
    }
    // Padrões biomecânicos de casos de borda (abdução de quadril, elevação de pernas na barra, leg-curl com hífen)
    eq(TR61.padraoMovimentoExercicio(EX61.buscarExercicio('abducao-quadril-lateral')), 'abducao_quadril');
    eq(TR61.padraoMovimentoExercicio(EX61.buscarExercicio('elevacao-pernas-barra')), 'core_flexao');
    eq(TR61.padraoMovimentoExercicio({ id: 'rc-kneeling-machine-leg-curl', nome: 'Flexora ajoelhada', submusculos: { isquiotibiais: 1.0 } }), 'flexao_joelho');
    eq(TR61.padraoMovimentoExercicio({ id: 'rc-reverse-nordic-curl', nome: 'Nordic curl', submusculos: { isquiotibiais: 1.0 } }), 'flexao_joelho');
    // Exercício com pesos de submusculos < 0.7 não retorna lista vazia
    const baixoPeso = TR61.equivalentesExercicio('custom-low', eqCasa, EX61.EXERCICIOS, {
      exercicioAlvo: { nome: 'Supino leve', categoria: 'Peitoral', submusculos: { peito_med: 0.6 } },
      limite: 4,
    });
    if (!baixoPeso.length) throw new Error('alvo com peso < 0.7 deveria ainda achar semelhantes');
  });

  t('v61: reordenarExerciciosSessao reordena sem mutar e sem perder itens', () => {
    const orig = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    const r1 = TR61.reordenarExerciciosSessao(orig, ['2', '0', '3', '1']);
    eq(r1.map((x) => x.id).join(','), 'c,a,d,b');
    eq(orig.map((x) => x.id).join(','), 'a,b,c,d');
    // Ordem parcial/inválida preserva itens restantes sem perder nenhum
    const r2 = TR61.reordenarExerciciosSessao(orig, ['3', '99', '3', '1']);
    eq(r2.map((x) => x.id).join(','), 'd,b,a,c');
  });

  t('v61: mídias auditadas correspondem ao exercício correto (incl. panturrilha unilateral com halter)', () => {
    const pantH = EM61.imagensExercicio('panturrilha-pe-halter');
    eq(pantH?.repcountSlug, 'single-leg-calf-raise');
    eq(pantH?.frames?.length, 0);

    const pantB = EM61.imagensExercicio('panturrilha-pe-barra');
    eq(pantB?.repcountSlug, null);
    if (!pantB?.thumb?.includes('Standing_Barbell_Calf_Raise')) throw new Error('panturrilha-pe-barra deve usar barra em pé');

    const pantS = EM61.imagensExercicio('panturrilha-sentado-halter');
    eq(pantS?.repcountSlug, 'seated-dumbbell-calf-raise');

    const tricB = EM61.imagensExercicio('triceps-testa-barra');
    eq(tricB?.repcountSlug, 'triceps-extension');
    const tricH = EM61.imagensExercicio('triceps-testa-halter');
    eq(tricH?.repcountSlug, 'dumbbell-skull-crusher');
    const tricF = EM61.imagensExercicio('triceps-frances-halter');
    eq(tricF?.repcountSlug, 'overhead-dumbbell-triceps-extension');

    const prancha = EM61.imagensExercicio('prancha-abdominal');
    eq(prancha?.repcountSlug, 'front-plank');
    if (!prancha?.video?.endsWith('front-plank.mp4')) throw new Error('prancha deve ter vídeo front-plank');

    const supMaq = EM61.imagensExercicio('supino-maquina');
    eq(supMaq?.repcountSlug, 'chest-press');

    const flexH = EM61.imagensExercicio('flexora-halter');
    eq(flexH?.repcountSlug, 'dumbbell-hamstring-curl');
    eq(flexH?.frames?.length, 0);

    const passB = EM61.imagensExercicio('passada-caminhando-barra');
    if (!passB?.thumb?.includes('Barbell_Walking_Lunge')) throw new Error('passada-caminhando-barra deve usar barra');

    // Busca por nome não mistura equipamento incompatível (halter vs barra)
    const porNome = EM61.imagensExercicio('custom-pant-1', 'Panturrilha Unilateral com Halter');
    eq(porNome?.repcountSlug, 'single-leg-calf-raise');
  });
}

// ---------- v62: fadiga muscular ao vivo no treino + montagem científica de treinos e Personal IA ----------
{
  const TR62 = await import('../js/treino.js');
  const EX62 = await import('../js/exercicios.js');
  const MM62 = await import('../js/mapa-muscular.js');
  const CM62 = await import('../js/coach-memoria.js');

  t('v62: calcularFadigaAoVivo soma apenas séries concluídas da sessão ativa sobre a fadiga prévia', () => {
    const agora = Date.parse('2026-12-24T12:00:00Z');
    const sesAnt = [{
      id: 'w-ant',
      data: '2026-12-23',
      fimMs: agora - 24 * 3600000,
      exercicios: [{
        id: 'supino-reto-barra',
        series: [
          { tipo: 'trabalho', kg: 80, reps: 8, feita: true },
          { tipo: 'trabalho', kg: 80, reps: 8, feita: true },
        ],
      }],
    }];
    const sesAtiva = {
      id: 'w-hoje',
      nome: 'Treino de Hoje',
      inicioMs: agora - 1800000,
      exercicios: [
        {
          id: 'supino-inclinado-halter',
          series: [
            { tipo: 'aquec', kg: 14, reps: 12, feita: true },
            { tipo: 'trabalho', kg: 24, reps: 10, feita: true },
            { tipo: 'trabalho', kg: 24, reps: 10, feita: true },
            { tipo: 'trabalho', kg: 24, reps: 10, feita: true },
            { tipo: 'trabalho', kg: 24, reps: 10, feita: false }, // ainda não feita
          ],
        },
      ],
    };
    const fSemAtiva = TR62.calcularFadigaAoVivo(sesAnt, null, agora, EX62.EXERCICIOS);
    const fAoVivo = TR62.calcularFadigaAoVivo(sesAnt, sesAtiva, agora, EX62.EXERCICIOS);
    if (!(fAoVivo.peito_sup.fadiga > fSemAtiva.peito_sup.fadiga)) {
      throw new Error(`esperava peito_sup subir fadiga ao vivo: antes=${fSemAtiva.peito_sup.fadiga}, agora=${fAoVivo.peito_sup.fadiga}`);
    }
    eq(fAoVivo.peito_sup.seriesSessao, 3);
    eq(fAoVivo.peito_sup.fadigaAntes, fSemAtiva.peito_sup.fadiga);
    eq(fAoVivo.peito_sup.fadigaSessao, fAoVivo.peito_sup.fadiga - fSemAtiva.peito_sup.fadiga);
    // Músculo não trabalhado hoje não ganha fadigaSessao
    eq(fAoVivo.pant_gastro.fadigaSessao, 0);
    eq(fAoVivo.pant_gastro.seriesSessao, 0);
    // Se sessaoAtiva já tiver o mesmo ID de uma sessão salva em sessoes, não duplica fadiga
    const fDup = TR62.calcularFadigaAoVivo(sesAnt, { ...sesAtiva, id: 'w-ant' }, agora, EX62.EXERCICIOS);
    eq(fDup.peito_sup.fadiga, fSemAtiva.peito_sup.fadiga);
    eq(fDup.peito_sup.fadigaSessao, 0);

    // Mini-mapa e resumo por grupo refletem fadiga ao vivo
    const mini = MM62.renderMiniMapa({}, fAoVivo);
    if (!mini.includes('#ff3b30') && !mini.includes('#ff9f0a') && !mini.includes('#0a84ff')) {
      throw new Error('renderMiniMapa não refletiu cores de fadiga ao vivo');
    }
    const grps = MM62.resumirPorGrupoMuscular(fAoVivo);
    const peito = grps.find((g) => g.grupo === 'Peitoral');
    if (!peito || !(peito.fadiga > 0) || !(peito.fadigaSessao > 0)) {
      throw new Error('resumirPorGrupoMuscular não propagou fadiga/fadigaSessao: ' + JSON.stringify(peito));
    }
  });

  t('v62: perfil científico, consistência/variação e ordem biomecânica em gerarSugestaoTreino', () => {
    const agora = Date.parse('2026-12-24T12:00:00Z');
    const pAg = TR62.perfilCientificoExercicio(EX62.buscarExercicio('agachamento-livre'));
    eq(pAg.evidenciaHipertrofia, 3);
    eq(pAg.coordenacao, 3);
    eq(pAg.ordem, 1);

    const pExt = TR62.perfilCientificoExercicio(EX62.buscarExercicio('cadeira-extensora'));
    eq(pExt.evidenciaHipertrofia, 3);
    eq(pExt.ordem, 3);

    // Histórico: supino-reto-barra progredindo há 3 semanas (manter); rosca-direta-barra estagnada há 6 semanas (variar); agachamento feito ontem (evitar 48h)
    const dia = 86400000;
    const hist = [
      { id: 's1', fimMs: agora - 42 * dia, exercicios: [{ id: 'rosca-direta-barra', series: [{ tipo: 'trabalho', kg: 30, reps: 10, feita: true }] }] },
      { id: 's2', fimMs: agora - 35 * dia, exercicios: [{ id: 'rosca-direta-barra', series: [{ tipo: 'trabalho', kg: 30, reps: 10, feita: true }] }] },
      { id: 's3', fimMs: agora - 28 * dia, exercicios: [{ id: 'rosca-direta-barra', series: [{ tipo: 'trabalho', kg: 30, reps: 10, feita: true }] }] },
      { id: 's4', fimMs: agora - 21 * dia, exercicios: [{ id: 'rosca-direta-barra', series: [{ tipo: 'trabalho', kg: 30, reps: 10, feita: true }] }, { id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 75, reps: 8, feita: true }] }] },
      { id: 's5', fimMs: agora - 14 * dia, exercicios: [{ id: 'rosca-direta-barra', series: [{ tipo: 'trabalho', kg: 30, reps: 10, feita: true }] }, { id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 77.5, reps: 8, feita: true }] }] },
      { id: 's6', fimMs: agora - 5 * dia, exercicios: [{ id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 80, reps: 8, feita: true }] }] },
      { id: 's7', fimMs: agora - 1 * dia, exercicios: [{ id: 'agachamento-livre', series: [{ tipo: 'trabalho', kg: 100, reps: 6, feita: true }, { tipo: 'trabalho', kg: 100, reps: 6, feita: true }, { tipo: 'trabalho', kg: 100, reps: 6, feita: true }, { tipo: 'trabalho', kg: 100, reps: 6, feita: true }] }] },
    ];
    const cons = TR62.analisarConsistenciaExercicios(hist, EX62.EXERCICIOS, agora);
    eq(cons.porId['supino-reto-barra'].statusBloco, 'manter_progredir');
    eq(cons.porId['rosca-direta-barra'].statusBloco, 'variar_angulo');
    eq(cons.porId['agachamento-livre'].statusBloco, 'recente_evitar');

    const sug = TR62.gerarSugestaoTreino(hist, EX62.EQUIPAMENTOS_PADRAO, EX62.EXERCICIOS, { qtdExercicios: 5, agoraMs: agora });
    eq(sug.length, 5);
    // Não repete agachamento feito ontem (e músculos fadigados)
    if (sug.some((e) => e.id === 'agachamento-livre')) throw new Error('não deveria repetir agachamento feito há 24h');
    // Composto/coordenação vem ordenado antes de isolador
    const ordens = sug.map((e) => TR62.perfilCientificoExercicio(EX62.buscarExercicio(e.id)).ordem);
    for (let i = 1; i < ordens.length; i += 1) {
      if (ordens[i] < ordens[i - 1]) throw new Error('ordem técnica violada (isolador antes de composto): ' + ordens.join(','));
    }
    if (!sug.every((e) => e.motivo && e.dicaExecucao)) {
      throw new Error('exercícios sugeridos devem incluir motivo e dicaExecucao');
    }
    // Execução feita há 40h ainda cai em recente_evitar (< 48h exatas)
    const cons40 = TR62.analisarConsistenciaExercicios(
      [{ id: 's40', fimMs: agora - 40 * 3600000, exercicios: [{ id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 80, reps: 8, feita: true }] }] }],
      EX62.EXERCICIOS,
      agora,
    );
    eq(cons40.porId['supino-reto-barra'].statusBloco, 'recente_evitar');
    // Sem histórico, modo auto não repete 2 exercícios LPO
    const sugVazio = TR62.gerarSugestaoTreino([], EX62.EQUIPAMENTOS_PADRAO, EX62.EXERCICIOS, { qtdExercicios: 5, agoraMs: agora });
    const lpos = sugVazio.filter((e) => EX62.buscarExercicio(e.id)?.categoria === 'LPO');
    if (lpos.length > 1) throw new Error('modo auto sem histórico repetiu LPO demais: ' + sugVazio.map((x) => x.id).join(', '));
  });

  t('v62: dossiê do Personal IA inclui últimos treinos, consistência, sessão ativa e catálogo completo compatível', () => {
    const agora = Date.parse('2026-12-24T12:00:00Z');
    const sesAtiva = {
      id: 'w-live',
      nome: 'Superior Live',
      inicioMs: agora - 1200000,
      exercicios: [{ id: 'barra-fixa-peso', series: [{ tipo: 'trabalho', kg: 10, reps: 8, feita: true }, { tipo: 'trabalho', kg: 10, reps: 8, feita: true }] }],
    };
    const d = CM62.montarDossieIntegrado({
      perfil: { sexo: 'M', altura: 180, peso: 80, objetivo: 'ganhar' },
      config: { equipamentosCasa: EX62.EQUIPAMENTOS_PADRAO, projeto: { fase: 'bulking', prioridades: ['delt_lat'] } },
      sessoes: [{ id: 's-1', data: '2026-12-20', fimMs: agora - 4 * 86400000, exercicios: [{ id: 'supino-reto-barra', series: [{ tipo: 'trabalho', kg: 80, reps: 8, feita: true }] }] }],
      sessaoAtiva: sesAtiva,
      catalogo: EX62.EXERCICIOS,
      agoraMs: agora,
    });
    if (!d.treino28d.ultimos5Treinos?.length) throw new Error('faltou ultimos5Treinos no dossiê');
    if (!d.treino28d.consistenciaExercicios?.emProgressaoManter?.length) throw new Error('faltou consistenciaExercicios');
    if (!d.treino28d.treinoEmAndamentoAgora?.musculosTrabalhados?.length) throw new Error('faltou treinoEmAndamentoAgora');

    const resumoCat = CM62.resumirCatalogoPersonal(EX62.EXERCICIOS, EX62.EQUIPAMENTOS_PADRAO);
    if (!resumoCat.some((x) => x.startsWith('puxada-triangulo-polia'))) throw new Error('catálogo do Personal cortou exercícios após índice 90');
    if (!resumoCat.some((x) => x === 'barra-fixa-peso(S,C)')) throw new Error('faltou marcação (S,C) em barra-fixa-peso');
    if (resumoCat.some((x) => x.startsWith('leg-press-45'))) throw new Error('catálogo do Personal incluiu máquina incompatível com casa');
  });
}

// ---------- v63: busca por marca/uso/criados, consistência global e utilidades IA ----------
{
  const FD63 = await import('../js/foods.js');
  const CM63 = await import('../js/coach-memoria.js');
  const BK63 = await import('../js/backup.js');
  const PJ63 = await import('../js/projetos.js');
  const EX63 = await import('../js/exercicios.js');

  t('v63: busca por marca e prioridade para criados/mais usados sem trazer irrelevantes', () => {
    const lista = [
      { id: 'taco-1', nome: 'Whey protein isolado genérico', fonte: 'TACO', kcal: 380, prot: 80, carb: 5, gord: 2 },
      { id: 'tbca-1', nome: 'Whey concentrado baunilha', fonte: 'TBCA', kcal: 400, prot: 75, carb: 10, gord: 5 },
      { id: 'meu-1', nome: 'Whey Concentrado Chocolate', marca: 'Growth', origem: 'rotulo', kcal: 405, prot: 76, carb: 11, gord: 6 },
      { id: 'meu-2', nome: 'Iogurte Natural Desnatado', marca: 'Piracanjuba', origem: 'manual', kcal: 51, prot: 5, carb: 6, gord: 0.5 },
      { id: 'taco-2', nome: 'Banana prata crua', fonte: 'TACO', kcal: 98, prot: 1.3, carb: 26, gord: 0.1 },
    ];
    const idx = FD63.criarIndice(lista);

    // 1. Busca pela marca pura encontra o produto certo e não traz itens irrelevantes
    const porMarca = FD63.buscar(idx, 'growth', { criados: new Set(['meu-1', 'meu-2']) });
    eq(porMarca.length, 1);
    eq(porMarca[0].id, 'meu-1');

    // 2. Busca por nome + marca funciona combinando os dois campos
    const nomeMarca = FD63.buscar(idx, 'iogurte piracanjuba', { criados: new Set(['meu-1', 'meu-2']) });
    eq(nomeMarca.length, 1);
    eq(nomeMarca[0].id, 'meu-2');

    // 3. Alimento criado pelo usuário aparece antes dos genéricos quando relevante
    const resWhey = FD63.buscar(idx, 'whey', { criados: new Set(['meu-1', 'meu-2']) });
    eq(resWhey[0].id, 'meu-1');
    if (resWhey.some((x) => x.id === 'meu-2' || x.id === 'taco-2')) {
      throw new Error('alimento criado/frequente irrelevante vazou na busca por whey');
    }

    // 4. Alimento mais usado (bonus de frequência) supera genérico TACO mesmo sendo TBCA
    const bonus = new Map([['tbca-1', 0.85]]);
    const resUso = FD63.buscar(idx, 'whey', { bonus, criados: new Set() });
    eq(resUso[0].id, 'tbca-1');
  });

  t('v63: dossiê integrado inclui saldo de hoje, detalhes das rotinas, avaliação corporal e saúde 7d', () => {
    const agora = Date.parse('2026-12-24T12:00:00Z');
    const d = CM63.montarDossieIntegrado({
      perfil: { sexo: 'M', altura: 180, peso: 80 },
      metas: { modo: 'unico', base: { kcal: 2500, prot: 170, carb: 280, gord: 75 }, semana: [] },
      config: { refeicoes: [{ id: 'cafe', nome: 'Café' }, { id: 'almoco', nome: 'Almoço' }, { id: 'jantar', nome: 'Jantar' }] },
      diarioHoje: {
        data: '2026-12-24',
        refeicoes: {
          cafe: [{ nome: 'Ovos', n: { kcal: 300, prot: 24, carb: 2, gord: 20 } }],
          almoco: [],
        },
      },
      rotinas: [{ id: 'rot-a', nome: 'Treino A', exercicios: [{ id: 'supino-reto-barra', series: 4, faixaReps: [6, 10] }] }],
      avaliacoes: [{ id: 'ev1', data: '2026-12-15', resumo: 'Boa simetria', prioridadesMusculares: ['delt_lat'] }],
      despensa: [{ nome: 'Aveia', status: 'acabando' }, { nome: 'Frango', status: 'tem' }],
      saudeResumo: { qualidadeMedia: 82, novaPctKcal: 9, plantasSemanaEst: 24, lacunasTop: ['Potássio (62%)'] },
      catalogo: EX63.EXERCICIOS,
      agoraMs: agora,
    });
    eq(d.dieta14d.hoje.consumido.kcal, 300);
    eq(d.dieta14d.hoje.restanteKcal, 2200);
    if (!d.dieta14d.hoje.refeicoesVazias.some((x) => x.includes('Almoço'))) throw new Error('faltou Almoço em refeicoesVazias');
    eq(d.dieta14d.saude7d.qualidadeMedia, 82);
    eq(d.treino28d.rotinasDetalhes[0].id, 'rot-a');
    eq(d.treino28d.ultimaAvaliacaoCorporal.data, '2026-12-15');
    if (!d.dieta14d.despensaFaltando.includes('Aveia')) throw new Error('faltou Aveia em despensaFaltando');
  });

  t('v63: mesclarBackup preserva favoritos, recentes e porcoesAprendidas; projeto respeita piso por sexo', () => {
    const mk = (ts, cfg) => ({
      app: 'calorias', schemaVersion: 4, exportadoEm: ts,
      stores: { kv: [['config', cfg]] },
    });
    const mescl = BK63.mesclarBackup(
      mk('2026-12-23T10:00:00Z', { favoritos: ['f1'], recentes: ['r1'], escolhas: { ovo: 'f1' }, porcoesAprendidas: { f1: 120 } }),
      mk('2026-12-24T10:00:00Z', { favoritos: ['f2'], recentes: ['r2'], escolhas: { pao: 'f2' }, porcoesAprendidas: { f2: 50 } }),
    );
    const cfg = new Map(mescl.stores.kv).get('config');
    if (!cfg.favoritos.includes('f1') || !cfg.favoritos.includes('f2')) {
      throw new Error('mesclarBackup perdeu favoritos');
    }
    if (!cfg.recentes.includes('r1') || !cfg.recentes.includes('r2')) {
      throw new Error('mesclarBackup perdeu recentes');
    }
    eq(cfg.porcoesAprendidas.f1, 120);
    eq(cfg.porcoesAprendidas.f2, 50);

    const resM = PJ63.resumoIntegradoProjeto('cutting', 70, 1800, [], 'M');
    eq(resM.kcalAlvo, 1500);
    const resF = PJ63.resumoIntegradoProjeto('cutting', 55, 1450, [], 'F');
    eq(resF.kcalAlvo, 1200);
  });
}

// ---------- v64: exclusão/movimentação sem ressuscitar, NOVA 4 científico e O que comer agora coerente ----------
{
  const DR64 = await import('../js/diary.js');
  const MS64 = await import('../js/mesclar.js');
  const BK64 = await import('../js/backup.js');
  const NU64 = await import('../js/nutricao.js');
  const NP64 = await import('../js/nutri-plus.js');
  const IN64 = await import('../js/inteligencia.js');

  t('v64: apagar item duplicado com mesmo id gira sobrevivente, gera tombstone e não ressuscita no sync/backup', () => {
    const itDup = { id: 'dup-1', nome: 'Protein+ Morango', n: { kcal: 151, prot: 14, carb: 22, gord: 0 }, ts: 1000 };
    const diaServidor = {
      data: '2026-12-24',
      nomes: { cafe: 'Café', almoco: 'Almoço' },
      refeicoes: { cafe: [{ ...itDup }], almoco: [{ ...itDup }] },
    };
    const { dia: aposApagar, removido } = DR64.removerItem(diaServidor, 'almoco', 'dup-1');
    eq(removido.id, 'dup-1');
    eq(aposApagar.refeicoes.almoco.length, 0);
    eq(aposApagar.refeicoes.cafe.length, 1);
    if (aposApagar.refeicoes.cafe[0].id === 'dup-1') throw new Error('sobrevivente manteve o mesmo id duplicado');
    const comTomb = MS64.marcarApagados(diaServidor, aposApagar, 2000);
    if (!comTomb._apagados?.['dup-1']) throw new Error('tombstone de dup-1 não foi criado');
    const mesclSync = MS64.mesclarValores(comTomb, diaServidor);
    eq(mesclSync.refeicoes.almoco.length, 0);
    eq(mesclSync.refeicoes.cafe.length, 1);

    // Backup merge também respeita _apagados
    const bkLoc = { app: 'calorias', schemaVersion: 4, exportadoEm: '2026-12-24T12:00:00Z', stores: { diary: [['2026-12-24', comTomb]] } };
    const bkRem = { app: 'calorias', schemaVersion: 4, exportadoEm: '2026-12-24T11:00:00Z', stores: { diary: [['2026-12-24', diaServidor]] } };
    const bkMescl = BK64.mesclarBackup(bkLoc, bkRem);
    const diaBk = new Map(bkMescl.stores.diary).get('2026-12-24');
    eq(diaBk.refeicoes.almoco.length, 0);
    eq(diaBk.refeicoes.cafe.length, 1);
  });

  t('v64: moverItem entre refeições gera novo id no destino e não duplica ao sincronizar', () => {
    const it = { id: 'mv-1', nome: 'Banana', n: { kcal: 98, prot: 1, carb: 26, gord: 0 }, ts: 1000 };
    const diaAntes = {
      data: '2026-12-24',
      nomes: { cafe: 'Café', almoco: 'Almoço' },
      refeicoes: { cafe: [it], almoco: [] },
    };
    const { dia: diaDepois, movido } = DR64.moverItem(diaAntes, 'cafe', 'almoco', 'Almoço', 'mv-1');
    eq(diaDepois.refeicoes.cafe.length, 0);
    eq(diaDepois.refeicoes.almoco.length, 1);
    if (movido.id === 'mv-1') throw new Error('moverItem manteve o mesmo id');
    const comTomb = MS64.marcarApagados(diaAntes, diaDepois, 2000);
    const mescl = MS64.mesclarValores(comTomb, diaAntes);
    eq(mescl.refeicoes.cafe.length, 0);
    eq(mescl.refeicoes.almoco.length, 1);
  });

  t('v64: distinção científica de NOVA 4 (boa composição vs atenção vs ruim)', () => {
    const proteinBom = {
      nome: 'Protein+ Morango',
      kcal: 54, prot: 5, carb: 7.8, gord: 0, fibra: 0, sodio_mg: 55, acucares_adicionados_g: 0,
      nova: { grupo: 4, motivo: 'Bebida láctea proteica com concentrado proteico e aromatizante' },
      ingredientes: ['Leite desnatado', 'Concentrado proteico do soro de leite', 'Polpa de morango', 'Enzima lactase', 'Aroma natural', 'Sucralose'],
    };
    const clBom = NU64.classificarUltraprocessado(proteinBom, proteinBom);
    eq(clBom.nivel, 'bom');

    const refriRuim = {
      nome: 'Refrigerante de cola',
      kcal: 42, prot: 0, carb: 10.6, gord: 0, fibra: 0, sodio_mg: 10, acucares_adicionados_g: 10.6,
      nova: { grupo: 4, motivo: 'Refrigerante açucarado' },
      ingredientes: ['Água gaseificada', 'Açúcar', 'Corante caramelo IV'],
    };
    const clRuim = NU64.classificarUltraprocessado(refriRuim, refriRuim);
    eq(clRuim.nivel, 'ruim');

    const embutidoRuim = {
      nome: 'Salsicha tradicional',
      kcal: 250, prot: 12, carb: 2, gord: 22, sodio_mg: 980,
      nova: { grupo: 4, motivo: 'Embutido com nitrito' },
      ingredientes: ['Carne mecanicamente separada', 'Sal', 'Nitrito de sódio'],
    };
    eq(NU64.classificarUltraprocessado(embutidoRuim, embutidoRuim).nivel, 'ruim');

    // Regexes de gordura hidrogenada, nuggets e E-466 funcionam mesmo após normalizar()
    const comHidrog = {
      nome: 'Barra Protein X', kcal: 380, prot: 32, carb: 30, gord: 14,
      nova: { grupo: 4 }, ingredientes: ['Proteína do soro', 'Gordura vegetal parcialmente hidrogenada'],
    };
    eq(NU64.classificarUltraprocessado(comHidrog, comHidrog).nivel, 'ruim');
    const comEmuls = {
      nome: 'Shake Proteico', kcal: 60, prot: 6, carb: 6, gord: 1,
      nova: { grupo: 4 }, ingredientes: ['Leite desnatado', 'Proteína do leite', 'Estabilizante E-466'],
    };
    eq(NU64.classificarUltraprocessado(comEmuls, comEmuls).nivel, 'moderado');

    // deduplicarRefeicoes não apaga item quando vencedor tinha tombstone posicional do perdedor
    const vPos = { refeicoes: { cafe: [{ id: 'x1', ts: 100 }], almoco: [] } };
    const pPos = { refeicoes: { cafe: [], almoco: [{ id: 'x1', ts: 100 }] }, _apagados: { 'cafe:x1': 200 } };
    const mPos = MS64.mesclarValores(vPos, pPos);
    eq(mPos.refeicoes.cafe.length, 0);
    eq(mPos.refeicoes.almoco.length, 1);

    // pctUltraprocessados separa ruins de boa composição
    const pct = NU64.pctUltraprocessados([
      { nome: proteinBom.nome, n: { kcal: 150, prot: 14, carb: 22, gord: 0 }, por100: proteinBom, nova: proteinBom.nova, ingredientes: proteinBom.ingredientes },
      { nome: 'Arroz branco', fonte: 'TACO', grupo: 'Cereais e derivados', n: { kcal: 150, prot: 3, carb: 33, gord: 0 } },
    ]);
    eq(pct.pctRuins, 0);
    eq(pct.pctBons, 50);

    // gerarTrocasLocais não manda trocar NOVA 4 de boa composição
    const trocas = NP64.gerarTrocasLocais({ fibraMedia: 30, sodioMedio: 1500 }, [
      { nome: proteinBom.nome, n: { kcal: 150 }, por100: proteinBom, nova: proteinBom.nova, ingredientes: proteinBom.ingredientes },
    ]);
    if (trocas.some((x) => x.tirar.includes('Protein+'))) throw new Error('gerarTrocasLocais não deveria condenar NOVA 4 de boa composição');
  });

  t('v64: O que comer agora evita misturas incoerentes e respeita limites culinários', () => {
    const cands = [
      { food: { id: 'f-iog', nome: 'Iogurte, natural', grupo: 'Leite e derivados', kcal: 51, prot: 4.1, carb: 1.9, gord: 3 }, gTipico: 200, vezes: 5, habitual: true },
      { food: { id: 'f-aveia', nome: 'Aveia, flocos, crua', grupo: 'Cereais e derivados', kcal: 394, prot: 13.9, carb: 66.6, gord: 8.5, fibra: 9.1 }, gTipico: 50, vezes: 5, habitual: true },
      { food: { id: 'f-queijo', nome: 'Queijo, minas, frescal', grupo: 'Leite e derivados', kcal: 264, prot: 17.4, carb: 3.2, gord: 20.2 }, gTipico: 40, vezes: 4, habitual: true },
      { food: { id: 'f-ban', nome: 'Banana, prata, crua', grupo: 'Frutas e derivados', kcal: 98, prot: 1.3, carb: 26, gord: 0.1, fibra: 2 }, gTipico: 100, vezes: 5, habitual: true },
    ];
    const sugs = IN64.sugerirSaudaveis({ kcal: 640, prot: 35, carb: 75, gord: 20 }, cands, { n: 3, agrado: false, coerente: true, refId: 'lanche' });
    if (!sugs.length) throw new Error('sem sugestões');
    for (const s of sugs) {
      const ids = s.itens.map((x) => x.food.id);
      if (ids.includes('f-iog') && ids.includes('f-queijo')) throw new Error('misturou iogurte com queijo no mesmo lanche');
      const av = s.itens.find((x) => x.food.id === 'f-aveia');
      if (av && av.g > 55) throw new Error(`aveia passou do limite culinário: ${av.g} g`);
    }
  });
}

// ---------- v65: filtro pães refinados, títulos naturais e equivalentes TBCA/TACO automáticos ----------
{
  const IN65 = await import('../js/inteligencia.js');
  const MC65 = await import('../js/micros.js');
  const NP65 = await import('../js/nutri-plus.js');

  t('v65: barra pães refinados/hot-dog em O que comer agora e prefere integral/sementes', () => {
    const paoHotDog = { id: 'c-hd', nome: 'Pão de Hot-Dog Mentus', kcal: 290, prot: 8, carb: 52, gord: 5, fibra: 2 };
    const paoIntegral = { id: 't-pi', nome: 'Pão de forma integral com sementes', grupo: 'Cereais e derivados', kcal: 250, prot: 11, carb: 42, gord: 4, fibra: 7 };
    const ovo = { id: 't-ovo', nome: 'Ovo, de galinha, cozido', grupo: 'Ovos e derivados', kcal: 146, prot: 13.3, carb: 0.6, gord: 9.5 };
    const amend = { id: 't-am', nome: 'Amendoim, grão, cru', grupo: 'Nozes e sementes', kcal: 544, prot: 27, carb: 20, gord: 44, fibra: 8 };

    if (IN65.saudeAlimento(paoHotDog).nota >= 0.45) {
      throw new Error(`Pão de Hot-Dog não deveria passar como saudável: ${IN65.saudeAlimento(paoHotDog).nota}`);
    }
    if (IN65.saudeAlimento(paoIntegral).nota < 0.6) {
      throw new Error(`Pão integral com sementes deveria ter nota alta: ${IN65.saudeAlimento(paoIntegral).nota}`);
    }
    const sugs = IN65.sugerirSaudaveis({ kcal: 530, prot: 25, carb: 55, gord: 18 }, [
      { food: paoHotDog, gTipico: 100, vezes: 10, habitual: true },
      { food: paoIntegral, gTipico: 60, vezes: 2 },
      { food: ovo, gTipico: 100, vezes: 8, habitual: true },
      { food: amend, gTipico: 25, vezes: 5, habitual: true },
    ], { n: 3, agrado: false, coerente: true, refId: 'lanche' });
    if (!sugs.length) throw new Error('nenhuma sugestão saudável retornada');
    for (const s of sugs) {
      if (s.itens.some((i) => i.food.id === 'c-hd')) throw new Error('Pão de Hot-Dog vazou para sugestão saudável');
    }

    const tit3 = IN65.tituloCombo([{ food: paoIntegral }, { food: amend }, { food: ovo }], 'lanche');
    if (tit3.includes(' com ') && tit3.split(' com ').length > 2) throw new Error(`título repetiu "com": ${tit3}`);
    eq(tit3, 'Pão de forma integral, Amendoim e Ovo');
  });

  t('v65: escolherEquivalenteAuto encontra TBCA/TACO, respeita opt-out ignorado e entra na Saúde', () => {
    const baseFake = {
      foods: [
        {
          id: 'tbca-leite', nome: 'Leite, de vaca, semidesnatado, UHT', fonte: 'TBCA', grupo: 'Leite e derivados',
          kcal: 45, prot: 3.2, carb: 4.8, gord: 1.5,
          mic: { calcio_mg: 120, potassio_mg: 150, riboflavina_mg: 0.18, fosforo_mg: 90 },
        },
        {
          id: 'taco-pao-int', nome: 'Pão, trigo, forma, integral', fonte: 'TACO', grupo: 'Cereais e derivados',
          kcal: 253, prot: 9.4, carb: 49.9, gord: 3.7,
          mic: { ferro_mg: 3.0, magnesio_mg: 55, calcio_mg: 132, zinco_mg: 1.6 },
        },
      ],
    };
    baseFake.porId = new Map(baseFake.foods.map((f) => [f.id, f]));

    const leiteCustom = { id: 'c-leite', nome: 'Leite UHT Semidesnatado Parmalat', kcal: 42, prot: 3.1, carb: 4.7, gord: 1.2 };
    const reg = MC65.escolherEquivalenteAuto(leiteCustom, baseFake);
    if (!reg || reg.id !== 'tbca-leite') throw new Error(`equivalente inesperado: ${JSON.stringify(reg)}`);
    eq(reg.escolhidoPor, 'auto');
    if (!(reg.micEq?.calcio_mg > 100)) throw new Error('micEq sem cálcio');

    // Respeita opt-out manual (ignorado: true)
    const mapaIgn = { 'c-leite': { ignorado: true, atualizadoEm: 1 } };
    eq(MC65.precisaEquivalente(leiteCustom, mapaIgn), false);
    eq(MC65.obterRegistroEquivalente(leiteCustom, mapaIgn, baseFake), null);

    // analisarSaudePeriodo usa eqMapa nos micronutrientes do período
    const dia = {
      data: '2026-12-24',
      refeicoes: {
        cafe: [{
          id: 'i1', foodId: 'c-leite', nome: leiteCustom.nome, g: 300,
          n: { kcal: 126, prot: 9.3, carb: 14.1, gord: 3.6, fibra: 0, sodio_mg: 150 },
          por100: leiteCustom,
        }],
      },
    };
    const analise = NP65.analisarSaudePeriodo([dia], [], { kcal: 2000, prot: 150, fibra: 28, sodio: 2000 }, {
      sexo: 'M', idade: 30, peso: 85, foods: [leiteCustom, ...baseFake.foods],
      eqMapa: { 'c-leite': reg }, base: baseFake,
    });
    const ca = analise.micros.find((m) => m.campo === 'calcio_mg');
    if (!ca || !(ca.media > 300)) throw new Error(`analisarSaudePeriodo não usou eqMapa para cálcio: ${JSON.stringify(ca)}`);

    // Bloqueia suplementos e nomes genéricos de refeição no auto-match
    const whey = { id: 'c-whey', nome: 'Whey Protein Concentrado Growth Chocolate', kcal: 400, prot: 80, carb: 10, gord: 5 };
    const marmita = { id: 'c-marm', nome: 'Marmita fitness frango', kcal: 140, prot: 16, carb: 14, gord: 3 };
    const lanche = { id: 'c-lan', nome: 'Lanche da tarde', kcal: 300, prot: 12, carb: 40, gord: 10 };
    eq(MC65.escolherEquivalenteAuto(whey, baseFake), null);
    eq(MC65.escolherEquivalenteAuto(marmita, baseFake), null);
    eq(MC65.escolherEquivalenteAuto(lanche, baseFake), null);

    // mesclarMapasEquivalentes preserva escolha manual e ignorado sobre auto
    const mergedEq = MC65.mesclarMapasEquivalentes(
      { 'c-leite': { id: 'tbca-leite', escolhidoPor: 'auto', atualizadoEm: 200 }, 'c-x': { id: 'a', escolhidoPor: 'auto', atualizadoEm: 100 } },
      { 'c-leite': { ignorado: true, atualizadoEm: 100 }, 'c-y': { id: 'b', escolhidoPor: 'manual', atualizadoEm: 50 } },
    );
    eq(mergedEq['c-leite'].ignorado, true);
    eq(mergedEq['c-x'].id, 'a');
    eq(mergedEq['c-y'].id, 'b');

    // Pão 100% trigo (sem integral) e sanduíche com maionese não passam como saudáveis
    const pao100Trigo = { id: 'c-pt', nome: 'Pão de forma 100% trigo', kcal: 270, prot: 8, carb: 50, gord: 4, fibra: 2 };
    const sandMaio = { id: 'c-sm', nome: 'Sanduíche pão integral com maionese', kcal: 290, prot: 9, carb: 35, gord: 14, fibra: 4 };
    if (IN65.saudeAlimento(pao100Trigo).nota >= 0.45) throw new Error('Pão 100% trigo passou como saudável');
    if (IN65.saudeAlimento(sandMaio).nota >= 0.45) throw new Error('Sanduíche com maionese passou como saudável');
  });
}

// ---------- v66: clima (temperatura + umidade) na meta de hidratação ----------
{
  const CL66 = await import('../js/clima.js');
  const NP66 = await import('../js/nutri-plus.js');

  t('v66: índice de calor e ajuste de água por temperatura, umidade e treino', () => {
    // Inverno/ameno: sem acréscimo climático
    const hiFrio = CL66.calcularIndiceCalor(17, 82);
    eq(hiFrio, 17);
    const ajFrio = CL66.calcularAjusteAguaClima({ tempMaxC: 18, umidadePct: 80, cidade: 'Curitiba' }, { treino: false });
    eq(ajFrio.ajusteMl, 0);

    // Null / vazio não vira 0 °C
    eq(CL66.calcularIndiceCalor(null, 50), null);
    eq(CL66.calcularAjusteAguaClima({ tempMaxC: null, tempAtualC: null }), null);
    const ajUrNull = CL66.calcularAjusteAguaClima({ tempMaxC: 31, umidadePct: null });
    eq(ajUrNull.umidadePct, 60);

    // Pareamento horário evita cruzar Tmax da tarde com UR da madrugada
    const pico = CL66.extrairPicoTermicoHorario([22, 31, 29], [92, 62, 70]);
    eq(pico.tempC, 31);
    eq(pico.umidadePct, 62);

    // Monotonicidade na transição 26–27 °C com umidade alta
    const m26 = CL66.calcularAjusteAguaClima({ tempMaxC: 26.2, umidadePct: 75 });
    const m27 = CL66.calcularAjusteAguaClima({ tempMaxC: 26.6, umidadePct: 75 });
    if (m27.ajusteMl < m26.ajusteMl) throw new Error(`Não monotônico: ${m26.ajusteMl} -> ${m27.ajusteMl}`);

    // Verão quente e úmido (ex.: 32 °C / 78% UR -> Heat Index ~41 °C)
    const hiVerao = CL66.calcularIndiceCalor(32, 78);
    if (!(hiVerao >= 38)) throw new Error(`Heat Index de verão úmido muito baixo: ${hiVerao}`);
    const ajVerao = CL66.calcularAjusteAguaClima({ tempMaxC: 32, umidadePct: 78, cidade: 'Recife' }, { treino: false });
    if (!(ajVerao.ajusteMl >= 800 && ajVerao.ajusteMl <= 1000)) {
      throw new Error(`Ajuste de verão úmido fora da faixa esperada: ${ajVerao.ajusteMl}`);
    }
    const ajVeraoTreino = CL66.calcularAjusteAguaClima({ tempMaxC: 32, umidadePct: 78, cidade: 'Recife' }, { treino: true });
    if (!(ajVeraoTreino.ajusteMl > ajVerao.ajusteMl && ajVeraoTreino.extraTreinoCalorMl === 300)) {
      throw new Error(`Treino no calor extremo deveria somar +300 mL extras: ${JSON.stringify(ajVeraoTreino)}`);
    }

    // Mesma temperatura (31 °C), umidade alta (80%) pede mais água que umidade baixa (35%)
    const seco = CL66.calcularAjusteAguaClima({ tempMaxC: 31, umidadePct: 35 });
    const umido = CL66.calcularAjusteAguaClima({ tempMaxC: 31, umidadePct: 80 });
    if (!(umido.ajusteMl > seco.ajusteMl)) {
      throw new Error(`Umidade alta (${umido.ajusteMl} ml) deveria superar baixa (${seco.ajusteMl} ml)`);
    }

    // Integração com metaAguaEFSA: usa clima quando disponível, e volta ao fallback manual quando clima=null
    const metaClima = NP66.metaAguaEFSA({ sexo: 'M', pesoKg: 85, treino: true, calor: false, clima: { tempMaxC: 32, umidadePct: 78, cidade: 'Recife' } });
    const metaAmeno = NP66.metaAguaEFSA({ sexo: 'M', pesoKg: 85, treino: true, calor: false, clima: { tempMaxC: 19, umidadePct: 65, cidade: 'Porto Alegre' } });
    const metaManual = NP66.metaAguaEFSA({ sexo: 'M', pesoKg: 85, treino: false, calor: true, clima: null });
    if (!(metaClima.metaBebidaMl >= metaAmeno.metaBebidaMl + 1000)) {
      throw new Error(`metaAguaEFSA com verão+treino (${metaClima.metaBebidaMl}) não subiu sobre ameno (${metaAmeno.metaBebidaMl})`);
    }
    if (!metaClima.explicacao.includes('Recife')) throw new Error(`explicação sem cidade: ${metaClima.explicacao}`);
    eq(metaManual.ajusteCalorMl, 400);
  });
}

// ---------- Resultado ----------
await Promise.all(pendentes);
console.log(`\n${ok} aprovados, ${falhas.length} reprovados`);
falhas.forEach((f) => console.log('  ✗ ' + f));
process.exit(falhas.length ? 1 : 0);
