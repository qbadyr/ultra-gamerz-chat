// ============================================================
//  ULTRA GAMERZ CHAT — Premium Features (Sound, Unread, Clear)
// ============================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  getDatabase, ref, set, get, child, onValue, push, update,
  remove, onDisconnect, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";

// ---------- CONFIGURATION ----------
const firebaseConfig = {
  apiKey: "AIzaSyCP192MzmeP1g_hbxjROjlLDebVNRkeHj0",
  authDomain: "chat-fa4de.firebaseapp.com",
  databaseURL: "https://chat-fa4de-default-rtdb.firebaseio.com",
  projectId: "chat-fa4de",
  storageBucket: "chat-fa4de.firebasestorage.app",
  messagingSenderId: "57183775461",
  appId: "1:57183775461:web:8241e608b785ed5f38420c",
  measurementId: "G-RD5Z9WWVK6"
};

const CLOUDINARY_CLOUD_NAME = "v0gsqk2m";
const CLOUDINARY_UPLOAD_PRESET = "ff_chat_dp";
const DEFAULT_AVATAR = "https://cdn-icons-png.flaticon.com/512/149/149071.png";
const MAX_MSG_LEN = 4000;
const MAX_FILE_MB = 10;

// Notification Sound URL (Ek choti si "Ting" sound)
const NOTIFICATION_SOUND = "https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3"; 

// ---------- INITIALIZATION ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

// ---------- STATE MANAGEMENT ----------
const state = {
  user: null,
  userData: null,
  chatId: null,
  chatName: null,
  chatDp: "",
  isGroup: false,
  groupData: null,
  replyTo: null,
  typingTimer: null,
  contacts: [],
  listeners: [],
  msgUnsub: null,
  headerStatusUnsub: null,
  typingUnsub: null,
  recorder: null,
  chunks: [],
  recording: false,
  unreadCounts: {}, // Track unread messages
  lastMsgTimestamps: {} // Track last message time to prevent double sound
};

// ---------- DOM HELPERS ----------
const $ = (id) => document.getElementById(id);
const dom = {
  authScreen: $('auth-screen'),
  appScreen: $('app-screen'),
  authError: $('auth-error'),
  contactList: $('contact-list'),
  messagesArea: $('messages-area'),
  chatArea: $('chat-area'),
  emptyChat: $('empty-chat'),
  sidebar: $('sidebar'),
  typingBubble: $('typing-bubble')
};

// ---------- UTILITIES ----------
const uidToEmail = (uid) => `${uid}@ffchat.com`;
const roomIdFor = (chatId, isGroup) => isGroup ? chatId : [state.user, chatId].sort().join('_');
const pathFor = (roomId, isGroup) => isGroup ? `group_messages/${roomId}` : `messages/${roomId}`;

const escapeHtml = (s = "") =>
  String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

const isValidUid = (uid) => /^[a-zA-Z0-9._-]{3,30}$/.test(uid);
const safeDate = (ts) => { const d = new Date(ts); return isNaN(d.getTime()) ? null : d; };

// Play Notification Sound
function playSound() {
  try {
    const audio = new Audio(NOTIFICATION_SOUND);
    audio.volume = 0.5; // 50% volume
    audio.play().catch(e => console.log("Audio play blocked by browser."));
  } catch(e) {}
}

// ---------- LISTENER REGISTRY ----------
function addListener(refObj, cb) {
  const unsub = onValue(refObj, cb);
  state.listeners.push(unsub);
  return unsub;
}
function clearListeners() {
  state.listeners.forEach(u => { try { u(); } catch (_) {} });
  state.listeners = [];
}

// ---------- TIME FORMATTING ----------
function formatTime(ts) {
  const d = safeDate(ts);
  if (!d) return "";
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
}
function formatDateLabel(ts) {
  const d = safeDate(ts);
  if (!d) return "";
  const now = new Date();
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString();
}
function formatLastSeen(ts) {
  const d = safeDate(ts);
  if (!d) return "offline";
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
  return d.toDateString() === new Date().toDateString()
    ? `last seen today at ${time}`
    : `last seen ${d.toLocaleDateString()} at ${time}`;
}

// ---------- UI TOGGLES ----------
window.toggleSettingsMenu = () => {
  const m = $('settings-menu');
  m.style.display = m.style.display === 'block' ? 'none' : 'block';
};
window.toggleTheme = () => {
  const isDark = $('theme-toggle').checked;
  if (isDark) {
    document.body.classList.add('dark-mode');
    localStorage.setItem('theme', 'dark');
  } else {
    document.body.classList.remove('dark-mode');
    localStorage.setItem('theme', 'light');
  }
};
if (localStorage.getItem('theme') === 'dark') {
  document.body.classList.add('dark-mode');
  if ($('theme-toggle')) $('theme-toggle').checked = true;
}

// ---------- AUTHENTICATION ----------
function showError(msg) { dom.authError.textContent = msg; }

