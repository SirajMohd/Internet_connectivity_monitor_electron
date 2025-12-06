const { EventEmitter } = require('events');
const http = require('http');
const https = require('https');
let WebSocketClient = null;
try {
  WebSocketClient = require('ws');
} catch (e) {
  // ws may not be installed in some environments; prober will fall back to HTTP polling
  WebSocketClient = null;
}
const { URL } = require('url');

class Prober extends EventEmitter {
  constructor(options = {}) {
    super();
    this.target = options.target || 'https://example.com/';
    // default polling interval: 1 minute for periodic mode
    this.intervalMs = options.intervalMs || 10 * 1000;
    // continuous polling interval (when continuous mode enabled)
    this.continuousIntervalMs = options.continuousIntervalMs || 5 * 1000;
    this.timeoutMs = options.timeoutMs || 5000; // 5s
    // for continuous monitoring, default threshold is 1 for immediate detection
    this.failureThreshold = options.failureThreshold || (options.continuous ? 1 : 2);
    this._timer = null;
    this._consecutiveFailures = 0;
    this._lastProbe = null;
    this._running = false;
    this._continuous = !!options.continuous;
    this._backoffMs = 1000; // starting backoff for retries when failures occur
    this._ws = null;
    this._useWs = false;
    this._wsSupported = !!WebSocketClient;
  }

  start() {
    if (this._running) return;
    this._running = true;
    // If continuous and target is ws/wss and ws module is available, use WebSocket for main-process monitoring
    try {
      const url = new URL(this.target);
      if (this._continuous && (url.protocol === 'ws:' || url.protocol === 'wss:') && this._wsSupported) {
        this._useWs = true;
        this._startWsClient(url);
        return;
      }
    } catch (e) {
      // ignore parse errors and fallback to HTTP loop
    }

    // start loop: immediate small delay then run continuous/periodic loop
    setTimeout(() => this._runLoop(), 20);
  }

  stop() {
    this._running = false;
    if (this._timer) clearTimeout(this._timer);
    this._timer = null;
    this._consecutiveFailures = 0;
    if (this._ws) {
      try { this._ws.terminate(); } catch (e) {}
      this._ws = null;
    }
  }

  _runLoop() {
    if (!this._running) return;
    // run a probe, then schedule next run depending on result and mode
    this._runProbe().then((hadFailure) => {
      if (!this._running) return;
      // Continuous mode: immediately ping again on success; on failure retry soon
      if (this._continuous) {
        if (hadFailure) {
          // increase backoff and retry sooner
          this._backoffMs = Math.min(this._backoffMs * 2, 60 * 1000);
          const nextDelay = Math.max(this._backoffMs, 500); // at least 500ms
          this._timer = setTimeout(() => this._runLoop(), nextDelay);
        } else {
          // success: reset backoff and ping again almost immediately
          this._backoffMs = 1000;
          this._timer = setTimeout(() => this._runLoop(), 200);
        }
      } else {
        // periodic mode: schedule next at intervalMs
        const nextDelay = (hadFailure ? Math.min(this._backoffMs * 2, 60 * 1000) : this.intervalMs);
        if (hadFailure) this._backoffMs = Math.min(this._backoffMs * 2, 60 * 1000);
        else this._backoffMs = 1000;
        this._timer = setTimeout(() => this._runLoop(), nextDelay);
      }
    }).catch(() => {
      if (!this._running) return;
      this._timer = setTimeout(() => this._runLoop(), this.intervalMs);
    });
  }

