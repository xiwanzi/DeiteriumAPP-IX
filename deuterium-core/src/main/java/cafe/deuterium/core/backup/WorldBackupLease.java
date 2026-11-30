package cafe.deuterium.core.backup;

import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;
import org.bukkit.Bukkit;
import org.bukkit.World;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

/** Local snapshot lease for isolated Windows VSS rehearsal. */
public final class WorldBackupLease implements AutoCloseable {
    private static final long LEASE_MILLIS = 15_000;
    private static final Pattern REQUEST_ID = Pattern.compile("^world-b_[0-9]{8}_[0-9]{6}$");

    private final JavaPlugin plugin;
    private final Path directory;
    private final Object server;
    private final Method flush;
    private final WorldBackupTickMeasurements measurements;
    private final AtomicReference<Control> control = new AtomicReference<>(new Control(null, ""));
    private final AtomicReference<Reply> reply = new AtomicReference<>();
    private final Map<World, Boolean> originalSaveState = new LinkedHashMap<>();

    private final BukkitTask diskTask;
    private final BukkitTask gameTask;
    private Request active;
    private String previousRequest;
    private long expiryNanos;
    private Reply written;

    private record Request(String id, long expiresAt) {}
    private record Reply(String id, String state) {}
    private record Control(Request request, String release) {}

    public WorldBackupLease(JavaPlugin plugin, Path configuredDirectory) throws ReflectiveOperationException, IOException {
        if (!configuredDirectory.isAbsolute() || !Files.isDirectory(configuredDirectory, LinkOption.NOFOLLOW_LINKS)) {
            throw new IOException("world backup lease directory unavailable");
        }
        this.plugin = plugin;
        this.directory = configuredDirectory.toRealPath();
        if (!configuredDirectory.normalize().equals(directory)) {
            throw new IOException("world backup lease directory is redirected");
        }
        Object bukkit = Bukkit.getServer();
        this.server = bukkit.getClass().getMethod("getServer").invoke(bukkit);
        this.flush = server.getClass().getMethod("saveEverything", boolean.class, boolean.class, boolean.class);
        if (flush.getReturnType() != boolean.class) {
            throw new NoSuchMethodException("unsupported server flush signature");
        }
        this.measurements = new WorldBackupTickMeasurements(plugin, directory);
        this.diskTask = Bukkit.getScheduler().runTaskTimerAsynchronously(plugin, this::pollDisk, 1L, 1L);
        this.gameTask = Bukkit.getScheduler().runTaskTimer(plugin, this::tick, 1L, 1L);
    }

    private void pollDisk() {
        measurements.poll();
        Path input = directory.resolve("request");
        Request pending = null;
        String release = "";
        try {
            if (Files.isRegularFile(input, LinkOption.NOFOLLOW_LINKS) && Files.size(input) < 128) {
                String[] fields = Files.readString(input).strip().split(" ", -1);
                if (fields.length == 2 && REQUEST_ID.matcher(fields[0]).matches()) {
                    pending = new Request(fields[0], Long.parseLong(fields[1]));
                }
            }
            Path marker = directory.resolve("release");
            if (Files.isRegularFile(marker, LinkOption.NOFOLLOW_LINKS) && Files.size(marker) < 128) {
                release = Files.readString(marker).strip();
            }
        } catch (IOException | NumberFormatException unavailable) {
            pending = null;
        }
        control.set(new Control(pending, release));
        Reply status = reply.get();
        if (status == null || status.equals(written)) {
            return;
        }
        Path temporary = null;
        try {
            temporary = Files.createTempFile(directory, "reply-", ".tmp");
            Files.writeString(temporary, status.id() + " " + status.state() + "\n");
            Files.move(temporary, directory.resolve("reply"), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            written = status;
        } catch (IOException unavailable) {
            // Retry from the asynchronous poll. The JVM watchdog does not depend on this write.
        } finally {
            if (temporary != null) {
                try {
                    Files.deleteIfExists(temporary);
                } catch (IOException ignored) {
                }
            }
        }
    }

    private void tick() {
        Control current = control.get();
        Request pending = current.request();
        if (active != null) {
            if (System.nanoTime() >= expiryNanos || System.currentTimeMillis() >= active.expiresAt()) {
                thaw("EXPIRED");
            } else if (!active.equals(pending)) {
                thaw("FAILED");
            } else if (active.id().equals(current.release())) {
                thaw("RELEASED");
            }
            return;
        }
        if (pending == null || pending.id().equals(previousRequest)) {
            return;
        }
        long remaining = pending.expiresAt() - System.currentTimeMillis();
        if (remaining <= 0 || remaining > LEASE_MILLIS) {
            previousRequest = pending.id();
            reply.set(new Reply(pending.id(), "EXPIRED"));
            return;
        }
        active = pending;
        previousRequest = pending.id();
        expiryNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(remaining);
        try {
            for (World world : Bukkit.getWorlds()) {
                originalSaveState.put(world, world.isAutoSave());
                world.setAutoSave(false);
            }
            if (originalSaveState.isEmpty() || !Boolean.TRUE.equals(flush.invoke(server, true, true, true))) {
                thaw("FAILED");
            } else if (System.nanoTime() >= expiryNanos || System.currentTimeMillis() >= pending.expiresAt()) {
                thaw("EXPIRED");
            } else {
                reply.set(new Reply(pending.id(), "FROZEN"));
            }
        } catch (ReflectiveOperationException | RuntimeException failure) {
            plugin.getLogger().warning("World backup lease failed: " + failure.getClass().getSimpleName());
            thaw("FAILED");
        }
    }

    private void thaw(String status) {
        for (var entry : originalSaveState.entrySet()) {
            try {
                entry.getKey().setAutoSave(entry.getValue());
            } catch (RuntimeException failure) {
                status = "FAILED";
                plugin.getLogger().severe("World backup lease could not restore autosave: " + failure.getClass().getSimpleName());
            }
        }
        originalSaveState.clear();
        if (active != null) {
            reply.set(new Reply(active.id(), status));
            active = null;
        }
    }

    @Override public void close() {
        diskTask.cancel();
        gameTask.cancel();
        thaw("FAILED");
        measurements.close();
    }
}
