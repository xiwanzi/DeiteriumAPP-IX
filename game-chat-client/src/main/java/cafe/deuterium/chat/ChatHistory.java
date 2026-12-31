package cafe.deuterium.chat;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.zip.GZIPInputStream;

/** World history is newest first. Never advance the head until the UI accepts the whole poll. */
final class ChatHistory {
    private ChatHistory() {}
    // One read-only roster per short-lived API session. No account data is written to disk.
    static final class Roster {
        private long fetched;
        private JsonElement rows;
        synchronized JsonElement get(long now, java.util.concurrent.Callable<JsonElement> load) throws Exception {
            if (rows == null || now - fetched >= 45_000_000_000L) {
                rows = load.call();
                fetched = now;
            }
            return rows;
        }
    }
    interface Load { JsonElement get(int limit) throws Exception; }
    static String head(JsonArray rows) {
        return rows.isEmpty() ? "" : ChatMessage.str(rows.get(0).getAsJsonObject(), "messageId");
    }
    static JsonElement read(String previous, Load load) throws Exception {
        if (previous.isBlank()) return load.get(100);
        JsonElement page = load.get(6);
        if (page != null && page.isJsonObject() && page.getAsJsonObject().has("messages")
                && page.getAsJsonObject().get("messages").isJsonArray()) {
            JsonArray rows = page.getAsJsonObject().getAsJsonArray("messages");
            if (rows.size() < 6) return page;
            for (JsonElement row : rows)
                if (row.isJsonObject() && previous.equals(ChatMessage.str(row.getAsJsonObject(), "messageId"))) return page;
        }
        // Busy room, removed anchor, or unknown response shape. Keep the original 100-message catch-up.
        return load.get(100);
    }
    static byte[] decode(byte[] bytes, String encoding) throws IOException {
        if ("identity".equalsIgnoreCase(encoding)) return bytes;
        if (!"gzip".equalsIgnoreCase(encoding)) throw new IOException("聊天响应编码不受支持");
        return ChatApi.read(new GZIPInputStream(new ByteArrayInputStream(bytes)), 4 << 20);
    }
}
