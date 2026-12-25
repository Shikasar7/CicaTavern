package app.cicatavern;

import android.content.Context;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/**
 * Where the story was left and what was typed and not sent, for the page after it had to be loaded again (the app
 * closed by the phone, its renderer gone). On this phone only: not in the story, a backup or the sync. What is in the
 * files is the page's own (web/device-reading.js phoneShelf); here they are only kept, a draft for seven days.
 */
final class ReadingStore {
    private static final long DRAFT_MS = 7L * 24 * 60 * 60 * 1000;
    private static final int MOST = 1_000_000;
    private static final Pattern NAME = Pattern.compile("position|draft-[A-Za-z0-9_-]{1,64}");
    private final File dir;

    ReadingStore(Context context) {
        dir = new File(context.getNoBackupFilesDir(), "reading");
        for (File file : drafts()) {
            if (System.currentTimeMillis() - file.lastModified() > DRAFT_MS) file.delete();
        }
    }

    private File[] drafts() {
        File[] found = dir.listFiles((parent, name) -> name.startsWith("draft-"));
        return found == null ? new File[0] : found;
    }

    synchronized String read(String name) {
        if (!NAME.matcher(name).matches()) return "";
        try (InputStream in = new FileInputStream(new File(dir, name))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[8192];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException none) {
            return "";
        }
    }

    /**
     * An empty text takes the file away. Written beside and moved over, so an app stopped meanwhile leaves the one
     * before whole; not synced to the disk, as the page waits for it (only the phone's power going would lose it).
     */
    synchronized boolean write(String name, String text) {
        if (!NAME.matcher(name).matches() || text.length() > MOST) return false;
        File file = new File(dir, name);
        if (text.isEmpty()) return !file.exists() || file.delete();
        if (!dir.isDirectory() && !dir.mkdirs()) return false;
        File fresh = new File(dir, "new-" + name);
        try (FileOutputStream out = new FileOutputStream(fresh)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (IOException error) {
            fresh.delete();
            return false;
        }
        return fresh.renameTo(file);
    }

    synchronized int draftCount() {
        return drafts().length;
    }

    synchronized boolean forgetDrafts() {
        boolean gone = true;
        for (File file : drafts()) gone &= file.delete();
        return gone;
    }
}
