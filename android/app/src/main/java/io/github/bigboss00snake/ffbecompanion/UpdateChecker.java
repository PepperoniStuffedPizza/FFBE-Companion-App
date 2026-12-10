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
 *  - Checks when the app starts, whenever it comes back to the front (at most every 10 minutes), every 30 minutes
 *    while it stays open, and whenever the Account page's "Check for updates" is tapped. A newer release is offered
 *    once per app run as a pop-up (Install, Later, Skip this version); the Account page always shows it.
 *  - Install: DownloadManager fetches the release APK into the app's own files (no storage permission). The download
 *    is remembered in the app's settings (its id, version and link), not just in memory, so it survives the phone
 *    sleeping, the screen being rebuilt and the app being closed: whenever the app comes back it looks at the
 *    download again. A finished download counts only when its size is the full size and its SHA-256 matches the
 *    release's SHA256SUMS.txt; then it is "ready" (Install update / Delete download). A failed or incomplete one is
 *    "interrupted" (Download again / Delete download). Install on a ready file opens Android's installer without
 *    downloading again; Android itself refuses an update that isn't signed with the same key as the installed app.
 *  - Once the new version is running, its downloaded file is deleted (cleanUp, on every start).
 *  - Every state change goes to the page as an "app-update" event (Listener), so the Account page can show it.
 *  - The release notes' "What's new" bullets (from site/changelog.json, see release.yml) go with the offer.
 *  - Only this class touches the network; the WebView still can't reach the internet.
 */
final class UpdateChecker {
    interface Listener { void onState(JSONObject state); }

    private static final long RESUME_INTERVAL_MS = 10L * 60 * 1000;
    private static final long OPEN_INTERVAL_MS = 30L * 60 * 1000;
    private static final int MAX_BYTES = 1024 * 1024;
    private static final String APK_NAME = "ffbe-companion-update.apk";
    // what this app run has already offered as a pop-up (the screen can be rebuilt; the app run is the same)
    private static String offeredTag, offeredReady, offeredBroken;

    private final Activity activity;
    private final SharedPreferences prefs;
    private final String installed;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile JSONObject last = state("idle");
    private volatile JSONObject prompt;
    private boolean resumed, polling, autoInstall, busy;

    UpdateChecker(Activity activity, String installedVersion, Listener listener) {
        this.activity = activity;
        this.prefs = activity.getSharedPreferences("updates", Activity.MODE_PRIVATE);
        this.installed = installedVersion;
        this.listener = listener;
    }

    String lastState() { return last.toString(); }

    /* ---------- when to check ---------- */

    /** Every start (fresh or rebuilt screen): delete a download the new version no longer needs. onResume, which
     *  Android calls straight after, does the rest. */
    void start() { cleanUp(); }

    /** The app came to the front (also right after it starts): look at the download again (the phone may have
     *  slept or the app been closed), ask GitHub if the last check is 10 minutes old (else offer what the last check
     *  found), and keep asking every 30 minutes while the app stays open. */
    void onResume() {
        resumed = true;
        if (!resumeDownload()) {
            if (System.currentTimeMillis() - prefs.getLong("lastCheck", 0) >= RESUME_INTERVAL_MS) check(true);
            else {
                String tag = prefs.getString("latest", null);
                if (tag != null && prefs.getString("url", null) != null && compare(tag, installed) > 0) { emit(available(tag)); offer(tag); }
            }
        }
        main.removeCallbacks(periodic);
        main.postDelayed(periodic, OPEN_INTERVAL_MS);
    }

    /** Leaving the app (or the phone sleeping): a download that finishes meanwhile is offered with Install / Delete
     *  when the app comes back, rather than opening the installer by itself. */
    void onPause() {
        resumed = false;
        autoInstall = false;
        main.removeCallbacks(periodic);
    }

    private final Runnable periodic = new Runnable() {
        @Override public void run() {
            if (!resumed) return;
            if (prefs.getLong("dlId", -1) < 0) check(true);
            main.postDelayed(this, OPEN_INTERVAL_MS);
        }
    };

    /** "Check for updates": always asks GitHub. */
    void checkNow() { check(false); }

    private void check(boolean offerIt) {
        if (busy) return;
        busy = true;
        emit(state("checking"));
        new Thread(() -> {
            try {
                JSONObject rel = fetchJson("https://api.github.com/repos/" + BuildConfig.UPDATE_REPO + "/releases/latest");
                String tag = rel.optString("tag_name", "");
                String url = apkUrl(rel);
                prefs.edit().putLong("lastCheck", System.currentTimeMillis()).putString("latest", tag).putString("url", url)
                        .putString("notes", notes(rel.optString("body", "")).toString()).apply();
                main.post(() -> {
                    busy = false;
                    if (url != null && compare(tag, installed) > 0) {
                        // a download of this version already under way or done: show that instead of a new offer
                        if (tag.equals(prefs.getString("dlTag", null)) && resumeDownload()) return;
                        emit(available(tag));
                        if (offerIt) offer(tag);
                    } else {
                        JSONObject s = state("none"); put(s, "latest", tag); emit(s);
                    }
                });
            } catch (Exception e) {
                main.post(() -> { busy = false; fail("Could not reach GitHub. Check your connection and try again."); });
            }
        }, "update-check").start();
    }

