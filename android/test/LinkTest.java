import app.cheapgeist.phone.Link;

/** Run by build.sh on an ordinary computer before the app is packed. */
public class LinkTest {
    static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError(what);
    }

    public static void main(String[] args) {
        String key = "abcdefghijklmnopqrstuvwxyz012345";
        Link a = Link.parse("http://100.101.102.103:41738/#k=" + key);
        check(a != null && a.base.equals("http://100.101.102.103:41738") && a.key.equals(key), "the computer's link");
        Link b = Link.parse("cheapgeist://pair?u=http%3A%2F%2F192.168.1.5%3A41738&k=" + key);
        check(b != null && b.base.equals("http://192.168.1.5:41738"), "the pairing link");
        check(Link.parse("http://mypc.tail1234.ts.net:41738/#k=" + key) != null, "a Tailscale name");
        String[] bad = {
            "http://example.com:41738/#k=" + key, "http://8.8.8.8/#k=" + key, "https://100.64.0.1/#k=" + key,
            "http://100.64.0.1@evil.com/#k=" + key, "http://100.64.0.1.evil.com/#k=" + key, "http://100.64.0.1/#k=short",
            "cheapgeist://pair?u=http%3A%2F%2Fevil.com&k=" + key, "javascript:alert(1)", "", "http://999.1.1.1/#k=" + key
        };
        for (String x : bad) check(Link.parse(x) == null, "refused: " + x);
        check(a.home("abc123", 5).equals("http://100.101.102.103:41738/?n=5#k=" + key + "&chat=abc123"), "home with a chat");
        check(a.home("../x", 5).equals("http://100.101.102.103:41738/?n=5#k=" + key), "a strange chat id is left out");
        System.out.println("Link: ok");
    }
}
