// Substituto do Google Identity Services SÓ para testes E2E (injetado via interceptação de rede).
// Simula o botão "Fazer login com o Google": pede um ID token ao servidor de teste para a
// identidade escolhida pelo teste (window.__TEST_IDENTITY) e chama o callback como o GIS real.
(function () {
  let cfg = null;
  window.google = {
    accounts: {
      id: {
        initialize(c) { cfg = c; },
        prompt() {},
        disableAutoSelect() {},
        renderButton(el) {
          const b = document.createElement('button');
          b.type = 'button';
          b.id = 'fake-google-btn';
          b.textContent = 'Fazer login com o Google';
          b.onclick = async () => {
            const who = window.__TEST_IDENTITY || {};
            const tok = await (await fetch('/__token?email=' + encodeURIComponent(who.email) + (who.sub ? '&sub=' + encodeURIComponent(who.sub) : ''))).text();
            cfg.callback({ credential: who.badToken ? 'token-invalido' : tok, select_by: 'btn' });
          };
          el.appendChild(b);
        }
      }
    }
  };
})();
