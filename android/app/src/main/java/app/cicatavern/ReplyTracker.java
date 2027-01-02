package app.cicatavern;

import java.util.LinkedHashMap;
import java.util.Map;

/** Serialized on the main thread. A single quiet progress row, independent
 * completion notifications for each chat. Older turns can't end newer ones. */
final class ReplyTracker {
    interface Output {
        void progress(Job job, int count);
        void cancelProgress();
        void completed(String chat);
        void read(String chat);
    }

    static final class Job {
        final String chat;
        final long turn;
        final long started = System.currentTimeMillis();
        String phase = "begin";

        Job(String chat, long turn) {
            this.chat = chat;
            this.turn = turn;
        }
    }

    private final Map<String, Job> active = new LinkedHashMap<>();
    private final Output output;
    private String mode;
    private String viewing = "";
    private boolean foreground;
    private boolean showing;
    private boolean running;

    ReplyTracker(Output output, String mode) {
        this.output = output;
        this.mode = mode;
    }

    void service(boolean on) {
        running = on;
        if (!on) active.clear();
        update();
    }

    void mode(String value) {
        mode = value;
        update();
    }

    void foreground(boolean inFront) {
        foreground = inFront;
        // The app can resume into a different chat from a notification.
        // Only the page that actually became visible acknowledges a reply.
        update();
    }

    void viewing(String chat) {
        viewing = chat;
        if (foreground && !chat.isEmpty()) output.read(chat);
    }

    void event(String chat, long turn, String phase) {
        if (!running) return;
        if ("begin".equals(phase)) {
            active.remove(chat);
            active.put(chat, new Job(chat, turn));
        } else {
            Job job = active.get(chat);
            if (job == null || job.turn != turn) return;
            if ("done".equals(phase) || "end".equals(phase)) {
                active.remove(chat);
                update();
                if ("done".equals(phase) && !"off".equals(mode) && !(foreground && chat.equals(viewing))) {
                    output.completed(chat);
                }
                return;
            }
            job.phase = phase;
        }
        update();
    }

    private void update() {
        if (!foreground && "live".equals(mode) && !active.isEmpty()) {
            showing = true;
            output.progress(active.values().iterator().next(), active.size());
        } else if (showing) {
            showing = false;
            output.cancelProgress();
        }
    }
}
