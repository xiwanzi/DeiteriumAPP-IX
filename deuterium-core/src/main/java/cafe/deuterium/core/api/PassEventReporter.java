package cafe.deuterium.core.api;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;

/**
 * Cross-server Protocol Pass task metric reporter backed by DeuteriumCore's existing node bridge.
 * Any sub-server (PVP warzone, PVE node, lobby) can report completed matches/objectives without extra config.
 */
public interface PassEventReporter {
    CompletableFuture<Boolean> report(UUID playerUuid, String metric, int delta, String eventId);
}
