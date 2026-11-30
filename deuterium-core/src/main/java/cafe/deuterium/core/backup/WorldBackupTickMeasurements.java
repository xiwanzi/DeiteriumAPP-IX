package cafe.deuterium.core.backup;

import com.destroystokyo.paper.event.server.ServerTickEndEvent;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;
import org.bukkit.event.EventHandler;
import org.bukkit.event.HandlerList;
import org.bukkit.event.Listener;
import org.bukkit.plugin.java.JavaPlugin;

final class WorldBackupTickMeasurements implements Listener, AutoCloseable {
    private static final Pattern RUN_ID = Pattern.compile("^world-b_[0-9]{8}_[0-9]{6}$");
    private static final long MAX_WINDOW_MS = TimeUnit.MINUTES.toMillis(50);
    private static final int MAX_TICKS = 64_000;

    private final Path directory;
    private final AtomicReference<SampleWindow> window = new AtomicReference<>();
    private String ready;
    private String previousID;
    private String pendingResult;
    private volatile boolean closed;

    WorldBackupTickMeasurements(JavaPlugin plugin, Path directory) {
        this.directory = directory;
        plugin.getServer().getPluginManager().registerEvents(this, plugin);
    }

    @EventHandler
    public void onTickEnd(ServerTickEndEvent event) {
        SampleWindow active = window.get();
        if (active != null && Double.isFinite(event.getTickDuration()) && event.getTickDuration() >= 0) {
            active.add(Math.round(event.getTickDuration() * 1_000));
        }
    }

    synchronized void poll() {
        if (closed) {
            return;
        }
        SampleWindow active = window.get();
        try {
            String requested = requestedID();
            if (active != null && !active.id.equals(requested)) {
                window.set(null);
                long[] values = active.finish();
                Arrays.sort(values);
                pendingResult = active.id + " " + values.length + " "
                    + percentile(values, 95) + " " + percentile(values, 99);
                active = null;
            }
            if (pendingResult != null) {
                publish("measurement-result", pendingResult);
                pendingResult = null;
            }
            if (active == null && requested != null && !requested.equals(previousID)) {
                active = new SampleWindow(requested);
                previousID = requested;
                window.set(active);
            }
            if (active != null && !active.id.equals(ready)) {
                publish("measurement-ready", active.id);
                ready = active.id;
            }
        } catch (IOException unavailable) {
            // The sampler retries outside the game thread. Backup leases use separate files.
        }
    }

    private String requestedID() throws IOException {
        Path request = directory.resolve("measurement-request");
        if (!Files.isRegularFile(request, LinkOption.NOFOLLOW_LINKS) || Files.size(request) >= 128) {
            return null;
        }
        String[] fields = Files.readString(request).strip().split(" ", -1);
        if (fields.length != 2 || !RUN_ID.matcher(fields[0]).matches()) {
            return null;
        }
        try {
            long left = Long.parseLong(fields[1]) - System.currentTimeMillis();
            return left > 0 && left <= MAX_WINDOW_MS ? fields[0] : null;
        } catch (NumberFormatException invalidDeadline) {
            return null;
        }
    }

    private void publish(String name, String text) throws IOException {
        Path temp = Files.createTempFile(directory, "measurement-", ".tmp");
        try {
            Files.writeString(temp, text + "\n");
            Files.move(temp, directory.resolve(name), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    static long percentile(long[] sorted, int percent) {
        if (sorted.length == 0) {
            return -1;
        }
        int index = (int) Math.ceil(sorted.length * percent / 100.0) - 1;
        return sorted[index];
    }

    @Override
    public void close() {
        closed = true;
        HandlerList.unregisterAll(this);
        window.set(null);
    }

    private static final class SampleWindow {
        private final String id;
        private final long[] ticks = new long[MAX_TICKS];
        private int count;
        private boolean closed;

        private SampleWindow(String id) {
            this.id = id;
        }

        private synchronized void add(long micros) {
            if (!closed && count < ticks.length) {
                ticks[count++] = micros;
            }
        }

        private synchronized long[] finish() {
            closed = true;
            return Arrays.copyOf(ticks, count);
        }
    }
}
