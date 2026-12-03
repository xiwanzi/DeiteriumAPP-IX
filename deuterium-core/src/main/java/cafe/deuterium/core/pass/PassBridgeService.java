package cafe.deuterium.core.pass;

import cafe.deuterium.core.api.PassEventReporter;
import cafe.deuterium.core.config.CoreConfig;
import cafe.deuterium.core.runtime.WorkPool;
import cafe.deuterium.core.util.Json;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;

/** Sends idempotent cross-server pass task events over DeuteriumCore's existing bridge credentials. */
public final class PassBridgeService implements PassEventReporter, AutoCloseable {
    private final Supplier<CoreConfig> config;
    private final WorkPool workers;
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    public PassBridgeService(Supplier<CoreConfig> config, WorkPool workers) {
        this.config = config;
        this.workers = workers;
    }

    @Override
    public CompletableFuture<Boolean> report(UUID playerUuid, String metric, int delta, String eventId) {
        if (playerUuid == null || metric == null || metric.isBlank() || delta <= 0) {
            return CompletableFuture.completedFuture(false);
        }
        String key = (eventId == null || eventId.isBlank()) ? "ev_" + UUID.randomUUID() : eventId.strip();
        long occurredAt = System.currentTimeMillis();
        return workers.submit(() -> {
            CoreConfig settings = config.get();
            if (!settings.bridge().enabled()) return false;
            URI bridge = settings.bridge().uri();
            URI base = URI.create((bridge.getScheme().equals("wss") ? "https" : "http") + "://" + bridge.getRawAuthority());
            String body = Json.GSON.toJson(Map.of(
                    "eventId", key,
                    "playerUuid", playerUuid.toString(),
                    "metric", metric.strip(),
                    "delta", delta,
                    "sourceNode", settings.nodeId(),
                    "occurredAt", occurredAt
            ));
            HttpRequest req = HttpRequest.newBuilder(base.resolve("/bridge/v1/pass/events"))
                    .timeout(Duration.ofSeconds(8))
                    .header("Authorization", "Bearer " + settings.bridge().token())
                    .header("X-Deuterium-Node-ID", settings.nodeId())
                    .header("Content-Type", "application/json; charset=utf-8")
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = client.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return resp.statusCode() >= 200 && resp.statusCode() < 300;
        });
    }

    @Override
    public void close() {
        client.close();
    }
}
