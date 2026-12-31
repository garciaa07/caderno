/* Login e anotações. Guarda primeiro no aparelho e envia ao Supabase em seguida,
   então uma queda de internet com o site aberto não perde nada. */
(function () {
  'use strict';

  const C = window.CONFIG || {};
  const URL_BASE = (C.supabaseUrl || '').trim().replace(/\/+$/, '');
  const CHAVE = (C.supabaseKey || '').trim();
  const K_SESSAO = 'caderno:sessao', K_DADOS = 'caderno:dados:';
  const PAGINA = 1000;

  const ouvintes = new Set();
  let sessao = null, uid = null, itens = {}, fila = {}, estado = 'ok', rodando = null, deNovo = false;

  class Falha extends Error {
    constructor(msg, tipo) { super(msg); this.tipo = tipo; }
  }

  const ler = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const gravar = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch (e) { throw new Falha('O aparelho está sem espaço para guardar.', 'espaco'); }
  };
  const avisar = () => ouvintes.forEach(f => f());
  const mudarEstado = e => { if (estado !== e) { estado = e; avisar(); } };

  function chaveSecreta() {
    if (/^sb_secret_/.test(CHAVE)) return true;
    try { return JSON.parse(atob(CHAVE.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; }
    catch (e) { return false; }
  }

  /* ---------- conversa com o Supabase ---------- */
  async function pedir(caminho, { metodo = 'GET', corpo, token, cab } = {}) {
    let r;
    try {
      r = await fetch(URL_BASE + caminho, {
        method: metodo, cache: 'no-store',
        headers: Object.assign({ apikey: CHAVE }, corpo ? { 'Content-Type': 'application/json' } : {},
          token ? { Authorization: 'Bearer ' + token } : {}, cab || {}),
        body: corpo ? JSON.stringify(corpo) : undefined
      });
    } catch (e) { throw new Falha('Sem internet agora. Tente de novo em instantes.', 'rede'); }
    const txt = await r.text();
    let j = null;
    try { j = txt ? JSON.parse(txt) : null; } catch (e) { /* resposta sem JSON */ }
    if (!r.ok) {
      const f = new Falha(traduzir(j, r.status), r.status >= 500 && !/database error/i.test(txt) ? 'rede' : 'servidor');
      f.status = r.status;
      throw f;
    }
    return j;
  }

  function traduzir(j, status) {
    const cod = (j && (j.error_code || j.code)) || '', msg = String((j && (j.msg || j.message || j.error_description)) || '');
    const M = {
      invalid_credentials: 'E-mail ou senha não conferem.',
      user_already_exists: 'Esse e-mail já tem conta. Toque em "Entrar".',
      email_exists: 'Esse e-mail já tem conta. Toque em "Entrar".',
      weak_password: 'Essa senha é fraca. Use pelo menos 8 letras ou números.',
      email_not_confirmed: 'Falta confirmar o e-mail. Procure a mensagem na sua caixa de entrada.',
      signup_disabled: 'Novas contas estão fechadas. Fale com quem cuida do site.',
      email_address_invalid: 'Esse e-mail não parece certo. Confira.',
      validation_failed: 'Confira o e-mail e a senha.',
      same_password: 'A senha nova precisa ser diferente da atual.',
      over_request_rate_limit: 'Muitas tentativas. Espere um pouco e tente de novo.',
      over_email_send_rate_limit: 'O envio de e-mails chegou ao limite. Fale com quem cuida do site.'
    };
    if (M[cod]) return M[cod];
    if (/database error saving/i.test(msg)) return 'O site já tem o número máximo de contas. Fale com quem cuida dele.';
    if (status === 429) return M.over_request_rate_limit;
    return 'Algo deu errado (' + (cod || status) + '). Tente de novo.';
  }

  /* ---------- sessão ---------- */
  function guardarSessao(j) {
    sessao = {
      token: j.access_token, renova: j.refresh_token,
      vence: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600),
      id: j.user ? j.user.id : sessao.id, email: j.user ? j.user.email : sessao.email
    };
    gravar(K_SESSAO, sessao);
  }

  function perderSessao() {
    sessao = null; uid = null; itens = {}; fila = {};
    localStorage.removeItem(K_SESSAO);
    avisar();
  }

  let renovando = null;
  async function token(forcar) {
    const salva = ler(K_SESSAO); // outra aba pode ter renovado ou saído
    if (!salva) { perderSessao(); throw new Falha('Entre de novo para continuar.', 'sessao'); }
    if (salva.id !== uid) { trocarPara(salva); throw new Falha('A conta mudou em outra aba.', 'sessao'); }
    const mudou = !sessao || salva.token !== sessao.token;
    sessao = salva;
    if ((!forcar || mudou) && sessao.vence - Date.now() / 1000 > 60) return sessao.token;
    if (!renovando) {
      const dono = uid;
      renovando = pedir('/auth/v1/token?grant_type=refresh_token', { metodo: 'POST', corpo: { refresh_token: sessao.renova } })
        .then(j => { if (uid === dono) guardarSessao(j); return j.access_token; })
        .catch(e => {
          if (e.tipo !== 'rede' && e.status !== 429 && uid === dono) { perderSessao(); throw new Falha('Entre de novo para continuar.', 'sessao'); }
          throw e;
        })
        .finally(() => { renovando = null; });
    }
    return renovando;
  }

  async function comToken(caminho, op) {
    try { return await pedir(caminho, Object.assign({}, op, { token: await token() })); }
    catch (e) {
      if (e.status !== 401) throw e;
      return pedir(caminho, Object.assign({}, op, { token: await token(true) }));
    }
  }

  function abrir(id) {
    uid = id;
    const d = ler(K_DADOS + id) || {};
    itens = d.itens || {}; fila = d.fila || {};
  }
  function trocarPara(s) { sessao = s; abrir(s.id); avisar(); }
  const persistir = () => gravar(K_DADOS + uid, { itens, fila });

  /* ---------- envio e busca ---------- */
  const COLUNAS = ['id', 'texto', 'conta', 'centavos', 'tipo', 'caderno', 'dia', 'criado_em'];
  const linha = i => COLUNAS.reduce((o, c) => { o[c] = i[c]; return o; }, {});

  function sincronizar() {
    if (Dados.modo() !== 'nuvem' || !uid) return Promise.resolve();
    if (rodando) { deNovo = true; return rodando; }
    rodando = (async () => {
      const dono = uid;
      const meu = () => { if (uid !== dono) throw new Falha('', 'troca'); };
      try {
        do {
          deNovo = false;
          mudarEstado(Object.keys(fila).length ? 'enviando' : estado);
          const subir = Object.keys(fila).filter(id => fila[id].op === 'up');
          for (let k = 0; k < subir.length; k += 200) {
            const lote = subir.slice(k, k + 200).filter(id => fila[id] && fila[id].op === 'up');
            const versao = lote.map(id => fila[id].v);
            if (!lote.length) continue;
            await comToken('/rest/v1/anotacoes?on_conflict=id', {
              metodo: 'POST', corpo: lote.map(id => linha(itens[id])),
              cab: { Prefer: 'resolution=merge-duplicates,return=minimal' }
            });
            meu();
            lote.forEach((id, n) => { if (fila[id] && fila[id].v === versao[n]) delete fila[id]; });
            persistir();
          }
          const tirar = Object.keys(fila).filter(id => fila[id].op === 'del');
          for (let k = 0; k < tirar.length; k += 100) {
            const lote = tirar.slice(k, k + 100);
            const versao = lote.map(id => fila[id] && fila[id].v);
            await comToken('/rest/v1/anotacoes?id=in.(' + lote.join(',') + ')', { metodo: 'DELETE', cab: { Prefer: 'return=minimal' } });
            meu();
            lote.forEach((id, n) => { if (fila[id] && fila[id].v === versao[n]) delete fila[id]; });
            persistir();
          }
          const novos = {};
          for (let ini = 0; ; ini += PAGINA) {
            const p = await comToken('/rest/v1/anotacoes?select=' + COLUNAS.join(',') + '&order=id&limit=' + PAGINA + '&offset=' + ini);
            meu();
            p.forEach(x => { novos[x.id] = x; });
            if (p.length < PAGINA) break;
          }
          // o que ainda não foi enviado vale mais do que o que veio
          Object.keys(fila).forEach(id => { if (fila[id].op === 'up') novos[id] = itens[id]; else delete novos[id]; });
          itens = novos;
          persistir();
          avisar();
        } while (deNovo);
        mudarEstado('ok');
      } catch (e) {
        if (e.tipo === 'rede') mudarEstado('offline');
        else if (e.tipo !== 'sessao' && e.tipo !== 'troca') { console.error(e); mudarEstado('erro'); }
      } finally { rodando = null; }
    })();
    return rodando;
  }

  let relogio = 0;
  const novaVersao = () => Date.now() + '-' + (++relogio);

  const Dados = {
    modo: () => (URL_BASE && CHAVE ? (chaveSecreta() ? 'secreta' : 'nuvem') : 'teste'),
    ouvir: f => ouvintes.add(f),
    estado: () => estado,
    pendentes: () => Object.keys(fila).length,
    usuario: () => (uid ? { id: uid, email: sessao ? sessao.email : '' } : null),
    lista: () => Object.values(itens),
    item: id => itens[id],
    sincronizar,
    nuvem: comToken, // usado por folha.js

    iniciar() {
      const s = ler(K_SESSAO);
      if (Dados.modo() === 'nuvem' && s && s.id) { sessao = s; abrir(s.id); sincronizar(); }
      return Dados.usuario();
    },
    testar() { abrir('teste'); avisar(); },

    async entrar(email, senha) {
      const j = await pedir('/auth/v1/token?grant_type=password', { metodo: 'POST', corpo: { email, password: senha } });
      guardarSessao(j); abrir(j.user.id); avisar(); sincronizar();
    },
    async criarConta(email, senha) {
      const j = await pedir('/auth/v1/signup', { metodo: 'POST', corpo: { email, password: senha } });
      if (!j.access_token) return 'confirmar';
      guardarSessao(j); abrir(j.user.id); avisar(); sincronizar();
      return 'pronto';
    },
    async trocarSenha(senha) { await comToken('/auth/v1/user', { metodo: 'PUT', corpo: { password: senha } }); },
    async sair() {
      const id = uid;
      if (Dados.modo() === 'nuvem') {
        try { await pedir('/auth/v1/logout?scope=local', { metodo: 'POST', token: await token() }); } catch (e) { /* sai do aparelho mesmo sem internet */ }
        if (id) localStorage.removeItem(K_DADOS + id); // não deixa anotações em aparelho emprestado
      }
      perderSessao();
    },

    // mudancas: [{id, item}]; item nulo apaga. Devolve o que havia antes, para o Desfazer.
    aplicar(mudancas) {
      const itensAntes = Object.assign({}, itens), filaAntes = Object.assign({}, fila);
      const antes = mudancas.map(m => ({ id: m.id, item: itens[m.id] || null }));
      mudancas.forEach(m => {
        if (m.item) itens[m.id] = m.item; else delete itens[m.id];
        if (Dados.modo() === 'nuvem') fila[m.id] = { op: m.item ? 'up' : 'del', v: novaVersao() };
      });
      try { persistir(); } catch (e) { itens = itensAntes; fila = filaAntes; throw e; }
      avisar();
      sincronizar();
      return antes;
    }
  };

  addEventListener('online', sincronizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  setInterval(() => { if (!document.hidden && Object.keys(fila).length) sincronizar(); }, 30000);
  addEventListener('storage', e => {
    if (e.key === K_SESSAO) {
      const s = ler(K_SESSAO);
      if (!s && uid && uid !== 'teste') { sessao = null; uid = null; itens = {}; fila = {}; avisar(); }
      else if (s && s.id !== uid && uid !== 'teste') trocarPara(s);
      else if (s) sessao = s;
    } else if (uid && e.key === K_DADOS + uid && e.newValue) { abrir(uid); avisar(); }
  });

  window.Dados = Dados;
})();
