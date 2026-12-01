using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace BIMja.Bridge
{
    /// <summary>
    /// A minimal WebSocket server (RFC 6455) on 127.0.0.1 only, for one BIMja client at a time. It uses a plain TCP socket
    /// so it needs no admin rights or URL reservation. The client must ask for /&lt;token&gt; (a one-time secret shown in
    /// Revit) and, when it is a browser, come from an allowed origin.
    /// </summary>
    internal sealed class WsServer : IDisposable
    {
        readonly TcpListener _listener;
        readonly HashSet<string> _origins;
        readonly object _sendLock = new();
        Thread _accept;
        Stream _client;
        TcpClient _tcp;
        volatile bool _running;

        public string Token { get; }
        public int Port { get; }
        public string Address => $"ws://127.0.0.1:{Port}/{Token}";
        public bool Connected => _client != null;
        public event Action<string> Message;
        public event Action<bool> ConnectionChanged;

        public WsServer(int port, IEnumerable<string> origins)
        {
            var bytes = RandomNumberGenerator.GetBytes(24);
            Token = Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            _origins = new HashSet<string>(origins, StringComparer.OrdinalIgnoreCase);
            _listener = new TcpListener(IPAddress.Loopback, port);
            _listener.Start();
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _running = true;
            _accept = new Thread(AcceptLoop) { IsBackground = true, Name = "BIMja bridge" };
            _accept.Start();
        }

        void AcceptLoop()
        {
            while (_running)
            {
                TcpClient tcp;
                try { tcp = _listener.AcceptTcpClient(); } catch { if (!_running) return; continue; }
                var t = new Thread(() => Serve(tcp)) { IsBackground = true, Name = "BIMja bridge client" };
                t.Start();
            }
        }

        void Serve(TcpClient tcp)
        {
            var stream = tcp.GetStream();
            try
            {
                if (!Handshake(stream)) { tcp.Close(); return; }
                // one client at a time: a new connection replaces the old one
                lock (_sendLock) { try { _tcp?.Close(); } catch { } _tcp = tcp; _client = stream; }
                ConnectionChanged?.Invoke(true);
                ReadLoop(stream);
            }
            catch (Exception) { /* connection dropped */ }
            finally
            {
                bool was = false;
                lock (_sendLock) { if (_client == stream) { _client = null; _tcp = null; was = true; } }
                try { tcp.Close(); } catch { }
                if (was) ConnectionChanged?.Invoke(false);
            }
        }

        bool Handshake(Stream s)
        {
            var head = new StringBuilder(); var buf = new byte[1];
            while (!head.ToString().EndsWith("\r\n\r\n"))
            {
                if (s.Read(buf, 0, 1) <= 0 || head.Length > 8192) return false;
                head.Append((char)buf[0]);
            }
            var lines = head.ToString().Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
            var req = lines[0].Split(' ');
            var headers = lines.Skip(1).Select(l => l.Split(new[] { ':' }, 2)).Where(p => p.Length == 2)
                .GroupBy(p => p[0].Trim(), StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First()[1].Trim(), StringComparer.OrdinalIgnoreCase);
            headers.TryGetValue("Origin", out var origin);
            bool okPath = req.Length >= 2 && req[0] == "GET" && req[1] == "/" + Token;
            bool okOrigin = string.IsNullOrEmpty(origin) || _origins.Contains(origin.TrimEnd('/'));
            if (!okPath || !okOrigin || !headers.TryGetValue("Sec-WebSocket-Key", out var key))
            {
                var deny = Encoding.ASCII.GetBytes("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                s.Write(deny, 0, deny.Length);
                return false;
            }
            var accept = Convert.ToBase64String(SHA1.HashData(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
            var resp = Encoding.ASCII.GetBytes("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
            s.Write(resp, 0, resp.Length);
            return true;
        }

        void ReadLoop(Stream s)
        {
            var message = new MemoryStream();
            while (_running)
            {
                var h = ReadExact(s, 2);
                bool fin = (h[0] & 0x80) != 0; int op = h[0] & 0x0F; bool masked = (h[1] & 0x80) != 0; long len = h[1] & 0x7F;
                if (len == 126) { var e = ReadExact(s, 2); len = (e[0] << 8) | e[1]; }
                else if (len == 127) { var e = ReadExact(s, 8); len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | e[i]; }
                if (len > 64L * 1024 * 1024) throw new IOException("frame too large");
                var mask = masked ? ReadExact(s, 4) : null;
                var data = ReadExact(s, (int)len);
                if (mask != null) for (int i = 0; i < data.Length; i++) data[i] ^= mask[i % 4];
                switch (op)
                {
                    case 0x8: SendFrame(0x8, Array.Empty<byte>(), s); return;            // close
                    case 0x9: SendFrame(0xA, data, s); continue;                        // ping → pong
                    case 0xA: continue;                                                 // pong
                    case 0x1: case 0x0:                                                 // text, continuation
                        message.Write(data, 0, data.Length);
                        if (fin) { var text = Encoding.UTF8.GetString(message.ToArray()); message.SetLength(0); Message?.Invoke(text); }
                        continue;
                    default: continue;                                                  // binary: ignored
                }
            }
        }

        static byte[] ReadExact(Stream s, int n)
        {
            var b = new byte[n]; int got = 0;
            while (got < n) { int r = s.Read(b, got, n - got); if (r <= 0) throw new IOException("closed"); got += r; }
            return b;
        }

        public bool Send(string text)
        {
            var s = _client; if (s == null) return false;
            try { SendFrame(0x1, Encoding.UTF8.GetBytes(text), s); return true; } catch { return false; }
        }

        void SendFrame(int op, byte[] data, Stream s)
        {
            lock (_sendLock)
            {
                var head = new List<byte> { (byte)(0x80 | op) };
                if (data.Length < 126) head.Add((byte)data.Length);
                else if (data.Length <= 0xFFFF) { head.Add(126); head.Add((byte)(data.Length >> 8)); head.Add((byte)data.Length); }
                else { head.Add(127); for (int i = 7; i >= 0; i--) head.Add((byte)((long)data.Length >> (8 * i))); }
                s.Write(head.ToArray(), 0, head.Count);
                s.Write(data, 0, data.Length);
                s.Flush();
            }
        }

        public void Dispose()
        {
            _running = false;
            try { _listener.Stop(); } catch { }
            lock (_sendLock) { try { _tcp?.Close(); } catch { } _client = null; _tcp = null; }
        }
    }
}
