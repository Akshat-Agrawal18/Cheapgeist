package app.cheapgeist.phone;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/** A window onto Cheapgeist running on the person's computer. */
public class MainActivity extends Activity {
    private static final String LOCAL = "file:///android_asset/link.html";
    private static final int PICK = 1;
    private WebView web;
    private Link link;
    private ValueCallback<Uri[]> picking;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("link", Context.MODE_PRIVATE);
    }

    static Link saved(Context c) {
        SharedPreferences p = prefs(c);
        return Link.of(p.getString("base", null), p.getString("key", null));
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " CheapgeistPhone/1.5");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Files());
        web.setDownloadListener(new Downloads());
        link = saved(this);
        if (!handle(getIntent())) open(null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handle(intent);
    }

    /** A pairing link from the camera or browser, or a tap on a notification. */
    private boolean handle(Intent intent) {
        Uri data = intent.getData();
        if (data != null && "cheapgeist".equals(data.getScheme()) && "pair".equals(data.getHost())) {
            intent.setData(null);
            offer(Link.parse(data.toString()));
            if (web.getUrl() == null) open(null);
            return true;
        }
        String chat = intent.getStringExtra("chat");
        if (chat != null && link != null) {
            intent.removeExtra("chat");
            open(chat);
            return true;
        }
        return false;
    }

    /** Any web page can send a pairing link, so the person says which computer this is. */
    private void offer(final Link found) {
        if (found == null) {
            Toast.makeText(this, "That is not a link from your computer.", Toast.LENGTH_LONG).show();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Link to this computer?")
                .setMessage(found.base.substring("http://".length()) + "\n\nOnly say yes if you just scanned the code on your own computer.")
                .setNegativeButton("No", null)
                .setPositiveButton("Link", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        link = found;
                        prefs(MainActivity.this).edit().clear().putString("base", found.base).putString("key", found.key).apply();
                        open(null);
                    }
                })
                .show();
    }

    private void open(String chat) {
        if (link == null) {
            web.loadUrl(LOCAL);
            return;
        }
        web.loadUrl(link.home(chat, System.currentTimeMillis()));
        NoticeJob.schedule(this);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
        }
    }

    private void forget() {
        link = null;
        prefs(this).edit().clear().apply();
        NoticeJob.cancel(this);
        web.clearCache(true);
        android.webkit.WebStorage.getInstance().deleteAllData();
        web.loadUrl(LOCAL);
    }

    private class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // Frames hold creations, which are sandboxed; only the page itself may move the app.
            if (!request.isForMainFrame()) return false;
            Uri uri = request.getUrl();
            String url = uri.toString();
            if ("cheapgeist".equals(uri.getScheme())) {
                String local = view.getUrl();
                boolean ours = local != null && (local.startsWith(LOCAL) || (link != null && local.startsWith(link.base + "/")));
                if (!ours) return true;
                if ("forget".equals(uri.getHost())) forget();
                else if ("retry".equals(uri.getHost())) open(null);
                else if ("paste".equals(uri.getHost())) offer(Link.parse(uri.getQueryParameter("link")));
                return true;
            }
            if (url.startsWith(LOCAL) || (link != null && url.startsWith(link.base + "/"))) return false;
            String scheme = uri.getScheme();
            if ("http".equals(scheme) || "https".equals(scheme) || "mailto".equals(scheme)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "Nothing here can open that.", Toast.LENGTH_SHORT).show();
                }
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && link != null) view.loadUrl(LOCAL + "#lost");
        }
    }

    private class Files extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picking != null) picking.onReceiveValue(null);
            picking = callback;
            Intent i = params.createIntent();
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            i.setType("*/*");
            try {
                startActivityForResult(i, PICK);
            } catch (ActivityNotFoundException e) {
                picking = null;
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK || picking == null) return;
        Uri[] found = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                found = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < found.length; i++) found[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                found = new Uri[]{data.getData()};
            }
        }
        picking.onReceiveValue(found);
        picking = null;
    }

    private class Downloads implements DownloadListener {
        @Override
        public void onDownloadStart(String url, String agent, String disposition, String mime, long length) {
            if (link == null || !url.startsWith(link.base + "/file/")) return;
            // Not by the type: the computer sends every file as plain bytes, which would rename report.docx to report.bin.
            String name = URLUtil.guessFileName(url, null, null);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle(name);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
            Toast.makeText(MainActivity.this, "Saving " + name + " to Downloads", Toast.LENGTH_SHORT).show();
        }
    }

    /** Back closes whatever is open in the page first. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.cheapgeistBack && window.cheapgeistBack())", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }
}