  async _runProbe() {
    const url = new URL(this.target);
    return new Promise((resolve) => {
      const start = process.hrtime.bigint();
      const lib = url.protocol === 'https:' ? https : http;
      const opts = {
        method: 'HEAD',
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + (url.search || ''),
        timeout: this.timeoutMs
      };

      const req = lib.request(opts, (res) => {
        const end = process.hrtime.bigint();
        const rttMs = Number(end - start) / 1e6;
        const success = res.statusCode >= 200 && res.statusCode < 400;
        const probe = {
          timestamp: new Date().toISOString(),
          host: this.target,
          type: 'http',
          rtt_ms: Math.round(rttMs),
          success: success ? 1 : 0,
          statusCode: res.statusCode,
          // estimate bytes transferred: response headers + a small request header estimate
          bytes: (function(){
            try {
              // response raw headers available as array [name, value, ...]
              const raw = res.rawHeaders || [];
              let respStr = `HTTP/${res.httpVersion} ${res.statusCode} ${res.statusMessage}\r\n`;
              for (let i=0;i<raw.length;i+=2){
                respStr += raw[i] + ': ' + raw[i+1] + '\r\n';
              }
              respStr += '\r\n';
              const respBytes = Buffer.byteLength(respStr, 'utf8');
              // approximate request header size
              const reqStr = `${opts.method} ${opts.path} HTTP/1.1\r\nHost: ${opts.hostname}\r\n\r\n`;
              const reqBytes = Buffer.byteLength(reqStr, 'utf8');
              return respBytes + reqBytes;
            } catch (e) { return 0; }
          })()
        };

        if (success) {
          if (this._consecutiveFailures >= this.failureThreshold) {
            // outage resolved
            const outage = {
              host: this.target,
              end_ts: probe.timestamp,
              duration_s: Math.round((new Date(probe.timestamp) - new Date(this._outageStart)) / 1000),
              start_ts: this._outageStart,
              fail_count: this._consecutiveFailures
            };
            this.emit('outage', outage);
          }
          this._consecutiveFailures = 0;
          this.emit('probe', probe);
          res.resume();
          resolve(false); // no failure
        } else {
          this._consecutiveFailures++;
          if (this._consecutiveFailures === this.failureThreshold) {
            this._outageStart = probe.timestamp;
            this.emit('outage', { host: this.target, start_ts: this._outageStart, note: 'outage-start' });
          }
          this.emit('probe', probe);
          res.resume();
          resolve(true); // had failure
        }
      });

      req.on('timeout', () => {
        req.abort();
        this._handleFailure('timeout');
        resolve(true);
      });

      req.on('error', (err) => {
        this._handleFailure(err.message || 'error');
        resolve(true);
      });

      req.end();
    });
  }

  _startWsClient(url) {
    if (!WebSocketClient) return this._runLoop();
    try {
      this._ws = new WebSocketClient(this.target);
      this._ws.on('open', () => {
        // connection up
        this._consecutiveFailures = 0;
        // count a small handshake cost estimate
        this.emit('probe', { timestamp: new Date().toISOString(), host: this.target, type: 'ws', rtt_ms: 0, success: 1, bytes: 128 });
        // send periodic pings (library supports ping/pong)
        this._wsPingInterval = setInterval(() => {
          try {
            const pingStart = Date.now();
            // ws ping/pong in ws library is automatic; use ping and wait for pong
            this._ws.ping();
            // measure RTT via pong handler
            this._ws.once('pong', () => {
              const rtt = Date.now() - pingStart;
              this.emit('probe', { timestamp: new Date().toISOString(), host: this.target, type: 'ws', rtt_ms: rtt, success: 1, bytes: 64 });
              this._consecutiveFailures = 0;
            });
            // set a timeout in case pong doesn't arrive
            setTimeout(() => {
              // if no pong handled, treat as failure; _consecutiveFailures will be incremented by error/close
            }, this.timeoutMs + 100);
          } catch (e) {}
        }, this.continuousIntervalMs);
      });

      this._ws.on('error', (err) => {
        this._handleFailure('ws-error');
      });

      this._ws.on('close', () => {
        // attempt reconnect with backoff
        if (this._wsPingInterval) clearInterval(this._wsPingInterval);
        this._ws = null;
        this._consecutiveFailures++;
        if (this._consecutiveFailures >= this.failureThreshold) {
          this._outageStart = new Date().toISOString();
          this.emit('outage', { host: this.target, start_ts: this._outageStart, note: 'outage-start' });
        }
        const backoff = Math.min(this._backoffMs * 2, 60 * 1000);
        setTimeout(() => {
          if (this._running) this._startWsClient(url);
        }, backoff);
      });
    } catch (e) {
      // fallback to HTTP loop
      this._useWs = false;
      setTimeout(() => this._runLoop(), 200);
    }
  }

  _handleFailure(reason) {
    const probe = {
      timestamp: new Date().toISOString(),
      host: this.target,
      type: 'http',
      rtt_ms: null,
      success: 0,
      error: reason
    };
    this._consecutiveFailures++;
    if (this._consecutiveFailures === this.failureThreshold) {
      this._outageStart = probe.timestamp;
      this.emit('outage', { host: this.target, start_ts: this._outageStart, note: 'outage-start' });
    }
    this.emit('probe', probe);
  }
}

module.exports = Prober;
