const EMBEDDED_SUPABASE_URL = "https://kmxvcdnjzuxmvumgwmbk.supabase.co";
const EMBEDDED_SUPABASE_KEY = "sb_publishable_PFXo21YiVEwQu2NreG_q8Q_SqwbyOMg";
const STORAGE_KEY = 'roomcrypt_pro_recent_rooms_v1';

(() => {
  const $ = (id) => document.getElementById(id);
  const els = {
    heroStatus: $('heroStatus'), clock: $('clock'), statusBox: $('statusBox'), errorBox: $('errorBox'),
    nameInput: $('nameInput'), roomInput: $('roomInput'), passwordInput: $('passwordInput'),
    togglePasswordBtn: $('togglePasswordBtn'), generatePasswordBtn: $('generatePasswordBtn'), generateRoomBtn: $('generateRoomBtn'), pasteRoomBtn: $('pasteRoomBtn'),
    joinBtn: $('joinBtn'), clearRoomsBtn: $('clearRoomsBtn'), roomsList: $('roomsList'), roomsState: $('roomsState'),
    chatTitle: $('chatTitle'), chatSub: $('chatSub'), messages: $('messages'), messageInput: $('messageInput'),
    sendBtn: $('sendBtn'), copyRoomBtn: $('copyRoomBtn'), copyPasswordBtn: $('copyPasswordBtn'), leaveBtn: $('leaveBtn'),
    scrollBottomBtn: $('scrollBottomBtn'), refreshBtn: $('refreshBtn'), copyCipherBtn: $('copyCipherBtn'), chatHint: $('chatHint'), replyBox: $('replyBox')
  };

  let client = null;
  let currentRoom = '';
  let currentName = '';
  let currentPassword = '';
  let currentChannel = null;
  let lastCipher = '';
  let lastRenderedDate = '';
  let replyState = null;

  function tick(){ els.clock.textContent = new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'}); }
  setInterval(tick,1000); tick();

  function setStatus(text, type='ok'){
    els.statusBox.className = 'card status ' + type;
    els.statusBox.innerHTML = text;
  }
  function showError(text){ els.errorBox.textContent = text; els.errorBox.classList.remove('hidden'); }
  function clearError(){ els.errorBox.textContent = ''; els.errorBox.classList.add('hidden'); }

  function configOk(){ return EMBEDDED_SUPABASE_URL.startsWith('https://') && EMBEDDED_SUPABASE_URL.includes('.supabase.co') && EMBEDDED_SUPABASE_KEY.length > 30; }
  function updateHero(){ els.heroStatus.textContent = configOk() ? 'Готов к запуску' : 'Нужны ключи'; }
  function escapeHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;'); }

  function formatAgo(iso){
    const diff = Date.now() - new Date(iso).getTime();
    const min = Math.floor(diff/60000); if(min < 1) return 'только что'; if(min < 60) return `${min} мин назад`;
    const hr = Math.floor(min/60); if(hr < 24) return `${hr} ч назад`; const d = Math.floor(hr/24); return `${d} дн назад`;
  }
  function formatDay(iso){ return new Date(iso).toLocaleDateString('ru-RU',{day:'2-digit',month:'long'}); }
  function formatTime(iso){ return new Date(iso).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}); }

  function readRooms(){ try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } }
  function saveRooms(items){ localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); }
  function upsertRoom(room){
    const items = readRooms().filter(x => !(x.roomId === room.roomId && x.name === room.name));
    items.unshift({...room, updatedAt:new Date().toISOString()});
    saveRooms(items.slice(0,20));
  }

  function renderRooms(){
    const rooms = readRooms();
    els.roomsList.innerHTML = '';
    els.roomsState.textContent = rooms.length ? `${rooms.length} сохранённых комнат` : 'Пока нет сохранённых комнат';
    if(!rooms.length){
      els.roomsList.innerHTML = '<div class="card muted">После входа комната появится здесь. Можно быстро вернуться позже.</div>';
      return;
    }
    rooms.forEach(room => {
      const div = document.createElement('div');
      div.className = 'room-item' + (room.roomId === currentRoom ? ' active' : '');
      div.innerHTML = `
        <div class="room-top">
          <div class="room-name">${escapeHtml(room.roomId)}</div>
          <div class="room-time">${escapeHtml(formatAgo(room.updatedAt))}</div>
        </div>
        <div class="room-sub">${escapeHtml(room.name)} · AES сохранён на этом устройстве</div>
      `;
      div.addEventListener('click', () => {
        els.nameInput.value = room.name || '';
        els.roomInput.value = room.roomId || '';
        els.passwordInput.value = room.password || '';
        joinRoom();
      });
      els.roomsList.appendChild(div);
    });
  }

  function initClient(){
    if(!configOk()) throw new Error('В app.js не настроены ключи Supabase.');
    if(!window.supabase || !window.supabase.createClient) throw new Error('Не загрузилась библиотека Supabase.');
    if(!client){
      client = window.supabase.createClient(EMBEDDED_SUPABASE_URL, EMBEDDED_SUPABASE_KEY, {
        auth:{ persistSession:false, autoRefreshToken:false, detectSessionInUrl:false }
      });
    }
    return client;
  }

  function randString(len, alphabet){
    const arr = new Uint32Array(len);
    crypto.getRandomValues(arr);
    let out='';
    for(let i=0;i<len;i++) out += alphabet[arr[i] % alphabet.length];
    return out;
  }
  function generateRoomId(){ return 'rm-' + randString(4,'abcdefghjkmnpqrstuvwxyz23456789') + '-' + randString(4,'abcdefghjkmnpqrstuvwxyz23456789') + '-' + randString(4,'abcdefghjkmnpqrstuvwxyz23456789'); }
  function generatePassword(){ return randString(5,'ABCDEFGHJKLMNPQRSTUVWXYZ') + '-' + randString(5,'abcdefghijkmnopqrstuvwxyz') + '-' + randString(4,'23456789') + '!' + randString(3,'@#$%&*'); }

  function bytes(s){ return new TextEncoder().encode(s); }
  function bytesToBase64(arr){ let out=''; const step=0x8000; for(let i=0;i<arr.length;i+=step){ out += String.fromCharCode(...arr.subarray(i,i+step)); } return btoa(out); }
  function base64ToBytes(v){ const bin=atob(v); const out=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) out[i]=bin.charCodeAt(i); return out; }
  async function getKeyMaterial(password){ return crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveKey']); }
  async function deriveKey(password, salt){ const material = await getKeyMaterial(password); return crypto.subtle.deriveKey({name:'PBKDF2', salt, iterations:100000, hash:'SHA-256'}, material, {name:'AES-GCM', length:256}, false, ['encrypt','decrypt']); }
  async function encryptText(text, password){ const iv=crypto.getRandomValues(new Uint8Array(12)); const salt=crypto.getRandomValues(new Uint8Array(16)); const key=await deriveKey(password,salt); const buf=await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, bytes(text)); return {cipher_text:bytesToBase64(new Uint8Array(buf)), iv:bytesToBase64(iv), salt:bytesToBase64(salt)}; }
  async function decryptText(cipher,password,iv,salt){ const key=await deriveKey(password,base64ToBytes(salt)); const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:base64ToBytes(iv)}, key, base64ToBytes(cipher)); return new TextDecoder().decode(plain); }

  async function ensureDatabase(){
    const c = initClient();
    const { error } = await c.from('room_messages').select('id',{head:true,count:'exact'}).limit(1);
    if(error) throw error;
  }

  function setReply(text=''){
    replyState = text || null;
    if(replyState){ els.replyBox.textContent = 'Ответ на: ' + replyState; els.replyBox.style.display = 'block'; }
    else { els.replyBox.textContent = ''; els.replyBox.style.display = 'none'; }
  }

  function addDaySeparator(iso){
    const day = new Date(iso).toDateString();
    if(day === lastRenderedDate) return;
    lastRenderedDate = day;
    const div = document.createElement('div');
    div.className = 'day-sep';
    div.textContent = formatDay(iso);
    els.messages.appendChild(div);
  }

  function createMessageNode(msg){
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + (msg.sender_name === currentName ? 'me' : 'other');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = `
      <div class="meta"><b>${escapeHtml(msg.sender_name)}</b><span>${escapeHtml(formatTime(msg.created_at))}</span></div>
      <div class="cipher">${escapeHtml(msg.cipher_text)}</div>
      <div class="plain"></div>
      <div class="msg-actions">
        <button class="tiny ghost dec" type="button">Расшифровать</button>
        <button class="tiny ghost cp" type="button">Копировать</button>
        <button class="tiny ghost reply" type="button">Ответить</button>
      </div>
    `;
    const plain = bubble.querySelector('.plain');
    bubble.querySelector('.dec').addEventListener('click', async () => {
      if(plain.style.display === 'block'){ plain.style.display = 'none'; plain.textContent = ''; return; }
      try { plain.textContent = await decryptText(msg.cipher_text, currentPassword, msg.iv, msg.salt); plain.style.display = 'block'; }
      catch { plain.textContent = 'Не удалось расшифровать. Проверь пароль.'; plain.style.display = 'block'; }
    });
    bubble.querySelector('.cp').addEventListener('click', () => copyText(msg.cipher_text));
    bubble.querySelector('.reply').addEventListener('click', async () => {
      try { const txt = await decryptText(msg.cipher_text, currentPassword, msg.iv, msg.salt); setReply(txt.slice(0,90)); els.messageInput.focus(); }
      catch { setReply('зашифрованное сообщение'); els.messageInput.focus(); }
    });
    wrap.appendChild(bubble);
    return wrap;
  }

  async function loadMessages(){
    if(!currentRoom){ return; }
    const c = initClient();
    const { data, error } = await c.from('room_messages').select('id,room_id,sender_name,cipher_text,iv,salt,created_at').eq('room_id', currentRoom).order('created_at',{ascending:true}).limit(300);
    if(error) throw error;
    els.messages.innerHTML = '';
    lastRenderedDate = '';
    if(!data || !data.length){
      els.messages.innerHTML = '<div class="empty">Пока нет сообщений. Напиши первое сообщение в комнате.</div>';
      lastCipher = '';
      return;
    }
    data.forEach(msg => { addDaySeparator(msg.created_at); els.messages.appendChild(createMessageNode(msg)); lastCipher = msg.cipher_text; });
    scrollBottom();
  }

  function scrollBottom(){ els.messages.scrollTop = els.messages.scrollHeight; }

  async function subscribeRoom(){
    const c = initClient();
    if(currentChannel){ try { await c.removeChannel(currentChannel); } catch {} }
    currentChannel = c.channel('room-' + currentRoom)
      .on('postgres_changes', {event:'*', schema:'public', table:'room_messages', filter:`room_id=eq.${currentRoom}`}, async () => {
        try { await loadMessages(); els.chatHint.textContent = 'Получено новое сообщение.'; }
        catch (e) { els.chatHint.textContent = 'Ошибка обновления: ' + (e.message || String(e)); }
      })
      .subscribe((status) => {
        if(status === 'SUBSCRIBED'){ els.chatSub.textContent = `Комната ${currentRoom} · online`; els.chatHint.textContent = 'Realtime подключён.'; }
        else if(status === 'CHANNEL_ERROR'){ els.chatHint.textContent = 'Ошибка realtime-подключения.'; }
      });
  }

  async function joinRoom(){
    clearError();
    const name = els.nameInput.value.trim();
    const room = els.roomInput.value.trim().toLowerCase();
    const password = els.passwordInput.value.trim();
    if(!name) return showError('Введи имя.');
    if(!room) return showError('Введи Room ID.');
    if(!password) return showError('Введи AES-пароль.');
    if(!window.crypto || !window.crypto.subtle) return showError('В браузере нет Web Crypto API.');
    try {
      els.joinBtn.disabled = true; els.joinBtn.textContent = 'Подключение...';
      await ensureDatabase();
      currentName = name; currentRoom = room; currentPassword = password;
      upsertRoom({roomId:room,name,password}); renderRooms();
      els.chatTitle.textContent = room;
      els.chatSub.textContent = 'Подключение...';
      els.chatHint.textContent = 'Загрузка сообщений...';
      setStatus('Supabase подключён. Можно общаться.', 'ok');
      await loadMessages();
      await subscribeRoom();
      scrollBottom();
    } catch (e) {
      showError('Ошибка подключения: ' + (e.message || String(e)));
      setStatus('Не удалось подключиться к Supabase. Проверь SQL и ключи.', 'warn');
    } finally {
      els.joinBtn.disabled = false; els.joinBtn.textContent = 'Зайти';
    }
  }

  async function sendMessage(){
    if(!currentRoom || !currentPassword){ showError('Сначала зайди в комнату.'); return; }
    const raw = els.messageInput.value.trim();
    if(!raw){ els.chatHint.textContent = 'Напиши сообщение.'; return; }
    const text = replyState ? `↪ ${replyState}\n\n${raw}` : raw;
    try {
      els.sendBtn.disabled = true; els.chatHint.textContent = 'Шифрование и отправка...';
      const payload = await encryptText(text, currentPassword);
      const c = initClient();
      const { error } = await c.from('room_messages').insert({ room_id: currentRoom, sender_name: currentName, cipher_text: payload.cipher_text, iv: payload.iv, salt: payload.salt });
      if(error) throw error;
      els.messageInput.value = ''; setReply();
      els.chatHint.textContent = 'Сообщение отправлено.';
      await loadMessages();
    } catch (e) {
      els.chatHint.textContent = 'Ошибка отправки: ' + (e.message || String(e));
    } finally { els.sendBtn.disabled = false; }
  }

  async function leaveRoom(){
    try { if(client && currentChannel) await client.removeChannel(currentChannel); } catch {}
    currentChannel = null; currentRoom = ''; currentPassword = ''; lastCipher = ''; setReply();
    els.chatTitle.textContent = 'Выбери комнату';
    els.chatSub.textContent = 'После входа здесь появится переписка.';
    els.messages.innerHTML = '<div class="empty">Комната закрыта только на этом устройстве. Список сохранённых комнат слева.</div>';
    els.chatHint.textContent = 'Отключено.';
    renderRooms();
  }

  async function copyText(text){
    try {
      if(navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else { const ta=document.createElement('textarea'); ta.value=text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
      els.chatHint.textContent = 'Скопировано.';
    } catch { els.chatHint.textContent = 'Не удалось скопировать.'; }
  }

  function bind(){
    els.togglePasswordBtn.addEventListener('click', () => {
      const hidden = els.passwordInput.type === 'password';
      els.passwordInput.type = hidden ? 'text' : 'password';
      els.togglePasswordBtn.textContent = hidden ? 'Скрыть' : 'Показать';
    });
    els.generateRoomBtn.addEventListener('click', () => { els.roomInput.value = generateRoomId(); });
    els.generatePasswordBtn.addEventListener('click', () => { els.passwordInput.value = generatePassword(); });
    els.pasteRoomBtn.addEventListener('click', async () => { try { els.roomInput.value = await navigator.clipboard.readText(); } catch { showError('Не удалось вставить Room ID.'); } });
    els.joinBtn.addEventListener('click', joinRoom);
    els.clearRoomsBtn.addEventListener('click', () => { if(confirm('Удалить все сохранённые комнаты на этом устройстве?')) { saveRooms([]); renderRooms(); } });
    els.sendBtn.addEventListener('click', sendMessage);
    els.messageInput.addEventListener('keydown', (e) => { if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendMessage(); } });
    els.copyRoomBtn.addEventListener('click', () => currentRoom ? copyText(currentRoom) : showError('Сначала зайди в комнату.'));
    els.copyPasswordBtn.addEventListener('click', () => currentPassword ? copyText(currentPassword) : showError('Сначала зайди в комнату.'));
    els.leaveBtn.addEventListener('click', leaveRoom);
    els.scrollBottomBtn.addEventListener('click', scrollBottom);
    els.refreshBtn.addEventListener('click', () => loadMessages().catch(e => showError('Ошибка обновления: ' + (e.message || String(e)))));
    els.copyCipherBtn.addEventListener('click', () => lastCipher ? copyText(lastCipher) : showError('Пока нет шифротекста.'));
  }

  function boot(){
    updateHero();
    if(configOk()) setStatus('Supabase подключён. Можно заходить в комнаты и переписываться.', 'ok');
    else setStatus('Нужно вставить ключи Supabase в app.js.', 'warn');
    renderRooms();
    bind();
    if('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js').catch(() => {}));
  }

  window.addEventListener('error', (e) => showError('JS ошибка: ' + (e.message || 'неизвестно')));
  window.addEventListener('unhandledrejection', (e) => showError('Promise ошибка: ' + ((e.reason && e.reason.message) || String(e.reason || 'неизвестно'))));

  boot();
})();
