import { PARADAS, CAPITULOS } from '../data/passeio.js';

/**
 * ============================================================================
 *  MODO APRESENTACAO — Controle compacto de cenas com loop por angulo
 * ============================================================================
 *  Permite usar o passeio guiado como apresentacao ao vivo:
 *    - barra compacta no canto superior esquerdo e menu suspenso com todas as
 *      paradas de data/passeio.js (fecha sozinho ao escolher a cena);
 *    - loop automatico na cena atual (com corte suave e ressincronizacao de
 *      eventos) ate o apresentador avancar manualmente;
 *    - pausar, interromper para explorar com a camera livre e retomar no
 *      instante exato onde parou;
 *    - controle completo pelo teclado e pelo controle de Xbox;
 *    - oculta o minimapa e o botao "Cores" para manter a tela limpa.
 * ============================================================================
 */
export function criarApresentacao({ cena, passeio, planta, avisar, chamarVeiculo }) {
  const { tParada, tSai, em } = passeio.depurar;
  const totalCenas = Math.min(PARADAS.length, tParada.length);
  const nomeCena = (i) => PARADAS[i].titulo ?? PARADAS[i].nome;

  // Vistas para rolagem livre com LB/RB no controle: pontos iniciais de cada
  // cena do passeio (sem a vista de planta baixa no meio e sem duplicar a
  // panoramica final).
  const vistasLivres = Array.from({ length: totalCenas }, (_, i) => i)
    .filter((i) => !(i > 0 && PARADAS[i].tipo === 'ceu'));
  let vistaLivreIdx = -1;

  let cenaAtual = 0;
  let cursorMenu = 0;
  let loopNaCena = true;
  let menuAberto = false;
  let reiniciandoCiclo = false;
  let estavaAtivo = false;
  let estavaPausado = false;

  // Ponto salvo ao interromper a apresentacao para andar livremente com a camera
  let pontoSalvo = null;       // { cena, offset } | null
  let offsetPendente = 0;      // aplicado assim que irPara() pousar em t0 no escuro

  /* ---------------------------------------------------------- estilos */
  const style = document.createElement('style');
  style.textContent = `
    .ap-oculto-permanente { display: none !important; }

    #ap-bar {
      position: fixed; top: 12px; left: 12px; z-index: 45;
      display: inline-flex; align-items: center; gap: 3px;
      padding: 4px; border-radius: 10px;
      background: rgba(13,19,25,.84); backdrop-filter: blur(8px);
      border: 1px solid rgba(255,255,255,.14);
      box-shadow: 0 4px 16px rgba(0,0,0,.35);
      font-family: system-ui,"Segoe UI",sans-serif; color: #f1f5f9;
      user-select: none;
    }
    #ap-bar button {
      border: 0; background: transparent; color: #e2e8f0;
      border-radius: 7px; height: 28px; padding: 0 8px;
      font: 600 12px/1 system-ui,"Segoe UI",sans-serif;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
      transition: background .12s, color .12s;
    }
    #ap-bar button:hover { background: rgba(255,255,255,.12); color: #fff; }
    #ap-bar .ap-ico { width: 28px; padding: 0; justify-content: center; font-size: 13px; }
    #ap-bar .ap-loop.ativo, #ap-bar .ap-pausa.ativo {
      background: rgba(242,160,61,.20); color: #ffd28a;
    }
    #ap-bar .ap-retomar {
      background: rgba(242,160,61,.24); color: #ffd28a;
      border: 1px solid rgba(242,160,61,.45);
    }
    #ap-bar .ap-retomar:hover { background: rgba(242,160,61,.36); color: #fff; }
    #ap-bar .ap-atual { max-width: 175px; padding: 0 7px; }
    #ap-bar .ap-atual-txt {
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    #ap-bar .ap-dot {
      width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0;
      background: #64748b;
    }
    #ap-bar.ativo .ap-dot { background: #f2a03d; box-shadow: 0 0 6px #f2a03d; }
    #ap-bar .ap-sep {
      width: 1px; height: 16px; background: rgba(255,255,255,.12); margin: 0 1px;
    }

    #ap-menu {
      position: fixed; top: 52px; left: 12px; z-index: 46;
      width: 268px; max-height: min(62vh, 430px);
      display: none; flex-direction: column;
      background: rgba(13,19,25,.92); backdrop-filter: blur(10px);
      border: 1px solid rgba(255,255,255,.15); border-radius: 10px;
      box-shadow: 0 10px 30px rgba(0,0,0,.5);
      font-family: system-ui,"Segoe UI",sans-serif; color: #f1f5f9;
      overflow: hidden;
    }
    #ap-menu.aberto { display: flex; }
    .ap-menu-lista { flex: 1; overflow-y: auto; padding: 6px; }
    .ap-menu-lista::-webkit-scrollbar { width: 5px; }
    .ap-menu-lista::-webkit-scrollbar-thumb { background: rgba(255,255,255,.22); border-radius: 3px; }
    .ap-cap {
      font-size: 10px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase;
      color: #94a3b8; padding: 8px 6px 3px;
    }
    .ap-cap:first-child { padding-top: 2px; }
    .ap-item {
      width: 100%; text-align: left; border: 1px solid transparent; background: transparent;
      color: #e2e8f0; border-radius: 6px; padding: 5px 7px;
      font: 500 12.5px/1.25 system-ui,"Segoe UI",sans-serif;
      cursor: pointer; display: flex; align-items: center; gap: 7px;
      transition: background .1s, border-color .1s;
    }
    .ap-item:hover { background: rgba(255,255,255,.11); color: #fff; }
    .ap-item.foco { border-color: rgba(242,160,61,.75); background: rgba(255,255,255,.09); }
    .ap-item.ativa {
      background: rgba(242,160,61,.22); color: #ffd28a; font-weight: 600;
    }
    .ap-item-n {
      font-size: 10.5px; font-weight: 700; color: #f2a03d;
      min-width: 18px; text-align: right; opacity: .85;
    }
    .ap-item.ativa .ap-item-n { opacity: 1; }
    .ap-menu-rodape {
      padding: 5px 8px; border-top: 1px solid rgba(255,255,255,.1);
      font-size: 10.5px; color: #94a3b8; text-align: center;
    }

    #ap-qrs {
      position: fixed; top: 12px; right: 88px; z-index: 44;
      display: inline-flex; gap: 6px; align-items: center;
      padding: 5px 6px; border-radius: 10px;
      background: rgba(13,19,25,.82); backdrop-filter: blur(8px);
      border: 1px solid rgba(255,255,255,.14);
      box-shadow: 0 4px 16px rgba(0,0,0,.35);
      font-family: system-ui,"Segoe UI",sans-serif;
      cursor: pointer; transition: border-color .15s, transform .12s;
    }
    #ap-qrs:hover { border-color: rgba(242,160,61,.65); transform: scale(1.02); }
    .ap-qr {
      display: flex; flex-direction: column; align-items: center; gap: 3px;
      color: #e2e8f0;
    }
    .ap-qr svg {
      width: 56px; height: 56px; display: block; border-radius: 4px;
      shape-rendering: crispEdges;
    }
    .ap-qr span {
      font-size: 9.5px; font-weight: 700; letter-spacing: .02em; line-height: 1;
    }
    .ap-qr .ap-star { color: #f2a03d; }

    #ap-qr-modal {
      position: fixed; inset: 0; z-index: 80;
      display: none; align-items: center; justify-content: center;
      background: rgba(8,13,19,.78); backdrop-filter: blur(8px);
      font-family: system-ui,"Segoe UI",sans-serif; color: #f1f5f9;
      cursor: pointer;
    }
    #ap-qr-modal.aberto { display: flex; }
    .ap-qr-box {
      display: flex; flex-direction: column; align-items: center; gap: 18px;
      padding: 26px 32px 22px; border-radius: 16px;
      background: rgba(16,24,33,.96);
      border: 1px solid rgba(255,255,255,.16);
      box-shadow: 0 20px 60px rgba(0,0,0,.6);
      cursor: default;
    }
    .ap-qr-grid { display: flex; gap: 28px; flex-wrap: wrap; justify-content: center; }
    .ap-qr-big {
      display: flex; flex-direction: column; align-items: center; gap: 10px;
    }
    .ap-qr-big svg {
      width: min(260px, 36vw); height: min(260px, 36vw);
      display: block; border-radius: 10px; shape-rendering: crispEdges;
      box-shadow: 0 8px 24px rgba(0,0,0,.35);
    }
    .ap-qr-big strong { font-size: 17px; color: #fff; }
    .ap-qr-big small { font-size: 12.5px; color: #94a3b8; }
    .ap-qr-fechar {
      border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.08);
      color: #e2e8f0; border-radius: 8px; padding: 7px 18px;
      font: 600 12.5px/1 system-ui,"Segoe UI",sans-serif; cursor: pointer;
    }
    .ap-qr-fechar:hover { background: rgba(255,255,255,.16); color: #fff; }
    @media (max-width: 720px) { #ap-qrs { display: none; } }
  `;
  document.head.appendChild(style);

  /* ---------------------------------------------------------- limpeza UI */
  // Oculta o minimapa do passeio e o botao "Cores" para manter a tela limpa
  for (const el of [...document.body.children]) {
    if (el.tagName === 'CANVAS') el.classList.add('ap-oculto-permanente');
  }
  for (const btn of document.querySelectorAll('button')) {
    if (/^\s*Cores/i.test(btn.textContent || '')) btn.classList.add('ap-oculto-permanente');
  }

  /* ---------------------------------------------------------- DOM */
  const bar = document.createElement('div');
  bar.id = 'ap-bar';
  bar.innerHTML = `
    <button class="ap-ico" data-acao="anterior" title="Cena anterior (← / LB)">◀</button>
    <button class="ap-atual" data-acao="menu" title="Escolher cena (Tab / X)">
      <span class="ap-dot"></span>
      <span class="ap-atual-txt" data-rotulo>Cenas (${totalCenas})</span>
      <span style="opacity:.65;font-size:10px">▾</span>
    </button>
    <button class="ap-ico" data-acao="proxima" title="Próxima cena (→ / RB)">▶</button>
    <span class="ap-sep"></span>
    <button class="ap-ico ap-pausa" data-acao="pausar" title="Pausar / Retomar cena (Espaço / A)" style="display:none">⏸</button>
    <button class="ap-ico ap-loop ativo" data-acao="loop" title="Loop automático na cena atual (L / Y)">↻</button>
    <button data-acao="livre" title="Interromper para explorar livremente com a câmera (Esc / B)" style="display:none">Livre</button>
    <button class="ap-retomar" data-acao="retomar" title="Voltar exatamente para a cena onde parou (G / View)" style="display:none">↩ Retomar</button>
  `;
  document.body.appendChild(bar);

  const menu = document.createElement('div');
  menu.id = 'ap-menu';
  menu.innerHTML = `
    <div class="ap-menu-lista" data-lista></div>
    <div class="ap-menu-rodape">Clique ou A: ir em loop · Esc/B: câmera livre · G/View: retomar</div>
  `;
  document.body.appendChild(menu);

  // Dois QR codes compactos ao lado da bussola (SVG inline, funciona offline);
  // clicar amplia ambos lado a lado no centro da tela para facilitar a leitura.
  const SVG_MAQUETE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 37 37"><path fill="#fff" d="M0 0h37v37h-37z"/><path stroke="#0d1319" d="M2 2.5h7m2 0h3m2 0h2m2 0h3m2 0h1m2 0h7m-33 1h1m5 0h1m1 0h2m2 0h2m1 0h1m1 0h1m1 0h6m1 0h1m5 0h1m-33 1h1m1 0h3m1 0h1m2 0h1m2 0h1m2 0h1m2 0h2m3 0h2m1 0h1m1 0h3m1 0h1m-33 1h1m1 0h3m1 0h1m2 0h2m2 0h1m4 0h3m1 0h3m1 0h1m1 0h3m1 0h1m-33 1h1m1 0h3m1 0h1m1 0h1m2 0h1m1 0h1m3 0h2m4 0h1m2 0h1m1 0h3m1 0h1m-33 1h1m5 0h1m5 0h2m4 0h6m2 0h1m5 0h1m-33 1h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7m-23 1h2m1 0h2m1 0h2m1 0h3m1 0h2m-25 1h1m1 0h1m1 0h1m1 0h1m3 0h4m1 0h3m1 0h3m6 0h1m2 0h1m-31 1h1m5 0h1m1 0h1m1 0h2m7 0h2m2 0h4m3 0h2m-33 1h2m2 0h5m1 0h1m2 0h1m2 0h1m3 0h3m4 0h1m2 0h3m-33 1h2m5 0h1m1 0h4m4 0h1m2 0h7m1 0h1m2 0h1m-32 1h4m1 0h4m1 0h1m1 0h1m3 0h2m1 0h3m2 0h3m2 0h1m1 0h2m-31 1h4m1 0h2m2 0h1m3 0h1m1 0h1m4 0h1m1 0h1m1 0h1m2 0h2m1 0h1m-33 1h1m1 0h5m2 0h1m6 0h2m2 0h2m2 0h2m4 0h3m-33 1h2m1 0h3m1 0h5m2 0h2m1 0h6m1 0h1m1 0h1m1 0h1m2 0h1m-31 1h1m4 0h1m2 0h1m3 0h2m1 0h2m1 0h3m1 0h1m1 0h2m2 0h1m-30 1h3m1 0h2m2 0h1m1 0h2m1 0h2m1 0h2m2 0h2m2 0h4m-28 1h1m2 0h1m2 0h1m5 0h1m1 0h1m3 0h1m7 0h1m3 0h3m-33 1h3m1 0h1m2 0h1m1 0h1m1 0h2m1 0h6m1 0h1m2 0h1m1 0h3m3 0h1m-28 1h5m1 0h2m1 0h1m1 0h2m1 0h3m2 0h1m1 0h1m2 0h1m1 0h1m-27 1h1m3 0h3m2 0h2m4 0h3m1 0h4m1 0h1m1 0h2m-33 1h1m1 0h2m1 0h3m1 0h1m2 0h2m4 0h1m2 0h2m3 0h3m2 0h2m-32 1h1m2 0h1m2 0h5m1 0h2m1 0h4m1 0h3m7 0h2m-33 1h1m1 0h1m2 0h3m1 0h2m4 0h1m1 0h1m2 0h2m1 0h6m-21 1h2m1 0h2m1 0h1m1 0h1m1 0h1m1 0h2m1 0h2m3 0h2m1 0h2m-33 1h7m5 0h1m3 0h2m2 0h5m1 0h1m1 0h1m1 0h1m1 0h1m-33 1h1m5 0h1m2 0h2m3 0h2m1 0h1m1 0h3m2 0h1m3 0h1m3 0h1m-33 1h1m1 0h3m1 0h1m1 0h3m1 0h6m2 0h2m2 0h6m1 0h1m-32 1h1m1 0h3m1 0h1m3 0h1m2 0h2m2 0h2m1 0h1m7 0h1m3 0h1m-33 1h1m1 0h3m1 0h1m1 0h2m2 0h1m1 0h1m1 0h1m4 0h1m1 0h3m2 0h3m1 0h1m-33 1h1m5 0h1m2 0h1m1 0h2m1 0h4m1 0h1m1 0h3m2 0h1m1 0h1m2 0h1m-32 1h7m1 0h3m1 0h1m1 0h1m1 0h2m1 0h3m1 0h4m1 0h1m2 0h2"/></svg>';
  const SVG_REPO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 37 37"><path fill="#fff" d="M0 0h37v37h-37z"/><path stroke="#0d1319" d="M2 2.5h7m1 0h1m2 0h1m4 0h6m1 0h1m2 0h7m-33 1h1m5 0h1m1 0h1m1 0h3m1 0h1m2 0h2m3 0h3m1 0h1m5 0h1m-33 1h1m1 0h3m1 0h1m6 0h2m3 0h3m1 0h1m1 0h1m1 0h1m1 0h3m1 0h1m-33 1h1m1 0h3m1 0h1m1 0h4m3 0h1m6 0h1m1 0h1m1 0h1m1 0h3m1 0h1m-33 1h1m1 0h3m1 0h1m2 0h1m3 0h1m2 0h5m1 0h1m1 0h1m1 0h1m1 0h3m1 0h1m-33 1h1m5 0h1m6 0h1m1 0h5m1 0h2m3 0h1m5 0h1m-33 1h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7m-25 1h3m1 0h1m2 0h4m5 0h1m-25 1h1m1 0h2m1 0h3m1 0h1m2 0h1m1 0h5m1 0h5m1 0h1m2 0h1m1 0h2m-31 1h4m2 0h3m1 0h2m2 0h1m2 0h3m1 0h1m2 0h2m1 0h3m-32 1h2m4 0h1m2 0h5m2 0h2m4 0h2m1 0h1m1 0h3m1 0h2m-30 1h3m3 0h1m2 0h1m2 0h1m3 0h1m5 0h3m1 0h1m2 0h1m-32 1h2m1 0h1m1 0h4m4 0h1m2 0h1m4 0h4m1 0h3m1 0h2m-31 1h2m1 0h1m1 0h3m4 0h1m2 0h1m1 0h1m1 0h2m1 0h1m6 0h1m-32 1h1m1 0h1m2 0h2m1 0h1m1 0h4m2 0h1m1 0h4m2 0h1m1 0h3m-29 1h1m4 0h1m1 0h5m1 0h3m5 0h1m2 0h3m2 0h2m-30 1h1m1 0h2m1 0h1m2 0h2m2 0h1m4 0h1m1 0h3m2 0h2m1 0h3m-31 1h4m1 0h1m1 0h2m2 0h3m1 0h1m1 0h4m1 0h5m1 0h2m1 0h2m-33 1h1m1 0h1m1 0h3m2 0h1m3 0h4m3 0h1m3 0h1m1 0h3m1 0h1m-30 1h3m1 0h1m1 0h1m2 0h3m1 0h2m1 0h1m1 0h1m2 0h3m3 0h1m2 0h1m-32 1h3m1 0h1m1 0h2m2 0h1m2 0h1m2 0h3m2 0h1m7 0h2m-31 1h2m1 0h2m2 0h1m4 0h1m2 0h1m2 0h5m2 0h2m5 0h1m-31 1h2m2 0h2m2 0h1m2 0h1m7 0h1m1 0h5m1 0h1m1 0h2m-32 1h1m1 0h1m1 0h1m1 0h1m2 0h1m1 0h1m1 0h1m3 0h2m4 0h1m1 0h4m1 0h2m-33 1h1m2 0h2m1 0h2m2 0h6m1 0h1m1 0h1m2 0h8m2 0h1m-25 1h2m1 0h2m3 0h5m3 0h1m3 0h2m-30 1h7m1 0h1m3 0h1m6 0h2m2 0h2m1 0h1m1 0h1m-29 1h1m5 0h1m1 0h1m1 0h5m1 0h1m3 0h2m1 0h2m3 0h3m1 0h1m-33 1h1m1 0h3m1 0h1m2 0h2m4 0h2m1 0h11m1 0h2m-32 1h1m1 0h3m1 0h1m1 0h2m3 0h1m1 0h1m4 0h2m1 0h1m3 0h1m4 0h1m-33 1h1m1 0h3m1 0h1m1 0h1m1 0h1m1 0h4m6 0h1m3 0h2m-28 1h1m5 0h1m2 0h1m3 0h1m1 0h3m1 0h2m1 0h3m1 0h3m3 0h1m-33 1h7m1 0h1m1 0h2m2 0h6m1 0h1m4 0h1m1 0h1m1 0h1"/></svg>';

  const qrs = document.createElement('div');
  qrs.id = 'ap-qrs';
  qrs.title = 'Clique para ampliar os QR codes';
  qrs.innerHTML = `
    <div class="ap-qr">${SVG_MAQUETE}<span>Maquete 3D</span></div>
    <div class="ap-qr">${SVG_REPO}<span>GitHub <span class="ap-star">★</span></span></div>
  `;
  document.body.appendChild(qrs);

  const qrModal = document.createElement('div');
  qrModal.id = 'ap-qr-modal';
  qrModal.innerHTML = `
    <div class="ap-qr-box">
      <div class="ap-qr-grid">
        <div class="ap-qr-big">
          ${SVG_MAQUETE}
          <strong>Maquete 3D</strong>
          <small>Abra e explore no celular</small>
        </div>
        <div class="ap-qr-big">
          ${SVG_REPO}
          <strong>Repositório GitHub <span class="ap-star">★</span></strong>
          <small>Deixe uma estrela no projeto</small>
        </div>
      </div>
      <button class="ap-qr-fechar" type="button">Fechar (Esc)</button>
    </div>
  `;
  document.body.appendChild(qrModal);

  const abrirQrModal = (v) => qrModal.classList.toggle('aberto', v);
  qrs.onclick = (e) => { e.stopPropagation(); abrirQrModal(true); };
  qrModal.onclick = (e) => { if (e.target === qrModal) abrirQrModal(false); };
  qrModal.querySelector('.ap-qr-fechar').onclick = () => abrirQrModal(false);

  const rotuloEl = bar.querySelector('[data-rotulo]');
  const btnPausar = bar.querySelector('[data-acao="pausar"]');
  const btnLoop = bar.querySelector('[data-acao="loop"]');
  const btnLivre = bar.querySelector('[data-acao="livre"]');
  const btnRetomar = bar.querySelector('[data-acao="retomar"]');
  const listaEl = menu.querySelector('[data-lista]');

  const botoesCena = [];
  let capAnt = -1;
  for (let i = 0; i < totalCenas; i++) {
    const par = PARADAS[i];
    if (par.cap !== capAnt) {
      capAnt = par.cap;
      const h = document.createElement('div');
      h.className = 'ap-cap';
      h.textContent = `${par.cap + 1} · ${CAPITULOS[par.cap]}`;
      listaEl.appendChild(h);
    }
    const b = document.createElement('button');
    b.className = 'ap-item';
    b.dataset.idx = String(i);
    b.innerHTML = `<span class="ap-item-n">${String(i + 1).padStart(2, '0')}</span><span>${nomeCena(i)}</span>`;
    b.onclick = () => {
      irParaCena(i);
      definirMenu(false);
    };
    listaEl.appendChild(b);
    botoesCena.push(b);
  }

  /* ---------------------------------------------------------- logica */
  function definirMenu(aberto) {
    menuAberto = aberto;
    menu.classList.toggle('aberto', aberto);
    if (aberto) {
      cursorMenu = cenaAtual;
      atualizarFocoMenu();
    }
  }

  function atualizarFocoMenu() {
    botoesCena.forEach((b, i) => b.classList.toggle('foco', menuAberto && i === cursorMenu));
    if (menuAberto && botoesCena[cursorMenu]) {
      botoesCena[cursorMenu].scrollIntoView({ block: 'nearest' });
    }
  }

  function moverCursorMenu(delta) {
    cursorMenu = (((cursorMenu + delta) % totalCenas) + totalCenas) % totalCenas;
    atualizarFocoMenu();
  }

  function atualizarUI() {
    bar.classList.toggle('ativo', passeio.ativo);
    btnPausar.style.display = passeio.ativo ? 'inline-flex' : 'none';
    btnLivre.style.display = passeio.ativo ? 'inline-flex' : 'none';
    btnRetomar.style.display = !passeio.ativo && pontoSalvo ? 'inline-flex' : 'none';
    if (pontoSalvo) {
      btnRetomar.textContent = `↩ Retomar ${pontoSalvo.cena + 1}/${totalCenas}`;
    }
    btnPausar.classList.toggle('ativo', passeio.ativo && passeio.pausado);
    btnPausar.textContent = passeio.pausado ? '▶' : '⏸';
    btnLoop.classList.toggle('ativo', loopNaCena);
    btnLoop.title = loopNaCena
      ? 'Loop na cena: ATIVADO (clique, L ou Y para contínuo)'
      : 'Modo contínuo (clique, L ou Y para loop na cena)';
    rotuloEl.textContent = passeio.ativo
      ? `${cenaAtual + 1}/${totalCenas} · ${nomeCena(cenaAtual)}`
      : `Cenas (${totalCenas})`;
    botoesCena.forEach((b, i) => b.classList.toggle('ativa', passeio.ativo && i === cenaAtual));
  }

  function irParaCena(i, offset = 0) {
    const alvo = (((i % totalCenas) + totalCenas) % totalCenas);
    cenaAtual = alvo;
    cursorMenu = alvo;
    reiniciandoCiclo = false;
    offsetPendente = Math.max(0, offset);
    if (!passeio.ativo) passeio.comecar();
    if (passeio.pausado) passeio.pausar(false);
    passeio.irPara(alvo);
    atualizarUI();
  }

  function alternarPausa() {
    if (!passeio.ativo) return;
    passeio.pausar();
    atualizarUI();
  }

  function alternarLoop() {
    loopNaCena = !loopNaCena;
    reiniciandoCiclo = false;
    atualizarUI();
  }

  /** Interrompe a cena atual, guarda cena + instante e libera a camera. */
  function interromperParaLivre() {
    if (!passeio.ativo) return;
    const t0 = tParada[cenaAtual];
    const t1 = tSai[cenaAtual];
    const dur = Math.max(0.5, t1 - t0);
    const offset = Math.max(0, Math.min(dur - 0.6, passeio.tempo - t0));
    pontoSalvo = { cena: cenaAtual, offset };
    offsetPendente = 0;
    definirMenu(false);
    passeio.parar();
    atualizarUI();
  }

  /** Retoma exatamente da cena e instante salvos (ou inicia na cena atual). */
  function retomarDeOndeParou() {
    if (pontoSalvo) {
      const { cena: c, offset } = pontoSalvo;
      pontoSalvo = null;
      irParaCena(c, offset);
    } else {
      irParaCena(cenaAtual, 0);
    }
  }

  /* ---------------------------------------------------------- eventos UI */
  bar.querySelector('[data-acao="menu"]').onclick = (e) => {
    e.stopPropagation();
    definirMenu(!menuAberto);
  };
  bar.querySelector('[data-acao="anterior"]').onclick = () => irParaCena(cenaAtual - 1);
  bar.querySelector('[data-acao="proxima"]').onclick = () => irParaCena(cenaAtual + 1);
  btnPausar.onclick = alternarPausa;
  btnLoop.onclick = alternarLoop;
  btnLivre.onclick = interromperParaLivre;
  btnRetomar.onclick = retomarDeOndeParou;

  document.addEventListener('pointerdown', (e) => {
    if (menuAberto && !menu.contains(e.target) && !bar.contains(e.target)) {
      definirMenu(false);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLInputElement) return;

    if (e.code === 'Escape' && qrModal.classList.contains('aberto')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      abrirQrModal(false);
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      definirMenu(!menuAberto);
      return;
    }
    if (menuAberto) {
      if (e.code === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); moverCursorMenu(1); return; }
      if (e.code === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); moverCursorMenu(-1); return; }
      if (e.code === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); irParaCena(cursorMenu); definirMenu(false); return; }
      if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); definirMenu(false); return; }
    }
    if (e.code === 'KeyG') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (passeio.ativo) interromperParaLivre();
      else retomarDeOndeParou();
      return;
    }
    if (!passeio.ativo) return;

    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      interromperParaLivre();
    } else if (e.code === 'ArrowRight' || e.code === 'PageDown') {
      e.preventDefault();
      e.stopImmediatePropagation();
      irParaCena(cenaAtual + 1);
    } else if (e.code === 'ArrowLeft' || e.code === 'PageUp') {
      e.preventDefault();
      e.stopImmediatePropagation();
      irParaCena(cenaAtual - 1);
    } else if (e.code === 'KeyL') {
      e.preventDefault();
      alternarLoop();
    } else if (e.code === 'Space') {
      setTimeout(atualizarUI, 0);
    }
  }, true);

  /** Voa em camera livre para o ponto inicial da vista k (rolagem LB/RB). */
  function irParaVistaLivre(passo) {
    if (planta?.ativa) planta.alternar();
    vistaLivreIdx = vistaLivreIdx < 0
      ? (passo > 0 ? 0 : vistasLivres.length - 1)
      : (((vistaLivreIdx + passo) % vistasLivres.length) + vistasLivres.length) % vistasLivres.length;
    const idx = vistasLivres[vistaLivreIdx];
    const { p, alvo } = em(tParada[idx]);
    cena.controls.voarPara(p, alvo);
    avisar?.(`${vistaLivreIdx + 1}/${vistasLivres.length} · ${nomeCena(idx)}`);
  }

  /* ---------------------------------------------------------- controle Xbox */
  // Envolve o handler do controle para comandar cenas, menu, pausa, loop e camera livre
  const origAoBotao = cena.controls.aoBotao;
  cena.controls.aoBotao = (b) => {
    if (menuAberto) {
      if (b === 'cima') { moverCursorMenu(-1); return; }
      if (b === 'baixo') { moverCursorMenu(1); return; }
      if (b === 'A') { irParaCena(cursorMenu); definirMenu(false); return; }
      if (b === 'B' || b === 'X') { definirMenu(false); return; }
    }
    if (b === 'view') {
      if (passeio.ativo) interromperParaLivre();
      else retomarDeOndeParou();
      return;
    }
    // D-pad aciona a chegada imediata dos veiculos (menu fechado):
    // esquerda = Tanque, direita = Bau, baixo = Onibus
    if (chamarVeiculo) {
      if (b === 'esquerda') { chamarVeiculo('tanque'); return; }
      if (b === 'direita') { chamarVeiculo('bau'); return; }
      if (b === 'baixo') { chamarVeiculo('onibus'); return; }
    }
    if (passeio.ativo) {
      if (b === 'LB') { irParaCena(cenaAtual - 1); return; }
      if (b === 'RB') { irParaCena(cenaAtual + 1); return; }
      if (b === 'A') { alternarPausa(); return; }
      if (b === 'B') { interromperParaLivre(); return; }
      if (b === 'X') { definirMenu(true); return; }
      if (b === 'Y') { alternarLoop(); return; }
    } else if ((b === 'RB' || (b === 'LB' && !cena.controls.andando))) {
      // Em camera livre, LB/RB percorrem os pontos iniciais das cenas (sem planta baixa)
      irParaVistaLivre(b === 'RB' ? 1 : -1);
      return;
    }
    if (origAoBotao) origAoBotao(b);
  };

  /* ---------------------------------------------------------- loop + retomada */
  const MARGEM_LOOP = 0.42;

  cena.antesDeRenderizar.push(() => {
    if (passeio.ativo !== estavaAtivo || passeio.pausado !== estavaPausado) {
      estavaAtivo = passeio.ativo;
      estavaPausado = passeio.pausado;
      atualizarUI();
    }
    if (!passeio.ativo) return;

    const t = passeio.tempo;
    const t0 = tParada[cenaAtual];
    const t1 = tSai[cenaAtual];

    // Aplica o offset salvo assim que irPara(cenaAtual) pousar em t0 (no escuro)
    if (offsetPendente > 0 && Math.abs(t - t0) < 0.35) {
      const avancar = offsetPendente;
      offsetPendente = 0;
      const passos = Math.max(1, Math.ceil(avancar / 0.25));
      const dtPasso = avancar / passos;
      for (let k = 0; k < passos; k++) passeio.inspecionar(dtPasso);
      return;
    }

    if (loopNaCena) {
      if (!reiniciandoCiclo && (t < t0 - 0.5 || t > t1 + 0.5)) {
        let nova = 0;
        for (let i = 0; i < totalCenas; i++) {
          if (t >= tParada[i] - 0.1) nova = i;
        }
        if (nova !== cenaAtual) {
          cenaAtual = nova;
          atualizarUI();
        }
      }
      const dur = Math.max(0.1, tSai[cenaAtual] - tParada[cenaAtual]);
      if (reiniciandoCiclo && t < tParada[cenaAtual] + Math.min(1.5, dur * 0.4)) {
        reiniciandoCiclo = false;
      }
      if (!reiniciandoCiclo && !passeio.pausado && t >= tSai[cenaAtual] - MARGEM_LOOP) {
        reiniciandoCiclo = true;
        passeio.irPara(cenaAtual);
      }
    } else {
      let atual = 0;
      for (let i = 0; i < totalCenas; i++) {
        if (t >= tParada[i] - 0.1) atual = i;
      }
      if (atual !== cenaAtual) {
        cenaAtual = atual;
        atualizarUI();
      }
    }
  });

  atualizarUI();

  return {
    irParaCena,
    interromperParaLivre,
    retomarDeOndeParou,
    get cenaAtual() { return cenaAtual; },
    get pontoSalvo() { return pontoSalvo; },
    get loopNaCena() { return loopNaCena; },
    set loopNaCena(v) { loopNaCena = !!v; reiniciandoCiclo = false; atualizarUI(); },
    get menuAberto() { return menuAberto; },
    set menuAberto(v) { definirMenu(!!v); },
  };
}
