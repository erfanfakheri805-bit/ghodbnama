package ir.hamsu.compass;

import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Circle codes, key derivation and AES-256-GCM message protection. */
final class Crypto {
    private Crypto() { }

    static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // no I, L, O, 0, 1
    static final int CODE_LEN = 10;
    private static final SecureRandom RNG = new SecureRandom();
    private static final Charset UTF8 = Charset.forName("UTF-8");

    static String newCode() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < CODE_LEN; i++) sb.append(ALPHABET.charAt(RNG.nextInt(ALPHABET.length())));
        return sb.toString();
    }

    /** Upper-cases the input, drops separators, returns null if it is not a valid circle code. */
    static String normalize(String in) {
        if (in == null) return null;
        String up = in.toUpperCase(Locale.US);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < up.length(); i++) {
            char c = up.charAt(i);
            if (c == ' ' || c == '-' || c == '_' || c == '\u200c' || c == '\u200f' || c == '\u200e') continue;
            if (ALPHABET.indexOf(c) < 0) return null;
            sb.append(c);
        }
        return sb.length() == CODE_LEN ? sb.toString() : null;
    }

    /** Master secret for a code (PBKDF2-HMAC-SHA256, hand-rolled because API 24/25 lack the JCA variant). */
    static byte[] deriveMaster(String code) throws Exception {
        return pbkdf2(code.getBytes(UTF8), "hamsu/circle/v1".getBytes(UTF8), 50000);
    }

    static byte[] pbkdf2(byte[] pw, byte[] salt, int iter) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(pw, "HmacSHA256"));
        mac.update(salt);
        mac.update(new byte[]{0, 0, 0, 1});
        byte[] u = mac.doFinal();
        byte[] t = u.clone();
        for (int i = 1; i < iter; i++) {
            u = mac.doFinal(u);
            for (int j = 0; j < t.length; j++) t[j] ^= u[j];
        }
        return t;
    }

    private static byte[] sub(byte[] master, int tag) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        md.update(master);
        md.update((byte) tag);
        return md.digest();
    }

    /** AES-256 key used to protect every message of the circle. */
    static byte[] encKey(byte[] master) throws Exception { return sub(master, 1); }

    /** Public topic id of the circle (does not reveal the code). */
    static String roomId(byte[] master) throws Exception { return hex(sub(master, 2), 10); }

    static byte[] encrypt(byte[] key, byte[] plain) throws Exception {
        byte[] iv = new byte[12];
        RNG.nextBytes(iv);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        byte[] ct = c.doFinal(plain);
        byte[] out = new byte[1 + 12 + ct.length];
        out[0] = 1;
        System.arraycopy(iv, 0, out, 1, 12);
        System.arraycopy(ct, 0, out, 13, ct.length);
        return out;
    }

    /** Returns null when the data is malformed or was not produced with this key. */
    static byte[] decrypt(byte[] key, byte[] data) {
        try {
            if (data == null || data.length < 1 + 12 + 16 || data[0] != 1) return null;
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, data, 1, 12));
            return c.doFinal(data, 13, data.length - 13);
        } catch (Exception e) {
            return null;
        }
    }

    static String hex(byte[] b) { return hex(b, b.length); }

    static String hex(byte[] b, int n) {
        char[] d = "0123456789abcdef".toCharArray();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n && i < b.length; i++) sb.append(d[(b[i] >> 4) & 15]).append(d[b[i] & 15]);
        return sb.toString();
    }

    static byte[] fromHex(String s) {
        byte[] r = new byte[s.length() / 2];
        for (int i = 0; i < r.length; i++) r[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16);
        return r;
    }

    static String randomHex(int bytes) {
        byte[] b = new byte[bytes];
        RNG.nextBytes(b);
        return hex(b);
    }

    // ---- Base64 (hand written so it works on every API level and in plain-Java tests)
    private static final String B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    private static final String B64U = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

    /** Standard padded Base64 (needed for the WebSocket handshake key). */
    static String b64(byte[] d) { return b64(d, false); }

    /** URL-safe Base64 without padding (used inside SMS texts). */
    static String b64url(byte[] d) { return b64(d, true); }

    private static String b64(byte[] d, boolean url) {
        String a = url ? B64U : B64;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < d.length; i += 3) {
            int b0 = d[i] & 255, b1 = i + 1 < d.length ? d[i + 1] & 255 : 0, b2 = i + 2 < d.length ? d[i + 2] & 255 : 0;
            sb.append(a.charAt(b0 >> 2)).append(a.charAt(((b0 & 3) << 4) | (b1 >> 4)));
            if (i + 1 < d.length) sb.append(a.charAt(((b1 & 15) << 2) | (b2 >> 6))); else if (!url) sb.append('=');
            if (i + 2 < d.length) sb.append(a.charAt(b2 & 63)); else if (!url) sb.append('=');
        }
        return sb.toString();
    }

    static byte[] unb64url(String s) {
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        int acc = 0, bits = 0;
        for (int i = 0; i < s.length(); i++) {
            int v = B64U.indexOf(s.charAt(i));
            if (v < 0) continue;
            acc = (acc << 6) | v;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                o.write((acc >> bits) & 255);
            }
        }
        return o.toByteArray();
    }

    /** 25-byte compact location record: version, member id (8 bytes), lat/lon in micro-degrees, accuracy, time, battery, reason. */
    static byte[] packLoc(String idHex, double lat, double lon, int acc, long tsMs, int batt, int reason) {
        java.nio.ByteBuffer b = java.nio.ByteBuffer.allocate(25);
        b.put((byte) 1);
        b.put(fromHex(idHex));
        b.putInt((int) Math.round(lat * 1e6));
        b.putInt((int) Math.round(lon * 1e6));
        b.putShort((short) Math.max(0, Math.min(65535, acc)));
        b.putInt((int) (tsMs / 1000L));
        b.put((byte) (batt < 0 ? 255 : Math.min(100, batt)));
        b.put((byte) reason);
        return b.array();
    }

    /** @return {lat, lon, acc, tsMs, battery, reason} or null; idOut[0] receives the member id (hex). */
    static double[] unpackLoc(byte[] d, String[] idOut) {
        if (d == null || d.length < 25 || d[0] != 1) return null;
        java.nio.ByteBuffer b = java.nio.ByteBuffer.wrap(d);
        b.get();
        byte[] id = new byte[8];
        b.get(id);
        idOut[0] = hex(id);
        double lat = b.getInt() / 1e6, lon = b.getInt() / 1e6;
        int acc = b.getShort() & 0xFFFF;
        long ts = (b.getInt() & 0xFFFFFFFFL) * 1000L;
        int bt = b.get() & 255, rs = b.get() & 255;
        return new double[]{lat, lon, acc, ts, bt == 255 ? -1 : bt, rs};
    }
}
