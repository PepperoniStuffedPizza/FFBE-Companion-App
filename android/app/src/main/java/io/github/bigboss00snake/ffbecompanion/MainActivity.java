package io.github.bigboss00snake.ffbecompanion;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.provider.MediaStore;
import android.app.AlertDialog;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;


/**
 * The whole companion runs from the APK's assets/www folder. WebViewAssetLoader serves it at
 * https://appassets.androidplatform.net/assets/www/, a secure origin, so the site's fetch() calls, ES modules
 * and localStorage behave as they do on the web. The WebView never reaches the internet: any other address is
 * answered with a 403 here. The only network call is the update check (UpdateChecker), made natively.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/www/index.html";
    private static final int PICK_FILE = 7;

    private static final int MAX_SAVE = 16 * 1024 * 1024;
    private static final int MAX_ZIP = 64 * 1024 * 1024;

    private WebView web;
    private UpdateChecker updates;
    private ValueCallback<Uri[]> pendingPick;
    /** The page currently shown (kept on the UI thread, read by the bridge, which runs on another thread). */
    private volatile String currentUrl = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF070B1C);
        // Android 15 draws apps edge to edge (behind the status bar and the gesture bar): keep the page clear of
        // them by padding the container with the system bar and camera cut-out insets
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF070B1C);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop(); r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, t, r, b);
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // My Box, teams and imported saves live in localStorage
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSafeBrowsingEnabled(true);
        s.setSupportMultipleWindows(false);    // target="_blank" links come through shouldOverrideUrlLoading

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                WebResourceResponse r = loader.shouldInterceptRequest(req.getUrl());
                if (r != null) return r;
                // nothing outside the app's own files is ever fetched by the page
                return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(java.util.Locale.ROOT);
                if ("https".equals(scheme) && HOST.equals(u.getHost())) return false;
                // only ordinary web links leave the app, opened in the phone's browser; intent:, file:, content:,
                // javascript: and every other scheme are refused, so a link can never start another app's screen
                if ("https".equals(scheme) || "http".equals(scheme)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); } catch (Exception ignored) { }
                }
                return true;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                currentUrl = url == null ? "" : url;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                currentUrl = url == null ? "" : url;
            }
        });

        // the Campaign page's "Choose a file" (save import) and My Box's Import
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingPick != null) pendingPick.onReceiveValue(null);
                pendingPick = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(pick, "Choose a file"), PICK_FILE);
                } catch (Exception e) {
                    pendingPick = null;
                    return false;
                }
                return true;
            }

            // a plain alert() or confirm() gets the app's dialog too, never the WebView's "The page at ... says"
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                dialog().setTitle("FFBE Companion").setMessage(message).setPositiveButton("OK", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.confirm()).show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                dialog().setTitle("FFBE Companion").setMessage(message).setPositiveButton("OK", (d, w) -> result.confirm())
                        .setNegativeButton("Cancel", (d, w) -> result.cancel()).setOnCancelListener(d -> result.cancel()).show();
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        // update states go to the page as an "app-update" event (the Account page's Updates card listens)
        updates = new UpdateChecker(this, BuildConfig.VERSION_NAME, st -> runOnUiThread(() ->
                web.evaluateJavascript("window.dispatchEvent(new CustomEvent('app-update',{detail:" + st.toString() + "}))", null)));

        if (state != null) web.restoreState(state);
        else web.loadUrl(START);
        // the new version is running: delete its downloaded update file (onResume then checks for updates)
        updates.start();
    }

    // updates are checked whenever the app comes to the front and every 30 minutes while it is open, and a
    // download is looked at again after the phone sleeps (UpdateChecker)
    @Override
    protected void onResume() {
        super.onResume();
        updates.onResume();
    }

    @Override
    protected void onPause() {
        updates.onPause();
        super.onPause();
    }

    /** Every dialog in the app, the update prompt included, uses the phone's own dialog style. */
    AlertDialog.Builder dialog() { return new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert); }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILE && pendingPick != null) {
            pendingPick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            pendingPick = null;
            return;
        }
        super.onActivityResult(request, result, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        // the page closes an open pop-up or menu first (window.appBack in core.js); only then does Back leave the page
        web.evaluateJavascript("(window.appBack && window.appBack()) === true", handled -> {
            if ("true".equals(handled)) return;
            if (web.canGoBack()) web.goBack();
            else finish();
        });
    }

    /** window.AndroidBridge: My Box export, and the Account page's update card. Every method answers only the app's own pages. */
    private class Bridge {
        private boolean ours() {
            Uri page = Uri.parse(currentUrl);
            return "https".equals(page.getScheme()) && HOST.equals(page.getHost());
        }

        @JavascriptInterface
        public String appVersion() { return ours() ? BuildConfig.VERSION_NAME : ""; }

        @JavascriptInterface
        public String lastUpdateState() { return ours() ? updates.lastState() : "{}"; }

        @JavascriptInterface
        public void checkUpdate() { if (ours()) updates.checkNow(); }

        @JavascriptInterface
        public void installUpdate() { if (ours()) runOnUiThread(() -> updates.install()); }

        /** The launch "Update available" prompt, handed to the page once; the page draws it as the app's own pop-up. */
        @JavascriptInterface
        public String takePrompt() { return ours() ? updates.takePrompt() : ""; }

        /** "Skip this version" in that prompt. */
        @JavascriptInterface
        public void skipUpdate() { if (ours()) updates.skip(); }

        /** "Delete download": a downloaded (or half-downloaded) update file is removed. */
        @JavascriptInterface
        public void deleteUpdate() { if (ours()) runOnUiThread(() -> updates.deleteDownload()); }

        /** "Download again" after an interrupted download. */
        @JavascriptInterface
        public void retryUpdate() { if (ours()) runOnUiThread(() -> updates.retry()); }

        @JavascriptInterface
        public String saveFile(String name, String text) {
            // only the app's own pages may use the bridge, only for a JSON file of a sensible size, only into
            // Downloads/FFBE Companion (through Android's MediaStore: no storage permission, no other folders)
            Uri page = Uri.parse(currentUrl);
            if (!"https".equals(page.getScheme()) || !HOST.equals(page.getHost())) return "Not allowed.";
            if (name == null || text == null || text.length() > MAX_SAVE) return "Could not save the file.";
            String safe = name.replaceAll("[^A-Za-z0-9._-]+", "_").replaceAll("^\\.+", "");
            if (safe.length() > 80) safe = safe.substring(0, 80);
            if (!safe.endsWith(".json")) safe = safe + ".json";
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/FFBE Companion");
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "Could not save the file.";
                try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(bytes); }
                return "Saved to Downloads/FFBE Companion/" + safe;
            } catch (Exception e) {
                return "Could not save the file.";
            }
        }
        @JavascriptInterface
        public String saveZip(String name, String base64) {
            // the Team Builder's save export (a new Exvius Offline save zip): same rules as saveFile, a .zip in
            // Downloads/FFBE Companion, never over an existing file (MediaStore adds a number to a repeated name)
            Uri page = Uri.parse(currentUrl);
            if (!"https".equals(page.getScheme()) || !HOST.equals(page.getHost())) return "Not allowed.";
            if (name == null || base64 == null || base64.length() > MAX_ZIP / 3 * 4 + 4) return "Could not save the file.";
            String safe = name.replaceAll("[^A-Za-z0-9._-]+", "_").replaceAll("^\\.+", "");
            if (safe.length() > 80) safe = safe.substring(0, 80);
            if (!safe.endsWith(".zip")) safe = safe + ".zip";
            try {
                byte[] bytes = android.util.Base64.decode(base64, android.util.Base64.NO_WRAP);
                if (bytes.length < 22 || bytes[0] != 'P' || bytes[1] != 'K') return "Could not save the file.";
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/zip");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/FFBE Companion");
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "Could not save the file.";
                try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(bytes); }
                return "Saved to Downloads/FFBE Companion/" + safe;
            } catch (Exception e) {
                return "Could not save the file.";
            }
        }
    }
}
