package io.github.bigboss00snake.ffbecompanion;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Updates from GitHub releases.
 *  - On a fresh launch, at most once an hour, and whenever the Account page's "Check for updates" is tapped.
 *  - Install: DownloadManager fetches the release APK into the app's own files (no storage permission), its SHA-256
 *    must match the release's SHA256SUMS.txt, then Android's installer opens. Android itself also refuses an
 *    update that isn't signed with the same key as the installed app.
 *  - Every state change goes to the page as an "app-update" event (Listener), so the Account page can show it.
 *  - The release notes' "What's new" bullets (from site/changelog.json, see release.yml) go with the offer, both in
 *    the prompt and to the page as "notes".
 *  - Only this class touches the network; the WebView still can't reach the internet.
 */
final class UpdateChecker {
    interface Listener { void onState(JSONObject state); }

    private static final long INTERVAL_MS = 60L * 60 * 1000;
    private static final int MAX_BYTES = 1024 * 1024;
    private static final String APK_NAME = "ffbe-companion-update.apk";

    private final Activity activity;
    private final SharedPreferences prefs;
    private final String installed;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile JSONObject last = state("idle");
    private long downloadId = -1;
    private volatile String prompt;

    UpdateChecker(Activity activity, String installedVersion, Listener listener) {
        this.activity = activity;
        this.prefs = activity.getSharedPreferences("updates", Activity.MODE_PRIVATE);
        this.installed = installedVersion;
        this.listener = listener;
    }

    String lastState() { return last.toString(); }

    /** On launch: ask GitHub at most once an hour; between checks, remind about an update already found. */
    void checkOnLaunch() {
        if (System.currentTimeMillis() - prefs.getLong("lastCheck", 0) < INTERVAL_MS) {
            String tag = prefs.getString("latest", null);
            if (tag != null && compare(tag, installed) > 0) { emit(available(tag)); offer(tag); }
            return;
        }
        check(true);
    }

    /** "Check for updates": always asks GitHub. */
    void checkNow() { check(false); }

    private void check(boolean fromLaunch) {
        emit(state("checking"));
        new Thread(() -> {
            try {
                JSONObject rel = fetchJson("https://api.github.com/repos/" + BuildConfig.UPDATE_REPO + "/releases/latest");
                String tag = rel.optString("tag_name", "");
                String url = apkUrl(rel);
                prefs.edit().putLong("lastCheck", System.currentTimeMillis()).putString("latest", tag).putString("url", url)
                        .putString("notes", notes(rel.optString("body", "")).toString()).apply();
                if (url != null && compare(tag, installed) > 0) {
                    emit(available(tag));
                    if (fromLaunch) offer(tag);
                } else {
                    JSONObject s = state("none"); put(s, "latest", tag); emit(s);
                }
            } catch (Exception e) {
                JSONObject s = state("error"); put(s, "message", "Could not reach GitHub. Check your connection and try again."); emit(s);
            }
        }, "update-check").start();
    }

    /** The launch prompt: held here until the page takes it (takePrompt), and drawn by the page as the app's own pop-up
     *  (Install, Later, Skip this version). A skipped version is never offered on launch again. */
    private void offer(String tag) {
        if (tag.equals(prefs.getString("skipped", null))) return;
        prompt = tag;
        JSONObject s = available(tag); put(s, "prompt", true); emit(s);
    }

    /** The held prompt, once (an empty string when there is none). */
    String takePrompt() {
        String tag = prompt;
        prompt = null;
        return tag == null ? "" : available(tag).toString();
    }

    void skip() { String tag = prefs.getString("latest", null); if (tag != null) prefs.edit().putString("skipped", tag).apply(); }

