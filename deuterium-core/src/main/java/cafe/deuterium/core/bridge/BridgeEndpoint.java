package cafe.deuterium.core.bridge;

import com.google.gson.JsonObject;

/** Implementations run on a bounded Core worker, never on the HTTP selector. */
public interface BridgeEndpoint {
    void appChat(JsonObject payload) throws Exception;
    default void gameChat(JsonObject payload) throws Exception { throw new UnsupportedOperationException("Game chat unavailable"); }
    default void playerNamesChanged() { }
    default void keybindingsAvailable(boolean enabled) { }
    JsonObject command(JsonObject payload) throws Exception;
    JsonObject status();
    JsonObject presence();
    void afterEventAcknowledged(String eventId);
    default void backupSnapshotsPruned(java.util.List<String> snapshotIds) { }
}
