/**
 * server.js
 * Temp-mail.io v1 kompatibilis szerver
 *
 * Fontos: állítsd be környezeti változóban az API kulcsot:
 *   export TEMP_MAIL_API_KEY="YOUR_REAL_KEY"   (Linux/macOS)
 *
 * Az API docs alapján minden kéréshez kell: X-API-Key: YOUR_API_KEY
 *
 * Főbb végpontok a temp-mail API-ból (docs alapján):
 *  - POST   /v1/emails                       => létrehoz új temp e-mailt, válasz: { email, ttl }
 *  - GET    /v1/emails/{email}/messages     => lista: { messages: [ { id, from, subject, created_at }, ... ] }
 *  - GET    /v1/messages/{messageId}        => részletes üzenet: { id, from, to, subject, body_text, body_html, created_at, attachments }
 *
 */

const express = require('express');
const http = require('http');
const path = require('path');
const axios = require('axios');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const TEMP_MAIL_API_KEY = process.env.TEMP_MAIL_API_KEY || '';
const TEMP_MAIL_BASE = 'https://api.temp-mail.io/v1';
const POLL_INTERVAL_MS = 8000; // polling period

if (!TEMP_MAIL_API_KEY) {
  console.warn('WARNING: TEMP_MAIL_API_KEY nincs beállítva. A temp-mail API hívások hibát adhatnak.');
}

// In-memory shared store
const store = {
  addresses: []
};

// Axios instance a temp-mail.io v1-hez
const tempMailClient = axios.create({
  baseURL: TEMP_MAIL_BASE,
  timeout: 10000,
  headers: {
    'X-API-Key': TEMP_MAIL_API_KEY || ''
  }
});

// Helper: strip HTML tags (egyszerű)
function stripHtml(html) {
  if (!html) return '';
  return String(html).replace(/<\/?[^>]+(>|$)/g, '');
}

// Broadcast teljes store minden kliensnek
function broadcastStore() {
  io.emit('update', store);
}

// Létrehoz egy új temp emailt a temp-mail API segítségével
async function createTempEmail() {
  try {
    const resp = await tempMailClient.post('/emails');
    // docs példa: { "email": "user@example.com", "ttl": 86400 }
    const email = resp?.data?.email;
    if (!email) {
      throw new Error('API válasz nem tartalmaz email mezőt');
    }

    const record = {
      id: (Date.now().toString(36) + Math.random().toString(36).slice(2)).slice(0, 24),
      address: email,
      createdAt: new Date().toISOString(),
      messages: [],
      lastMessageIds: new Set()
    };

    store.addresses.push(record);
    console.log('Új temp email létrehozva:', email);
    broadcastStore();
    return record;
  } catch (err) {
    console.error('createTempEmail hiba:', err?.response?.data || err.message);
    throw err;
  }
}

// Poll minden címhez, figyeli az új üzeneteket
async function pollAllAddresses() {
  if (!store.addresses.length) return;
  let changed = false;

  for (const addr of store.addresses) {
    try {
      const encodedAddress = encodeURIComponent(addr.address);
      const resp = await tempMailClient.get(`/emails/${encodedAddress}/messages`);
      // docs példa: { "messages": [ { id, from, subject, created_at }, ... ] }
      const messages = Array.isArray(resp?.data?.messages) ? resp.data.messages : [];

      for (const m of messages) {
        const mid = String(m.id);
        if (!addr.lastMessageIds.has(mid)) {
          // új üzenet - lekérjük részleteit
          try {
            const mResp = await tempMailClient.get(`/messages/${encodeURIComponent(mid)}`);
            const full = mResp?.data || m;

            // body_text vagy body_html lehet
            const bodyText = full.body_text || '';
            const bodyHtml = full.body_html || '';
            const intro = bodyText ? bodyText.slice(0, 300) : stripHtml(bodyHtml).slice(0, 300);

            const messageObj = {
              id: String(full.id || mid),
              from: full.from || m.from || '',
              to: full.to || addr.address,
              subject: full.subject || m.subject || '',
              intro: intro,
              date: full.created_at || m.created_at || new Date().toISOString(),
              body_text: bodyText,
              body_html: bodyHtml,
              attachments: full.attachments || []
            };

            addr.messages.unshift(messageObj); // newest first
            addr.lastMessageIds.add(mid);
            changed = true;
          } catch (err) {
            console.warn(`Üzenet részlet lekérdezése sikertelen (messageId=${mid}):`, err?.response?.data || err.message);
            // Ha nem sikerül a részlet, akkor az alap metadata-val is felvehetjük:
            const messageObj = {
              id: mid,
              from: m.from || '',
              to: addr.address,
              subject: m.subject || '',
              intro: '',
              date: m.created_at || new Date().toISOString(),
              body_text: '',
              body_html: '',
              attachments: []
            };
            addr.messages.unshift(messageObj);
            addr.lastMessageIds.add(mid);
            changed = true;
          }
        }
      }

      // limit tárolt üzenetekre
      const MAX_MESSAGES_PER_ADDRESS = 200;
      if (addr.messages.length > MAX_MESSAGES_PER_ADDRESS) {
        addr.messages = addr.messages.slice(0, MAX_MESSAGES_PER_ADDRESS);
      }
    } catch (err) {
      console.warn(`Polling hiba ${addr.address} esetén:`, err?.response?.data || err.message);
    }
  }

  if (changed) {
    console.log('Új üzenetek érkeztek, broadcastolom a store-t');
    broadcastStore();
  }
}

// Express beállítások
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use('/public', express.static(path.join(__dirname, 'public')));
app.use(express.json());

// UI
app.get('/', (req, res) => {
  res.render('index');
});

// REST: store lekérése
app.get('/api/addresses', (req, res) => {
  res.json(store);
});

// REST: create address (alternatív)
app.post('/api/addresses', async (req, res) => {
  try {
    const record = await createTempEmail();
    return res.status(201).json(record);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to create temp address' });
  }
});

// REST: fetch message detail (a kliens erre kér)
app.get('/api/message/:address/:messageId', async (req, res) => {
  const { messageId } = req.params;
  try {
    const resp = await tempMailClient.get(`/messages/${encodeURIComponent(messageId)}`);
    return res.json(resp.data);
  } catch (err) {
    console.warn('Hiba üzenet lekérésekor:', err?.response?.data || err.message);
    return res.status(500).json({ error: 'Failed to fetch message' });
  }
});

// Socket.IO
io.on('connection', (socket) => {
  console.log('Kliens csatlakozott', socket.id);
  // küldjük a teljes store-t
  socket.emit('update', store);

  socket.on('create_address', async () => {
    try {
      await createTempEmail();
    } catch (err) {
      socket.emit('error_message', { message: 'Cím létrehozása sikertelen' });
    }
  });

  socket.on('disconnect', () => {
    console.log('Kliens kilépett', socket.id);
  });
});

// Polling loop indítása
setInterval(() => {
  pollAllAddresses().catch(err => {
    console.error('Polling loop error:', err?.message || err);
  });
}, POLL_INTERVAL_MS);

server.listen(PORT, () => {
  console.log(`Server fut: http://localhost:${PORT}`);
});