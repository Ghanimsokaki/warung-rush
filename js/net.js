// Online rooms for Co-op and Versus.
// Supabase Realtime is the meeting point: rooms by code, who's in (presence), and the
// handshake that lets players connect to each other directly (WebRTC, peer-to-peer).
// Game messages go over that direct link. If a direct link can't be made (some mobile
// networks and school Wi-Fi block it), they're relayed through Supabase instead.
// The host is the hub: every guest connects to the host only.
(function () {
  const SUPABASE_URL = 'https://qzawchreenbmyythphjj.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_WK1PhWYPEOYG5y8nQy0XGg_dFVbRKBD'; // publishable: safe in the page
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const P2P_WAIT_MS = 8000; // after this, use the relay until (if ever) the direct link opens
  const PING_MS = 2000;
  const LOST_MS = 12000;
  WR.ROOM_SIZE = { coop: [2, 5], versus: [2, 2] };

  let client = null;
  let loading = null;
  /** Load the Supabase library the first time a room is opened. */
  function lib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'js/supabase.min.js';
        s.onload = () => (window.supabase ? resolve(window.supabase) : reject(new Error('lib')));
        s.onerror = () => { loading = null; reject(new Error('lib')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }
  async function getClient() {
    if (client) return client;
    const sb = await lib();
    client = sb.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 40 } },
    });
    return client;
  }

  const newId = () => Math.random().toString(36).slice(2, 10);
  const newCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  WR.cleanRoomCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

  class Room {
    constructor(code, mode, me, isHost) {
      this.code = code;
      this.mode = mode;
      this.me = { ...me, id: newId(), joinedAt: Date.now(), host: isHost, mode };
      this.isHost = isHost;
      this.hostId = isHost ? this.me.id : null;
      this.list = [];
      this.links = new Map(); // peer id -> { pc, dc, state, queue, timer }
      this.seen = new Map(); // peer id -> last message time
      this.handlers = {};
      this.closed = false;
      this.relayOnly = (() => { try { return localStorage.getItem('wr-relay') === '1'; } catch (_) { return false; } })();
    }

    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; }
    emit(ev, ...a) { (this.handlers[ev] || []).forEach((fn) => { try { fn(...a); } catch (e) { console.error(e); } }); }

    async open() {
      const sb = await getClient();
      this.ch = sb.channel('warung-rush:' + this.code, { config: { broadcast: { self: false, ack: false }, presence: { key: this.me.id } } });
      this.ch.on('presence', { event: 'sync' }, () => this.onPresence());
      this.ch.on('broadcast', { event: 'sig' }, ({ payload }) => { if (payload && payload.to === this.me.id) this.onSignal(payload); });
      this.ch.on('broadcast', { event: 'm' }, ({ payload }) => {
        if (!payload || payload.from === this.me.id || (payload.to !== this.me.id && payload.to !== '*')) return;
        this.receive(payload.from, payload.d, 'relay');
      });
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), 12000);
        this.ch.subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            clearTimeout(t);
            try { await this.ch.track(this.me); } catch (e) { reject(e); return; }
            resolve();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            clearTimeout(t);
            if (!this.closed) reject(new Error('offline'));
          } else if (status === 'CLOSED' && !this.closed) {
            this.emit('closed', 'offline');
          }
        });
      });
      this.pingTimer = setInterval(() => this.tick(), PING_MS);
    }

    /** Everyone in the room, host first, then by arrival. */
    players() { return this.list.slice(); }
    host() { return this.list.find((p) => p.host) || null; }

    onPresence() {
      if (!this.ch || this.closed) return;
      const state = this.ch.presenceState();
      const list = [];
      for (const key of Object.keys(state)) {
        const metas = state[key];
        if (metas && metas[0]) list.push({ ...metas[0], id: metas[0].id || key });
      }
      list.sort((a, b) => (b.host - a.host) || (a.joinedAt - b.joinedAt));
      const before = new Set(this.list.map((p) => p.id));
      const now = new Set(list.map((p) => p.id));
      this.list = list;
      const h = this.host();
      if (h && !this.hostId) this.hostId = h.id;
      for (const id of before) if (!now.has(id)) this.dropPeer(id, 'left');
      // Host: start the clock on every guest's link, so one that never connects directly shows as relayed.
      if (this.isHost) for (const p of list) if (p.id !== this.me.id && !this.links.has(p.id)) this.link(p.id);
      // Guests connect to the host once they see it.
      if (!this.isHost && this.hostId && now.has(this.hostId) && !this.links.has(this.hostId)) this.connect(this.hostId);
      if (!this.isHost && this.hostId && before.has(this.hostId) && !now.has(this.hostId)) this.emit('closed', 'host-left');
      this.emit('players', this.players());
    }

    setMeta(patch) {
      Object.assign(this.me, patch);
      if (this.ch) this.ch.track(this.me).catch(() => {});
    }

    // ---------------------------------------------------------------- direct links (WebRTC)
    link(id) {
      let l = this.links.get(id);
      if (!l) {
        l = { state: 'connecting', pc: null, dc: null, ice: [], timer: setTimeout(() => this.setLink(id, 'relay'), this.relayOnly ? 0 : P2P_WAIT_MS) };
        this.links.set(id, l);
        this.seen.set(id, Date.now());
      }
      return l;
    }
    setLink(id, state) {
      const l = this.links.get(id);
      if (!l || l.state === state || (l.state === 'p2p' && state === 'relay')) return;
      l.state = state;
      this.emit('link', id, state);
    }
    newPc(id) {
      const l = this.link(id);
      const pc = new RTCPeerConnection({ iceServers: ICE });
      l.pc = pc;
      pc.onicecandidate = (e) => { if (e.candidate) this.signal(id, 'ice', e.candidate.toJSON()); };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' && this.links.get(id) === l) { l.state = 'connecting'; this.setLink(id, 'relay'); }
      };
      return pc;
    }
    useDc(id, dc) {
      const l = this.link(id);
      l.dc = dc;
      dc.onopen = () => { clearTimeout(l.timer); this.setLink(id, 'p2p'); };
      dc.onclose = () => { if (this.links.get(id) === l && l.state === 'p2p') { l.state = 'connecting'; this.setLink(id, 'relay'); } };
      dc.onmessage = (e) => { try { this.receive(id, JSON.parse(e.data), 'p2p'); } catch (_) {} };
    }
    async connect(hostId) {
      const l = this.link(hostId);
      if (this.relayOnly || typeof RTCPeerConnection === 'undefined') return;
      try {
        const pc = this.newPc(hostId);
        this.useDc(hostId, pc.createDataChannel('wr', { ordered: true }));
        await pc.setLocalDescription(await pc.createOffer());
        this.signal(hostId, 'offer', pc.localDescription.toJSON());
      } catch (e) {
        console.warn('p2p', e);
        clearTimeout(l.timer);
        this.setLink(hostId, 'relay');
      }
    }
    signal(to, kind, data) {
      if (this.ch) this.ch.send({ type: 'broadcast', event: 'sig', payload: { to, from: this.me.id, kind, data } }).catch(() => {});
    }
    async onSignal({ from, kind, data }) {
      try {
        if (kind === 'offer' && this.isHost) {
          if (this.relayOnly || typeof RTCPeerConnection === 'undefined') { this.link(from); return; }
          const old = this.links.get(from);
          if (old && old.pc) old.pc.close();
          const pc = this.newPc(from);
          pc.ondatachannel = (e) => this.useDc(from, e.channel);
          await pc.setRemoteDescription(data);
          await pc.setLocalDescription(await pc.createAnswer());
          this.signal(from, 'answer', pc.localDescription.toJSON());
          this.flushIce(from);
        } else if (kind === 'answer') {
          const l = this.links.get(from);
          if (l && l.pc) { await l.pc.setRemoteDescription(data); this.flushIce(from); }
        } else if (kind === 'ice') {
          const l = this.links.get(from);
          if (!l || !l.pc || !l.pc.remoteDescription) { if (l) l.ice.push(data); return; }
          await l.pc.addIceCandidate(data);
        }
      } catch (e) { console.warn('signal', kind, e && e.message); }
    }
    flushIce(id) {
      const l = this.links.get(id);
      if (!l || !l.pc) return;
      const q = l.ice.splice(0);
      q.forEach((c) => l.pc.addIceCandidate(c).catch(() => {}));
    }
    linkState(id) { const l = this.links.get(id); return l ? l.state : 'none'; }

    // ---------------------------------------------------------------- messages
    /** Send to one player: directly if we can, else through the relay. */
    send(to, msg) {
      if (this.closed) return;
      const l = this.links.get(to);
      if (l && l.dc && l.dc.readyState === 'open') {
        try { l.dc.send(JSON.stringify(msg)); return; } catch (_) { /* fall through to the relay */ }
      }
      if (this.ch) this.ch.send({ type: 'broadcast', event: 'm', payload: { to, from: this.me.id, d: msg } }).catch(() => {});
    }
    /** Host: to every guest. Guest: to the host. Relayed guests share one broadcast. */
    toAll(msg) {
      if (!this.isHost) { if (this.hostId) this.send(this.hostId, msg); return; }
      let relay = false;
      for (const p of this.list) {
        if (p.id === this.me.id) continue;
        const l = this.links.get(p.id);
        if (l && l.dc && l.dc.readyState === 'open') this.send(p.id, msg);
        else relay = true;
      }
      if (relay && this.ch) this.ch.send({ type: 'broadcast', event: 'm', payload: { to: '*', from: this.me.id, d: msg } }).catch(() => {});
    }
    receive(from, msg, via) {
      if (!msg || this.closed) return;
      this.seen.set(from, Date.now());
      if (msg.t === '_ping') return;
      this.emit('msg', from, msg, via);
    }
    tick() {
      const now = Date.now();
      const others = this.isHost ? this.list.filter((p) => p.id !== this.me.id).map((p) => p.id) : this.hostId ? [this.hostId] : [];
      for (const id of others) {
        // Over the relay a ping every 2 s per player adds up; every 6 s is enough there.
        const l = this.links.get(id);
        const direct = l && l.dc && l.dc.readyState === 'open';
        if (direct || Math.floor(now / PING_MS) % 3 === 0) this.send(id, { t: '_ping' });
        if (now - (this.seen.get(id) || now) > LOST_MS) {
          this.seen.set(id, now);
          this.emit('lost', id);
        }
      }
    }
    dropPeer(id, why) {
      const l = this.links.get(id);
      if (l) {
        clearTimeout(l.timer);
        try { if (l.pc) l.pc.close(); } catch (_) {}
        this.links.delete(id);
      }
      this.seen.delete(id);
      this.emit(why === 'left' ? 'left' : 'lost', id);
    }

    leave() {
      if (this.closed) return;
      this.closed = true;
      clearInterval(this.pingTimer);
      for (const id of [...this.links.keys()]) {
        const l = this.links.get(id);
        clearTimeout(l.timer);
        try { if (l.pc) l.pc.close(); } catch (_) {}
      }
      this.links.clear();
      const ch = this.ch;
      this.ch = null;
      if (ch) {
        // Tell the others we're gone, then close the channel (also if untrack hangs).
        let done = false;
        const close = () => { if (!done) { done = true; client && client.removeChannel(ch); } };
        ch.untrack().catch(() => {}).finally(close);
        setTimeout(close, 1500);
      }
    }
  }

  WR.Net = {
    get supported() { return typeof WebSocket !== 'undefined'; },
    /** Make a new room. me: { name, face, level }. */
    async create(mode, me) {
      for (let tries = 0; tries < 3; tries++) {
        const room = new Room(newCode(), mode, me, true);
        await room.open();
        // Someone else already hosting this code? Pick another.
        await new Promise((r) => setTimeout(r, 400));
        if (!room.players().some((p) => p.host && p.id !== room.me.id)) return room;
        room.leave();
      }
      throw new Error('busy');
    },
    /** Join a room by code. Fails with 'not-found', 'full' or 'started'. */
    async join(code, me) {
      const room = new Room(WR.cleanRoomCode(code), null, me, false);
      await room.open();
      const host = await new Promise((resolve) => {
        const t0 = Date.now();
        const check = () => {
          const h = room.host();
          if (h) return resolve(h);
          if (Date.now() - t0 > 4500) return resolve(null);
          setTimeout(check, 150);
        };
        check();
      });
      if (!host) { room.leave(); throw new Error('not-found'); }
      room.mode = host.mode;
      room.me.mode = host.mode;
      room.hostId = host.id;
      const [, max] = WR.ROOM_SIZE[host.mode] || [2, 2];
      const ahead = room.players().filter((p) => p.id !== room.me.id && p.joinedAt <= room.me.joinedAt);
      if (host.started) { room.leave(); throw new Error('started'); }
      if (ahead.length >= max) { room.leave(); throw new Error('full'); }
      return room;
    },
  };
})();