window.signup = async () => {
  const uid = $('uid-input').value.trim();
  const name = $('name-input').value.trim();
  const pass = $('pass-input').value;
  if (!uid || !name || !pass) return showError("Please fill all fields.");
  if (!isValidUid(uid)) return showError("UID: 3-30 chars (letters, numbers, . _ -).");
  if (pass.length < 6) return showError("Password must be at least 6 characters.");
  try {
    await createUserWithEmailAndPassword(auth, uidToEmail(uid), pass);
    await set(ref(db, `users/${uid}`), { name, uid, dp: "", bio: "", createdAt: Date.now() });
    showError("");
  } catch (e) {
    showError(e.code === 'auth/email-already-in-use' ? "This UID is already registered." : e.message);
  }
};

window.login = async () => {
  const uid = $('uid-input').value.trim();
  const pass = $('pass-input').value;
  if (!uid || !pass) return showError("Please enter UID and Password.");
  try {
    await signInWithEmailAndPassword(auth, uidToEmail(uid), pass);
    showError("");
  } catch (_) {
    showError("Invalid UID or Password.");
  }
};

window.logout = async () => {
  try {
    if (state.user) {
      await set(ref(db, `status/${state.user}`), { state: 'offline', last_changed: serverTimestamp() });
    }
  } catch (_) {}
  clearListeners();
  await signOut(auth);
  location.reload();
};

// ---------- AUTH STATE OBSERVER ----------
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    state.user = null; state.userData = null;
    dom.authScreen.style.display = 'flex';
    dom.appScreen.style.display = 'none';
    if (state.msgUnsub) { state.msgUnsub(); state.msgUnsub = null; }
    return;
  }
  state.user = user.email.split('@')[0];
  const snap = await get(child(ref(db), `users/${state.user}`));
  state.userData = snap.exists() ? snap.val() : null;

  const statusRef = ref(db, `/status/${state.user}`);
  await onDisconnect(statusRef).set({ state: 'offline', last_changed: serverTimestamp() });
  await set(statusRef, { state: 'online', last_changed: serverTimestamp() });

  dom.authScreen.style.display = 'none';
  dom.appScreen.style.display = 'flex';
  
  if (window.innerWidth >= 800) {
    document.body.classList.remove('chat-active'); 
  } else {
    dom.sidebar.style.display = 'flex';
  }
  loadContactsAndGroups();
});

// ---------- CONTACTS & GROUPS ----------
window.filterContacts = () => {
  const term = ($('search-input').value || '').toLowerCase();
  renderContactList(state.contacts.filter(c =>
    c.name.toLowerCase().includes(term) || c.uid.includes(term)
  ));
};

function renderContactList(items) {
  dom.contactList.innerHTML = '';
  const frag = document.createDocumentFragment();
  
  // Sort contacts so those with unread messages come first
  items.sort((a, b) => (state.unreadCounts[b.uid] || 0) - (state.unreadCounts[a.uid] || 0));

  for (const item of items) {
    const div = document.createElement('div');
    div.className = 'contact-item';
    div.setAttribute('data-uid', item.uid);

    let avatarHtml = item.isGroup 
      ? (item.dp && item.dp !== "👥" ? `<img src="${escapeHtml(item.dp)}" class="avatar group-avatar">` : `<div class="avatar group-avatar">👥</div>`)
      : (item.dp ? `<img src="${escapeHtml(item.dp)}" class="avatar">` : `<div class="avatar">${escapeHtml(item.name.charAt(0).toUpperCase())}</div>`);

    const unreadCount = state.unreadCounts[item.uid] || 0;
    const unreadHtml = unreadCount > 0 ? `<div class="unread-badge">${unreadCount}</div>` : '';

    div.innerHTML = `
      <div class="avatar-container">
        ${avatarHtml}
        <div class="green-dot" id="dot-${item.uid}" style="display:none;"></div>
      </div>
      <div class="contact-info">
        <div class="name" style="${unreadCount > 0 ? 'font-weight:700;' : ''}">${escapeHtml(item.name)}</div>
        <div class="uid">${escapeHtml(item.uid)}</div>
      </div>
      ${unreadHtml}
    `;

    div.onclick = () => window.openChat(item.uid, item.name, item.dp, item.isGroup);
    frag.appendChild(div);
  }
  dom.contactList.appendChild(frag);
}

