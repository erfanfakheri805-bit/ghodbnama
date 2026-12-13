package ir.hamsu.compass;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.Charset;
import java.security.SecureRandom;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLPeerUnverifiedException;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * Tiny MQTT 3.1.1 client: QoS 0 publish / subscribe (with the retain flag) over TCP or TLS.
 * No external dependencies. One instance == one connection.
 */
final class Mqtt {

    interface Listener {
        void onMessage(String topic, byte[] payload);
        void onClosed(String why);
    }

    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final String host;
    private final int port;
    private final boolean tls;
    private final Listener listener;
    private final String wsPath;          // null = plain MQTT over TCP, otherwise MQTT over WebSocket
    private static final SecureRandom RNG = new SecureRandom();

    private Socket sock;
    private InputStream in;
    private OutputStream out;
    private final Object wlock = new Object();
    private volatile boolean closed;
    private volatile long lastRx;
    private volatile long lastTx;
    private int pid = 1;

    Mqtt(String host, int port, boolean tls, Listener listener) {
        this(host, port, tls, null, listener);
    }

    Mqtt(String host, int port, boolean tls, String wsPath, Listener listener) {
        this.host = host;
        this.port = port;
        this.tls = tls;
        this.wsPath = wsPath;
        this.listener = listener;
    }

    /** Blocking: opens the socket, performs the TLS handshake (if any) and the MQTT CONNECT/CONNACK exchange. */
    void connect(String clientId, int keepAliveSec, int timeoutMs) throws IOException {
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(host, port), timeoutMs);
            s.setTcpNoDelay(true);
            s.setKeepAlive(true);
            if (tls) {
                SSLSocket ss = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(s, host, port, true);
                s = ss;
                ss.setSoTimeout(timeoutMs);
                ss.startHandshake();
                if (!HttpsURLConnection.getDefaultHostnameVerifier().verify(host, ss.getSession())) {
                    throw new SSLPeerUnverifiedException("hostname");
                }
            }
            s.setSoTimeout(timeoutMs);
            sock = s;
            in = s.getInputStream();
            out = s.getOutputStream();
            if (wsPath != null) {
                wsHandshake(in, out);
                in = new WsIn(in, out, wlock);
                out = new WsOut(out);
            }

            ByteArrayOutputStream b = new ByteArrayOutputStream();
            writeStr(b, "MQTT");
            b.write(4);                       // protocol level 3.1.1
            b.write(0x02);                    // clean session
            b.write((keepAliveSec >> 8) & 0xFF);
            b.write(keepAliveSec & 0xFF);
            writeStr(b, clientId);
            sendPacket(0x10, b.toByteArray());

