// TOUCHLINE 26 - the chat box (the same as Turbo Town's). It shows while you are online:
// a panel in the bottom right of the online menus, and the last few lines in the bottom
// right during a match. It carries two chats:
//   Public chat - everyone playing. Press T to type.
//   Party chat  - only your party (or your public match). Press / to type.
// Enter sends, Esc stops typing. The server filters bad words and stops spam
// (server/lib/global-chat.js and the party chat in server/lib/rooms.js).
// Admins: Y types an announcement, and their name glows in the chat.
const CHAT_KEEP = 60;            // lines kept
const CHAT_MATCH_LINES = 6;      // lines shown during a match
const CHAT_FADE_MS = 12000;      // and they fade after this long

function chatEl(tag, cls, text) {
 const e = document.createElement(tag);
 if (cls) e.className = cls;
 if (text != null) e.textContent = text;
 return e;
}
// "Name: " in front of a message; an admin's name (m.vip) shimmers and glows
function chatName(m) {
 if (!m.vip) return chatEl('b', null, m.name + ': ');
 const b = chatEl('b');
 b.append(chatEl('span', 'vip', m.name), document.createTextNode(': '));
 return b;
}

class ChatBox {
 constructor(net, me) {
  this.net = net;
  this.me = me;               // { uid, name }
  this.admin = false;
  this.mode = 'hidden';
  this.collapsed = false;
  this.unread = 0;
  this.channel = 'public';    // where typed messages go: 'public', 'party' or 'announce'
  this.party = null;
  this.root = chatEl('div', 'gchat hidden');
  this.head = chatEl('div', 'gchat-head');
  this.title = chatEl('span', 'gchat-title', 'Chat');
  this.toggle = chatEl('button', 'gchat-toggle', '-');
  this.toggle.type = 'button';
  this.toggle.title = 'Hide or show the chat';
  this.head.append(this.title, this.toggle);
  this.log = chatEl('div', 'gchat-log');
  this.form = chatEl('form', 'gchat-form');
  this.chan = chatEl('button', 'gchat-chan', 'ALL');
  this.chan.type = 'button';
  this.chan.title = 'Who sees your message (click to switch)';
  this.input = chatEl('input', 'gchat-input');
  this.input.maxLength = 140;
  this.input.autocomplete = 'off';
  this.sendBtn = chatEl('button', 'gchat-send', 'Send');
  this.sendBtn.type = 'submit';
  this.form.append(this.chan, this.input, this.sendBtn);
  this.root.append(this.head, this.log, this.form);
  document.body.appendChild(this.root);

  this.toggle.addEventListener('click', () => this.setCollapsed(!this.collapsed));
  this.head.addEventListener('click', (e) => { if (e.target === this.head || e.target === this.title) this.setCollapsed(!this.collapsed); });
  this.chan.addEventListener('click', () => { this.setChannel(this.channel === 'public' && this.party ? 'party' : 'public'); this.input.focus(); });
  this.form.addEventListener('submit', (e) => {
   e.preventDefault();
   const text = this.input.value.trim();
   if (text) {
    if (this.channel === 'announce') this.net.request('announce', { text }).catch((err) => this.system(err.message));
    else if (this.channel === 'party' && this.party) this.net.send('chat', { text });
    else this.net.send('gchat', { text });
   }
   this.input.value = '';
   if (this.channel === 'announce') this.setChannel(this.lastChat || 'public');
   if (this.mode === 'match') this.input.blur(); // back to playing
  });
  this.input.addEventListener('keydown', (e) => {
   e.stopPropagation(); // typing never moves your player or opens menus
   if (e.key === 'Escape') { e.preventDefault(); this.input.value = ''; this.input.blur(); }
  });
  this.input.addEventListener('keyup', (e) => e.stopPropagation());
  this.input.addEventListener('focus', () => this.root.classList.add('typing'));
  this.input.addEventListener('blur', () => {
   this.root.classList.remove('typing');
   if (this.channel === 'announce' && !this.input.value.trim()) this.setChannel(this.lastChat || 'public');
  });
  // T opens the public chat, / the party chat (and Enter during a match opens the last one used)
  this.keys = (e) => {
   if (this.mode === 'hidden' || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
   const t = e.target;
   if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
   let want = null;
   if (e.code === 'KeyT') want = 'public';
   else if (e.code === 'KeyY' && this.admin) want = 'announce';
   else if (e.key === '/' || e.code === 'Slash' || e.code === 'NumpadDivide') want = 'party';
   // (Enter also skips celebrations and replays, so then it does not open the chat)
   else if (this.mode === 'match' && e.key === 'Enter' && !(game && ['goal', 'celebrate', 'replay'].includes(game.state))) want = this.channel;
   if (!want) return;
   e.preventDefault(); // so the key is not typed into the box
   if (want === 'party' && !this.party) { this.system('Party chat is for when you are in a party or a public match. Press T for the public chat.'); return; }
   this.setChannel(want);
   if (this.collapsed) this.setCollapsed(false);
   this.input.focus();
   this.root.classList.add('typing'); // (also when the focus event comes late)
  };
  addEventListener('keydown', this.keys);

  net.on('gchatLog', (m) => { this.log.querySelectorAll('.gchat-line:not(.party)').forEach((l) => l.remove()); for (const x of m.list || []) this.add(x, true); });
  net.on('gchat', (m) => this.add(m.m));
  net.on('gchatClear', () => { this.log.querySelectorAll('.gchat-line:not(.party)').forEach((l) => l.remove()); this.system('An admin cleared the public chat.'); });
  net.on('gchatSlow', () => this.system('Slow down a little!'));
  this.setChannel('public');
 }

 remove() { removeEventListener('keydown', this.keys); this.root.remove(); document.body.classList.remove('chat-menu'); }

 // 'menu' (panel bottom right), 'match' (lines bottom right while playing) or 'hidden'
 setMode(mode) {
  if (mode === this.mode) return;
  if (document.activeElement === this.input) this.input.blur();
  this.mode = mode;
  this.root.classList.toggle('hidden', mode === 'hidden');
  this.root.classList.toggle('match', mode === 'match');
  this.root.classList.toggle('menu', mode === 'menu');
  // the menu screens make room for the chat panel on the right
  document.body.classList.toggle('chat-menu', mode === 'menu');
  if (typeof fit === 'function' && mode === 'menu') fit();
  this.setChannel(this.channel);
  if (mode === 'match') this.refreshMatch();
  this.scroll();
 }

 // called when you join or leave a party
 setParty(party) {
  const was = !!this.party;
  this.party = party ? { label: party.public ? 'Match' : 'Party' } : null;
  if (!this.party && this.channel === 'party') this.setChannel('public');
  else this.setChannel(this.channel);
  if (!was && this.party) this.system('Press / to talk to your ' + this.party.label.toLowerCase() + ', T for the public chat.');
 }

 setChannel(ch) {
  if (ch === 'party' && !this.party) ch = 'public';
  if (ch === 'announce' && !this.admin) ch = 'public';
  this.channel = ch;
  if (ch !== 'announce') this.lastChat = ch;
  const party = ch === 'party', ann = ch === 'announce';
  this.chan.textContent = ann ? 'ANNOUNCE' : party ? this.party.label.toUpperCase() : 'ALL';
  this.chan.classList.toggle('party', party);
  this.chan.classList.toggle('ann', ann);
  this.root.classList.toggle('to-party', party);
  this.root.classList.toggle('to-ann', ann);
  const keys = this.party ? 'T: everyone, /: ' + this.party.label.toLowerCase() : 'Press T to chat';
  this.input.placeholder = ann ? 'Announcement to everyone (Enter to send, Esc to stop)'
   : party ? `Message your ${this.party.label.toLowerCase()} (Enter to send)` : this.mode === 'match' ? keys + ', Enter to send' : keys;
  this.input.maxLength = ann ? 200 : 140;
 }

 setCollapsed(on) {
  this.collapsed = on;
  this.root.classList.toggle('collapsed', on);
  this.toggle.textContent = on ? '+' : '-';
  if (!on) { this.unread = 0; this.updateTitle(); this.scroll(); }
 }

 updateTitle() { this.title.textContent = 'Chat' + (this.unread ? ` (${this.unread} new)` : ''); }

 add(m, old = false) {
  if (!m) return;
  if (m.sys === 'announce') {
   const line = chatEl('div', 'gchat-line ann');
   line.append(chatEl('i', 'gchat-tag ann', 'ANNOUNCEMENT'), chatName(m), chatEl('span', null, m.text));
   line.dataset.at = old ? 0 : Date.now();
   this.push(line);
   return;
  }
  if (m.sys) {
   const line = chatEl('div', 'gchat-line sys', m.text);
   line.dataset.at = old ? 0 : Date.now();
   this.push(line);
   return;
  }
  const line = chatEl('div', 'gchat-line' + (m.from === this.me.uid ? ' me' : ''));
  line.append(chatName(m), chatEl('span', null, m.text));
  line.dataset.at = old ? 0 : Date.now();
  this.push(line);
  if (!old && this.collapsed && m.from !== this.me.uid) { this.unread++; this.updateTitle(); }
 }

 // a party message: { from, name, text }; from 0 = the game saying something
 addParty(m) {
  if (!m) return;
  const label = this.party ? this.party.label : 'Party';
  const line = chatEl('div', 'gchat-line party' + (m.from === this.me.uid ? ' me' : '') + (m.from ? '' : ' sys'));
  line.append(chatEl('i', 'gchat-tag', label.toUpperCase()));
  if (m.from) line.append(chatName(m));
  line.append(chatEl('span', null, m.text));
  line.dataset.at = Date.now();
  this.push(line);
  if (this.collapsed && m.from !== this.me.uid) { this.unread++; this.updateTitle(); }
 }

 system(text) {
  const line = chatEl('div', 'gchat-line sys', text);
  line.dataset.at = Date.now();
  this.push(line);
 }

 push(line) {
  this.log.appendChild(line);
  while (this.log.children.length > CHAT_KEEP) this.log.firstChild.remove();
  if (this.mode === 'match') this.refreshMatch();
  this.scroll();
 }

 // during a match only the newest lines show, and they fade unless you are typing
 refreshMatch() {
  const lines = [...this.log.children], now = Date.now();
  lines.forEach((l, i) => {
   const recent = i >= lines.length - CHAT_MATCH_LINES, fresh = now - Number(l.dataset.at || 0) < CHAT_FADE_MS;
   l.classList.toggle('gone', !recent);
   l.classList.toggle('faded', recent && !fresh);
  });
 }

 scroll() { this.log.scrollTop = this.log.scrollHeight; }

 tick() {
  if (this.mode !== 'match') return;
  const now = Date.now();
  if (now - (this.lastFade || 0) > 500) { this.lastFade = now; this.refreshMatch(); }
 }
}

let chatBox = null;
// true while you are typing in the chat (the game then ignores the keys)
function chatTyping() { return !!chatBox && document.activeElement === chatBox.input; }
// every frame: show the chat where it belongs (online.js decides), fade old lines in matches
function chatTick() {
 if (!chatBox) return;
 chatBox.setMode(typeof online !== 'undefined' ? online.chatWanted() : 'hidden');
 chatBox.tick();
}