function loadContactsAndGroups() {
  clearListeners();
  state.contacts = [];

  // Load Groups
  addListener(ref(db, `userGroups/${state.user}`), (snap) => {
    state.contacts = state.contacts.filter(c => !c.isGroup);
    const groups = snap.val() || {};
    for (const gid of Object.keys(groups)) {
      state.contacts.push({
        uid: gid, name: groups[gid].name,
        dp: groups[gid].dp || "👥", isGroup: true
      });
    }
    renderContactList(state.contacts);
  });

  // Load Direct Contacts
  addListener(ref(db, `contacts/${state.user}`), (snap) => {
    const data = snap.val();
    if (!data) return;
    
    for (const contactUid of Object.keys(data)) {
      if (state.contacts.some(c => c.uid === contactUid && !c.isGroup)) continue;
      
      get(child(ref(db), `users/${contactUid}`)).then((uSnap) => {
        const u = uSnap.val() || {};
        const contactObj = {
          uid: contactUid, name: u.name || "Unknown", dp: u.dp || "", isGroup: false
        };
        state.contacts.push(contactObj);

        // 1. Listen for Online/Offline Status (Green Dot)
        addListener(ref(db, `/status/${contactUid}`), (sSnap) => {
          const s = sSnap.val();
          const dot = $(`dot-${contactUid}`);
          if (dot) {
            if (s && s.state === 'online') {
              dot.style.display = 'block';
            } else {
              dot.style.display = 'none';
            }
          }
        });

        // 2. Listen for New Messages (Unread Badge & Sound)
        const roomId = roomIdFor(contactUid, false);
        addListener(ref(db, `messages/${roomId}`), (msgSnap) => {
          const msgs = msgSnap.val();
          if (!msgs) return;
          
          let unreadCount = 0;
          let lastTimestamp = state.lastMsgTimestamps[contactUid] || 0;
          let newIncoming = false;

          for (const key of Object.keys(msgs)) {
            const m = msgs[key];
            // Agar message mera nahi hai aur status 'seen' nahi hai, toh usko unread count karo
            if (m.sender !== state.user && m.status !== 'seen') {
              unreadCount++;
            }
            // Check agar naya message aaya hai
            if (m.sender !== state.user && m.timestamp > lastTimestamp) {
              lastTimestamp = m.timestamp;
              newIncoming = true;
            }
          }

          state.unreadCounts[contactUid] = unreadCount;
          state.lastMsgTimestamps[contactUid] = lastTimestamp;

          // Agar naya message aaya aur chat open nahi hai, toh sound bajao
          if (newIncoming && state.chatId !== contactUid) {
            playSound();
          }

          renderContactList(state.contacts);
        });
        
        renderContactList(state.contacts);
      });
    }
  });
}

// ---------- ADD CONTACT & GROUPS ----------
window.openAddContactModal = () => {
  $('contact-modal').style.display = 'flex';
  $('new-contact-uid').value = ''; $('contact-status').textContent = '';
};
window.closeAddContactModal = () => { $('contact-modal').style.display = 'none'; };

window.addContact = async () => {
  const newUid = $('new-contact-uid').value.trim();
  const statusText = $('contact-status');
  if (!isValidUid(newUid) || newUid === state.user) {
    statusText.textContent = "Please enter a valid UID."; statusText.style.color = "#ef4444"; return;
  }
  const userSnap = await get(child(ref(db), `users/${newUid}`));
  if (!userSnap.exists()) {
    statusText.textContent = "This UID is not registered."; statusText.style.color = "#ef4444"; return;
  }
  await set(ref(db, `contacts/${state.user}/${newUid}`), true);
  statusText.textContent = "Contact added successfully!"; statusText.style.color = "#10b981";
  setTimeout(window.closeAddContactModal, 1000);
};

window.openGroupModal = () => { $('group-modal').style.display = 'flex'; };
window.closeGroupModal = () => {
  $('group-modal').style.display = 'none';
  $('group-name').value = ''; $('group-members').value = ''; $('group-status').textContent = '';
};

window.createGroup = async () => {
  const name = $('group-name').value.trim();
  const membersStr = $('group-members').value.trim();
  const statusText = $('group-status');
  if (!name || !membersStr) return (statusText.textContent = "Please enter name and UIDs.");
  const members = membersStr.split(',').map(u => u.trim()).filter(Boolean);
  if (members.length < 1 || members.length > 20) return (statusText.textContent = "Please enter between 1 and 20 UIDs.");

  try {
    const groupId = 'group_' + Date.now();
    await set(ref(db, `groups/${groupId}`), { name, owner: state.user, dp: "👥", createdAt: Date.now() });
    for (const uid of [state.user, ...members]) {
      const uSnap = await get(child(ref(db), `users/${uid}`));
      if (uSnap.exists()) await set(ref(db, `userGroups/${uid}/${groupId}`), { name, dp: "👥" });
    }
    statusText.textContent = "Group created successfully!";
    setTimeout(window.closeGroupModal, 1500);
  } catch (_) { statusText.textContent = "An error occurred."; }
};

