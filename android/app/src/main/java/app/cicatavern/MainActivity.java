package app.cicatavern;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Starts the embedded server (NodeRuntime), waits for it, then shows the web
 * UI in a WebView. The access token goes in as a cookie, so other apps on the
 * phone that find the port still cannot use it.
 */
public class MainActivity extends Activity {
    private static final int PICK_FILES = 1;
    private static final int ASK_MICROPHONE = 2;
    private static final int ASK_REPLIES = 3;
    private static final long START_TIMEOUT_MS = 60_000;
    // The longest a reply keeps the CPU on, should the page never say it ended.
    private static final long AWAKE_MS = 15 * 60_000;
    // The same for the screen while devices sync (keepScreen): asked again every few seconds as it goes on.
    private static final long SCREEN_MS = 60_000;
    // A hotspot just switched on has its address a moment later, and no callback says so.
    private static final long NETWORKS_AGAIN_MS = 4_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock awake;
    // The bridge (window.AgentTavernAndroid) is in every frame of the WebView, card frames too: each call carries
    // this launch's key, a cookie of the app's own page that an opaque-origin card frame cannot read (web/app.js android).
    private final String bridgeKey = newKey();
    private WebView web;
    private boolean barsHidden;
    private Integer barColor; // the page's colour under the phone's bars (setBars), null until the page said one
    private ValueCallback<Uri[]> pendingChooser;
    // The page's microphone request (语音输入) while Android asks the user for RECORD_AUDIO.
    private PermissionRequest pendingMicrophone;
    private ApkUpdate update;
    private ContentSignals contentSignals;
    private ConnectivityManager.NetworkCallback networks;
    private final Runnable screenOff = () -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    private final Runnable networksAgain = this::saveNetworks;
    private ReadingStore reading;
    private ReplyNotifications replies;
    private final java.util.concurrent.atomic.AtomicReference<String> pendingReply = new java.util.concurrent.atomic.AtomicReference<>("");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // chrome://inspect from a computer the phone has authorised for USB debugging: a debug build only
        // (assembleDebug, as android/README.md says). The release APK keeps its page, chats and keys to itself.
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);

        update = ApkUpdate.attach(this, state -> main.post(() ->
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('cicatavern-apk', { detail: " + state + " }))", null)));
        reading = new ReadingStore(getApplicationContext());
        replies = ReplyNotifications.get(this);
        if (savedInstanceState == null) pendingReply.set(replies.target(getIntent()));
        newWebView();
        recordCrashes();
        contentSignals = ContentSignals.forPackage(getApplicationContext());
        watchNetworks();

        // Show what went wrong last time instead of crashing again.
        String javaCrash = takeCrashFile();
        String nativeCrash = NodeRuntime.previousCrash(getApplicationContext());
        if (javaCrash != null) {
            showMessage("上次打开时应用崩溃了", javaCrash, true);
            return;
        }
        if (nativeCrash != null) {
            showMessage("上次启动时内置 Node 崩溃了", "服务日志的最后一段：\n" + (nativeCrash.isEmpty() ? "（没有输出）" : nativeCrash), true);
            return;
        }
        start();
    }

    /** 全屏 in the visual novel: the status and navigation bars go, until a swipe from the edge brings them back for a moment. */
    @SuppressWarnings("deprecation")
    private void hideBars(boolean hide) {
        barsHidden = hide;
        Window window = getWindow();
        WindowManager.LayoutParams attributes = window.getAttributes();
        attributes.layoutInDisplayCutoutMode = hide ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
        window.setAttributes(attributes);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController bars = window.getInsetsController();
            if (bars == null) return;
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (hide) bars.hide(WindowInsets.Type.systemBars());
            else bars.show(WindowInsets.Type.systemBars());
        } else {
            window.getDecorView().setSystemUiVisibility(hide
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                : View.SYSTEM_UI_FLAG_VISIBLE);
            if (barColor != null) paintBars(barColor);
        }
    }

    /** The status and navigation bars in the page's colour, with dark icons over a light one and light icons over a dark one. */
    @SuppressWarnings("deprecation")
    private void paintBars(int color) {
        barColor = color;
        Window window = getWindow();
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        boolean light = Color.luminance(color) > 0.4f;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController bars = window.getInsetsController();
            int dark = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (bars != null) bars.setSystemBarsAppearance(light ? dark : 0, dark);
        } else {
            View decor = window.getDecorView();
            int dark = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            int now = decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(light ? now | dark : now & ~dark);
        }
    }

    /** This phone's addresses, for 多端同步, as they are now: on a thread of its own, it reads and writes files. */
    private void saveNetworks() {
        File file = NodeRuntime.networksFile(getApplicationContext());
        new Thread(() -> LocalNetworks.save(file), "networks").start();
    }

    /** Kept up to date while the app lives, in the background too: Wi-Fi joined, left or changed. */
    private void watchNetworks() {
        networks = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onLinkPropertiesChanged(Network network, LinkProperties link) {
                saveNetworks();
            }

            @Override
            public void onLost(Network network) {
                saveNetworks();
            }
        };
        try {
            getSystemService(ConnectivityManager.class).registerNetworkCallback(new android.net.NetworkRequest.Builder().build(), networks);
        } catch (RuntimeException unavailable) {
            networks = null; // Still looked at whenever the app comes to the front.
        }
    }

    /**
     * Coming back from another app or the notification shade, the bars stay away. The phone's hotspot is switched there:
     * the addresses are looked at again, once more in a moment.
     */
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            saveNetworks();
            main.removeCallbacks(networksAgain);
            main.postDelayed(networksAgain, NETWORKS_AGAIN_MS);
        }
        if (hasFocus && barsHidden) hideBars(true);
    }

    /** The WebView the app shows, a fresh one in place of any before it (onRenderProcessGone). */
    private void newWebView() {
        if (barsHidden) hideBars(false);
        WebView previous = web;
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // The WebView scales text by the system font size, but the layout is in px:
        // at a large font size labels overflow their buttons and dialogs. Keep the page's own sizes.
        settings.setTextZoom(100);
        // 界面大小 lays the page out narrower through the viewport tag (web/theme.js), which only counts with this on.
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        web.setWebViewClient(new LocalOnlyClient());
        web.setWebChromeClient(new Chooser());
        web.addJavascriptInterface(new Bridge(), "AgentTavernAndroid");
        setContentView(web);
        if (previous != null) previous.destroy();
    }

    private void start() {
        showMessage("正在启动…", "", false);
        startForegroundService(new Intent(this, NodeService.class));
        new Thread(this::startAndConnect, "connect").start();
    }

    /** An uncaught exception is written to crash.txt before the process dies; the next launch shows it. */
    private void recordCrashes() {
        Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        File file = new File(getFilesDir(), "crash.txt");
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            StringWriter trace = new StringWriter();
            error.printStackTrace(new PrintWriter(trace));
            try (OutputStream out = new FileOutputStream(file)) {
                out.write(("线程 " + thread.getName() + "\n" + trace).getBytes(StandardCharsets.UTF_8));
            } catch (IOException ignored) {
                // Nothing more to do while dying.
            }
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }

    private String takeCrashFile() {
        File file = new File(getFilesDir(), "crash.txt");
        if (!file.exists()) return null;
        try (InputStream in = new FileInputStream(file)) {
            byte[] bytes = new byte[(int) Math.min(file.length(), 16000)];
            int n = in.read(bytes);
            return new String(bytes, 0, Math.max(n, 0), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return String.valueOf(e);
        } finally {
            file.delete();
        }
    }

    private void startAndConnect() {
        try {
            NodeRuntime.ensureStarted(getApplicationContext());
        } catch (Throwable e) {
            main.post(() -> showMessage("启动失败", e.getMessage() != null ? e.getMessage() : String.valueOf(e), true));
            return;
        }
        long deadline = System.currentTimeMillis() + START_TIMEOUT_MS;
        while (System.currentTimeMillis() < deadline) {
            if (NodeRuntime.exitCode != null) break;
            String error = NodeRuntime.startupError();
            if (error != null) {
                // Reported here; the next launch should not also call it a crash.
                NodeRuntime.markReady(getApplicationContext());
                main.post(() -> showMessage("服务启动失败", error + "\n\n服务日志：\n" + NodeRuntime.logTail(6000), true));
                return;
            }
            if (healthy()) {
                main.post(this::openApp);
                return;
            }
            try {
                Thread.sleep(250);
            } catch (InterruptedException e) {
                return;
            }
        }
        String reason = NodeRuntime.exitCode != null ? "服务已退出（代码 " + NodeRuntime.exitCode + "）" : "服务一分钟内没有响应";
        main.post(() -> showMessage(reason, NodeRuntime.logTail(8000), true));
    }

    private boolean healthy() {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(base() + "api/health").openConnection();
            connection.setConnectTimeout(1000);
            connection.setReadTimeout(2000);
            connection.setRequestProperty("Cookie", "tavern_key=" + NodeRuntime.token);
            return connection.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static String base() {
        return "http://127.0.0.1:" + NodeRuntime.port + "/";
    }

    /** GET a path of the app's own server into a new file in Downloads; a failure leaves no half-written file behind. */
    private boolean copyToDownloads(String path, String name, String mime) {
        HttpURLConnection connection = null;
        Uri uri = null;
        try {
            connection = (HttpURLConnection) new URL(base() + path.substring(1)).openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(120000);
            connection.setRequestProperty("Cookie", "tavern_key=" + NodeRuntime.token);
            if (connection.getResponseCode() != 200) return false;
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, TextUtils.isEmpty(mime) ? "application/octet-stream" : mime);
            uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return false;
            try (InputStream in = connection.getInputStream(); OutputStream out = getContentResolver().openOutputStream(uri)) {
                if (out == null) throw new IOException("no output stream");
                byte[] buffer = new byte[64 * 1024];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            }
            return true;
        } catch (Exception e) {
            if (uri != null) getContentResolver().delete(uri, null, null);
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void openApp() {
        NodeRuntime.markReady(getApplicationContext());
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setCookie(base(), "tavern_key=" + NodeRuntime.token + "; Path=/");
        cookies.setCookie(base(), "cicatavern_bridge=" + bridgeKey + "; Path=/");
        cookies.flush();
        web.loadUrl(base());
    }

    private String recoveryButton() {
        return contentSignals == null ? "" : "<p><button onclick='AgentTavernAndroid.contentRecovery(\""
            + bridgeKey + "\")'>下次使用原版启动</button></p>";
    }

    /**
     * A plain page for starting and for errors; errors carry the device details
     * and a retry button. Node runs once per process, so once it has started,
     * "retry" means swiping the app away and opening it again.
     */
    private void showMessage(String title, String detail, boolean failed) {
        String body = failed ? detail + "\n\n设备：" + NodeRuntime.deviceInfo() : detail;
        String retry = NodeRuntime.isStarted()
            ? "<p>要重试，在最近任务里划掉本应用，再重新打开。</p><p>"
            : "<p><button onclick='AgentTavernAndroid.retry(\"" + bridgeKey + "\")'>重试</button>";
        String html = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
            + "<style>body{font:16px/1.6 system-ui,sans-serif;margin:24px;color:#ddd;background:#111}"
            + "@media(prefers-color-scheme:light){body{color:#222;background:#fafafa}}"
            + "pre{white-space:pre-wrap;word-break:break-all;font-size:12px;opacity:.8;user-select:text}"
            + "button{font:inherit;padding:8px 18px;margin-right:8px;border-radius:8px;border:1px solid #888;background:transparent;color:inherit}</style>"
            + "<h3>" + TextUtils.htmlEncode(title) + "</h3>"
            + (failed ? retry
                + "<button onclick='AgentTavernAndroid.copy(\"" + bridgeKey + "\", document.querySelector(\"pre\").innerText)'>复制报错</button></p>" : "")
            + (failed ? recoveryButton() : "")
            + "<pre>" + TextUtils.htmlEncode(body) + "</pre>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    /** Back goes a level up in the top window or closes it, or a drawer; with none open, the app goes to the background (it keeps running). */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // The app's own dialogs sit above all; then a card script's window over the app, whose own menus close before it
        // does (web/app.js agentTavernBack). A dialog while the page has not got that far: closed.
        String script = "(() => {"
            + "if (typeof window.agentTavernBack === 'function' && window.agentTavernBack()) return 'closed';"
            + "const d = [...document.querySelectorAll('dialog[open]')].pop();"
            + "if (d) { d.close(); return 'closed' }"
            + "if (document.querySelector('.stage.vn-full')) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 'closed' }"
            + "const app = document.querySelector('.app');"
            + "if (app && (app.classList.contains('show-left') || app.classList.contains('show-right'))) { app.classList.remove('show-left', 'show-right'); return 'closed' }"
            + "return 'none' })()";
        web.evaluateJavascript(script, result -> {
            if (!"\"closed\"".equals(result)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String chat = replies.target(intent);
        if (chat.isEmpty()) return;
        pendingReply.set(chat);
        refreshReplies();
    }

    private void refreshReplies() {
        if (web != null && !isDestroyed()) web.evaluateJavascript("window.dispatchEvent(new Event('cicatavern-replies'))", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        replies.foreground(true);
        refreshReplies();
        if (contentSignals != null) contentSignals.resume();
        if (update == null) return;
        update.foreground(true);
        update.resume();
    }

    @Override
    protected void onPause() {
        replies.foreground(false);
        if (update != null) update.foreground(false);
        if (contentSignals != null) contentSignals.pause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (contentSignals != null) contentSignals.close();
        main.removeCallbacks(networksAgain);
        main.removeCallbacks(screenOff);
        if (networks != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(networks);
        if (update != null) update.detach(this);
        if (isFinishing()) stopService(new Intent(this, NodeService.class));
        web.destroy();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != PICK_FILES) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        ValueCallback<Uri[]> callback = pendingChooser;
        pendingChooser = null;
        if (callback == null) return;
        Uri[] picked = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                picked = new Uri[clip.getItemCount()];
                for (int i = 0; i < picked.length; i++) picked[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                picked = new Uri[] {data.getData()};
            }
        }
        callback.onReceiveValue(picked);
    }

    /**
     * The page's renderer crashed or was killed (a card frame that used up its memory, a phone short of memory).
     * Left to Android, the whole app goes, and the embedded server and a reply being written with it: instead a new
     * WebView says so, and the app opens again only when asked (a page that kills it every time cannot loop).
     */
    private void rendererGone(boolean crashed) {
        newWebView();
        String why = crashed ? "页面的渲染进程崩溃了" : "页面的渲染进程被系统回收了（手机内存不够）";
        String html = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
            + "<style>body{font:16px/1.6 system-ui,sans-serif;margin:24px;color:#ddd;background:#111}"
            + "@media(prefers-color-scheme:light){body{color:#222;background:#fafafa}}"
            + "button{font:inherit;padding:8px 18px;border-radius:8px;border:1px solid #888;background:transparent;color:inherit}</style>"
            + "<h3>" + TextUtils.htmlEncode(why) + "</h3>"
            + "<p>后台服务还在运行，对话和正在写的回复都在。可能是某张卡片的界面占满了内存。</p>"
            + "<p><button onclick='AgentTavernAndroid.reopen(\"" + bridgeKey + "\")'>重新打开</button></p>" + recoveryButton();
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    /** Only the local server opens inside the app; any other link goes to the browser. */
    private final class LocalOnlyClient extends WebViewClient {
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // On the main thread already, and the dead view may not be touched again: replaced at once.
            if (view == web) rendererGone(detail.didCrash());
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if ("127.0.0.1".equals(uri.getHost())) return false;
            // What a card's frame loads in place, as in a browser: its own page (data:, web/shared/frame-world.js) and those it
            // makes (blob:). Nothing outside opens either.
            String scheme = uri.getScheme();
            if (!request.isForMainFrame() && ("data".equalsIgnoreCase(scheme) || "blob".equalsIgnoreCase(scheme))) return false;
            // A card frame moving on by itself, with no tap: dropped, so it can't keep opening other apps.
            if (!request.isForMainFrame() && !request.hasGesture()) return true;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (ActivityNotFoundException ignored) {
                // Nothing can open it.
            }
            return true;
        }
    }

    /**
     * <input type=file>: the system picker; images only when the page asks only for images (reference pictures), else any file
     * (card PNGs, JSON). Also the page's microphone requests (onPermissionRequest).
     */
    private final class Chooser extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingChooser != null) pendingChooser.onReceiveValue(null);
            pendingChooser = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            String[] images = imageTypes(params.getAcceptTypes());
            if (images != null) intent.putExtra(Intent.EXTRA_MIME_TYPES, images);
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(intent, PICK_FILES);
            } catch (ActivityNotFoundException e) {
                pendingChooser = null;
                callback.onReceiveValue(null);
            }
            return true;
        }

        /**
         * 语音输入: the app's own page may record from the microphone once Android has
         * RECORD_AUDIO (asked for on the first press). The camera, or any other origin
         * (a card frame), is refused.
         */
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            Uri origin = request.getOrigin();
            boolean own = origin != null && "127.0.0.1".equals(origin.getHost()) && origin.getPort() == NodeRuntime.port;
            String[] wanted = request.getResources();
            boolean audioOnly = wanted.length > 0;
            for (String resource : wanted) {
                if (!PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) audioOnly = false;
            }
            if (!own || !audioOnly) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                request.grant(wanted);
                return;
            }
            if (pendingMicrophone != null) pendingMicrophone.deny();
            pendingMicrophone = request;
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, ASK_MICROPHONE);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (request == pendingMicrophone) pendingMicrophone = null;
        }
    }

    /** Android's answer about the microphone: the page's request waiting on it is granted or refused (getUserMedia fails). */
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode == ASK_REPLIES) {
            replies.permissionResult();
            refreshReplies();
            return;
        }
        if (requestCode != ASK_MICROPHONE) {
            super.onRequestPermissionsResult(requestCode, permissions, results);
            return;
        }
        PermissionRequest request = pendingMicrophone;
        pendingMicrophone = null;
        if (request == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else request.deny();
    }

    /** The accept list when every entry is an image MIME type, else null (no filter). */
    private static String[] imageTypes(String[] accept) {
        java.util.List<String> types = new java.util.ArrayList<>();
        for (String group : accept == null ? new String[0] : accept) {
            for (String type : group.split(",")) {
                String t = type.trim();
                if (t.isEmpty()) continue;
                if (!t.startsWith("image/")) return null;
                types.add(t);
            }
        }
        return types.isEmpty() ? null : types.toArray(new String[0]);
    }

    private static String newKey() {
        byte[] bytes = new byte[16];
        new java.security.SecureRandom().nextBytes(bytes);
        StringBuilder hex = new StringBuilder();
        for (byte b : bytes) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    /**
     * window.AgentTavernAndroid: story archives go to Downloads (web/app.js saveFile), and binary files of the app's own
     * server (a chat package, a card's PNG: saveDownload); retry and copy on error pages;
     * installUpdate / cancelUpdate / updateState for 设置 → 更多 → 更新 (web/update.js, ApkUpdate). Every call
     * needs this launch's key (bridgeKey); without it nothing happens.
     */
    private final class Bridge {
        private boolean allowed(String key) {
            return bridgeKey.equals(key);
        }

        @JavascriptInterface
        public String replyState(String key) {
            return allowed(key) ? replies.state(MainActivity.this) : "";
        }

        @JavascriptInterface
        public void replyMode(String key, String mode, boolean request) {
            if (!allowed(key)) return;
            main.post(() -> {
                if (isFinishing() || isDestroyed()) return;
                replies.setMode(mode);
                if (request) replies.request(MainActivity.this, ASK_REPLIES);
                refreshReplies();
            });
        }

        @JavascriptInterface
        public void replySettings(String key, String channel) {
            if (allowed(key)) main.post(() -> replies.settings(MainActivity.this, channel));
        }

        @JavascriptInterface
        public boolean testReply(String key) {
            return allowed(key) && replies.test();
        }

        @JavascriptInterface
        public void replyViewing(String key, String chat, String language) {
            if (allowed(key)) main.post(() -> replies.viewing(chat, language));
        }

        @JavascriptInterface
        public void replyForget(String key, String chat) {
            if (allowed(key) && chat != null) main.post(() -> replies.read(chat));
        }

        @JavascriptInterface
        public String takeReply(String key) {
            return allowed(key) ? pendingReply.getAndSet("") : "";
        }

        @JavascriptInterface
        public void contentRecovery(String key) {
            if (!allowed(key)) return;
            main.post(() -> {
                if (contentSignals == null || isFinishing() || isDestroyed()) return;
                new android.app.AlertDialog.Builder(MainActivity.this)
                    .setTitle("下次使用原版启动？")
                    .setMessage("跳过小修复并暂停自动接收。对话和角色卡都会保留。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("使用原版", (dialog, which) -> {
                        String notice = contentSignals.requestRecovery()
                            ? "已保存。请在后台服务完全退出后重新打开应用。"
                            : "无法保存恢复设置，请检查可用空间。";
                        android.widget.Toast.makeText(MainActivity.this, notice, android.widget.Toast.LENGTH_LONG).show();
                    }).show();
            });
        }

        @JavascriptInterface
        public void retry(String key) {
            if (allowed(key)) main.post(MainActivity.this::start);
        }

        /** After the renderer went (rendererGone): the app again, the server never stopped. */
        @JavascriptInterface
        public void reopen(String key) {
            if (allowed(key)) main.post(MainActivity.this::openApp);
        }

        /** 后台运行: whether this app is left out of the phone's battery optimization. */
        @JavascriptInterface
        public boolean batteryFree(String key) {
            return allowed(key) && getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
        }

        /** The phone's own question about it, or this app's page in the settings where there is none. */
        @JavascriptInterface
        public void openBatterySettings(String key) {
            if (!allowed(key)) return;
            main.post(() -> {
                Uri app = Uri.parse("package:" + getPackageName());
                try {
                    startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app));
                } catch (ActivityNotFoundException error) {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
                }
            });
        }

        /** The CPU stays on while a reply is written, the screen off or not; for a while at most, should the page never say it ended. */
        @JavascriptInterface
        public void keepAwake(String key, boolean on) {
            if (!allowed(key)) return;
            main.post(() -> {
                if (awake == null) {
                    awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CicaTavern:reply");
                    awake.setReferenceCounted(false);
                }
                if (on) awake.acquire(AWAKE_MS);
                else if (awake.isHeld()) awake.release();
            });
        }

        /** The screen stays on while devices sync (web/app.js noteSync); for a while at most, should the page never say it ended. */
        @JavascriptInterface
        public void keepScreen(String key, boolean on) {
            if (!allowed(key)) return;
            main.post(() -> {
                main.removeCallbacks(screenOff);
                if (!on) {
                    screenOff.run();
                    return;
                }
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                main.postDelayed(screenOff, SCREEN_MS);
            });
        }

        @JavascriptInterface
        public void copy(String key, String text) {
            if (!allowed(key)) return;
            main.post(() -> {
                android.content.ClipboardManager clipboard = getSystemService(android.content.ClipboardManager.class);
                clipboard.setPrimaryClip(ClipData.newPlainText("CicaTavern 报错", text));
                android.widget.Toast.makeText(MainActivity.this, "已复制", android.widget.Toast.LENGTH_SHORT).show();
            });
        }

        @JavascriptInterface
        public boolean installUpdate(String key, String url, String sha256) {
            return allowed(key) && update.start(url, sha256);
        }

        @JavascriptInterface
        public void cancelUpdate(String key) {
            if (allowed(key)) update.cancel();
        }

        @JavascriptInterface
        public String updateState(String key) {
            return allowed(key) ? update.state() : "{\"step\":\"idle\"}";
        }

        /**
         * A file from the app's own server (only its /api/ paths) into Downloads, in the background: the WebView ignores
         * <a download>, and saveFile carries text only. A toast says how it went.
         */
        @JavascriptInterface
        public boolean saveDownload(String key, String path, String name, String mime) {
            if (!allowed(key) || path == null || !path.startsWith("/api/") || TextUtils.isEmpty(name)) return false;
            new Thread(() -> {
                boolean ok = copyToDownloads(path, name, mime);
                runOnUiThread(() -> android.widget.Toast.makeText(MainActivity.this, (ok ? "已保存到「下载」：" : "保存失败：") + name, android.widget.Toast.LENGTH_LONG).show());
            }, "save-download").start();
            return true;
        }

        @JavascriptInterface
        public void setFullscreen(String key, boolean on) {
            if (allowed(key)) main.post(() -> hideBars(on));
        }

        /** `color`: #rrggbb, the page's colour (web/theme.js syncThemeColor). */
        @JavascriptInterface
        public void setBars(String key, String color) {
            if (!allowed(key) || color == null || !color.matches("#[0-9a-fA-F]{6}")) return;
            int painted = Color.parseColor(color);
            main.post(() -> paintBars(painted));
        }

        /** The place in the story and the drafts, kept on this phone (ReadingStore). */
        @JavascriptInterface
        public String readingRead(String key, String name) {
            return allowed(key) ? reading.read(name) : "";
        }

        @JavascriptInterface
        public boolean readingWrite(String key, String name, String text) {
            return allowed(key) && reading.write(name, text);
        }

        @JavascriptInterface
        public int readingDrafts(String key) {
            return allowed(key) ? reading.draftCount() : 0;
        }

        @JavascriptInterface
        public boolean readingForget(String key) {
            return allowed(key) && reading.forgetDrafts();
        }

        @JavascriptInterface
        public boolean saveFile(String key, String name, String text) {
            if (!allowed(key)) return false;
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return false;
            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                if (out == null) return false;
                out.write(text.getBytes(StandardCharsets.UTF_8));
                return true;
            } catch (Exception e) {
                getContentResolver().delete(uri, null, null);
                return false;
            }
        }
    }
}
