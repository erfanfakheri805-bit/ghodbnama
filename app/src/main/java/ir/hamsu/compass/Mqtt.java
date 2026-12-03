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

    private Socket sock;
    private InputStream in;
    private OutputStream out;
    private final Object wlock = new Object();
    private volatile boolean closed;
    private volatile long lastRx;
    private volatile long lastTx;
    private int pid = 1;

    Mqtt(String host, int port, boolean tls, Listener listener) {
        this.host = host;
        this.port = port;
        this.tls = tls;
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
}
