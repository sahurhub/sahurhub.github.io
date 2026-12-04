// Stockfish (WASM, single-threaded lite build) running in a Web Worker, spoken to over UCI.
// One search runs at a time; further searches wait in a queue.

const ENGINE_URL = new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url).href;

export function parseInfo(line, sideToMove) {
  const t = line.split(' ');
  const info = { depth: 0, multipv: 1, cp: null, mate: null, pv: [], bound: false, nodes: 0 };
  for (let i = 1; i < t.length; i++) {
    const k = t[i];
    if (k === 'depth') info.depth = +t[++i];
    else if (k === 'multipv') info.multipv = +t[++i];
    else if (k === 'nodes') info.nodes = +t[++i];
    else if (k === 'score') {
      const kind = t[++i]; const v = +t[++i];
      if (kind === 'cp') info.cp = v; else info.mate = v;
      if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') { info.bound = true; i++; }
    } else if (k === 'pv') { info.pv = t.slice(i + 1); break; }
  }
  if (!info.pv.length) return null;
  // Stockfish scores are from the side to move: turn them into White's point of view.
  if (sideToMove === 'b') {
    if (info.cp !== null) info.cp = -info.cp;
    if (info.mate !== null) info.mate = -info.mate;
  }
  info.move = info.pv[0];
  return info;
}

export class Engine {
  constructor() {
    this.worker = null;
    this.ready = null;
    this.listeners = new Set();
    this.queue = Promise.resolve();
    this.searching = false;
    this.failed = false;
    this.options = {};
  }

  _start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(ENGINE_URL);
      } catch (e) { this.failed = true; reject(e); return; }
      this.worker.onmessage = (e) => { const line = String(e.data); for (const fn of [...this.listeners]) fn(line); };
      this.worker.onerror = (e) => { this.failed = true; reject(e); };
      const onLine = (line) => {
        if (line === 'uciok') {
          this.listeners.delete(onLine);
          this._send('setoption name Hash value 16');
          this.isReady().then(resolve);
        }
      };
      this.listeners.add(onLine);
      this._send('uci');
    });
    return this.ready;
  }

  _send(cmd) { if (this.worker) this.worker.postMessage(cmd); }

  isReady() {
    return new Promise((resolve) => {
      const fn = (line) => { if (line === 'readyok') { this.listeners.delete(fn); resolve(); } };
      this.listeners.add(fn);
      this._send('isready');
    });
  }

  setOption(name, value) {
    if (this.options[name] === value) return;
    this.options[name] = value;
    this._send(`setoption name ${name} value ${value}`);
  }

  // search(fen, { depth, movetime, nodes, multipv, options, onInfo }) -> { bestmove, lines: [info...] }
  search(fen, opts = {}) {
    const run = async () => {
      await this._start();
      if (opts.options) for (const [k, v] of Object.entries(opts.options)) this.setOption(k, v);
      this.setOption('MultiPV', opts.multipv || 1);
      await this.isReady();
      const side = fen.split(' ')[1];
      const lines = [];
      const result = await new Promise((resolve) => {
        const fn = (line) => {
          if (line.startsWith('info ') && line.includes(' pv ')) {
            const info = parseInfo(line, side);
            if (info && !info.bound) {
              lines[info.multipv - 1] = info;
              if (opts.onInfo) opts.onInfo(info, lines);
            }
          } else if (line.startsWith('bestmove')) {
            this.listeners.delete(fn);
            const parts = line.split(' ');
            resolve({ bestmove: parts[1] === '(none)' ? null : parts[1], lines: lines.filter(Boolean) });
          }
        };
        this.listeners.add(fn);
        this._send(`position fen ${fen}`);
        let go = 'go';
        if (opts.depth) go += ` depth ${opts.depth}`;
        if (opts.movetime) go += ` movetime ${Math.round(opts.movetime)}`;
        if (opts.nodes) go += ` nodes ${opts.nodes}`;
        if (!opts.depth && !opts.movetime && !opts.nodes) go += ' depth 12';
        this.searching = true;
        this._send(go);
      });
      this.searching = false;
      return result;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  stop() { if (this.searching) this._send('stop'); }

  newGame() { if (this.worker) { this._send('ucinewgame'); } }

  terminate() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.ready = null;
    this.options = {};
    this.listeners.clear();
  }
}