// ---------- CHAT LOGIC & CLEAR CHAT ----------
window.openChat = async (id, name, dp, isGroup) => {
  state.chatId = id; state.chatName = name; state.chatDp = dp; state.isGroup = isGroup;
  state.unreadCounts[id] = 0; // Clear unread badge when opened

  if ($('group-settings-btn')) $('group-settings-btn').style.display = isGroup ? 'flex' : 'none';
  if ($('wallpaper-btn')) $('wallpaper-btn').style.display = isGroup ? 'none' : 'flex';

  if ($('chat-name')) $('chat-name').textContent = name;
  if ($('chat-uid')) $('chat-uid').textContent = isGroup ? "Group Chat" : id;

  if (state.headerStatusUnsub) { state.headerStatusUnsub(); state.headerStatusUnsub = null; }
  if (state.typingUnsub) { state.typingUnsub(); state.typingUnsub = null; }

  const onlineHeader = $('online-status-header'); const bioHeader = $('bio-header');
  const headerDot = $('header-green-dot');
  if (onlineHeader) onlineHeader.textContent = ''; 
  if (bioHeader) bioHeader.textContent = '';
  if (headerDot) headerDot.style.display = 'none';

  if (!isGroup) {
    const uSnap = await get(child(ref(db), `users/${id}`));
    if (uSnap.exists() && uSnap.val().bio && bioHeader) bioHeader.textContent = uSnap.val().bio;

    state.headerStatusUnsub = onValue(ref(db, `/status/${id}`), (snap) => {
      const s = snap.val();
      if (onlineHeader) {
          if (s && s.state === 'online') {
              onlineHeader.textContent = "online"; 
              onlineHeader.style.color = "#22c55e";
              if (headerDot) headerDot.style.display = 'block';
          } else if (s && s.last_changed) {
              onlineHeader.textContent = formatLastSeen(s.last_changed); 
              onlineHeader.style.color = "var(--text-muted)";
              if (headerDot) headerDot.style.display = 'none';
          } else {
              onlineHeader.textContent = "offline"; 
              onlineHeader.style.color = "var(--text-muted)";
              if (headerDot) headerDot.style.display = 'none';
          }
      }
    });
  } else {
    if (onlineHeader) { onlineHeader.textContent = "Group Chat"; onlineHeader.style.color = "var(--text-muted)"; }
  }

  setChatAvatar(dp, isGroup, name);
  dom.chatArea.classList.add('show-chat');
  document.body.classList.add('chat-active');

  if (window.innerWidth < 800) dom.sidebar.style.display = 'none';

  window.cancelReply();
  if (dom.typingBubble) dom.typingBubble.style.display = 'none';
  
  renderContactList(state.contacts); // Refresh sidebar to remove unread
  loadMessages();
  listenForTyping();
  markMessagesDelivered();
};

window.closeChat = () => {
  dom.chatArea.classList.remove('show-chat');
  document.body.classList.remove('chat-active'); 
  
  if (window.innerWidth < 800) dom.sidebar.style.display = 'flex';
  state.chatId = null;
  if (state.msgUnsub) { state.msgUnsub(); state.msgUnsub = null; }
  if (state.headerStatusUnsub) { state.headerStatusUnsub(); state.headerStatusUnsub = null; }
  if (state.typingUnsub) { state.typingUnsub(); state.typingUnsub = null; }
};

window.clearChat = async () => {
  if (!state.chatId) return;
  if (!confirm("Are you sure you want to clear this entire chat? Yeh chat hamesha ke liye delete ho jayegi.")) return;
  
  const roomId = roomIdFor(state.chatId, state.isGroup);
  const path = pathFor(roomId, state.isGroup);
  
  try {
    await remove(ref(db, path));
    dom.messagesArea.querySelectorAll('.message, .date-separator').forEach(n => n.remove());
    state.unreadCounts[state.chatId] = 0;
    renderContactList(state.contacts);
  } catch (e) {
    alert("Chat clear nahi ho payi. Please try again.");
  }
};

// ---------- DELIVERY & SEEN (THE TICKS MAGIC) ----------
async function markMessagesDelivered() {
  if (!state.chatId || state.isGroup) return;
  const roomId = roomIdFor(state.chatId, false);
  const msgsRef = ref(db, `messages/${roomId}`);
  
  try {
    const snap = await get(msgsRef);
    if (!snap.exists()) return;
    const updates = {};
    snap.forEach((c) => {
      const m = c.val();
      if (m.sender !== state.user && m.status === 'sent') updates[`${c.key}/status`] = 'delivered';
    });
    if (Object.keys(updates).length) await update(msgsRef, updates);
  } catch (e) { console.error(e); }
}

async function markMessagesSeen(roomId) {
  if (!roomId || state.isGroup) return;
  const msgsRef = ref(db, 'messages/' + roomId);
  
  try {
    const snap = await get(msgsRef);
    if (!snap.exists()) return;
    const updates = {};
    snap.forEach((c) => {
      const m = c.val();
      if (m.sender !== state.user && m.status !== 'seen') updates[`${c.key}/status`] = 'seen';
    });
    if (Object.keys(updates).length) await update(msgsRef, updates);
  } catch (e) { console.error(e); }
}

// ---------- TYPING INDICATOR ----------
function listenForTyping() {
  if (!state.chatId) return;
  const roomId = roomIdFor(state.chatId, state.isGroup);
  state.typingUnsub = onValue(ref(db, 'typing/' + roomId), async (snap) => {
    const data = snap.val();
    if (!data) return (dom.typingBubble.style.display = 'none');
    const otherUid = Object.keys(data).find(u => u !== state.user && data[u] === true);
    if (!otherUid) return (dom.typingBubble.style.display = 'none');
    let label = "typing...";
    if (state.isGroup) {
      const uSnap = await get(child(ref(db), `users/${otherUid}`));
      const n = uSnap.exists() ? uSnap.val().name : otherUid;
      label = `${n} is typing...`;
    }
    dom.typingBubble.textContent = label;
    dom.typingBubble.style.display = 'block';
    dom.messagesArea.scrollTop = dom.messagesArea.scrollHeight;
  });
}