            int h = in.read();
            if (h < 0) throw new EOFException("no connack");
            if ((h >> 4) != 2) throw new IOException("unexpected packet " + (h >> 4));
            int len = readVarLen();
            byte[] body = readFully(len);
            if (len < 2 || body[1] != 0) throw new IOException("refused " + (len >= 2 ? body[1] : -1));
            lastRx = System.currentTimeMillis();
            lastTx = lastRx;
        } catch (IOException e) {
            try { s.close(); } catch (IOException ignored) { }
            throw e;
        }
    }

    /** Starts the background reader (also sends keep-alive pings). Call once after connect(). */
    void start() {
        try { sock.setSoTimeout(20000); } catch (Exception ignored) { }
        Thread t = new Thread(new Runnable() {
            public void run() { loop(); }
        }, "mqtt-rx");
        t.setDaemon(true);
        t.start();
    }

    void subscribe(String filter) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int id = nextPid();
        b.write((id >> 8) & 0xFF);
        b.write(id & 0xFF);
        writeStr(b, filter);
        b.write(0);                           // requested QoS 0
        sendPacket(0x82, b.toByteArray());
    }

    void unsubscribe(String filter) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int id = nextPid();
        b.write((id >> 8) & 0xFF);
        b.write(id & 0xFF);
        writeStr(b, filter);
        sendPacket(0xA2, b.toByteArray());
    }

    void publish(String topic, byte[] payload, boolean retain) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream(payload.length + topic.length() + 4);
        writeStr(b, topic);
        b.write(payload, 0, payload.length);
        sendPacket(0x30 | (retain ? 1 : 0), b.toByteArray());
    }

    boolean isClosed() { return closed; }

    void close() {
        if (closed) return;
        closed = true;
        try {
            synchronized (wlock) {
                if (out != null) {
                    out.write(new byte[]{(byte) 0xE0, 0});
                    out.flush();
                }
            }
        } catch (Exception ignored) { }
        closeQuiet();
    }

    // ---------------------------------------------------------------- internals

    private synchronized int nextPid() {
        int id = pid++;
        if (pid > 65535) pid = 1;
        return id;
    }

    private void closeQuiet() {
        try { if (sock != null) sock.close(); } catch (Exception ignored) { }
    }

    private static void writeStr(ByteArrayOutputStream b, String s) {
        byte[] x = s.getBytes(UTF8);
        b.write((x.length >> 8) & 0xFF);
        b.write(x.length & 0xFF);
        b.write(x, 0, x.length);
    }

    private void sendPacket(int header, byte[] body) throws IOException {
        ByteArrayOutputStream p = new ByteArrayOutputStream(body.length + 5);
        p.write(header);
        int n = body.length;
        do {
            int d = n % 128;
            n /= 128;
            if (n > 0) d |= 0x80;
            p.write(d);
        } while (n > 0);
        p.write(body, 0, body.length);
        synchronized (wlock) {
            out.write(p.toByteArray());
            out.flush();
        }
        lastTx = System.currentTimeMillis();
    }

    private int readByte() throws IOException {
        long end = System.currentTimeMillis() + 30000;
        while (true) {
            try {
                int b = in.read();
                if (b < 0) throw new EOFException("eof");
                return b;
            } catch (SocketTimeoutException e) {
                if (System.currentTimeMillis() > end) throw e;
            }
        }
    }

    private int readVarLen() throws IOException {
        int mult = 1, val = 0, d, i = 0;
        do {
            d = readByte();
            val += (d & 127) * mult;
            mult <<= 7;
            if (++i > 4) throw new IOException("bad length");
        } while ((d & 128) != 0);
        return val;
    }

    private byte[] readFully(int len) throws IOException {
        byte[] buf = new byte[len];
        int off = 0;
        long end = System.currentTimeMillis() + 30000;
        while (off < len) {
            try {
                int n = in.read(buf, off, len - off);
                if (n < 0) throw new EOFException("eof");
                off += n;
            } catch (SocketTimeoutException e) {
                if (System.currentTimeMillis() > end) throw e;
            }
        }
        return buf;
    }

    private void loop() {
        String why = "closed";
        try {
            while (!closed) {
                int h;
                try {
                    h = in.read();
                } catch (SocketTimeoutException e) {
                    if (System.currentTimeMillis() - lastRx > 80000) throw new IOException("keepalive timeout");
                    maybePing();
                    continue;
                }
                if (h < 0) throw new EOFException("eof");
                lastRx = System.currentTimeMillis();
                int len = readVarLen();
                byte[] body = readFully(len);
                handle(h, body);
                maybePing();
            }
        } catch (Exception e) {
            why = String.valueOf(e.getMessage());
        }
        boolean wasOpen = !closed;
        closed = true;
        closeQuiet();
        if (wasOpen) listener.onClosed(why);
    }

    private void maybePing() throws IOException {
        if (System.currentTimeMillis() - lastTx > 15000) sendPacket(0xC0, new byte[0]);
    }

    private void handle(int h, byte[] b) throws IOException {
        int type = h >> 4;
        if (type != 3) return;                // only PUBLISH matters; (SUBACK, PINGRESP, ... are ignored)
        int qos = (h >> 1) & 3;
        if (b.length < 2) return;
        int tl = ((b[0] & 0xFF) << 8) | (b[1] & 0xFF);
        if (2 + tl > b.length) return;
        String topic = new String(b, 2, tl, UTF8);
        int off = 2 + tl;
        int id = -1;
        if (qos > 0) {
            if (off + 2 > b.length) return;
            id = ((b[off] & 0xFF) << 8) | (b[off + 1] & 0xFF);
            off += 2;
        }
        byte[] pl = new byte[b.length - off];
        System.arraycopy(b, off, pl, 0, pl.length);
        if (qos == 1) sendPacket(0x40, new byte[]{(byte) ((id >> 8) & 0xFF), (byte) (id & 0xFF)});
        listener.onMessage(topic, pl);
    }

    // ---------------------------------------------------------------- WebSocket framing (RFC 6455, client side)

    private void wsHandshake(InputStream rin, OutputStream rout) throws IOException {
        byte[] k = new byte[16];
        RNG.nextBytes(k);
        String req = "GET " + wsPath + " HTTP/1.1\r\nHost: " + host + ":" + port + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + Crypto.b64(k) + "\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: mqtt\r\n\r\n";
        rout.write(req.getBytes(UTF8));
        rout.flush();
        StringBuilder sb = new StringBuilder();
        while (sb.length() < 8192) {
            int c = rin.read();
            if (c < 0) throw new EOFException("ws closed");
            sb.append((char) c);
            int n = sb.length();
            if (n >= 4 && sb.charAt(n - 1) == '\n' && sb.charAt(n - 2) == '\r' && sb.charAt(n - 3) == '\n' && sb.charAt(n - 4) == '\r') break;
        }
        String head = sb.toString();
        if (!head.startsWith("HTTP/1.1 101") && !head.startsWith("HTTP/1.0 101")) {
            int e = head.indexOf('\r');
            throw new IOException("ws " + (e > 0 ? head.substring(0, e) : "refused"));
        }
    }

    static byte[] wsFrame(int opcode, byte[] d, int off, int len) {
        int hl = len < 126 ? 2 : (len < 65536 ? 4 : 10);
        byte[] f = new byte[hl + 4 + len];
        f[0] = (byte) (0x80 | opcode);
        if (len < 126) {
            f[1] = (byte) (0x80 | len);
        } else if (len < 65536) {
            f[1] = (byte) (0x80 | 126);
            f[2] = (byte) (len >> 8);
            f[3] = (byte) len;
        } else {
            f[1] = (byte) (0x80 | 127);
            f[6] = (byte) (len >> 24);
            f[7] = (byte) (len >> 16);
            f[8] = (byte) (len >> 8);
            f[9] = (byte) len;
        }
        byte[] mk = new byte[4];
        RNG.nextBytes(mk);
        System.arraycopy(mk, 0, f, hl, 4);
        for (int i = 0; i < len; i++) f[hl + 4 + i] = (byte) (d[off + i] ^ mk[i & 3]);
        return f;
    }

    private static final class WsOut extends OutputStream {
        private final OutputStream raw;

        WsOut(OutputStream raw) { this.raw = raw; }

        @Override public void write(int b) throws IOException { write(new byte[]{(byte) b}, 0, 1); }

        @Override public void write(byte[] b, int off, int len) throws IOException { raw.write(wsFrame(2, b, off, len)); }

        @Override public void flush() throws IOException { raw.flush(); }

        @Override public void close() throws IOException { raw.close(); }
    }

    private static final class WsIn extends InputStream {
        private final InputStream raw;
        private final OutputStream rawOut;
        private final Object lock;
        private int remain;

        WsIn(InputStream raw, OutputStream rawOut, Object lock) {
            this.raw = raw;
            this.rawOut = rawOut;
            this.lock = lock;
        }

        @Override public int read() throws IOException {
            byte[] b = new byte[1];
            int n = read(b, 0, 1);
            return n < 0 ? -1 : (b[0] & 0xFF);
        }

        @Override public int read(byte[] buf, int off, int len) throws IOException {
            if (len == 0) return 0;
            while (remain == 0) {
                if (!nextFrame()) return -1;
            }
            int n = raw.read(buf, off, Math.min(len, remain));
            if (n < 0) throw new EOFException("eof");
            remain -= n;
            return n;
        }

        private int rb() throws IOException {
            long end = System.currentTimeMillis() + 30000;
            while (true) {
                try {
                    int b = raw.read();
                    if (b < 0) throw new EOFException("eof");
                    return b;
                } catch (SocketTimeoutException e) {
                    if (System.currentTimeMillis() > end) throw e;
                }
            }
        }

        /** @return false when the connection was closed by the server */
        private boolean nextFrame() throws IOException {
            int b0 = raw.read();                 // may time out here: nothing consumed yet, the caller simply retries
            if (b0 < 0) return false;
            int op = b0 & 0x0F;
            int b1 = rb();
            long len = b1 & 0x7F;
            if (len == 126) {
                len = (rb() << 8) | rb();
            } else if (len == 127) {
                len = 0;
                for (int i = 0; i < 8; i++) len = (len << 8) | rb();
            }
            if ((b1 & 0x80) != 0) for (int i = 0; i < 4; i++) rb();      // servers must not mask; skip the key if they do
            if (len > 8 * 1024 * 1024) throw new IOException("frame too big");
            if (op == 0x8) return false;
            if (op == 0x9 || op == 0xA) {
                byte[] p = new byte[(int) len];
                for (int i = 0; i < p.length; i++) p[i] = (byte) rb();
                if (op == 0x9) {
                    synchronized (lock) {
                        rawOut.write(wsFrame(0xA, p, 0, p.length));
                        rawOut.flush();
                    }
                }
                return true;
            }
            remain = (int) len;
            return true;
        }
    }
}