    /** Download the release APK, check its fingerprint, then hand it to Android's installer. */
    void install() {
        String url = prefs.getString("url", null), tag = prefs.getString("latest", "");
        if (url == null || !safe(url) || !url.endsWith(".apk")) { JSONObject s = state("error"); put(s, "message", "No update to install. Tap Check for updates first."); emit(s); return; }
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            // Android asks once: "Allow from this source" for FFBE Companion
            JSONObject s = available(tag); put(s, "state", "permission"); emit(s);
            main.post(() -> {
                try { activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName()))); } catch (Exception ignored) { }
            });
            return;
        }
        File dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        File out = new File(dir, APK_NAME);
        if (out.exists()) out.delete();
        DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url))
                .setTitle("FFBE Companion " + vee(tag))
                .setDescription("Downloading the update")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, APK_NAME);
        downloadId = dm.enqueue(req);
        JSONObject s = available(tag); put(s, "state", "downloading"); put(s, "progress", 0); emit(s);
        main.postDelayed(new Runnable() {
            @Override public void run() {
                try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(downloadId))) {
                    if (c == null || !c.moveToFirst()) { fail("The download was cancelled."); return; }
                    int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    long got = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                    long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                    if (status == DownloadManager.STATUS_SUCCESSFUL) { verifyAndInstall(out, url, tag); return; }
                    if (status == DownloadManager.STATUS_FAILED) { fail("The download failed. Check your connection and try again."); return; }
                    JSONObject p = available(tag); put(p, "state", "downloading"); put(p, "progress", total > 0 ? (int) (got * 100 / total) : -1); emit(p);
                    main.postDelayed(this, 800);
                } catch (Exception e) { fail("The download failed."); }
            }
        }, 800);
    }

    private void verifyAndInstall(File apk, String url, String tag) {
        JSONObject s = available(tag); put(s, "state", "verifying"); emit(s);
        new Thread(() -> {
            try {
                String name = url.substring(url.lastIndexOf('/') + 1);
                String sums = fetchText(url.substring(0, url.lastIndexOf('/') + 1) + "SHA256SUMS.txt");
                String want = null;
                for (String line : sums.split("\n")) {
                    String[] p = line.trim().split("\\s+");
                    if (p.length == 2 && p[1].replace("*", "").equals(name)) want = p[0].toLowerCase(java.util.Locale.ROOT);
                }
                if (want == null || !want.equals(sha256(apk))) { apk.delete(); fail("The download did not match the release's fingerprint, so it was not installed."); return; }
                JSONObject i = available(tag); put(i, "state", "installing"); emit(i);
                main.post(() -> {
                    try {
                        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".updates", apk);
                        activity.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (Exception e) { fail("Android's installer could not be opened."); }
                });
            } catch (Exception e) { fail("Could not check the download's fingerprint. Try again."); }
        }, "update-verify").start();
    }

    private void fail(String message) { JSONObject s = state("error"); put(s, "message", message); emit(s); }

    private void emit(JSONObject s) {
        put(s, "installed", installed);
        last = s;
        listener.onState(s);
    }

    private JSONObject available(String tag) { JSONObject s = state("available"); put(s, "latest", tag); put(s, "notes", savedNotes()); return s; }

    private JSONArray savedNotes() {
        try { return new JSONArray(prefs.getString("notes", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    /** The bullet points under the release notes' "What's new" heading, as plain text (at most 20, 300 characters each). */
    static JSONArray notes(String body) {
        JSONArray out = new JSONArray();
        boolean in = false;
        for (String raw : body.replace("\r", "").split("\n")) {
            String line = raw.trim();
            if (line.startsWith("#")) { in = line.toLowerCase(java.util.Locale.ROOT).replace("’", "'").contains("what's new"); continue; }
            if (!in || !(line.startsWith("- ") || line.startsWith("* "))) continue;
            String t = line.substring(2).replaceAll("\\*\\*|__|`", "").replaceAll("\\[([^\\]]*)\\]\\([^)]*\\)", "$1").trim();
            if (t.isEmpty()) continue;
            out.put(t.length() > 300 ? t.substring(0, 300) + "…" : t);
            if (out.length() >= 20) break;
        }
        return out;
    }
    private static JSONObject state(String st) { JSONObject s = new JSONObject(); put(s, "state", st); return s; }
    private static void put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (Exception ignored) { } }
    private static String vee(String tag) { return "v" + tag.replaceFirst("^[vV]", ""); }

    private String fetchText(String address) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("User-Agent", "FFBE-Companion-Android/" + installed);
        try {
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n, total = 0;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_BYTES) throw new Exception("response too large");
                    out.write(buf, 0, n);
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }

    private JSONObject fetchJson(String address) throws Exception { return new JSONObject(fetchText(address)); }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format(java.util.Locale.ROOT, "%02x", b));
        return sb.toString();
    }

    /** The release's .apk download; only https links on github.com are accepted. */
    private static String apkUrl(JSONObject rel) {
        JSONArray assets = rel.optJSONArray("assets");
        if (assets != null) {
            for (int i = 0; i < assets.length(); i++) {
                JSONObject a = assets.optJSONObject(i);
                if (a != null && a.optString("name").endsWith(".apk") && safe(a.optString("browser_download_url"))) return a.optString("browser_download_url");
            }
        }
        return null;
    }

    private static boolean safe(String url) {
        if (url == null || url.isEmpty()) return false;
        Uri u = Uri.parse(url);
        return "https".equals(u.getScheme()) && "github.com".equals(u.getHost());
    }

    /** Compares versions like "v1.2.10" and "1.2.3" number by number. */
    static int compare(String a, String b) {
        String[] x = a.replaceFirst("^[vV]", "").split("[^0-9]+"), y = b.replaceFirst("^[vV]", "").split("[^0-9]+");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long p = part(x, i), q = part(y, i);
            if (p != q) return p < q ? -1 : 1;
        }
        return 0;
    }

    private static long part(String[] v, int i) {
        if (i >= v.length || v[i].isEmpty() || v[i].length() > 9) return 0; // a malformed tag never crashes the app
        return Long.parseLong(v[i]);
    }
}