window.handleTyping = () => {
  if (!state.chatId) return;
  const roomId = roomIdFor(state.chatId, state.isGroup);
  set(ref(db, `typing/${roomId}/${state.user}`), true);
  clearTimeout(state.typingTimer);
  state.typingTimer = setTimeout(() => {
    set(ref(db, `typing/${roomId}/${state.user}`), false);
  }, 2000);
};

// ---------- VOICE RECORDING ----------
window.toggleRecording = async () => {
  const micBtn = $('mic-btn');
  if (state.recording) { try { state.recorder.stop(); } catch (_) {} return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream);
    state.recorder = rec; state.chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) state.chunks.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(state.chunks, { type: 'audio/webm' });
      const file = new File([blob], "voice_message.webm", { type: 'audio/webm' });
      micBtn.classList.remove('recording'); state.recording = false;
      if (blob.size > 0) await uploadVoice(file);
    };
    rec.start(); state.recording = true; micBtn.classList.add('recording');
  } catch (_) { alert("Microphone permission denied."); state.recording = false; micBtn.classList.remove('recording'); }
};

async function uploadVoice(file) {
  if (!state.chatId) return;
  if (file.size > MAX_FILE_MB * 1024 * 1024) return alert("File too large.");
  const roomId = roomIdFor(state.chatId, state.isGroup);
  const path = pathFor(roomId, state.isGroup);
  const statusEl = document.createElement('div');
  statusEl.textContent = "Uploading Voice..."; statusEl.style.cssText = "text-align:center;padding:6px;font-size:12px;";
  dom.messagesArea.appendChild(statusEl);
  try {
    const fd = new FormData(); fd.append('file', file); fd.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`, { method: 'POST', body: fd });
    const data = await res.json();
    if (data.secure_url) {
      const msg = { sender: state.user, audio: data.secure_url, timestamp: Date.now(), status: 'sent', starred: false };
      if (state.replyTo) { msg.replyTo = state.replyTo; window.cancelReply(); }
      await push(ref(db, path), msg);
    }
  } catch (_) { alert("Voice upload failed."); } finally { statusEl.remove(); }
}

// ---------- MESSAGES LOADING ----------
function loadMessages() {
  if (state.msgUnsub) { state.msgUnsub(); state.msgUnsub = null; }
  if (!state.chatId) return;

  const roomId = roomIdFor(state.chatId, state.isGroup);
  const path = pathFor(roomId, state.isGroup);

  state.msgUnsub = onValue(ref(db, path), async (snapshot) => {
    dom.messagesArea.querySelectorAll('.message, .date-separator').forEach(n => n.remove());
    const data = snapshot.val();
    if (!data) return;

    let lastDate = "";
    const frag = document.createDocumentFragment();

    for (const key of Object.keys(data)) {
      const msg = data[key];
      const mine = msg.sender === state.user;
      const timeStr = formatTime(msg.timestamp);
      const dateStr = formatDateLabel(msg.timestamp);

      if (dateStr !== lastDate) {
        const d = document.createElement('div');
        d.className = 'date-separator'; d.textContent = dateStr;
        frag.appendChild(d); lastDate = dateStr;
      }

      let senderName = "";
      if (state.isGroup && !mine) {
        const sSnap = await get(child(ref(db), `users/${msg.sender}`));
        senderName = sSnap.exists() ? sSnap.val().name : msg.sender;
      }

      let tick = "";
      if (mine) {
        if (msg.status === 'seen') tick = `<span class="tick seen">✓✓</span>`;
        else if (msg.status === 'delivered') tick = `<span class="tick delivered">✓✓</span>`;
        else tick = `<span class="tick sent">✓</span>`;
      }

      const div = document.createElement('div');
      div.className = `message ${mine ? 'mine' : 'their'}`;
      div.id = `msg_${key}`;

      const options = `<div class="msg-options">
        <span data-act="reply" data-key="${key}" data-name="${escapeHtml(senderName || (mine ? 'You' : 'User'))}">Reply</span>
        <span data-act="star" data-key="${key}" data-starred="${!!msg.starred}">${msg.starred ? '⭐ Unstar' : '☆ Star'}</span>
        ${mine ? `<span data-act="del" data-key="${key}" style="color:#ef4444;">Delete</span>` : ''}
      </div>`;

      const replyHTML = msg.replyTo
        ? `<div class="msg-reply"><div class="r-name">${escapeHtml(msg.replyTo.name)}</div><div class="r-text">${escapeHtml(msg.replyTo.text)}</div></div>` : "";

      let content = "";
      if (msg.image) content += `<img src="${escapeHtml(msg.image)}" class="msg-image" loading="lazy">`;
      if (msg.audio) content += `<audio controls class="msg-audio" src="${escapeHtml(msg.audio)}"></audio>`;
      if (msg.text) content += `<div class="msg-text">${escapeHtml(msg.text)}</div>`;

      div.innerHTML = `${options}
        ${senderName ? `<div class="msg-sender">${escapeHtml(senderName)}</div>` : ''}
        ${replyHTML}${content}
        <div class="msg-time">${msg.starred ? ' ⭐' : ''} ${timeStr} ${tick}</div>`;

      div.addEventListener('click', (e) => {
        if (e.target.closest('.msg-options span')) return;
        e.stopPropagation();
        document.querySelectorAll('.msg-options').forEach(el => el.style.display = 'none');
        const opt = div.querySelector('.msg-options');
        opt.style.display = opt.style.display === 'block' ? 'none' : 'block';
      });

      const img = div.querySelector('.msg-image');
      if (img) img.addEventListener('click', () => window.open(img.src, '_blank'));

      frag.appendChild(div);
    }

    dom.messagesArea.insertBefore(frag, dom.typingBubble);
    dom.messagesArea.scrollTop = dom.messagesArea.scrollHeight;

    if (!state.isGroup) { markMessagesSeen(roomId); }
  });
}

dom.messagesArea.addEventListener('click', (e) => {
  const span = e.target.closest('.msg-options span');
  if (!span) return;
  const act = span.dataset.act; const key = span.dataset.key;
  e.stopPropagation();
  if (act === 'reply') window.replyTo(key, span.dataset.name);
  else if (act === 'star') window.toggleStar(key, span.dataset.starred === 'true');
  else if (act === 'del') window.deleteMsg(key);
});

window.toggleStar = async (key, current) => {
  if (!state.chatId) return;
  const roomId = roomIdFor(state.chatId, state.isGroup);
  const path = pathFor(roomId, state.isGroup);
  await update(ref(db, `${path}/${key}`), { starred: !current });
};

// ---------- SEND MESSAGES ----------
window.sendMessage = async () => {
  const input = $('msg-input');
  const text = input.value.trim();
  if (!text || !state.chatId) return;
  if (text.length > MAX_MSG_LEN) return alert("Message too long.");

  const roomId = roomIdFor(state.chatId, state.isGroup);
  const path = pathFor(roomId, state.isGroup);
  set(ref(db, `typing/${roomId}/${state.user}`), false);

  const msg = { sender: state.user, text, timestamp: Date.now(), status: 'sent', starred: false };
  if (state.replyTo) { msg.replyTo = state.replyTo; window.cancelReply(); }
  input.value = '';
  await push(ref(db, path), msg);
};

window.sendImage = async (event) => {
  const file = event.target.files[0];
  if (!file || !state.chatId) return;
  if (file.size > MAX_FILE_MB * 1024 * 1024) { event.target.value = ''; return alert("Image too large (max 10MB)."); }
  const statusEl = document.createElement('div');
  statusEl.textContent = "Uploading Image..."; statusEl.style.cssText = "text-align:center;padding:6px;font-size:12px;";
  dom.messagesArea.appendChild(statusEl);
  try {
    const fd = new FormData(); fd.append('file', file); fd.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, { method: 'POST', body: fd });
    const data = await res.json();
    if (data.secure_url) {
      const roomId = roomIdFor(state.chatId, state.isGroup);
      const path = pathFor(roomId, state.isGroup);
      const msg = { sender: state.user, image: data.secure_url, timestamp: Date.now(), status: 'sent', starred: false };
      if (state.replyTo) { msg.replyTo = state.replyTo; window.cancelReply(); }
      await push(ref(db, path), msg);
    }
  } catch (_) { alert("Image upload failed."); } finally { statusEl.remove(); event.target.value = ''; }
};

// ---------- REPLIES & DELETION ----------
window.replyTo = (msgKey, senderName) => {
  const div = $(`msg_${msgKey}`);
  if (!div) return;
  let text = "";
  if (div.querySelector('.msg-image')) text = "📷 Photo";
  else if (div.querySelector('.msg-audio')) text = "🎤 Voice Message";
  else { const t = div.querySelector('.msg-text'); text = t ? t.innerText : ""; }
  if (text.length > 35) text = text.slice(0, 35) + "...";

  const name = div.classList.contains('mine') ? (state.userData ? state.userData.name : "You") : (state.chatName || "User");
  state.replyTo = { key: msgKey, name, text };
  $('reply-box').style.display = 'block';
  $('reply-name').textContent = `Replying to ${name}`;
  $('reply-text').textContent = text;
  $('msg-input').focus();
  document.querySelectorAll('.msg-options').forEach(el => el.style.display = 'none');
};

window.cancelReply = () => { state.replyTo = null; $('reply-box').style.display = 'none'; };

window.deleteMsg = async (key) => {
  if (!confirm("Delete this message?")) return;
  const roomId = roomIdFor(state.chatId, state.isGroup);
  const path = pathFor(roomId, state.isGroup);
  await remove(ref(db, `${path}/${key}`));
};

// ---------- PROFILE & SETTINGS ----------
window.openProfile = async () => {
  $('profile-modal').style.display = 'flex';
  const snap = await get(child(ref(db), `users/${state.user}`));
  if (!snap.exists()) return;
  const d = snap.val();
  $('profile-name').textContent = d.name;
  $('profile-uid').textContent = d.uid;
  $('profile-bio').value = d.bio || "";
  $('profile-dp').src = d.dp || DEFAULT_AVATAR;
};

window.updateBio = async () => {
  const bio = $('profile-bio').value.trim();
  await update(ref(db, `users/${state.user}`), { bio });
  $('upload-status').textContent = "Bio updated successfully!";
  setTimeout(() => { $('upload-status').textContent = ""; }, 2000);
};

window.closeProfile = () => { $('profile-modal').style.display = 'none'; $('upload-status').textContent = ""; };

window.uploadDP = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > MAX_FILE_MB * 1024 * 1024) return alert("File too large.");
  const statusText = $('upload-status');
  statusText.textContent = "Uploading... Please wait";
  try {
    const fd = new FormData(); fd.append('file', file); fd.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, { method: 'POST', body: fd });
    const data = await res.json();
    if (data.secure_url) {
      await update(ref(db, `users/${state.user}`), { dp: data.secure_url });
      if (state.userData) state.userData.dp = data.secure_url;
      $('profile-dp').src = data.secure_url;
      statusText.textContent = "Profile picture updated successfully!";
      loadContactsAndGroups();
    }
  } catch (_) { statusText.textContent = "Upload failed."; }
};

window.openWallpaperModal = () => {
  $('wallpaper-modal').style.display = 'flex';
  const saved = localStorage.getItem('wallpaper');
  if (saved) $('wallpaper-url').value = saved;
};
window.closeWallpaperModal = () => { $('wallpaper-modal').style.display = 'none'; };

window.setWallpaper = () => {
  const url = $('wallpaper-url').value.trim();
  if (!url) return alert("Please enter an image URL first!");
  localStorage.setItem('wallpaper', url);
  document.documentElement.style.setProperty('--wallpaper', `linear-gradient(rgba(10,15,22,.8), rgba(10,15,22,.8)), url('${url}')`);
  window.closeWallpaperModal();
};

window.resetWallpaper = () => {
  localStorage.removeItem('wallpaper');
  document.documentElement.style.setProperty('--wallpaper', `#efeae2`);
  $('wallpaper-url').value = '';
  window.closeWallpaperModal();
};

document.addEventListener('click', (e) => {
  const menu = $('settings-menu');
  const btn = document.querySelector('.settings-btn');
  if (menu && btn && !menu.contains(e.target) && !btn.contains(e.target)) {
    menu.style.display = 'none';
  }
  document.querySelectorAll('.msg-options').forEach(el => el.style.display = 'none');
});

// ---------- GROUP DP & SETTINGS ----------
window.openGroupSettings = async () => {
  if (!state.isGroup) return;
  $('group-settings-modal').style.display = 'flex'; $('group-settings-status').textContent = '';
  const snap = await get(child(ref(db), `groups/${state.chatId}`));
  if (!snap.exists()) return;
  state.groupData = snap.val();
  $('edit-group-name').value = state.groupData.name;
  $('group-settings-dp').src = (state.groupData.dp && state.groupData.dp !== "👥") ? state.groupData.dp : DEFAULT_AVATAR;
  loadGroupMembers(state.groupData.owner === state.user);
};

window.closeGroupSettings = () => { $('group-settings-modal').style.display = 'none'; };

window.updateGroupName = async () => {
  const newName = $('edit-group-name').value.trim();
  if (!newName || !state.chatId) return;
  await update(ref(db, `groups/${state.chatId}`), { name: newName });
  const usersSnap = await get(ref(db, 'users'));
  if (usersSnap.exists()) {
    for (const uid of Object.keys(usersSnap.val())) {
      const gSnap = await get(child(ref(db), `userGroups/${uid}/${state.chatId}`));
      if (gSnap.exists()) await update(ref(db, `userGroups/${uid}/${state.chatId}`), { name: newName });
    }
  }
  $('group-settings-status').textContent = "Group Name updated!";
  state.chatName = newName; $('chat-name').textContent = newName;
  setTimeout(() => { $('group-settings-status').textContent = ""; }, 2000);
};

window.addGroupMember = async () => {
  const uidToAdd = $('add-member-uid').value.trim();
  if (!uidToAdd || !state.chatId) return;
  const uSnap = await get(child(ref(db), `users/${uidToAdd}`));
  if (!uSnap.exists()) return alert("User not found!");
  await set(ref(db, `userGroups/${uidToAdd}/${state.chatId}`), { name: state.chatName, dp: state.chatDp });
  $('group-settings-status').textContent = "Member added!";
  $('add-member-uid').value = ""; loadGroupMembers(true);
  setTimeout(() => { $('group-settings-status').textContent = ""; }, 2000);
};

async function loadGroupMembers(isOwner) {
  const list = $('group-members-list'); list.innerHTML = 'Loading...';
  const members = [];
  const usersSnap = await get(ref(db, 'users'));
  if (usersSnap.exists()) {
    const allUsers = usersSnap.val();
    for (const uid of Object.keys(allUsers)) {
      const gSnap = await get(child(ref(db), `userGroups/${uid}/${state.chatId}`));
      if (gSnap.exists()) members.push({ uid, name: allUsers[uid].name });
    }
  }
  list.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const m of members) {
    const div = document.createElement('div'); div.className = 'group-member-item';
    const removeBtn = (isOwner && m.uid !== state.user) ? `<button class="remove-member-btn" data-uid="${escapeHtml(m.uid)}">Remove</button>` : '';
    div.innerHTML = `<span>${escapeHtml(m.name)} (${escapeHtml(m.uid)})</span> ${removeBtn}`;
    const btn = div.querySelector('.remove-member-btn');
    if (btn) btn.onclick = () => window.removeGroupMember(m.uid);
    frag.appendChild(div);
  }
  list.appendChild(frag);
}

