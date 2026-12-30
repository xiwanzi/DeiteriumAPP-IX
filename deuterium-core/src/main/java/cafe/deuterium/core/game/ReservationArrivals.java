package cafe.deuterium.core.game;

import cafe.deuterium.core.api.PlayerDataService;
import cafe.deuterium.core.runtime.Sessions;
import org.bukkit.entity.Player;
import java.util.function.Consumer;
import java.util.function.Supplier;
import cafe.deuterium.core.runtime.WorkPool;
import cafe.deuterium.core.storage.OutboxStore;
import cafe.deuterium.core.util.Checks;
import cafe.deuterium.core.util.Json;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.logging.Logger;

/** Successful joins only. Startup enumeration, presence changes and verification requests are not joins. */
public final class ReservationArrivals {
    static final long OPEN = Instant.parse("2026-12-31T04:00:00Z").toEpochMilli();
    static final long END = Instant.parse("2027-01-30T04:00:00Z").toEpochMilli();
    private final OutboxStore outbox;
    private final WorkPool workers;
    private final Logger log;
    private final Map<String,String> pending = new ConcurrentHashMap<>();
    private final AtomicBoolean scheduled = new AtomicBoolean();

    private final String node;
    private final Sessions sessions;
    private final Supplier<PlayerDataService> provider;
    private final Consumer<Runnable> later;

    public ReservationArrivals(OutboxStore outbox, WorkPool workers, Logger log, String node,
                               Sessions sessions, Supplier<PlayerDataService> provider, Consumer<Runnable> later) {
        this.outbox = outbox;
        this.workers = workers;
        this.log = log;
        this.node = node;
        this.sessions = sessions;
        this.provider = provider;
        this.later = later;
    }

    // MONITOR can precede asynchronous inventory restoration. Keep the original join
    // instant, but never turn an incomplete restore, a new session or a quit into proof.
    void onJoin(Sessions.PlayerSession session, Player player, long at) {
        if (at < OPEN || at >= END || !player.isOnline() || !sessions.current(session.playerUuid(),session.sessionEpoch())) return;
        if ("amiya".equals(node) || "odyssey".equals(node)) {
            later.accept(() -> awaitRestore(session,player,at));
        } else if ("login".equals(node) || "mek".equals(node)) {
            joined(session,at);
        }
    }

    private void awaitRestore(Sessions.PlayerSession session, Player player, long at) {
        if (!sessions.current(session.playerUuid(),session.sessionEpoch()) || !player.isOnline()) return;
        try {
            PlayerDataService sync = provider.get();
            if (sync != null && sync.available() && sync.inventorySnapshotReady(player)) {
                joined(session,at);
                return;
            }
        } catch (RuntimeException unavailable) {
            // The provider can be temporarily absent during a reload. Retry only this session.
        }
        later.accept(() -> awaitRestore(session,player,at));
    }

    private void joined(Sessions.PlayerSession session, long at) {
        if (at < OPEN || at >= END) return;
        String epoch = session.sessionEpoch();
        String id = "arrival_" + Checks.sha(epoch.getBytes(StandardCharsets.UTF_8)).substring(0,32);
        pending.putIfAbsent(id, Json.GSON.toJson(Map.of("playerUuid",session.playerUuid(),
                "sessionEpoch",epoch,"arrivedAt",at)));
        flush();
    }
    // Use the existing authenticated durable outbox. Transient local queue or
    // storage pressure is retried from the regular player refresh.
    public void flush() {
        if (pending.isEmpty() || !scheduled.compareAndSet(false,true)) return;
        workers.submit(() -> {
            for (var entry : pending.entrySet()) {
                outbox.enqueue(entry.getKey(), "reservation.arrived", entry.getValue());
                pending.remove(entry.getKey(), entry.getValue());
            }
            return null;
        }).whenComplete((ignored,error) -> {
            scheduled.set(false);
            if (error != null) log.warning("公测预约到场凭据暂未进入持久队列，稍后重试。");
            else if (!pending.isEmpty()) flush();
        });
    }
}
