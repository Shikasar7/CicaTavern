package app.cicatavern;

import android.content.Context;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.AtomicFile;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** The WebView cannot decide whether a download is over Wi-Fi. Keep just two flags and a timestamp.
 * Only builds with a content config monitor the default path, and only while the UI is in front. */
final class ContentSignals {
    private final ConnectivityManager manager;
    private final File root;
    private final HandlerThread thread = new HandlerThread("content-network");
    private final Handler work;
    private ConnectivityManager.NetworkCallback watching;
    private Network active;
    private boolean wifi;
    private boolean metered = true;

    static File root(Context context) {
        return new File(context.getNoBackupFilesDir(), "content-updates");
    }

    static String build(Context context) {
        try {
            return String.valueOf(context.getPackageManager().getPackageInfo(context.getPackageName(), 0).getLongVersionCode());
        } catch (PackageManager.NameNotFoundException e) {
            return ""; // The runtime refuses an unidentifiable build. Normal startup still works.
        }
    }

    static ContentSignals forPackage(Context context) {
        try (InputStream ignored = context.getAssets().open("nodejs-project/content-updates.json")) {
            return new ContentSignals(context);
        } catch (IOException absent) {
            return null;
        }
    }

    private ContentSignals(Context context) {
        root = root(context);
        manager = context.getSystemService(ConnectivityManager.class);
        thread.start();
        work = new Handler(thread.getLooper());
    }

    private void publish(boolean onWifi, boolean limited) {
        wifi = onWifi;
        metered = limited;
        String json = "{\"at\":" + System.currentTimeMillis() + ",\"wifi\":" + wifi + ",\"metered\":" + metered + "}";
        AtomicFile signal = new AtomicFile(new File(root, "network.json"));
        FileOutputStream out = null;
        try {
            out = signal.startWrite();
            out.write(json.getBytes(StandardCharsets.UTF_8));
            signal.finishWrite(out);
        } catch (IOException e) {
            signal.failWrite(out);
            signal.delete();
            Log.w("CicaTavern", "Could not save content network state");
        }
    }

    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            if (watching == null) return;
            publish(wifi, metered);
            work.postDelayed(this, 30_000);
        }
    };

    void resume() {
        work.post(() -> {
            if (watching != null || manager == null) return;
            publish(false, true);
            watching = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network network) {
                    if (watching != this) return;
                    active = network;
                    publish(false, true);
                }
                @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                    if (watching != this || !network.equals(active)) return;
                    boolean usable = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                    publish(usable && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI),
                            !usable || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED));
                }
                @Override public void onLost(Network network) {
                    if (watching != this || !network.equals(active)) return;
                    active = null;
                    publish(false, true);
                }
            };
            try {
                manager.registerDefaultNetworkCallback(watching, work);
                work.postDelayed(refresh, 30_000);
            } catch (RuntimeException unavailable) {
                watching = null;
                Log.w("CicaTavern", "Network status unavailable; content downloads remain manual");
            }
        });
    }

    void pause() {
        work.post(() -> {
            if (watching == null) return;
            work.removeCallbacks(refresh);
            ConnectivityManager.NetworkCallback old = watching;
            watching = null;
            active = null;
            try {
                manager.unregisterNetworkCallback(old);
            } catch (RuntimeException ignored) {
                // An already queued callback will see that it no longer owns the signal.
            }
            publish(false, true);
        });
    }

    void close() {
        pause();
        thread.quitSafely();
    }

    boolean requestRecovery() {
        try {
            if (!root.isDirectory() && !root.mkdirs()) return false;
            File marker = new File(root, "safe-next");
            return marker.createNewFile() || marker.isFile();
        } catch (IOException e) {
            return false;
        }
    }
}
