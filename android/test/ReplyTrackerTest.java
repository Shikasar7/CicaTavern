package app.cicatavern;

import java.util.ArrayList;
import java.util.List;

/** Standalone JVM regression test. No emulator, Android classes or user data. */
public final class ReplyTrackerTest implements ReplyTracker.Output {
    private final List<String> events = new ArrayList<>();

    public void progress(ReplyTracker.Job job, int count) {
        events.add("progress " + job.chat + " " + job.phase + " " + count);
    }
    public void cancelProgress() { events.add("clear"); }
    public void completed(String chat) { events.add("complete " + chat); }
    public void read(String chat) { events.add("read " + chat); }

    private void expect(String... expected) {
        if (!events.equals(List.of(expected))) throw new AssertionError("Expected " + List.of(expected) + ", got " + events);
        events.clear();
    }

    private void run() {
        ReplyTracker tracker = new ReplyTracker(this, "off");
        tracker.service(true);
        tracker.event("a", 1, "begin");
        tracker.event("a", 1, "done");
        expect();
        tracker.mode("done");
        tracker.event("a", 2, "begin");
        tracker.event("a", 2, "writing");
        tracker.event("a", 2, "done");
        tracker.event("a", 2, "done");
        expect("complete a");
        tracker.viewing("a");
        tracker.foreground(true);
        tracker.viewing("a");
        tracker.mode("live");
        tracker.event("a", 3, "begin");
        tracker.event("a", 3, "done");
        tracker.event("b", 4, "begin");
        tracker.event("b", 4, "done");
        expect("read a", "complete b");
        tracker.event("a", 5, "begin");
        tracker.event("a", 5, "thinking");
        tracker.foreground(false);
        tracker.event("b", 6, "begin");
        tracker.event("a", 5, "done");
        tracker.event("b", 6, "end");
        expect("progress a thinking 1", "progress a thinking 2", "progress b begin 1", "complete a", "clear");
        tracker.event("b", 7, "begin");
        tracker.event("b", 8, "begin");
        tracker.event("b", 7, "done"); // Previous job finished saving late.
        tracker.mode("off");
        tracker.event("b", 8, "done");
        expect("progress b begin 1", "progress b begin 1", "clear");
        tracker.mode("live");
        tracker.event("b", 9, "begin");
        tracker.foreground(true);
        tracker.foreground(false);
        tracker.service(false);
        tracker.event("b", 9, "done");
        tracker.service(true);
        expect("progress b begin 1", "clear", "progress b begin 1", "clear");
        tracker.foreground(true);
        tracker.viewing("b");
        expect("read b"); // A notification brought us to b. Do not clear a.
    }

    public static void main(String[] args) {
        new ReplyTrackerTest().run();
    }
}
