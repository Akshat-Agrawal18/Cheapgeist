package app.cheapgeist.phone;

import java.net.URLDecoder;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** A link to the person's own computer: its address and the long key. Plain Java, so it can be tested anywhere. */
public final class Link {
    public final String base;
    public final String key;

    private Link(String base, String key) {
        this.base = base;
        this.key = key;
    }

    private static final Pattern PAGE = Pattern.compile("^\\s*(http://([A-Za-z0-9.-]+)(?::(\\d{1,5}))?)/?#k=([A-Za-z0-9_-]{20,100})(?:&.*)?\\s*$");
    private static final Pattern PAIR = Pattern.compile("^cheapgeist://pair/?\\?(.*)$");
    private static final Pattern BASE = Pattern.compile("^http://([A-Za-z0-9.-]+)(?::(\\d{1,5}))?/?$");
    private static final Pattern KEY = Pattern.compile("^[A-Za-z0-9_-]{20,100}$");

    /** Reads either the link shown on the computer or the app's own pairing link. Returns null for anything else. */
    public static Link parse(String text) {
        if (text == null) return null;
        Matcher page = PAGE.matcher(text);
        if (page.matches()) return of(page.group(1), page.group(4));
        Matcher pair = PAIR.matcher(text.trim());
        if (!pair.matches()) return null;
        String u = null;
        String k = null;
        for (String part : pair.group(1).split("&")) {
            int at = part.indexOf('=');
            if (at < 0) continue;
            String name = part.substring(0, at);
            String value = decode(part.substring(at + 1));
            if (name.equals("u")) u = value;
            if (name.equals("k")) k = value;
        }
        return of(u, k);
    }

    public static Link of(String base, String key) {
        if (base == null || key == null || !KEY.matcher(key).matches()) return null;
        Matcher m = BASE.matcher(base);
        if (!m.matches() || !privateHost(m.group(1))) return null;
        if (m.group(2) != null && Integer.parseInt(m.group(2)) > 65535) return null;
        return new Link(base.endsWith("/") ? base.substring(0, base.length() - 1) : base, key);
    }

    /** Only the person's own network: Tailscale, a home network, or a Tailscale name. Never a public website. */
    static boolean privateHost(String host) {
        if (host.equalsIgnoreCase("localhost") || host.toLowerCase().endsWith(".ts.net")) return true;
        if (!host.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return false;
        String[] p = host.split("\\.");
        int a = Integer.parseInt(p[0]);
        int b = Integer.parseInt(p[1]);
        for (String x : p) if (Integer.parseInt(x) > 255) return false;
        return a == 127 || a == 10 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b < 32) || (a == 100 && b >= 64 && b < 128);
    }

    private static String decode(String s) {
        try {
            return URLDecoder.decode(s, "UTF-8");
        } catch (Exception e) {
            return null;
        }
    }

    /** The page to open. The number makes each opening a fresh load, so the key and chat are read again. */
    public String home(String chat, long n) {
        boolean known = chat != null && chat.matches("[A-Za-z0-9_-]{1,64}");
        return base + "/?n=" + n + "#k=" + key + (known ? "&chat=" + chat : "");
    }
}
