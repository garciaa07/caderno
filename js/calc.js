/* Motor de contas: entende "mercado 250 + 80" e calcula juros. Não mexe na tela. */
(function () {
  'use strict';

  const TETO = 1e11; // R$ 100 bilhões: acima disso é erro de digitação

  const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  /* ---------- números do jeito brasileiro ---------- */
  // 1.234,56 | 1234,56 | 1.500 (mil e quinhentos) | 1.50 (um e cinquenta)
  function lerNumero(s) {
    s = String(s).trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
    if (!/^\d[\d.,]*$/.test(s)) return NaN;
    if (s.includes(',')) {
      if (!/^(\d+|\d{1,3}(\.\d{3})+),\d*$/.test(s)) return NaN;
      return parseFloat(s.replace(/\./g, '').replace(',', '.'));
    }
    if (/^\d{1,3}(\.\d{3})+$/.test(s) && !/^0\./.test(s)) return parseFloat(s.replace(/\./g, ''));
    if (/^\d+(\.\d*)?$/.test(s)) return parseFloat(s);
    return NaN;
  }

  const arred = v => Math.round((v + Number.EPSILON * Math.sign(v)) * 100) / 100;
  const fmtReais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const reais = v => fmtReais.format(v).replace(/\u00a0/g, ' ');
  const numero = (v, casas = 2) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas }).format(v);

  /* ---------- separar o texto em pedaços ---------- */
  const PALAVRA_OP = { mais: '+', menos: '-', vezes: '*', dividido: '/', dividida: '/' };
  const MULT = { mil: 1e3, milhao: 1e6, milhoes: 1e6 };
  const MOEDA = new Set(['reais', 'real', 'conto', 'contos', 'pila']);

  function pedacos(texto) {
    const re = /(R\$)|(\d{1,2}\/0\d(?:\/\d{2,4})?(?![\d.,]))|(\d[\d.,]*)|([+\-−–*×÷/%()])|([^\s\d+−–*×÷/%()]+[\p{L}\d-]*)/giu;
    const t = [];
    let m;
    while ((m = re.exec(texto))) {
      const ini = m.index, fim = re.lastIndex;
      if (m[1]) t.push({ k: 'moeda', ini, fim });
      else if (m[2]) t.push({ k: 'pal', s: m[2], ini, fim }); // 12/05 é data
      else if (m[3]) {
        let s = m[3], f = fim;
        while (/[.,]$/.test(s)) { s = s.slice(0, -1); f--; }
        const v = lerNumero(s);
        const seg = /^x(?=r\$)|^[\p{L}]+/iu.exec(texto.slice(f));
        if (seg && f === ini + s.length) {
          const g = semAcento(seg[0]);
          // "2a via", "200kg" e "3g" são texto; "4x50", "50reais" e "2mil" são conta
          if (!(g === 'x' || MOEDA.has(g) || g in MULT)) {
            const fimPal = f + seg[0].length;
            t.push({ k: 'pal', s: texto.slice(ini, fimPal), ini, fim: fimPal });
            re.lastIndex = fimPal;
            continue;
          }
        }
        t.push(isNaN(v) ? { k: 'ruim', s, ini, fim: f } : { k: 'num', v, ini, fim: f });
      } else if (m[4]) {
        const s = { '−': '-', '–': '-', '×': '*', '÷': '/' }[m[4]] || m[4];
        t.push({ k: s === '%' ? 'pct' : s === '(' || s === ')' ? s : 'op', s, ini, fim });
      } else {
        const g = semAcento(m[5]);
        const ant = t[t.length - 1];
        if (ant && ant.k === 'num' && /^x(\d|r\$)/.test(g)) { // 10x150
          t.push({ k: 'op', s: '*', letra: true, ini, fim: ini + 1 });
          re.lastIndex = ini + 1;
          continue;
        }
        if (ant && ant.k === 'num' && g in MULT) { ant.v *= MULT[g]; ant.fim = fim; }
        else if (ant && (ant.k === 'num') && MOEDA.has(g)) ant.fim = fim;
        else if (g === 'x') t.push({ k: 'op', s: '*', letra: true, ini, fim });
        else if (g in PALAVRA_OP) t.push({ k: 'op', s: PALAVRA_OP[g], letra: true, ini, fim });
        else t.push({ k: 'pal', s: m[5], ini, fim });
      }
    }
    return t;
  }

  /* ---------- juntar os pedaços que formam contas ---------- */
  function trechos(t) {
    const runs = [];
    let r = [];
    const fecha = () => {
      // tira sinais soltos do começo: "mercado - 250"
      while (r.length && (r[0].k === 'op' || r[0].k === 'pct' || r[0].k === ')')) r.shift();
      while (r.length && (r[r.length - 1].k === '(' || (r[r.length - 1].k === 'op' && r[r.length - 1].letra))) r.pop();
      if (r.some(x => x.k === 'num' || x.k === 'ruim')) runs.push(r);
      r = [];
    };
    for (let i = 0; i < t.length; i++) {
      const x = t[i], ant = r[r.length - 1], prox = t[i + 1];
      if (x.k === 'moeda') { if (ant && ant.k !== 'op' && ant.k !== '(') fecha(); r.marca = true; continue; }
      if (x.k === 'pal') {
        const g = semAcento(x.s);
        const depoisNum = prox && (prox.k === 'num' || prox.k === 'moeda' || prox.k === '(');
        if (ant && depoisNum && g === 'de' && ant.k === 'pct') { r.push({ k: 'op', s: 'de', ini: x.ini, fim: x.fim }); continue; }
        if (ant && depoisNum && g === 'de' && ant.k === 'op' && ant.s === '*') { ant.fim = x.fim; continue; } // 10x de 150
        if (ant && depoisNum && g === 'por' && ant.k === 'op' && ant.s === '/') { ant.fim = x.fim; continue; } // dividido por
        fecha();
        continue;
      }
      const abre = x.k === 'num' || x.k === 'ruim' || x.k === '(';
      const terminou = ant && (ant.k === 'num' || ant.k === 'ruim' || ant.k === ')' || ant.k === 'pct');
      if (abre && terminou) fecha();
      r.push(x);
    }
    fecha();
    return runs;
  }

  /* ---------- resolver a conta ---------- */
  function resolver(r) {
    let i = 0;
    const olha = () => r[i];
    const erro = m => { throw new Error(m); };
    // devolve {v, pct}: 10% só vira valor quando encontra a outra parte
    function fator() {
      const x = olha();
      if (!x) erro('Falta um número no fim da conta.');
      if (x.k === 'op' && x.s === '-') { i++; const f = fator(); return { v: -f.v, pct: f.pct }; }
      if (x.k === 'ruim') erro('Não entendi o número "' + x.s + '". Use assim: 1.234,56');
      let v;
      if (x.k === 'num') { v = x.v; i++; }
      else if (x.k === '(') {
        i++; v = soma().v;
        if (!olha() || olha().k !== ')') erro('Falta fechar o parêntese.');
        i++;
      } else erro('Faltou um número na conta.');
      if (olha() && olha().k === 'pct') {
        i++;
        if (olha() && olha().k === 'op' && olha().s === 'de') { i++; return { v: v / 100 * fator().v }; }
        return { v, pct: true };
      }
      return { v };
    }
    function termo() {
      let a = fator();
      while (olha() && olha().k === 'op' && (olha().s === '*' || olha().s === '/')) {
        const op = olha().s; i++;
        const b = fator();
        const av = a.pct ? a.v / 100 : a.v, bv = b.pct ? b.v / 100 : b.v;
        if (op === '/' && bv === 0) erro('Não dá para dividir por zero.');
        a = { v: op === '*' ? av * bv : av / bv };
      }
      return a;
    }
    function soma() {
      let a = termo();
      let v = a.pct ? a.v / 100 : a.v;
      while (olha() && olha().k === 'op' && (olha().s === '+' || olha().s === '-')) {
        const s = olha().s === '+' ? 1 : -1; i++;
        const b = termo();
        v += s * (b.pct ? v * b.v / 100 : b.v); // 200 + 10% = 220
        a = {};
      }
      return { v, pct: a.pct };
    }
    const res = soma();
    if (i < r.length) erro(olha().k === ')' ? 'Tem um parêntese sobrando.' : 'Não entendi essa conta.');
    if (res.pct) erro('10% de quanto? Escreva assim: 10% de 200');
    if (!isFinite(res.v)) erro('Essa conta não tem resultado.');
    return res.v;
  }

  function bonita(r) {
    return r.map(x => {
      if (x.k === 'num') return numero(x.v, 4);
      if (x.k === 'pct') return '%';
      if (x.k === '(' || x.k === ')') return x.k;
      return ' ' + ({ '+': '+', '-': '−', '*': '×', '/': '÷', de: 'de' }[x.s]) + ' ';
    }).join('').replace(/\s+/g, ' ').trim();
  }

  function limparDescricao(s) {
    s = s.replace(/R\$/gi, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^[\s:;,.+\-−–=*/]+|[\s:;,.+\-−–=*/]+$/g, '')
      .replace(/\s+(de|por|deu|foi|custou|a|em)$/i, '').trim();
    return s ? s[0].toUpperCase() + s.slice(1) : '';
  }

  /*
   * interpretar(texto) devolve:
   *  {ok:true, valor, descricao, conta}          entendeu
   *  {ok:false, duvida:true, opcoes:[...]}        achou mais de um valor, pergunta
   *  {ok:false, erro:'...'}                       conta com problema
   *  {ok:false, vazio:true}                       ainda não tem número
   */
  function interpretar(texto) {
    texto = String(texto || '').slice(0, 200).replace(/=\s*[\d.,]*\s*$/, '');
    const runs = trechos(pedacos(texto));
    if (!runs.length) return { ok: false, vazio: true, descricao: limparDescricao(texto) };

    const monta = r => {
      const v = arred(resolver(r));
      if (v < 0) throw new Error('A conta deu menos que zero. Confira os números.');
      if (v === 0) throw new Error('A conta deu zero. Confira os números.');
      if (v > TETO) throw new Error('Esse valor é grande demais. Confira os números.');
      const ini = r[0].ini, fim = r[r.length - 1].fim;
      return {
        ok: true, valor: v,
        descricao: limparDescricao(texto.slice(0, ini) + ' ' + texto.slice(fim)),
        conta: r.length > 1 ? bonita(r) : ''
      };
    };

    try {
      if (runs.length === 1) return monta(runs[0]);
      const marcados = runs.filter(r => r.marca);
      if (marcados.length === 1) return monta(marcados[0]);
      const comConta = runs.filter(r => r.some(x => x.k === 'op'));
      if (comConta.length === 1 && !marcados.length) return monta(comConta[0]);

      const opcoes = [];
      for (const r of runs) { try { opcoes.push(monta(r)); } catch (e) { /* trecho sem valor */ } }
      if (!opcoes.length) return monta(runs[0]);
      if (opcoes.length === 1) return opcoes[0];
      const total = arred(opcoes.reduce((s, o) => s + o.valor, 0));
      // na soma, a descrição perde todos os números usados
      let d = '', p = 0;
      runs.forEach(r => { d += texto.slice(p, r[0].ini) + ' '; p = r[r.length - 1].fim; });
      opcoes.push({
        ok: true, soma: true, valor: total,
        descricao: limparDescricao(d + texto.slice(p)),
        conta: opcoes.map(o => numero(o.valor)).join(' + ')
      });
      return { ok: false, duvida: true, opcoes };
    } catch (e) {
      return { ok: false, erro: e.message };
    }
  }

  const PALAVRAS_ENTRADA = /\b(recebi|receber|salario|ganhei|vendi|venda|entrou|pagamento recebido|pix recebido|adiantamento|decimo terceiro|aposentadoria|reembolso)\b/;
  const pareceEntrada = s => PALAVRAS_ENTRADA.test(semAcento(s));

  /* ---------- juros ---------- */
  const mensal = (taxa, porAno, simples) => {
    const i = taxa / 100;
    return !porAno ? i : simples ? i / 12 : Math.pow(1 + i, 1 / 12) - 1;
  };
  const anual = i => (Math.pow(1 + i, 12) - 1) * 100;

  // parcelas iguais (tabela Price)
  function parcelaFixa(valor, i, n) {
    return i === 0 ? valor / n : valor * i / (1 - Math.pow(1 + i, -n));
  }

  function emprestimo(valor, i, n) {
    const parcela = arred(parcelaFixa(valor, i, n));
    const linhas = [];
    let falta = valor, pago = 0;
    for (let m = 1; m <= n; m++) {
      const juros = arred(falta * i);
      const p = m === n ? arred(falta + juros) : parcela; // a última acerta os centavos
      falta = arred(falta + juros - p);
      pago = arred(pago + p);
      linhas.push({ mes: m, parcela: p, juros, falta });
    }
    return { parcela, total: pago, juros: arred(pago - valor), linhas };
  }

  const tudoNoFim = (valor, i, n, simples) => {
    const total = arred(simples ? valor * (1 + i * n) : valor * Math.pow(1 + i, n));
    return { total, juros: arred(total - valor) };
  };

  function atraso(valor, multa, i, dias, composto) {
    const m = arred(valor * multa / 100);
    const j = arred(composto ? valor * (Math.pow(1 + i, dias / 30) - 1) : valor * i * dias / 30);
    return { multa: m, juros: j, total: arred(valor + m + j) };
  }

  // descobre a taxa escondida em "10x de 150" quando à vista custa 1.300
  function taxaDasParcelas(aVista, parcela, n) {
    const total = arred(parcela * n);
    if (total <= aVista + 0.005) return { total, juros: arred(total - aVista), i: 0 };
    let a = 0, b = 1;
    while (parcelaFixa(aVista, b, n) < parcela && b < 1e6) b *= 2;
    for (let k = 0; k < 200; k++) {
      const m = (a + b) / 2;
      if (parcelaFixa(aVista, m, n) < parcela) a = m; else b = m;
    }
    return { total, juros: arred(total - aVista), i: (a + b) / 2 };
  }

  function rendimento(inicial, porMes, i, n) {
    const f = Math.pow(1 + i, n);
    const total = arred(inicial * f + (i === 0 ? porMes * n : porMes * (f - 1) / i));
    const colocado = arred(inicial + porMes * n);
    return { total, colocado, juros: arred(total - colocado) };
  }

  globalThis.Calc = {
    interpretar, lerNumero, reais, numero, arred, semAcento, pareceEntrada,
    mensal, anual, emprestimo, tudoNoFim, atraso, taxaDasParcelas, rendimento
  };
})();
