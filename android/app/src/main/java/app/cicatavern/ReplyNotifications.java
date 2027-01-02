package app.cicatavern;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** Process-wide like the embedded Node. Never holds an Activity or a WebView.
 * Preferences and notification channels stay on this installation only. */
final class ReplyNotifications implements ReplyTracker.Output {
    private static final String DONE = "reply_done";
    private static final String LIVE = "reply_progress";
    private static final int PROGRESS = 2, COMPLETE = 3, TEST = 4; // 1 belongs to NodeService
    private static ReplyNotifications instance;

    static synchronized ReplyNotifications get(Context context) {
        if (instance == null) instance = new ReplyNotifications(context.getApplicationContext());
        return instance;
    }

    private final Context context;
    private final NotificationManager manager;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ReplyTracker tracker;
    private final String tapKey;
    private volatile String language = "zh";
    private volatile boolean connected;
    private volatile boolean asking;
    private long nextProgressAt;
    private ReplyTracker.Job queued;
    private int queuedCount;
    private final Runnable draw = () -> {
        ReplyTracker.Job job = queued;
        queued = null;
        if (job != null) showProgress(job, queuedCount);
    };

    private ReplyNotifications(Context context) {
        this.context = context;
        manager = context.getSystemService(NotificationManager.class);
        prefs = context.getSharedPreferences("reply_notifications", Context.MODE_PRIVATE);
        tracker = new ReplyTracker(this, mode());
        // MainActivity is exported. Only accept a notification's own immutable
        // intent, including on a cold start after Android reclaimed the process.
        tapKey = prefs.getString("tap", UUID.randomUUID().toString());
        if (!prefs.contains("tap")) prefs.edit().putString("tap", tapKey).apply();
        cancelProgress();
    }

    /** The write end belongs to the embedded Node for its entire lifetime.
     * No listener on the network, no writes to storage as the model streams. */
    int openPipe() {
        try {
            ParcelFileDescriptor[] ends = ParcelFileDescriptor.createPipe();
            int fd = ends[1].detachFd();
            connected = true;
            Thread reader = new Thread(() -> readPipe(ends[0]), "reply-activity");
            reader.setDaemon(true);
            reader.start();
            return fd;
        } catch (IOException unavailable) {
            Log.w("CicaTavern", "Reply notification pipe unavailable");
            return -1;
        }
    }

