/* Telas do caderno. As contas estão em calc.js e o login em dados.js. */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  function el(tag, props, ...filhos) {
    const e = document.createElement(tag);
    for (const k in props || {}) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]);
      else if (k in e && typeof props[k] !== 'string') e[k] = props[k];
      else e.setAttribute(k === 'classe' ? 'class' : k, props[k]);
    }
    e.append(...filhos.flat().filter(f => f !== null && f !== undefined));
    return e;
  }
  const { numero, semAcento, interpretar, lerNumero } = Calc;
  const reais = v => Calc.reais(v).replace(/ /g, '\u00a0'); // o R$ não se separa do número
  const deCent = c => reais(c / 100);

  /* ---------- datas ---------- */
  const doisDig = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + doisDig(d.getMonth() + 1) + '-' + doisDig(d.getDate());
  const hoje = () => iso(new Date());
  const paraData = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d || 1); };
  const andarMes = (m, n) => { const d = paraData(m); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };
  const nomeMes = (m, ano = true) => new Intl.DateTimeFormat('pt-BR', ano ? { month: 'long', year: 'numeric' } : { month: 'long' }).format(paraData(m));
  function nomeDia(s) {
    if (s === hoje()) return 'Hoje';
    const o = new Date(); o.setDate(o.getDate() - 1);
    if (s === iso(o)) return 'Ontem';
    const t = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(paraData(s));
    return t[0].toUpperCase() + t.slice(1);
  }

  /* ---------- estado ---------- */
  const PADRAO = ['Geral', 'Casa', 'Trabalho'];
  let aba = 'caderno', mes = hoje().slice(0, 7), caderno = '', juntando = false, escolhidos = [], operacao = 'somar', fator = '';
  let historia = [], ultimoTotal = null, donoAtual = null, editando = null;

  const kCadernos = () => 'caderno:nomes:' + (Dados.usuario() || {}).id;
  const criados = () => { try { return JSON.parse(localStorage.getItem(kCadernos())) || []; } catch (e) { return []; } };
  function nomesCadernos() {
    const vistos = new Map();
    [...PADRAO, ...criados(), ...Dados.lista().map(i => i.caderno)].forEach(n => { const k = semAcento(n); if (!vistos.has(k)) vistos.set(k, n); });
    return [...vistos.values()];
  }
  const doMes = m => Dados.lista().filter(i => i.dia.startsWith(m) && (!caderno || i.caderno === caderno));
  const somar = (l, tipo) => l.reduce((s, i) => s + (i.tipo === tipo ? i.centavos : 0), 0);

  /* ---------- guardar e desfazer ---------- */
  function mudar(mudancas, recado) {
    try { historia.push(Dados.aplicar(mudancas)); }
    catch (e) { avisar(e.message); return false; }
    if (historia.length > 30) historia.shift();
    desenhar();
    avisar(recado, true);
    return true;
  }
  function desfazer() {
    const antes = historia.pop();
    if (!antes) return;
    try { Dados.aplicar(antes); } catch (e) { historia.push(antes); avisar(e.message); return; }
    desenhar();
    avisar('Pronto, desfeito.');
  }
  let tRecado;
  function avisar(texto, comDesfazer) {
    const r = $('#recado');
    r.querySelector('span').textContent = texto;
    r.querySelector('button').hidden = !comDesfazer;
    r.hidden = false;
    clearTimeout(tRecado);
    tRecado = setTimeout(() => { r.hidden = true; }, comDesfazer ? 8000 : 4000);
  }

  let aoConfirmar = null;
  function certeza(titulo, texto, botao, f) {
    $('#certeza-tit').textContent = titulo;
    $('#certeza-texto').textContent = texto;
    $('#certeza-sim').textContent = botao;
    aoConfirmar = f;
    $('#dlg-certeza').showModal();
  }

  /* ---------- cartaz ---------- */
  function porNumero(e, texto) {
    e.textContent = texto;
    e.style.setProperty('--n', Math.max(7, texto.length));
  }
  function desenharCartaz() {
    const l = doMes(mes), en = somar(l, 'entrou'), sa = somar(l, 'saiu'), t = en - sa;
    const nome = nomeMes(mes);
    $('#mes-nome').textContent = nome[0].toUpperCase() + nome.slice(1);
    $('#total-rotulo').textContent = t < 0 ? 'Faltou' : 'Sobrou';
    const e = $('#total'), chave = mes + caderno;
    porNumero(e, deCent(Math.abs(t)));
    if (ultimoTotal && ultimoTotal.chave === chave && ultimoTotal.t !== t) {
      e.classList.remove('luz'); void e.offsetWidth; e.classList.add('luz');
    }
    ultimoTotal = { chave, t };
    $('#t-entrou').textContent = deCent(en);
    $('#t-saiu').textContent = deCent(sa);
    $('#filtro-aviso').textContent = caderno ? 'Só do caderno ' + caderno : '';
  }
  $('#total').addEventListener('animationend', e => e.target.classList.remove('luz'));

  function desenharNuvem() {
    const n = Dados.pendentes();
    $('#nuvem').textContent = Dados.modo() !== 'nuvem' ? 'Só neste aparelho'
      : { ok: n ? 'Guardando…' : 'Tudo guardado', enviando: 'Guardando…', offline: n ? 'Sem internet: envio depois' : 'Sem internet', erro: 'Não consegui enviar' }[Dados.estado()];
  }

  /* ---------- escrever ---------- */
  const linha = $('#linha'), entendi = $('#entendi');
  function mostrarEntendi() {
    const r = interpretar(linha.value);
    entendi.replaceChildren();
    if (r.ok) {
      entendi.append((r.descricao ? r.descricao + ': ' : '') + (r.conta ? r.conta + ' = ' : ''), el('b', {}, reais(r.valor)));
    } else if (r.duvida) {
      entendi.append('Qual é o valor?', el('div', { classe: 'opcoes' }, r.opcoes.map(o =>
        el('button', { type: 'button', onclick: () => {
          linha.value = ((o.descricao ? o.descricao + ' ' : '') + 'R$ ' + (o.conta || numero(o.valor)));
          mostrarEntendi();
        } }, (o.soma ? 'Somar tudo: ' : '') + reais(o.valor)))));
    } else if (r.erro) entendi.append(el('span', { classe: 'problema' }, r.erro));
    else if (r.descricao) entendi.append('Agora escreva o valor.');
    return r;
  }
  linha.addEventListener('input', mostrarEntendi);

  function anotar(tipo) {
    const r = mostrarEntendi();
    if (!r.ok) {
      if (r.vazio) entendi.replaceChildren(el('span', { classe: 'problema' }, 'Escreva um valor. Exemplo: mercado 250'));
      linha.focus();
      return;
    }
    const dia = $('#dia').value;
    if (!dia) { avisar('Escolha o dia.'); return; }
    const item = {
      id: novoId(), texto: r.descricao || (tipo === 'entrou' ? 'Entrada' : 'Saída'), conta: r.conta.slice(0, 300),
      centavos: Math.round(r.valor * 100), tipo, caderno: caderno || 'Geral', dia, criado_em: new Date().toISOString()
    };
    const antes = mes;
    mes = dia.slice(0, 7);
    if (!mudar([{ id: item.id, item }], (tipo === 'entrou' ? 'Entrou ' : 'Saiu ') + reais(r.valor))) { mes = antes; return; }
    linha.value = '';
    entendi.replaceChildren();
  }
  function novoId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
  }
  $('#escrever').addEventListener('submit', e => {
    e.preventDefault();
    // tecla Enter: "salário 3000" vai para Entrou; o resto, para Saiu
    const clicou = e.submitter && document.activeElement === e.submitter;
    anotar(!clicou && Calc.pareceEntrada(linha.value) ? 'entrou' : 'saiu');
  });
  $('.escrever [data-tipo=entrou]').addEventListener('click', () => anotar('entrou'));

  /* teclado de conta */
  const TECLAS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', ',', '0', '%', '+', '(', ')', 'Limpar', '⌫'];
  $('#teclado').append(...TECLAS.map(t => el('button', {
    type: 'button', classe: '÷×−+'.includes(t) ? 'sinal' : '',
    'aria-label': { '÷': 'dividir', '×': 'vezes', '−': 'menos', '+': 'mais', '%': 'por cento', ',': 'vírgula', '⌫': 'apagar' }[t] || t,
    onpointerdown: e => e.preventDefault(),
    onclick: () => tecla(t)
  }, t)));
  $$('#teclado button').forEach(b => { if (b.textContent === 'Limpar') b.style.fontSize = '.85rem'; });
  function tecla(t) {
    const v = linha.value;
    let a = linha.selectionStart ?? v.length, b = linha.selectionEnd ?? v.length;
    if (t === 'Limpar') { linha.value = ''; mostrarEntendi(); return; }
    if (t === '⌫') {
      if (a === b) a = Math.max(0, a - (/ [÷×−+] $/.test(v.slice(0, a)) ? 3 : 1));
      t = '';
    } else if ('÷×−+'.includes(t)) t = (/\s$/.test(v.slice(0, a)) ? '' : ' ') + t + ' ';
    else if (/[\d(]/.test(t) && /[^\W\d_]$/.test(semAcento(v.slice(0, a)))) t = ' ' + t; // separa "mercado" de "250"
    if ((v.slice(0, a) + t + v.slice(b)).length > 200) return;
    linha.value = v.slice(0, a) + t + v.slice(b);
    linha.setSelectionRange(a + t.length, a + t.length);
    linha.scrollLeft = linha.scrollWidth;
    mostrarEntendi();
  }
  $('#bt-teclado').addEventListener('click', e => {
    const abrir = $('#teclado').hidden;
    $('#teclado').hidden = !abrir;
    e.currentTarget.setAttribute('aria-expanded', abrir);
    linha.inputMode = abrir ? 'none' : 'text';
    linha.blur();
    if (!abrir) linha.focus();
  });

  /* ---------- cadernos e lista ---------- */
  function desenharCadernos() {
    const b = (nome, valor) => el('button', { 'aria-pressed': String(caderno === valor), onclick: () => { caderno = valor; escolhidos = []; desenhar(); } }, nome);
    $('#cadernos').replaceChildren(b('Todos', ''), ...nomesCadernos().map(n => b(n, n)),
      el('button', { classe: 'novo', onclick: () => { $('#form-novo').reset(); $('#dlg-novo').showModal(); } }, '+ Novo'));
  }
  $('#form-novo').addEventListener('submit', e => {
    e.preventDefault();
    const n = $('#n-nome').value.trim();
    if (!n) return;
    const igual = nomesCadernos().find(x => semAcento(x) === semAcento(n));
    if (!igual) localStorage.setItem(kCadernos(), JSON.stringify([...criados(), n]));
    caderno = igual || n;
    escolhidos = [];
    $('#dlg-novo').close();
    desenhar();
  });

  function desenharLista() {
    const l = doMes(mes).sort((a, b) => b.dia.localeCompare(a.dia) || String(b.criado_em).localeCompare(String(a.criado_em)));
    escolhidos = escolhidos.filter(id => l.some(i => i.id === id));
    const alvo = $('#lista');
    $('#bt-juntar').disabled = !l.length;
    if (!l.length) {
      const nada = !Dados.lista().length;
      alvo.replaceChildren(el('div', { classe: 'vazio' },
        nada
          ? [el('p', {}, 'Seu caderno está em branco. Toque em um exemplo para ver como funciona:'),
             el('div', { classe: 'opcoes' }, ['mercado 250 + 80', 'jantar 180 / 3', 'conta de luz 200 + 10%'].map(t =>
               el('button', { onclick: () => { linha.value = t; mostrarEntendi(); scrollTo({ top: $('#escrever').offsetTop - 20 }); } }, t)))]
          : el('p', {}, 'Nada anotado em ' + nomeMes(mes) + (caderno ? ' no caderno ' + caderno : '') + '.')));
      return;
    }
    const partes = [];
    let ul, dia;
    l.forEach(i => {
      if (i.dia !== dia) {
        dia = i.dia;
        ul = el('ul', { classe: 'itens' });
        partes.push(el('h3', { classe: 'grupo' }, nomeDia(dia)), ul);
      }
      const marcado = escolhidos.includes(i.id);
      const como = [i.conta, !caderno && i.caderno !== 'Geral' ? i.caderno : ''].filter(Boolean).join(' · ');
      ul.append(el('li', {}, el('button', Object.assign({
        classe: 'item' + (juntando ? ' marcar' : ''), 'data-id': i.id, onclick: () => juntando ? marcar(i.id) : abrirMudar(i.id)
      }, juntando ? { 'aria-pressed': String(marcado) } : {}),
        juntando ? el('span', { classe: 'caixa' }) : null,
        el('span', {}, el('span', { classe: 'o-que' }, i.texto), como ? el('span', { classe: 'como' }, como) : null),
        el('span', { classe: 'valor ' + i.tipo }, (i.tipo === 'entrou' ? '+ ' : '− ') + deCent(i.centavos)))));
    });
    alvo.replaceChildren(...partes);
  }

  /* ---------- juntar valores ---------- */
  function marcar(id) {
    escolhidos = escolhidos.includes(id) ? escolhidos.filter(x => x !== id) : [...escolhidos, id];
    desenharLista();
    desenharBandeja();
    const b = $(`[data-id="${id}"]`);
    if (b) b.focus({ preventScroll: true });
  }
  $('#bt-juntar').addEventListener('click', () => { juntando = !juntando; escolhidos = []; operacao = 'somar'; fator = ''; desenhar();
    if (juntando) scrollTo({ top: $('.acoes').getBoundingClientRect().top + scrollY - 10 }); // a lista fica livre da bandeja
  });

  function contaEscolhida() {
    const v = escolhidos.map(id => Dados.item(id).centavos / 100);
    if (!v.length) return { ajuda: 'Toque nas anotações que quer juntar.' };
    const n = x => numero(x);
    if (operacao === 'somar' || operacao === 'tirar') {
      if (v.length < 2) return { ajuda: 'Escolha mais uma anotação.' };
      const s = operacao === 'somar' ? 1 : -1;
      return { conta: v.map(n).join(s > 0 ? ' + ' : ' − '), valor: v.slice(1).reduce((a, b) => a + s * b, v[0]) };
    }
    const f = lerNumero(fator);
    if (isNaN(f)) return { ajuda: operacao === 'vezes' ? 'Vezes quanto?' : 'Dividir por quanto?' };
    if (operacao === 'dividir' && f === 0) return { ajuda: 'Não dá para dividir por zero.' };
    const soma = v.reduce((a, b) => a + b, 0), base = v.length > 1 ? '(' + v.map(n).join(' + ') + ')' : n(v[0]);
    return { conta: base + (operacao === 'vezes' ? ' × ' : ' ÷ ') + numero(f, 4), valor: operacao === 'vezes' ? soma * f : soma / f };
  }
  function desenharResposta() {
    const c = contaEscolhida(), r = $('#bandeja .resposta');
    r.replaceChildren(...(c.ajuda ? [c.ajuda] : [c.conta + ' =', el('b', {}, reais(Calc.arred(c.valor)))]));
    const usar = $('#bandeja .ouro');
    usar.disabled = !!c.ajuda || c.valor <= 0;
  }
  function desenharBandeja() {
    const b = $('#bandeja'), ver = juntando && aba === 'caderno';
    b.hidden = !ver;
    $('#site').classList.toggle('com-bandeja', ver);
    $('#bt-juntar').textContent = juntando ? 'Parar de juntar' : 'Juntar valores';
    $('#bt-juntar').setAttribute('aria-pressed', juntando);
    if (!ver) return;
    const ops = { somar: 'Somar', tirar: 'Tirar', vezes: 'Vezes', dividir: 'Dividir' };
    const precisa = operacao === 'vezes' || operacao === 'dividir';
    b.replaceChildren(
      el('div', { classe: 'contas4' }, Object.keys(ops).map(o => el('button', {
        'aria-pressed': String(operacao === o), onclick: () => { operacao = o; desenharBandeja(); const p = $('#por'); if (p) p.focus(); }
      }, ops[o]))),
      precisa ? el('div', { classe: 'por' }, el('label', { for: 'por' }, operacao === 'vezes' ? 'Vezes' : 'Dividir por'),
        el('input', { id: 'por', inputmode: 'decimal', maxlength: '12', value: fator, oninput: e => { fator = e.target.value; desenharResposta(); } })) : '',
      el('div', { classe: 'resposta', 'aria-live': 'polite' }),
      el('div', { classe: 'dupla' },
        el('button', { classe: 'bt vazado', onclick: () => { juntando = false; escolhidos = []; desenhar(); } }, 'Fechar'),
        el('button', { classe: 'bt ouro', onclick: () => {
          const c = contaEscolhida();
          if (c.ajuda) return;
          juntando = false; escolhidos = [];
          levarParaLinha(c.conta.length <= 180 ? c.conta : numero(Calc.arred(c.valor)), 'Se anotar, esse valor entra na soma do m\u00eas.');
        } }, 'Usar resultado')));
    desenharResposta();
  }
  function levarParaLinha(t, recado) {
    irPara('caderno');
    linha.value = t;
    mostrarEntendi();
    scrollTo({ top: Math.max(0, $('#escrever').getBoundingClientRect().top + scrollY - 20) });
    linha.focus({ preventScroll: true });
    avisar(recado || 'Confira e toque em Entrou ou Saiu.');
  }

  /* ---------- mudar anotação ---------- */
  function abrirMudar(id) {
    const i = Dados.item(id);
    if (!i) return;
    editando = id;
    $('#m-texto').value = i.texto;
    $('#m-conta').value = i.conta || numero(i.centavos / 100);
    $(`[name=m-tipo][value=${i.tipo}]`).checked = true;
    $('#m-dia').value = i.dia;
    $('#m-caderno').replaceChildren(...nomesCadernos().map(n => el('option', { value: n }, n)));
    $('#m-caderno').value = i.caderno;
    verMudar();
    $('#dlg-mudar').showModal();
  }
  function verMudar() {
    const r = interpretar($('#m-conta').value);
    $('#m-entendi').replaceChildren(r.ok ? (r.conta ? r.conta + ' = ' : '') : '',
      r.ok ? el('b', {}, reais(r.valor)) : el('span', { classe: 'problema' }, r.erro || 'Escreva só o valor ou a conta.'));
    return r;
  }
  $('#m-conta').addEventListener('input', verMudar);
  $('#form-mudar').addEventListener('submit', e => {
    e.preventDefault();
    const r = verMudar(), antigo = Dados.item(editando), texto = $('#m-texto').value.trim();
    if (!antigo) { $('#dlg-mudar').close(); avisar('Essa anotação já foi apagada.'); return; }
    if (!r.ok) { $('#m-conta').focus(); return; }
    if (!texto) { $('#m-texto').focus(); return; }
    const dia = $('#m-dia').value;
    const item = Object.assign({}, antigo, {
      texto, conta: r.conta.slice(0, 300), centavos: Math.round(r.valor * 100),
      tipo: $('[name=m-tipo]:checked').value, dia, caderno: $('#m-caderno').value
    });
    $('#dlg-mudar').close();
    mudar([{ id: item.id, item }], 'Mudança guardada.');
  });
  $('#m-apagar').addEventListener('click', () => {
    $('#dlg-mudar').close();
    if (Dados.item(editando)) mudar([{ id: editando, item: null }], 'Anotação apagada.');
  });

  /* ---------- juros ---------- */
  const TIPOS = {
    emprestimo: { nome: 'Empréstimo', campos: [
      ['valor', 'Quanto pegou emprestado?', 'dinheiro', '5.000'],
      ['taxa', 'Qual é a taxa de juros?', 'taxa', '2,5'],
      ['prazo', 'Em quanto tempo vai pagar?', 'tempo', '12'],
      ['modo', 'Como vai pagar?', 'escolha', [['parcelas', 'Todo mês, parcelas iguais'], ['fim', 'Tudo no final']]],
      ['regra', 'Os juros aumentam a cada mês?', 'escolha', [['composto', 'Sim, vão aumentando'], ['simples', 'Não, são sempre iguais']], f => f.modo === 'fim']
    ] },
    atraso: { nome: 'Conta atrasada', campos: [
      ['valor', 'Qual é o valor da conta?', 'dinheiro', '200'],
      ['multa', 'Multa por atraso (%)', 'pct', '2', null, 'Se não tiver, escreva 0.'],
      ['taxa', 'Juros por mês (%)', 'pct', '1'],
      ['dias', 'Quantos dias de atraso?', 'inteiro', '15'],
      ['regra', 'Os juros aumentam a cada mês?', 'escolha', [['simples', 'Não, são sempre iguais'], ['composto', 'Sim, vão aumentando']]]
    ] },
    parcelas: { nome: 'Compra parcelada', campos: [
      ['valor', 'Quanto custa à vista?', 'dinheiro', '1.300'],
      ['n', 'Em quantas parcelas?', 'inteiro', '10'],
      ['parcela', 'Qual é o valor de cada parcela?', 'dinheiro', '150']
    ] },
    rendendo: { nome: 'Dinheiro rendendo', campos: [
      ['valor', 'Quanto já tem guardado?', 'zero', '1.000'],
      ['porMes', 'Quanto vai guardar por mês?', 'zero', '100', null, 'Se não for guardar mais, escreva 0.'],
      ['taxa', 'Quanto rende?', 'taxa', '1'],
      ['prazo', 'Por quanto tempo?', 'tempo', '12']
    ] }
  };
  const PEDIDOS = { // o que dizer quando falta um número, em cada tipo de conta
    emprestimo: { valor: 'quanto você pegou emprestado', taxa: 'a taxa de juros', prazo: 'em quanto tempo vai pagar' },
    atraso: { valor: 'o valor da conta', multa: 'a multa por atraso', taxa: 'os juros por mês', dias: 'quantos dias de atraso' },
    parcelas: { valor: 'quanto custa à vista', n: 'em quantas parcelas', parcela: 'o valor de cada parcela' },
    rendendo: { valor: 'quanto você já tem guardado', porMes: 'quanto vai guardar por mês', taxa: 'quanto o dinheiro rende', prazo: 'por quanto tempo vai guardar' }
  };
  let tipoJuros = 'emprestimo';
  const preenchido = {}; // o que a pessoa digitou vale também nos outros tipos

  function desenharTiposJuros() {
    $('#tipos-juros').replaceChildren(...Object.keys(TIPOS).map(t => el('button', {
      'aria-pressed': String(t === tipoJuros), onclick: () => { tipoJuros = t; desenharTiposJuros(); desenharFormJuros(); }
    }, TIPOS[t].nome)));
  }
  function desenharFormJuros() {
    const guarda = (k, v) => { preenchido[k] = v; };
    $('#form-juros').replaceChildren(...TIPOS[tipoJuros].campos.map(([k, rot, tipo, ex, , dica]) => {
      const id = 'j-' + k;
      if (tipo === 'escolha') {
        const chave = k + '-' + tipoJuros;
        if (!preenchido[chave]) preenchido[chave] = ex[0][0];
        return el('fieldset', { classe: 'dupla escolha', id }, el('legend', {}, rot), ex.map(([v, t]) =>
          el('label', {}, el('input', { type: 'radio', name: id, value: v, checked: preenchido[chave] === v, onchange: () => { guarda(chave, v); calcularJuros(); } }), el('span', {}, t))));
      }
      const inp = el('input', { id, inputmode: 'decimal', maxlength: '16', placeholder: 'Exemplo: ' + ex, value: preenchido[k] || '', oninput: e => { guarda(k, e.target.value); calcularJuros(); } });
      const medida = (chave, ops) => {
        if (!preenchido[chave]) preenchido[chave] = ops[0][0];
        const s = el('select', { 'aria-label': 'Medida', onchange: e => { guarda(chave, e.target.value); calcularJuros(); } }, ops.map(([v, t]) => el('option', { value: v }, t)));
        s.value = preenchido[chave];
        return el('div', { classe: 'medida' }, inp, s);
      };
      return el('div', { classe: 'campo' }, el('label', { for: id }, rot),
        tipo === 'taxa' ? medida('taxaPor', [['mes', '% ao mês'], ['ano', '% ao ano']])
          : tipo === 'tempo' ? medida('prazoEm', [['meses', 'meses'], ['anos', 'anos']]) : inp,
        dica ? el('p', { classe: 'dica' }, dica) : null);
    }));
    calcularJuros();
  }
  $('#form-juros').addEventListener('submit', e => { e.preventDefault(); if (document.activeElement) document.activeElement.blur(); });

  function calcularJuros() {
    const f = { modo: preenchido['modo-emprestimo'], regra: preenchido['regra-' + tipoJuros] };
    const alvo = $('#res-juros');
    TIPOS[tipoJuros].campos.forEach(([k, , , , se]) => { if (se) $('#j-' + k).hidden = !se(f); });
    const falta = t => alvo.replaceChildren(el('p', { classe: 'falta' }, t));

    for (const [k, , tipo] of TIPOS[tipoJuros].campos) {
      if (tipo === 'escolha') continue;
      const pedido = PEDIDOS[tipoJuros][k];
      const bruto = String(preenchido[k] || '').replace(/%/g, '').trim();
      if (!bruto) return falta('Escreva ' + pedido + '.');
      const v = lerNumero(bruto);
      if (isNaN(v)) return falta('Não entendi "' + bruto + '". Use só números, assim: 1.234,56');
      if (v === 0 && ['dinheiro', 'tempo', 'inteiro'].includes(tipo)) return falta('Escreva ' + pedido + ', com um número maior que zero.');
      if ((tipo === 'taxa' || tipo === 'pct') && v > 1000) return falta('Essa taxa está alta demais. Confira.');
      if (v > 1e9) return falta('Esse número é grande demais. Confira.');
      if (tipo === 'inteiro' && v % 1) return falta('Escreva ' + pedido + ', sem vírgula.');
      f[k] = v;
    }
    const porAno = preenchido.taxaPor === 'ano';
    const meses = f.prazo ? Math.round(f.prazo * (preenchido.prazoEm === 'anos' ? 12 : 1) * 1e6) / 1e6 : (f.n || 0);
    if (meses % 1 || meses > 600) return falta(meses % 1 ? 'O tempo precisa dar meses inteiros.' : 'Use no máximo 600 meses (50 anos).');
    if (f.dias > 3650) return falta('Use no máximo 3.650 dias.');
    const txTaxa = numero(f.taxa, 4) + '% ao ' + (porAno && tipoJuros !== 'atraso' ? 'ano' : 'mês');
    const txTempo = meses + (meses === 1 ? ' mês' : ' meses');
    let R;

    if (tipoJuros === 'emprestimo' && f.modo === 'parcelas') {
      const r = Calc.emprestimo(f.valor, Calc.mensal(f.taxa, porAno, false), meses);
      if (!isFinite(r.total) || r.total > 1e12) return falta('Essa conta ficou grande demais. Confira a taxa e o tempo.');
      R = {
        rotulo: 'Parcela por mês', numero: r.parcela,
        frase: `Você pegou ${reais(f.valor)}. Vai pagar ${txTempo === '1 mês' ? 'uma parcela' : meses + ' parcelas'} de ${reais(r.parcela)}.`,
        fichas: [['Pegou', f.valor], ['Juros', r.juros], ['Total pago', r.total]],
        guardar: ['Parcela do empréstimo ' + numero(r.parcela), 'Anotar uma parcela'],
        dica: 'O banco pode cobrar impostos e tarifas à parte. Compare com o valor total do contrato.', linhas: r.linhas
      };
    } else if (tipoJuros === 'emprestimo') {
      const simples = f.regra === 'simples';
      const conta = (s, m) => Calc.tudoNoFim(f.valor, Calc.mensal(f.taxa, porAno, s), m, s);
      const r = conta(simples, meses), outro = conta(!simples, meses);
      if (!isFinite(r.total + outro.total) || Math.max(r.total, outro.total) > 1e12) return falta('Essa conta ficou grande demais. Confira a taxa e o tempo.');
      const caminho = [];
      for (let m = 1, antes = f.valor; m <= meses; m++) {
        const t = conta(simples, m).total;
        caminho.push([m, Calc.arred(t - antes), t]);
        antes = t;
      }
      R = {
        rotulo: 'Total para pagar no final', numero: r.total,
        frase: `Você pegou ${reais(f.valor)}. Depois de ${txTempo}, vai pagar ${reais(r.total)} de uma vez.`,
        fichas: [['Pegou', f.valor], ['Juros', r.juros]], guardar: ['Empréstimo ' + numero(r.total), 'Anotar o total'],
        caminho, comparar: [
          ['Juros que vão aumentando', (simples ? outro : r).total, !simples],
          ['Juros sempre iguais', (simples ? r : outro).total, simples]
        ],
        explica: simples ? 'Todo mês, os juros são calculados só sobre o valor que você pegou.' : 'Todo mês, os juros são calculados sobre a dívida inteira, que já cresceu.'
      };
    } else if (tipoJuros === 'atraso') {
      const r = Calc.atraso(f.valor, f.multa, f.taxa / 100, f.dias, f.regra === 'composto');
      R = {
        rotulo: 'Total para pagar hoje', numero: r.total,
        frase: `A conta era de ${reais(f.valor)}. Com ${f.dias} ${f.dias === 1 ? 'dia' : 'dias'} de atraso, passou para ${reais(r.total)}.`,
        fichas: [['Conta', f.valor], ['Multa', r.multa], ['Juros', r.juros]], guardar: ['Conta atrasada ' + numero(r.total), 'Anotar o total'],
        dica: 'A regra pode mudar em cada conta. Confira o boleto.'
      };
    } else if (tipoJuros === 'parcelas') {
      const r = Calc.taxaDasParcelas(f.valor, f.parcela, meses);
      const menos = r.juros < 0, igual = r.juros === 0;
      R = {
        rotulo: igual ? 'Sem juros' : menos ? 'Parcelado sai mais barato' : 'Você paga a mais', numero: Math.abs(r.juros),
        frase: igual ? `Em ${meses}x de ${reais(f.parcela)}, o total é igual ao preço à vista.`
          : menos ? `Em ${meses}x de ${reais(f.parcela)}, o total fica abaixo do preço à vista. Confira os números.`
          : `Em ${meses}x de ${reais(f.parcela)}, os juros escondidos são de ${numero(r.i * 100)}% ao mês.`,
        fichas: [['À vista', f.valor], ['Parcelado', r.total]], guardar: ['Parcela da compra ' + numero(f.parcela), 'Anotar uma parcela'],
        dica: igual || menos ? '' : 'Conta feita com a primeira parcela daqui a um mês.'
      };
    } else {
      if (!f.valor && !f.porMes) return falta('Coloque um valor guardado ou um valor por mês.');
      const r = Calc.rendimento(f.valor, f.porMes, Calc.mensal(f.taxa, porAno, false), meses);
      R = {
        rotulo: 'Você teria', numero: r.total,
        frase: `Depois de ${txTempo}, seu dinheiro rendeu ${reais(r.juros)}.`,
        fichas: [['Você colocou', r.colocado], ['Rendeu', r.juros]], guardar: null,
        dica: 'Conta sem impostos e com a mesma taxa o tempo todo. O rendimento real pode mudar.'
      };
    }
    if (!isFinite(R.numero) || R.numero > 1e12) return falta('Essa conta ficou grande demais. Confira a taxa e o tempo.');

    const n = el('p', { classe: 'numerao' });
    porNumero(n, reais(R.numero));
    alvo.replaceChildren(el('div', { classe: 'resultado' },
      el('p', {}, el('strong', {}, R.rotulo)), n, el('p', {}, R.frase),
      el('dl', { classe: 'fichas' }, R.fichas.map(([a, b]) => el('div', {}, el('dt', {}, a), el('dd', {}, reais(b))))),
      R.guardar ? el('button', { classe: 'bt ouro', type: 'button', onclick: () => levarParaLinha(R.guardar[0]) }, R.guardar[1]) : null,
      R.dica ? el('p', { classe: 'dica' }, R.dica) : null));
    if (R.caminho) {
      const tabela = l => el('table', { classe: 'caminho' },
        el('thead', {}, el('tr', {}, ['Mês', 'Juros do mês', 'Dívida'].map(t => el('th', { scope: 'col' }, t)))),
        el('tbody', {}, l.map(([m, j, d]) => el('tr', {}, el('td', {}, String(m)), el('td', {}, '+ ' + numero2(j)), el('td', {}, numero2(d))))));
      alvo.append(
        el('h3', { classe: 'sub' }, 'Como a dívida cresce'), el('p', {}, R.explica),
        tabela(R.caminho.slice(0, 6)),
        R.caminho.length > 6 ? el('details', {}, el('summary', {}, 'Ver os outros meses'), tabela(R.caminho.slice(6))) : '',
        el('h3', { classe: 'sub' }, 'Compare os dois jeitos'),
        el('div', { classe: 'compara' }, R.comparar.map(([t, v, seu]) => el('div', { classe: seu ? 'seu' : '' },
          el('span', {}, t), el('b', {}, reais(v)), seu ? el('small', {}, 'O que você escolheu') : null))),
        el('p', { classe: 'dica' }, 'Pergunte a quem emprestou qual dos dois jeitos vale.'));
    }
    if (R.linhas) {
      alvo.append(el('details', {}, el('summary', {}, 'Ver mês a mês'), el('div', { classe: 'rola' }, el('table', {},
        el('thead', {}, el('tr', {}, ['Mês', 'Parcela', 'Juros', 'Falta'].map(t => el('th', { scope: 'col' }, t)))),
        el('tbody', {}, R.linhas.map(l => el('tr', {}, el('td', {}, String(l.mes)), [l.parcela, l.juros, l.falta].map(v => el('td', {}, numero2(v)))))))))
      );
    }
  }
  const f2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const numero2 = v => f2.format(v);

  /* ---------- resumo ---------- */
  function desenharResumo() {
    const l = doMes(mes), en = somar(l, 'entrou'), sa = somar(l, 'saiu');
    $('#resumo-titulo').textContent = 'Resumo de ' + nomeMes(mes, false);
    const alvo = $('#resumo');
    if (!l.length) { alvo.replaceChildren(el('p', {}, 'Nada anotado neste mês' + (caderno ? ' no caderno ' + caderno : '') + '.')); return; }

    const ant = andarMes(mes, -1), saAnt = somar(doMes(ant), 'saiu'), dif = sa - saAnt;
    const frase = saAnt
      ? (dif === 0 ? `Saiu o mesmo que em ${nomeMes(ant, false)}.` : `Saiu ${deCent(Math.abs(dif))} a ${dif > 0 ? 'mais' : 'menos'} que em ${nomeMes(ant, false)}.`)
      : `Foram ${l.length} ${l.length === 1 ? 'anotação' : 'anotações'} no mês.`;

    const grupos = tipo => {
      const g = new Map();
      l.filter(i => i.tipo === tipo).forEach(i => {
        const k = semAcento(i.texto).trim(), x = g.get(k) || { nome: i.texto, c: 0, n: 0 };
        x.c += i.centavos; x.n++; g.set(k, x);
      });
      return [...g.values()].sort((a, b) => b.c - a.c);
    };
    const creditos = (titulo, lista, total, barras) => {
      if (!lista.length) return [];
      const maior = lista[0].c;
      const linhaC = x => el('li', {},
        el('div', { classe: 'par' }, el('span', { classe: 'nome' }, x.nome + (x.n > 1 ? ` (${x.n} vezes)` : '')), el('span', { classe: 'quanto' }, deCent(x.c))),
        barras ? el('div', { classe: 'barra', style: `width:${x.c / maior * 100}%`, title: numero(x.c / total * 100, 0) + '% do que saiu' }) : null);
      return [el('h3', {}, titulo), el('ul', { classe: 'creditos' }, lista.slice(0, 8).map(linhaC)),
        lista.length > 8 ? el('details', {}, el('summary', {}, `Ver mais ${lista.length - 8}`), el('ul', { classe: 'creditos' }, lista.slice(8).map(linhaC))) : null];
    };
    // pilhas de moedas em 3D: a maior tem 10 moedas e a outra acompanha na proporção
    const maiorP = Math.max(en, sa);
    const pilha = (rot, v, tipo) => {
      const q = v ? Math.max(1, Math.round(v / maiorP * 10)) : 0;
      return el('div', { classe: 'pilha ' + tipo }, el('div', { classe: 'moedas', 'aria-hidden': 'true' },
        Array.from({ length: q }, (_, k) => el('img', { src: 'img/moeda3d.webp', alt: '', style: `--k:${k};--x:${[0, 2, -1, 1, -2, 1][k % 6]}px` }))),
        el('span', {}, rot), el('b', {}, deCent(v)));
    };
    alvo.replaceChildren(...[
      el('div', { classe: 'pilhas' }, pilha('Entrou', en, 'entrou'), pilha('Saiu', sa, 'saiu')),
      el('p', { classe: 'frase' }, frase),
      ...creditos('Para onde foi', grupos('saiu'), sa, true),
      ...creditos('De onde veio', grupos('entrou'), en, false),
      el('div', { classe: 'revisar' }, el('h3', {}, 'Revisar o mês'),
        el('p', {}, 'Baixe uma cópia para guardar. Ela abre no Excel. Depois, se quiser, apague o mês do site.'),
        el('button', { classe: 'bt escuro', onclick: baixar }, 'Baixar cópia do mês'),
        el('button', { classe: 'bt vazado perigo', onclick: () => certeza('Apagar ' + nomeMes(mes) + '?',
          `${l.length} ${l.length === 1 ? 'anotação será apagada' : 'anotações serão apagadas'}${caderno ? ' do caderno ' + caderno : ', de todos os cadernos'}. Dá para desfazer só enquanto o site estiver aberto.`,
          'Apagar mês', () => mudar(doMes(mes).map(i => ({ id: i.id, item: null })), 'Mês apagado.')) }, 'Apagar este mês'))
    ].filter(Boolean));
  }
  function baixar() {
    const cel = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const l = doMes(mes).sort((a, b) => a.dia.localeCompare(b.dia));
    const linhas = [['Dia', 'O que foi', 'Tipo', 'Valor', 'Conta', 'Caderno'].map(cel).join(';')].concat(l.map(i =>
      [cel(i.dia.split('-').reverse().join('/')), cel(i.texto), cel(i.tipo === 'entrou' ? 'Entrou' : 'Saiu'), numero2(i.centavos / 100).replace(/\./g, ''), cel(i.conta), cel(i.caderno)].join(';')));
    const u = URL.createObjectURL(new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = el('a', { href: u, download: `caderno-${mes}${caderno ? '-' + semAcento(caderno).replace(/[^a-z0-9]+/g, '-') : ''}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 10000);
    avisar('Cópia baixada.');
  }

  /* ---------- navegação ---------- */
  function irPara(a) {
    aba = a;
    $$('[data-aba]').forEach(b => b.dataset.aba === a ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    ['caderno', 'folha', 'juros', 'resumo'].forEach(x => { $('#aba-' + x).hidden = x !== a; });
    desenhar();
    if (a === 'folha') Folha.abrir();
  }
  $$('[data-aba]').forEach(b => b.addEventListener('click', () => {
    irPara(b.dataset.aba);
    const topo = $('.papel').getBoundingClientRect().top + scrollY;
    scrollTo({ top: ['juros', 'folha'].includes(b.dataset.aba) && innerWidth < 960 ? topo : 0 });
  }));
  function trocarMes(n) {
    mes = andarMes(mes, n); escolhidos = [];
    // o dia da próxima anotação acompanha o mês aberto
    const ult = paraData(andarMes(mes, 1)); ult.setDate(0);
    $('#dia').value = mes === hoje().slice(0, 7) ? hoje() : n < 0 || mes < hoje() ? iso(ult) : mes + '-01';
    desenhar();
  }
  $('#mes-ant').addEventListener('click', () => trocarMes(-1));
  $('#mes-prox').addEventListener('click', () => trocarMes(1));

  function desenhar() {
    desenharCartaz();
    desenharNuvem();
    $('#bt-desfazer').disabled = !historia.length;
    if (aba === 'caderno') { desenharCadernos(); desenharLista(); }
    if (aba === 'resumo') desenharResumo();
    desenharBandeja();
  }

  /* ---------- entrada e conta ---------- */
  let criando = false;
  function mostrarPorta() {
    const u = Dados.usuario(), id = u && u.id;
    if (id !== donoAtual) { // outra pessoa entrou: nada da anterior continua na tela
      donoAtual = id;
      historia = []; escolhidos = []; juntando = false; caderno = ''; ultimoTotal = null;
      mes = hoje().slice(0, 7); $('#dia').value = hoje();
      linha.value = ''; entendi.replaceChildren(); $('#recado').hidden = true;
      Object.keys(preenchido).forEach(k => delete preenchido[k]);
      $$('dialog[open]').forEach(d => d.close());
      $('#form-login').reset(); $('#form-senha').reset(); $('#aviso-login').textContent = '';
      if (window.Folha) Folha.trocar(id);
      if (u) { desenharTiposJuros(); desenharFormJuros(); irPara('caderno'); scrollTo(0, 0); }
    }
    $('#site').hidden = !u;
    $('#entrada').hidden = !!u;
    const v = $('#abertura');
    if (u) v.pause();
    else if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator.connection && navigator.connection.saveData)) {
      if (!v.src) v.src = 'img/abertura.mp4';
      v.play().catch(() => {});
    }
    return !!u;
  }
  Dados.ouvir(() => { if (mostrarPorta()) desenhar(); });

  $('#troca-login').addEventListener('click', () => {
    criando = !criando;
    $('#bt-login').textContent = criando ? 'Criar conta' : 'Entrar';
    $('#troca-login').textContent = criando ? 'Já tenho conta' : 'Ainda não tenho conta';
    $('#senha').autocomplete = criando ? 'new-password' : 'current-password';
    $('#dica-senha').hidden = !criando;
    $('#esqueci').hidden = criando;
    $('#aviso-login').textContent = '';
  });
  $('#ver-senha').addEventListener('click', e => {
    const s = $('#senha'), ver = s.type === 'password';
    s.type = ver ? 'text' : 'password';
    e.currentTarget.textContent = ver ? 'Esconder' : 'Mostrar';
    e.currentTarget.setAttribute('aria-pressed', ver);
  });
  $('#form-login').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('#email').value.trim(), senha = $('#senha').value, av = $('#aviso-login'), b = $('#bt-login');
    if (b.disabled) return;
    av.textContent = '';
    if (!/^\S+@\S+\.\S+$/.test(email)) { av.textContent = 'Confira o e-mail.'; $('#email').focus(); return; }
    if (!senha) { av.textContent = 'Escreva a senha.'; $('#senha').focus(); return; }
    if (criando && senha.length < 8) { av.textContent = 'A senha precisa ter pelo menos 8 letras ou números.'; $('#senha').focus(); return; }
    b.disabled = true;
    b.textContent = 'Um instante…';
    try {
      const r = criando ? await Dados.criarConta(email, senha) : await Dados.entrar(email, senha);
      if (r === 'confirmar') av.textContent = 'Conta criada. Abra o e-mail que enviamos para confirmar e depois entre.';
    } catch (x) { av.textContent = x.message; }
    b.disabled = false;
    b.textContent = criando ? 'Criar conta' : 'Entrar';
  });
  $('#bt-testar').addEventListener('click', () => Dados.testar());

  $('#bt-conta').addEventListener('click', () => {
    const nuvem = Dados.modo() === 'nuvem', u = Dados.usuario();
    $('#conta-email').textContent = nuvem ? u.email : 'Você está experimentando. As anotações ficam só neste aparelho.';
    $('#conta-usuario').value = nuvem ? u.email : '';
    $('#form-senha').hidden = !nuvem;
    $('#aviso-senha').textContent = '';
    $('#dlg-conta').showModal();
  });
  $('#form-senha').addEventListener('submit', async e => {
    e.preventDefault();
    const b = e.target.querySelector('.bt');
    if (b.disabled) return;
    b.disabled = true;
    try {
      await Dados.trocarSenha($('#nova-senha').value);
      e.target.reset(); $('#dlg-conta').close(); avisar('Senha trocada.');
    } catch (x) { $('#aviso-senha').textContent = x.message; }
    b.disabled = false;
  });
  async function sair() { Folha.esquecer(); await Dados.sair(); }
  $('#bt-sair').addEventListener('click', async () => {
    $('#dlg-conta').close();
    if (Dados.pendentes()) await Dados.sincronizar();
    await Folha.enviar();
    const n = Dados.pendentes() + Folha.pendentes();
    if (n) certeza('Sair mesmo assim?', `${n} ${n === 1 ? 'mudança ainda não foi enviada e será perdida' : 'mudanças ainda não foram enviadas e serão perdidas'}. Se puder, espere a internet voltar.`, 'Sair e perder', sair);
    else sair();
  });

  /* ---------- geral ---------- */
  $('#bt-desfazer').addEventListener('click', desfazer);
  $('#recado button').addEventListener('click', desfazer);
  $('#certeza-sim').addEventListener('click', () => { $('#dlg-certeza').close(); const f = aoConfirmar; aoConfirmar = null; if (f) f(); });
  $$('[data-fechar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  const nome = (window.CONFIG && CONFIG.nome) || 'Caderno';
  document.title = nome;
  $$('[data-nome]').forEach(e => { e.textContent = nome; });

  window.Tela = { $, el, reais, avisar, certeza, levarParaLinha, novoId }; // usado por folha.js

  const modo = Dados.modo();
  $('#form-login').hidden = modo !== 'nuvem';
  $('#sem-login').hidden = modo === 'nuvem';
  if (modo === 'secreta') {
    $('#texto-sem-login').textContent = 'A chave colocada no arquivo config.js é a secreta e não pode ficar no site. Troque pela chave publicável (sb_publishable_…).';
    $('#bt-testar').hidden = true;
  }
  Dados.iniciar();
  if (mostrarPorta()) desenhar();
  else if (location.hash === '#criar') $('#troca-login').click(); // link de convite: abre já em "Criar conta"

  // o site ficou aberto de um dia para o outro
  let diaVisto = hoje();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || hoje() === diaVisto) return;
    if ($('#dia').value === diaVisto) $('#dia').value = hoje();
    if (mes === diaVisto.slice(0, 7)) mes = hoje().slice(0, 7);
    diaVisto = hoje();
    if (Dados.usuario()) desenhar();
  });
})();
