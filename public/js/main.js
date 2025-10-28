// public/js/main.js - kliens logika (Socket.IO)
/*
  Megjegyzés: a szerver /api/message/:address/:messageId végpontján kérdezzük le a teljes üzenetet,
  a temp-mail.io válasza body_text és body_html mezőkben adja vissza a tartalmat.
*/

const socket = io();

const createBtn = document.getElementById('createBtn');
const addressesList = document.getElementById('addressesList');
const messagesArea = document.getElementById('messagesArea');
const statusSpan = document.getElementById('status');

let currentSelectedAddress = null;
let store = null;

function renderAddresses() {
  addressesList.innerHTML = '';
  if (!store || !store.addresses.length) {
    addressesList.innerHTML = '<li class="empty">Még nincs cím. Kattints az "Új ideiglenes cím létrehozása" gombra.</li>';
    return;
  }

  for (const addr of store.addresses.slice().reverse()) {
    const li = document.createElement('li');
    li.className = 'addressItem';

    const addrBtn = document.createElement('button');
    addrBtn.className = 'addrBtn';
    addrBtn.textContent = addr.address;
    addrBtn.title = 'Kattints az üzenetek megtekintéséhez';

    addrBtn.addEventListener('click', () => {
      currentSelectedAddress = addr;
      renderMessages(addr);
      document.querySelectorAll('.addrBtn').forEach(b => b.classList.remove('selected'));
      addrBtn.classList.add('selected');
    });

    const meta = document.createElement('div');
    meta.className = 'addrMeta';
    const created = new Date(addr.createdAt).toLocaleString();
    meta.textContent = `Létrehozva: ${created} • Üzenetek: ${addr.messages.length}`;

    li.appendChild(addrBtn);
    li.appendChild(meta);
    addressesList.appendChild(li);
  }
}

function renderMessages(addr) {
  messagesArea.innerHTML = '';
  const header = document.createElement('h3');
  header.textContent = `Üzenetek: ${addr.address}`;
  messagesArea.appendChild(header);

  if (!addr.messages.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Nincsenek üzenetek.';
    messagesArea.appendChild(empty);
    return;
  }

  for (const m of addr.messages) {
    const card = document.createElement('div');
    card.className = 'messageCard';

    const top = document.createElement('div');
    top.className = 'messageTop';
    const subj = document.createElement('strong');
    subj.textContent = m.subject || '(no subject)';
    const from = document.createElement('span');
    from.className = 'muted';
    from.textContent = ` — ${m.from || ''} • ${new Date(m.date).toLocaleString()}`;

    top.appendChild(subj);
    top.appendChild(from);

    const intro = document.createElement('p');
    intro.className = 'intro';
    intro.textContent = m.intro || (m.body_text ? m.body_text.slice(0, 200) : '');

    const viewBtn = document.createElement('button');
    viewBtn.className = 'viewBtn';
    viewBtn.textContent = 'Teljes megtekintése';
    viewBtn.addEventListener('click', () => {
      fetchFullMessage(addr.address, m.id);
    });

    card.appendChild(top);
    card.appendChild(intro);
    card.appendChild(viewBtn);
    messagesArea.appendChild(card);
  }
}

async function fetchFullMessage(address, messageId) {
  statusSpan.textContent = 'Üzenet betöltése...';
  try {
    const resp = await fetch(`/api/message/${encodeURIComponent(address)}/${encodeURIComponent(messageId)}`);
    if (!resp.ok) throw new Error('Hiba a lekérés során');
    const data = await resp.json();
    showMessageModal(data, address);
  } catch (err) {
    alert('Nem sikerült lekérni az üzenetet.');
    console.error(err);
  } finally {
    statusSpan.textContent = '';
  }
}

function showMessageModal(messageData, address) {
  const overlay = document.createElement('div');
  overlay.className = 'modalOverlay';
  const modal = document.createElement('div');
  modal.className = 'modal';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'modalClose';
  closeBtn.textContent = 'Bezár';
  closeBtn.addEventListener('click', () => document.body.removeChild(overlay));

  const title = document.createElement('h2');
  title.textContent = messageData.subject || '(no subject)';

  const meta = document.createElement('div');
  meta.className = 'muted';
  meta.textContent = `From: ${messageData.from || ''}  •  To: ${address}  •  ${new Date(messageData.created_at || messageData.date || Date.now()).toLocaleString()}`;

  const bodyDiv = document.createElement('div');
  bodyDiv.className = 'modalBody';

  // Prefer HTML if provided, otherwise text
  if (messageData.body_html) {
    bodyDiv.innerHTML = messageData.body_html;
  } else if (messageData.body_text) {
    const pre = document.createElement('pre');
    pre.textContent = messageData.body_text;
    bodyDiv.appendChild(pre);
  } else {
    bodyDiv.textContent = JSON.stringify(messageData, null, 2);
  }

  modal.appendChild(closeBtn);
  modal.appendChild(title);
  modal.appendChild(meta);
  modal.appendChild(bodyDiv);

  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

// Socket események
socket.on('connect', () => {
  statusSpan.textContent = 'Csatlakozva';
});

socket.on('disconnect', () => {
  statusSpan.textContent = 'Kapcsolat megszakadt';
});

socket.on('update', (s) => {
  store = s;
  renderAddresses();
  if (currentSelectedAddress) {
    const found = store.addresses.find(a => a.address === currentSelectedAddress.address);
    if (found) {
      currentSelectedAddress = found;
      renderMessages(found);
    } else {
      messagesArea.innerHTML = '<em>A kiválasztott cím már nem elérhető.</em>';
    }
  }
});

socket.on('error_message', (payload) => {
  alert(payload?.message || 'Szerver hiba');
});

// Create gomb
createBtn.addEventListener('click', () => {
  statusSpan.textContent = 'Cím létrehozása...';
  socket.emit('create_address');
  setTimeout(() => { statusSpan.textContent = ''; }, 1000);
});