    private void readPipe(ParcelFileDescriptor fd) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                new ParcelFileDescriptor.AutoCloseInputStream(fd), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                try {
                    JSONObject event = new JSONObject(line);
                    String chat = event.getString("chatId");
                    long turn = event.getLong("turn");
                    String phase = event.getString("phase");
                    main.post(() -> tracker.event(chat, turn, phase));
                } catch (JSONException malformed) {
                    Log.w("CicaTavern", "Invalid reply activity");
                }
            }
        } catch (IOException unavailable) {
            Log.w("CicaTavern", "Reply notification pipe closed");
        } finally {
            connected = false;
            main.post(() -> tracker.service(false));
        }
    }

    void service(boolean on) { tracker.service(on); }
    void foreground(boolean on) { tracker.foreground(on); }
    void viewing(String chat, String lang) {
        language = lang;
        tracker.viewing(chat);
    }

    private String words(String zh, String hant, String en) {
        return "en".equals(language) ? en : "zh-Hant".equals(language) ? hant : zh;
    }

    private String mode() { return prefs.getString("mode", "off"); }

    private void channels() {
        manager.createNotificationChannel(new NotificationChannel(DONE,
            words("写完提醒", "寫完提醒", "Reply ready"), NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel progress = new NotificationChannel(LIVE,
            words("生成进度", "生成進度", "Reply progress"), NotificationManager.IMPORTANCE_LOW);
        progress.setShowBadge(false);
        manager.createNotificationChannel(progress);
    }

    private boolean needsPermission() {
        return Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED;
    }

    private boolean blocked(String id) {
        NotificationChannel channel = manager.getNotificationChannel(id);
        return channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE;
    }

    // This APK still builds against API 35. Only look up the public API 36
    // method on systems that have it. A vendor may still decline promotion.
    private boolean canPromote() {
        if (Build.VERSION.SDK_INT < 36) return false;
        try {
            return Boolean.TRUE.equals(NotificationManager.class.getMethod("canPostPromotedNotifications").invoke(manager));
        } catch (ReflectiveOperationException | SecurityException unavailable) {
            return false;
        }
    }

    String state(Activity activity) {
        try {
            String access = "granted";
            if (!connected) access = "unavailable";
            else if (asking) access = "pending";
            else if (needsPermission()) {
                access = !prefs.getBoolean("asked", false) || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
                    ? "ask" : "blocked";
            } else if (!manager.areNotificationsEnabled()) access = "blocked";
            else if (blocked(DONE)) access = "channel";
            NotificationChannel done = manager.getNotificationChannel(DONE);
            return new JSONObject().put("mode", mode()).put("access", access)
                .put("quiet", done != null && done.getImportance() < NotificationManager.IMPORTANCE_HIGH)
                .put("progress", blocked(LIVE) ? "blocked" : canPromote() ? "auto" : Build.VERSION.SDK_INT >= 36 ? "settings" : "normal").toString();
        } catch (JSONException | RuntimeException error) {
            return "{\"access\":\"unavailable\"}";
        }
    }

    void setMode(String value) {
        if (!"live".equals(value) && !"done".equals(value) && !"off".equals(value)) return;
        prefs.edit().putString("mode", value).apply();
        if ("off".equals(value)) {
            // Leave the foreground service, downloads and other features alone.
            for (StatusBarNotification item : manager.getActiveNotifications()) {
                if (item.getId() == COMPLETE || item.getId() == TEST) manager.cancel(item.getTag(), item.getId());
            }
        } else channels();
        tracker.mode(value);
    }

    void request(Activity activity, int requestCode) {
        if (asking || !needsPermission() || "off".equals(mode())) return;
        asking = true;
        prefs.edit().putBoolean("asked", true).apply();
        activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, requestCode);
    }

    void permissionResult() { asking = false; }

    void settings(Activity activity, String channel) {
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        if ("promotion".equals(channel) && Build.VERSION.SDK_INT >= 36) {
            // Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS. Some phones
            // default this switch to off, separately from notification access.
            intent.setAction("android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS");
        } else if (("done".equals(channel) || "live".equals(channel)) && manager.areNotificationsEnabled()) {
            intent.setAction(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_CHANNEL_ID, "live".equals(channel) ? LIVE : DONE);
        }
        try {
            activity.startActivity(intent);
        } catch (ActivityNotFoundException unavailable) {
            try {
                activity.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName()));
            } catch (ActivityNotFoundException noNotificationsPage) {
                activity.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.getPackageName())));
            }
        }
    }

    private PendingIntent open(String chat) {
        Intent intent = new Intent(context, MainActivity.class)
            .setIdentifier("reply:" + chat)
            .putExtra("replyTap", tapKey)
            .putExtra("replyChat", chat);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    String target(Intent intent) {
        if (intent == null || !tapKey.equals(intent.getStringExtra("replyTap"))) return "";
        String chat = intent.getStringExtra("replyChat");
        return chat != null && chat.matches("[a-zA-Z0-9_-]+") ? chat : "";
    }

    private Notification.Builder builder(String channel, String chat) {
        return new Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentIntent(open(chat))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setLocalOnly(true);
    }

    private String phase(String phase) {
        switch (phase) {
            case "thinking": return words("正在思考", "正在思考", "Thinking");
            case "writing": return words("正在写回复", "正在寫回覆", "Writing your reply");
            case "saving": return words("正在收尾", "正在收尾", "Finishing up");
            case "confirm": return words("等待确认", "等待確認", "Waiting for confirmation");
            default: return words("正在等待模型", "正在等待模型", "Waiting for the model");
        }
    }

    @Override public void progress(ReplyTracker.Job job, int count) {
        // Some models interleave reasoning and text every few tokens. Keep
        // the latest phase without flooding the system or delaying completion.
        queuedCount = count;
        if (queued == null) main.postAtTime(draw, Math.max(SystemClock.uptimeMillis(), nextProgressAt));
        queued = job;
    }

    private void showProgress(ReplyTracker.Job job, int count) {
        nextProgressAt = SystemClock.uptimeMillis() + 1000;
        try {
            if (!manager.areNotificationsEnabled() || blocked(LIVE)) return;
            String title = count == 1 ? phase(job.phase) : words(count + " 段对话正在生成", count + " 段對話正在生成", count + " replies in progress");
            Notification.Builder row = builder(LIVE, job.chat)
                .setContentTitle(title).setCategory(Notification.CATEGORY_PROGRESS)
                .setOnlyAlertOnce(true).setOngoing(true).setProgress(0, 0, true)
                .setWhen(job.started).setUsesChronometer(true).setTimeoutAfter(60 * 60_000L);
            if (canPromote()) {
                // Notification.EXTRA_REQUEST_PROMOTED_ONGOING (36.1). The
                // chronometer gives the chip real elapsed time, never a guessed %.
                row.getExtras().putBoolean("android.requestPromotedOngoing", true);
            }
            manager.notify(PROGRESS, row.build());
        } catch (RuntimeException error) {
            Log.w("CicaTavern", "Could not show reply progress");
        }
    }

    @Override public void cancelProgress() {
        main.removeCallbacks(draw);
        queued = null;
        nextProgressAt = 0;
        manager.cancel(PROGRESS);
    }
    @Override public void read(String chat) { manager.cancel(chat, COMPLETE); }
    @Override public void completed(String chat) { announce(chat, false); }
    boolean test() { return !"off".equals(mode()) && announce("", true); }

    private boolean announce(String chat, boolean test) {
        try {
            if (!manager.areNotificationsEnabled() || blocked(DONE)) return false;
            Notification notification = builder(DONE, chat)
                .setContentTitle(test ? words("测试通知", "測試通知", "Test notification") : words("回复写好了", "回覆寫好了", "Your reply is ready"))
                .setContentText(test ? words("能看到这条消息，就能收到写完提醒。", "能看到這則訊息，就能收到寫完提醒。", "This is how reply alerts will appear.")
                    : words("点此回到对话", "點此回到對話", "Tap to return to the chat"))
                .setAutoCancel(true).setCategory(Notification.CATEGORY_MESSAGE).build();
            manager.notify(chat, test ? TEST : COMPLETE, notification);
            return true;
        } catch (RuntimeException error) {
            Log.w("CicaTavern", "Could not show reply notification");
            return false;
        }
    }
}