window.removeGroupMember = async (uidToRemove) => {
  if (!confirm("Remove this member?")) return;
  await remove(ref(db, `userGroups/${uidToRemove}/${state.chatId}`));
  $('group-settings-status').textContent = "Member removed successfully!";
  loadGroupMembers(true);
};

window.uploadGroupDP = async (event) => {
  const file = event.target.files[0];
  if (!file || !state.chatId) return;
  if (file.size > MAX_FILE_MB * 1024 * 1024) return alert("File too large.");
  const statusText = $('group-settings-status');
  statusText.textContent = "Uploading Group DP...";
  try {
    const fd = new FormData(); fd.append('file', file); fd.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!data.secure_url) throw new Error("Upload failed");
    await update(ref(db, `groups/${state.chatId}`), { dp: data.secure_url });
    const usersSnap = await get(ref(db, 'users'));
    if (usersSnap.exists()) {
      for (const uid of Object.keys(usersSnap.val())) {
        const gSnap = await get(child(ref(db), `userGroups/${uid}/${state.chatId}`));
        if (gSnap.exists()) await update(ref(db, `userGroups/${uid}/${state.chatId}`), { dp: data.secure_url });
      }
    }
    $('group-settings-dp').src = data.secure_url;
    statusText.textContent = "Group DP updated successfully!";
    setChatAvatar(data.secure_url, true, state.chatName);
    loadContactsAndGroups();
  } catch (_) { statusText.textContent = "Upload failed."; }
};

