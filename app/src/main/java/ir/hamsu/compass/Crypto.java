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
}
