// Gyors kliens-oldali jelszóellenőrzés (KONKRÉT jelszó: UnknownBago2025)
// Figyelem: ez kliens-oldali megoldás — a jelszó forrásból olvasható!
// Ha komoly védelmet szeretnél, kérd meg, hogy szerver-oldali auth-ot készítsek.

(function () {
  const CORRECT_PASSWORD = 'UnknownBago2025'; // a kért jelszó
  const overlay = document.getElementById('loginOverlay');
  const loginBtn = document.getElementById('loginBtn');
  const passInput = document.getElementById('passInput');
  const loginMsg = document.getElementById('loginMsg');
  const appContainer = document.getElementById('appContainer');

  // Ha a sessionStorage-ban már van success flag, engedjük be automatikusan
  if (sessionStorage.getItem('tempmail_auth') === '1') {
    unlock();
  }

  loginBtn.addEventListener('click', tryLogin);
  passInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') tryLogin();
  });

  function tryLogin() {
    const v = (passInput.value || '').trim();
    if (!v) {
      showMsg('Adj meg egy jelszót.', true);
      return;
    }
    if (v === CORRECT_PASSWORD) {
      // siker
      sessionStorage.setItem('tempmail_auth', '1');
      unlock();
    } else {
      showMsg('Hibás jelszó. Próbáld újra.', true);
      passInput.value = '';
      passInput.focus();
    }
  }

  function showMsg(text, isError) {
    loginMsg.textContent = text;
    loginMsg.style.color = isError ? '#ff8b8b' : '#9ae6b4';
  }

  function unlock() {
    // elrejti a overlayt és betölti a socket.io és a fő JS fájlt dinamikusan
    overlay.style.display = 'none';
    appContainer.setAttribute('aria-hidden', 'false');

    // Dynamically load socket.io client and main.js after auth to avoid early connections
    loadScript('/socket.io/socket.io.js', () => {
      loadScript('/public/js/main.js');
    });
  }

  function loadScript(src, cb) {
    const s = document.createElement('script');
    s.src = src;
    s.defer = true;
    s.onload = () => { if (typeof cb === 'function') cb(); };
    s.onerror = () => { console.error('Hiba betöltéskor:', src); };
    document.head.appendChild(s);
  }
})();