// ---------- MISC HELPERS ----------
function setChatAvatar(dp, isGroup, name) {
  const old = $('chat-avatar'); if (!old) return;
  try {
    const fresh = document.createElement(isGroup || !dp ? 'div' : 'img');
    fresh.id = 'chat-avatar'; fresh.className = 'avatar' + (isGroup ? ' group-avatar' : '');
    if (isGroup || !dp) fresh.textContent = isGroup ? '👥' : (name || '?').charAt(0).toUpperCase();
    else { fresh.src = dp; fresh.alt = ''; }
    old.replaceWith(fresh);
  } catch(e) {}
}
// ---------- HEADER RIGHT-CLICK & PROFILE MENU ----------
const headerArea = $('chat-header-area');
const headerMenu = $('header-menu');

if (headerArea && headerMenu) {
    // Right click event
    headerArea.addEventListener('contextmenu', (e) => {
        if (!state.chatId) return;
        e.preventDefault();
        headerMenu.style.display = 'block';
        headerMenu.style.top = e.offsetY + 'px';
        headerMenu.style.left = e.offsetX + 'px';
    });

    // Long press event (Mobile)
    let pressTimer;
    headerArea.addEventListener('touchstart', (e) => {
        if (!state.chatId) return;
        pressTimer = setTimeout(() => {
            headerMenu.style.display = 'block';
            headerMenu.style.top = '60px';
            headerMenu.style.right = '20px';
        }, 600); // 600ms hold = open menu
    });
    
    headerArea.addEventListener('touchend', () => clearTimeout(pressTimer));
    headerArea.addEventListener('touchmove', () => clearTimeout(pressTimer));

    // Click anywhere else to close menu
    document.addEventListener('click', (e) => {
        if (headerMenu.style.display === 'block' && !headerMenu.contains(e.target)) {
            headerMenu.style.display = 'none';
        }
    });
}

// View Profile Function
window.viewContactProfile = async () => {
    if (!state.chatId || state.isGroup) return alert("Group profile is not available here.");
    
    const snap = await get(child(ref(db), `users/${state.chatId}`));
    if (snap.exists()) {
        const data = snap.val();
        $('profile-dp').src = data.dp || DEFAULT_AVATAR;
        $('profile-name').textContent = data.name;
        $('profile-uid').textContent = data.uid;
        
        // Hide edit options since it's someone else's profile
        $('profile-bio').value = data.bio || "No bio";
        $('profile-bio').disabled = true;
        $('dp-input').style.display = 'none';
        document.querySelector('#profile-modal .btn').style.display = 'none';
        
        $('profile-modal').style.display = 'flex';
    }
};

// Override closeProfile to reset changes
const originalCloseProfile = window.closeProfile;
window.closeProfile = () => {
    originalCloseProfile();
    $('profile-bio').disabled = false;
    $('dp-input').style.display = 'block';
    document.querySelector('#profile-modal .btn').style.display = 'block';
};