    /** The "Update available" pop-up, once per version per app run: held until the page takes it (takePrompt) and
     *  drawn by the page as the app's own pop-up. A skipped version is never offered by itself again. */
    private void offer(String tag) {
        if (tag.equals(prefs.getString("skipped", null)) || tag.equals(offeredTag)) return;
        offeredTag = tag;
        JSONObject s = available(tag); put(s, "prompt", true);
        prompt = s;
        emit(s);
    }

    /** The held pop-up, once (an empty string when there is none). */
    String takePrompt() {
        JSONObject p = prompt;
        prompt = null;
        return p == null ? "" : p.toString();
    }

    void skip() { String tag = prefs.getString("latest", null); if (tag != null) prefs.edit().putString("skipped", tag).apply(); }

    /* ---------- download, check, install ---------- */

    /** Install: a ready download opens the installer; one under way is followed; otherwise the APK is downloaded. */
    void install() {
        String url = prefs.getString("url", null), tag = prefs.getString("latest", "");
        if (url == null || !safe(url) || !url.endsWith(".apk")) { fail("No update to install. Tap Check for updates first."); return; }
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            // Android asks once: "Allow from this source" for FFBE Companion
            JSONObject s = available(tag); put(s, "state", "permission"); emit(s);
            main.post(() -> {
                try { activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName()))); } catch (Exception ignored) { }
            });
            return;
        }
        autoInstall = true;
        if (tag.equals(prefs.getString("dlTag", null)) && resumeDownload()) return; // ready (installs) or still running
        startDownload(url, tag);
    }

    /** "Download again" after an interruption. */
    void retry() {
        String url = prefs.getString("dlUrl", prefs.getString("url", null)), tag = prefs.getString("dlTag", prefs.getString("latest", ""));
        deleteFiles();
        if (url == null || !safe(url)) { fail("No update to download. Tap Check for updates first."); return; }
        autoInstall = true;
        startDownload(url, tag);
    }

    /** "Delete download": cancel it if it is running, delete the file, forget it. */
    void deleteDownload() {
        deleteFiles();
        String tag = prefs.getString("latest", null);
        if (tag != null && compare(tag, installed) > 0) emit(available(tag));
        else { JSONObject s = state("none"); if (tag != null) put(s, "latest", tag); emit(s); }
    }

    private void startDownload(String url, String tag) {
        deleteFiles();
        DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url))
                .setTitle("FFBE Companion " + vee(tag))
                .setDescription("Downloading the update")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, APK_NAME);
        long id = dm.enqueue(req);
        prefs.edit().putLong("dlId", id).putString("dlTag", tag).putString("dlUrl", url).remove("dlSha").remove("dlOk").apply();
        JSONObject s = available(tag); put(s, "state", "downloading"); put(s, "progress", 0); emit(s);
        poll();
    }

    /** Looks at the remembered download and shows its state; false when there is none to show. */
    private boolean resumeDownload() {
        long id = prefs.getLong("dlId", -1);
        String tag = prefs.getString("dlTag", null);
        if (id < 0 || tag == null) return false;
        if (compare(tag, installed) <= 0) { deleteFiles(); return false; } // already running that version (cleanUp)
        if (prefs.getString("dlOk", "").equals(okKey(apk()))) { ready(tag); return true; }
        poll();
        return true;
    }

    private void poll() {
        if (polling) return;
        polling = true;
        main.post(pollOnce);
    }

    private final Runnable pollOnce = new Runnable() {
        @Override public void run() {
            long id = prefs.getLong("dlId", -1);
            String tag = prefs.getString("dlTag", "");
            if (id < 0) { polling = false; return; }
            DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (c == null || !c.moveToFirst()) {
                    // DownloadManager no longer knows it (cancelled from the notification, or cleared): a complete
                    // file can still be checked; otherwise it was interrupted
                    polling = false;
                    if (apk().length() > 0) verify(tag, -1); else interrupted(tag, "The download was stopped before it finished.");
                    return;
                }
                int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long got = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                if (status == DownloadManager.STATUS_SUCCESSFUL) { polling = false; verify(tag, total); return; }
                if (status == DownloadManager.STATUS_FAILED) { polling = false; interrupted(tag, "The download failed part-way."); return; }
                JSONObject p = available(tag);
                put(p, "state", status == DownloadManager.STATUS_PAUSED ? "paused" : "downloading");
                put(p, "progress", total > 0 ? (int) (got * 100 / total) : -1);
                emit(p);
                main.postDelayed(this, 800);
            } catch (Exception e) { polling = false; interrupted(tag, "The download could not be read."); }
        }
    };

    /** A finished download: the full size, and the release's own SHA-256 (fetched once, then remembered). */
    private void verify(String tag, long total) {
        File f = apk();
        JSONObject s = available(tag); put(s, "state", "verifying"); emit(s);
        new Thread(() -> {
            try {
                if (!f.exists() || f.length() == 0 || (total > 0 && f.length() != total)) { main.post(() -> interrupted(tag, "The download is incomplete.")); return; }
                String want = prefs.getString("dlSha", null);
                if (want == null) {
                    String url = prefs.getString("dlUrl", "");
                    String name = url.substring(url.lastIndexOf('/') + 1);
                    String sums = fetchText(url.substring(0, url.lastIndexOf('/') + 1) + "SHA256SUMS.txt");
                    for (String line : sums.split("\n")) {
                        String[] p = line.trim().split("\\s+");
                        if (p.length == 2 && p[1].replace("*", "").equals(name)) want = p[0].toLowerCase(java.util.Locale.ROOT);
                    }
                    if (want == null) { main.post(() -> fail("The release has no fingerprint for its APK, so it was not installed.")); return; }
                    prefs.edit().putString("dlSha", want).apply();
                }
                if (!want.equals(sha256(f))) { main.post(() -> interrupted(tag, "The download did not match the release's fingerprint (it may be damaged).")); return; }
                prefs.edit().putString("dlOk", okKey(f)).apply();
                main.post(() -> ready(tag));
            } catch (Exception e) {
                main.post(() -> fail("Could not check the download's fingerprint. Check your connection and try again."));
            }
        }, "update-verify").start();
    }

    /** A complete, checked download: install it now if the person is waiting for it, else offer Install / Delete. */
    private void ready(String tag) {
        if (autoInstall && resumed) { autoInstall = false; openInstaller(tag); return; }
        JSONObject s = available(tag); put(s, "state", "ready");
        if (!tag.equals(offeredReady)) { offeredReady = tag; JSONObject p = available(tag); put(p, "state", "ready"); put(p, "prompt", true); prompt = p; put(s, "prompt", true); }
        emit(s);
    }

    private void interrupted(String tag, String why) {
        autoInstall = false;
        JSONObject s = available(tag); put(s, "state", "interrupted"); put(s, "message", why);
        if (!tag.equals(offeredBroken)) {
            offeredBroken = tag;
            JSONObject p = available(tag); put(p, "state", "interrupted"); put(p, "message", why); put(p, "prompt", true);
            prompt = p; put(s, "prompt", true);
        }
        emit(s);
    }

    private void openInstaller(String tag) {
        File f = apk();
        // the file must still be the checked one (same size and time) before the installer gets it
        if (!prefs.getString("dlOk", "").equals(okKey(f))) { verify(tag, -1); autoInstall = true; return; }
        JSONObject i = available(tag); put(i, "state", "installing"); emit(i);
        try {
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".updates", f);
            activity.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) { fail("Android's installer could not be opened."); }
        // if the installer is closed without installing, the app comes back to a ready download (Install / Delete)
        main.postDelayed(() -> { JSONObject s = available(tag); put(s, "state", "ready"); emit(s); }, 1500);
    }

    /** The new version is running: its download (and any stray update file) is deleted. */
    private void cleanUp() {
        String tag = prefs.getString("dlTag", null);
        if (tag != null && compare(tag, installed) <= 0) deleteFiles();
        if (prefs.getLong("dlId", -1) < 0) {
            File dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            File[] old = dir == null ? null : dir.listFiles((d, n) -> n.endsWith(".apk"));
            if (old != null) for (File f : old) f.delete();
        }
        String latest = prefs.getString("latest", null);
        if (latest != null && compare(latest, installed) <= 0) prefs.edit().remove("notes").apply();
    }

    private void deleteFiles() {
        long id = prefs.getLong("dlId", -1);
        if (id >= 0) {
            try { ((DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE)).remove(id); } catch (Exception ignored) { }
        }
        File f = apk();
        if (f.exists()) f.delete();
        prefs.edit().remove("dlId").remove("dlTag").remove("dlUrl").remove("dlSha").remove("dlOk").apply();
        main.removeCallbacks(pollOnce);
        polling = false;
    }

    private File apk() { return new File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), APK_NAME); }
    private static String okKey(File f) { return f.exists() ? f.length() + ":" + f.lastModified() : "none"; }

    private void fail(String message) { autoInstall = false; JSONObject s = state("error"); put(s, "message", message); emit(s); }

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
