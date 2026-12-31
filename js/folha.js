/* Folha: página de caderno para digitar ou escrever com o dedo, sem correção nem soma automática.
   Guarda primeiro no aparelho e depois na conta (tabela folhas do Supabase). */
(function () {
  'use strict';
  const { $, el, reais, avisar, certeza, levarParaLinha, novoId } = window.Tela;
  const LINHAS = 14, MAX_LINHAS = 60, RISCO = 11; // RISCO: altura da linha em % da largura (igual ao CSS)
  const CORES = { azul: '#1d3f91', preta: '#1a1d1c', vermelha: '#b3261a' };

  let dono = null, folhas = [], fila = {}, relogio = 0, enviando = null, falhou = false, tEnviar = null, n = 0, modo = 'digitar', caneta = 'azul', tSalvar = null, virando = false;
  const pagina = $('#pagina'), texto = $('#folha-texto'), tela = $('#folha-tela'), ctx = tela.getContext('2d');
  const chave = () => 'caderno:folhas:' + dono;
  const atual = () => folhas[n];
  const nuvem = () => Dados.modo() === 'nuvem';
  const marcar = (id, op) => { if (nuvem()) fila[id] = { op, v: Date.now() + '-' + (++relogio) }; };
  const nova = () => ({ id: novoId(), texto: '', tracos: [], criada: new Date().toISOString() });
  const vazia = f => !f.texto.trim() && !f.tracos.length;

  /* ---------- guardar ---------- */
  function salvar() {
    clearTimeout(tSalvar); tSalvar = null;
    if (!dono) return true;
    try { localStorage.setItem(chave(), JSON.stringify({ folhas, fila })); situacao(); agendar(); return true; }
    catch (e) { $('#folha-guardada').textContent = 'Não consegui guardar'; avisar('O aparelho está sem espaço. Apague uma folha antiga.'); return false; }
  }
  function situacao() {
    $('#folha-guardada').textContent = !nuvem() ? 'Guardada neste aparelho'
      : !Object.keys(fila).length ? 'Guardada na sua conta' : falhou ? 'Guardada no aparelho. Envio para a sua conta depois.' : 'Guardando…';
  }
  function mudou() {
    marcar(atual().id, 'up');
    $('#folha-guardada').textContent = 'Guardando…';
    clearTimeout(tSalvar); tSalvar = setTimeout(salvar, 500);
  }
  addEventListener('pagehide', () => { if (tSalvar) salvar(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && tSalvar) salvar(); });

  /* ---------- conta (Supabase) ---------- */
  function agendar() {
    if (!nuvem() || !Object.keys(fila).length) return;
    clearTimeout(tEnviar); tEnviar = setTimeout(() => enviar(), 1200);
  }
  // envia o que mudou; com buscar, traz também o que veio de outros aparelhos
  function enviar(buscar) {
    if (!nuvem() || !dono) return Promise.resolve();
    if (enviando) return enviando.then(() => (buscar || Object.keys(fila).length ? enviar(buscar) : undefined));
    if (tSalvar) salvar();
    clearTimeout(tEnviar);
    if (!buscar && !Object.keys(fila).length) return Promise.resolve();
    const meu = dono;
    let deuCerto = false;
    enviando = (async () => {
      try {
        for (const id of Object.keys(fila)) {
          const x = fila[id], f = folhas.find(y => y.id === id);
          if (!x) continue;
          if (x.op === 'up' && f) {
            await Dados.nuvem('/rest/v1/folhas?on_conflict=id', { metodo: 'POST', corpo: [{ id, texto: f.texto, tracos: f.tracos, criada: f.criada }],
              cab: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
          } else await Dados.nuvem('/rest/v1/folhas?id=eq.' + id, { metodo: 'DELETE', cab: { Prefer: 'return=minimal' } });
          if (dono !== meu) return;
          if (fila[id] && fila[id].v === x.v) delete fila[id];
        }
        if (buscar) {
          const vieram = await Dados.nuvem('/rest/v1/folhas?select=id,texto,tracos,criada&order=criada&limit=1000');
          if (dono !== meu) return;
          juntar(vieram);
        }
        deuCerto = true;
      } catch (e) { if (e.tipo !== 'rede' && e.tipo !== 'sessao') console.error(e); }
      finally {
        enviando = null;
        if (dono === meu) {
          falhou = !deuCerto;
          try { localStorage.setItem(chave(), JSON.stringify({ folhas, fila })); } catch (e) { /* avisado ao salvar */ }
          situacao();
        }
      }
    })();
    return enviando;
  }
  function juntar(vieram) {
    if (riscando || virando) return; // não mexe na folha enquanto a pessoa escreve; a próxima busca resolve
    const aberta = atual(), antes = JSON.stringify([aberta.id, aberta.texto, aberta.tracos]), quantas = folhas.length;
    const l = vieram.filter(f => !fila[f.id]);
    folhas.forEach(f => { if ((fila[f.id] && fila[f.id].op === 'up') || (vazia(f) && f === aberta && !l.some(x => x.id === f.id))) l.push(f); });
    // a folha em branco criada sozinha dá lugar às que vieram da conta
    folhas = l.length > 1 && quantas === 1 && vazia(aberta) && document.activeElement !== texto ? l.filter(f => f !== aberta) : l;
    folhas.sort((a, b) => new Date(a.criada) - new Date(b.criada));
    if (!folhas.length) folhas = [nova()];
    const k = folhas.findIndex(f => f.id === aberta.id);
    n = k < 0 ? folhas.length - 1 : k;
    if ($('#aba-folha').hidden) return;
    if (JSON.stringify([atual().id, atual().texto, atual().tracos]) !== antes) mostrar(); else botoes();
  }
  addEventListener('online', () => enviar(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) enviar(true); });
  setInterval(() => { if (!document.hidden && Object.keys(fila).length) enviar(); }, 30000);

  /* ---------- desenho ---------- */
  function ajustar() {
    if (!pagina.clientWidth) return;
    // a folha cresce quando o texto passa do fim
    pagina.style.setProperty('--linhas', LINHAS);
    const risco = pagina.clientWidth * RISCO / 100;
    const doTexto = Math.ceil((texto.scrollHeight - 4) / risco);
    const doTraco = Math.ceil(atual().tracos.reduce((m, t) => { for (let i = 1; i < t.p.length; i += 2) if (t.p[i] > m) m = t.p[i]; return m; }, 0) / (RISCO * 10)) - 1;
    pagina.style.setProperty('--linhas', Math.min(MAX_LINHAS, Math.max(LINHAS, doTexto, doTraco)));
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(pagina.clientWidth * d), h = Math.round(pagina.clientHeight * d);
    if (tela.width !== w || tela.height !== h) { tela.width = w; tela.height = h; }
    pintar();
  }
  function traco(t) {
    const e = tela.width / 1000, p = t.p;
    ctx.strokeStyle = ctx.fillStyle = CORES[t.c] || CORES.azul;
    ctx.lineWidth = 6 * e; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    if (p.length < 4) { ctx.arc(p[0] * e, p[1] * e, 4 * e, 0, 7); ctx.fill(); return; }
    ctx.moveTo(p[0] * e, p[1] * e);
    for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i] * e, p[i + 1] * e, (p[i] + p[i + 2]) / 2 * e, (p[i + 1] + p[i + 3]) / 2 * e);
    ctx.lineTo(p[p.length - 2] * e, p[p.length - 1] * e);
    ctx.stroke();
  }
  function pintar() { ctx.clearRect(0, 0, tela.width, tela.height); atual().tracos.forEach(traco); }

  const dedos = new Map();
  let riscando = null, rolou = false;
  function ponto(e) {
    const r = tela.getBoundingClientRect(), k = 1000 / r.width;
    return [Math.round((e.clientX - r.left) * k), Math.round((e.clientY - r.top) * k)];
  }
  function apagarEm([x, y]) {
    const f = atual(), antes = f.tracos.length;
    f.tracos = f.tracos.filter(t => {
      for (let i = 0; i < t.p.length; i += 2) if (Math.hypot(t.p[i] - x, t.p[i + 1] - y) < 34) return false;
      return true;
    });
    if (f.tracos.length !== antes) { pintar(); botoes(); mudou(); }
  }
  tela.addEventListener('pointerdown', e => {
    if (modo !== 'caneta' || e.button) return;
    e.preventDefault();
    dedos.set(e.pointerId, e.clientY);
    try { tela.setPointerCapture(e.pointerId); } catch (x) { /* ponteiro já solto */ }
    if (dedos.size > 1) { riscando = null; rolou = true; pintar(); return; } // dois dedos rolam a página
    rolou = false;
    if (caneta === 'borracha') { apagarEm(ponto(e)); return; }
    riscando = { c: caneta, p: ponto(e) };
    traco(riscando);
  });
  tela.addEventListener('pointermove', e => {
    if (!dedos.has(e.pointerId)) return;
    if (dedos.size > 1) { scrollBy(0, (dedos.get(e.pointerId) - e.clientY) / dedos.size); dedos.set(e.pointerId, e.clientY); return; }
    dedos.set(e.pointerId, e.clientY);
    if (rolou) return;
    if (caneta === 'borracha') { apagarEm(ponto(e)); return; }
    if (!riscando) return;
    (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).concat(e).forEach(x => {
      const [a, b] = ponto(x), p = riscando.p;
      if (Math.hypot(a - p[p.length - 2], b - p[p.length - 1]) >= 4) p.push(a, b);
    });
    pintar(); traco(riscando);
  });
  function soltar(e) {
    if (!dedos.delete(e.pointerId) || !riscando || dedos.size) return;
    atual().tracos.push(riscando); riscando = null;
    if (JSON.stringify(atual().tracos).length > 700000) { atual().tracos.pop(); pintar(); avisar('Esta folha está cheia. Abra uma nova.'); return; }
    pintar(); botoes(); mudou();
  }
  tela.addEventListener('pointerup', soltar);
  tela.addEventListener('pointercancel', soltar);

  /* ---------- tela ---------- */
  function botoes() {
    const f = atual();
    $('#folha-num').textContent = 'Folha ' + (n + 1) + ' de ' + folhas.length;
    $('#folha-ant').disabled = n === 0;
    $('#folha-prox').disabled = n === folhas.length - 1;
    $('#folha-nova').disabled = vazia(f);
    $('#caneta-voltar').disabled = !f.tracos.length;
    document.querySelectorAll('[data-modo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.modo === modo));
    document.querySelectorAll('[data-caneta]').forEach(b => b.setAttribute('aria-pressed', b.dataset.caneta === caneta));
    $('#canetas').hidden = modo !== 'caneta';
    pagina.classList.toggle('com-caneta', modo === 'caneta');
    texto.readOnly = modo === 'caneta';
    texto.tabIndex = modo === 'caneta' ? -1 : 0;
  }
  function mostrar() {
    const f = atual();
    texto.value = f.texto;
    texto.placeholder = f.tracos.length || modo === 'caneta' ? '' : 'Toque aqui e escreva do seu jeito';
    $('#folha-data').textContent = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(f.criada));
    botoes();
    ajustar();
  }
  function copia() {
    const c = pagina.cloneNode(true), t = c.querySelector('canvas');
    c.removeAttribute('id'); c.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
    c.setAttribute('aria-hidden', 'true'); c.inert = true; c.classList.add('virando');
    c.querySelector('textarea').value = texto.value;
    t.getContext('2d').drawImage(tela, 0, 0);
    return c;
  }
  async function virar(destino) {
    if (virando || destino === n || !folhas[destino]) return;
    if (tSalvar) salvar();
    const frente = destino > n, parado = matchMedia('(prefers-reduced-motion: reduce)').matches || !pagina.animate;
    if (parado) { n = destino; mostrar(); return; }
    virando = true;
    const velha = copia();
    n = destino; mostrar();
    const pilha = pagina.parentNode, folha = frente ? velha : copia();
    if (!frente) pilha.append(velha);
    pilha.append(folha);
    const de = 'rotateY(0deg)', ate = 'rotateY(-125deg)';
    try {
      const a = folha.animate({ transform: frente ? [de, ate] : [ate, de], filter: ['brightness(1)', 'brightness(.82)', 'brightness(1)'] }, { duration: 620, easing: 'cubic-bezier(.45,.05,.3,1)' });
      await Promise.race([a.finished, new Promise(r => setTimeout(r, 900))]); // nunca fica presa no meio
    } catch (e) { /* animação interrompida */ }
    velha.remove(); folha.remove();
    virando = false;
  }

  texto.addEventListener('input', () => { atual().texto = texto.value; ajustar(); botoes(); mudou(); });
  $('#folha-ant').addEventListener('click', () => virar(n - 1));
  $('#folha-prox').addEventListener('click', () => virar(n + 1));
  $('#folha-nova').addEventListener('click', () => {
    if (virando) return;
    if (vazia(folhas[folhas.length - 1])) { virar(folhas.length - 1); return; }
    folhas.push(nova());
    if (!salvar()) { folhas.pop(); return; }
    virar(folhas.length - 1);
  });
  document.querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', () => {
    if (virando) return;
    modo = b.dataset.modo; texto.blur(); mostrar();
    if (modo === 'digitar') texto.focus({ preventScroll: true });
  }));
  document.querySelectorAll('[data-caneta]').forEach(b => b.addEventListener('click', () => { caneta = b.dataset.caneta; botoes(); }));
  $('#caneta-voltar').addEventListener('click', () => { atual().tracos.pop(); pintar(); botoes(); mudou(); });
  $('#folha-apagar').addEventListener('click', () => {
    if (virando) return;
    certeza('Apagar esta folha?', 'Tudo o que está escrito nela será apagado. Não dá para desfazer.', 'Apagar folha', () => {
      marcar(folhas[n].id, 'del');
      folhas.splice(n, 1);
      if (!folhas.length) folhas.push(nova());
      n = Math.min(n, folhas.length - 1);
      salvar(); mostrar(); avisar('Folha apagada.');
    });
  });

  /* ---------- somar a folha ---------- */
  $('#folha-somar').addEventListener('click', () => {
    if (virando) return;
    const boas = [], fora = [];
    atual().texto.split('\n').forEach(l => {
      if (!/\d/.test(l)) return;
      const r = Calc.interpretar(l);
      if (r.ok) boas.push({ l: l.trim(), v: r.valor, sim: true }); else fora.push(l.trim());
    });
    const lista = $('#soma-lista'), total = () => Calc.arred(boas.reduce((s, b) => s + (b.sim ? b.v : 0), 0));
    const ver = () => { $('#soma-total').textContent = reais(total()); $('#soma-levar').disabled = total() <= 0; };
    lista.replaceChildren(...boas.map(b => el('label', { classe: 'soma-linha' },
      el('input', { type: 'checkbox', checked: true, onchange: e => { b.sim = e.target.checked; ver(); } }),
      el('span', {}, b.l), el('b', {}, reais(b.v)))));
    $('#soma-dica').textContent = !boas.length
      ? 'Não encontrei valores digitados nesta folha. O que é escrito com a caneta não entra na soma.'
      : 'Desmarque o que não deve entrar.' + (atual().tracos.length ? ' O que foi escrito com a caneta não entra na soma.' : '');
    $('#soma-fora').textContent = fora.length ? 'Ficou de fora, porque não entendi: ' + fora.join('; ') + '.' : '';
    $('#soma-caixa').hidden = !boas.length;
    $('#soma-levar').hidden = !boas.length;
    $('#soma-levar').onclick = () => { const t = total(); $('#dlg-soma').close(); levarParaLinha('Soma da folha ' + Calc.numero(t)); };
    ver();
    $('#dlg-soma').showModal();
  });

  addEventListener('resize', () => { if (dono && !$('#aba-folha').hidden) ajustar(); });
  if (document.fonts) document.fonts.ready.then(() => { if (dono && !$('#aba-folha').hidden) ajustar(); });

  window.Folha = {
    // outra pessoa entrou ou saiu
    trocar(id) {
      if (tSalvar) salvar();
      clearTimeout(tEnviar);
      dono = id || null; n = 0; modo = 'digitar'; folhas = []; fila = {}; falhou = false; riscando = null;
      if (!dono) { texto.value = ''; ctx.clearRect(0, 0, tela.width, tela.height); return; }
      let g = null;
      try { g = JSON.parse(localStorage.getItem(chave())); } catch (e) { /* sem folhas */ }
      if (g) { folhas = Array.isArray(g) ? g : g.folhas || []; fila = g.fila || {}; }
      if (!folhas.length) folhas = [nova()];
      n = folhas.length - 1;
      enviar(true);
    },
    abrir() { situacao(); mostrar(); enviar(true); },
    enviar: () => enviar(),
    pendentes: () => Object.keys(fila).length,
    // ao sair, as folhas saem do aparelho e continuam na conta
    esquecer() {
      clearTimeout(tSalvar); tSalvar = null; clearTimeout(tEnviar);
      if (nuvem() && dono) { localStorage.removeItem(chave()); dono = null; folhas = [nova()]; fila = {}; n = 0; }
    }
  };
  if (Dados.usuario()) Folha.trocar(Dados.usuario().id);
})();
