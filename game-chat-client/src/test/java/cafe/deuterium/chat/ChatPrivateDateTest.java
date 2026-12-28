package cafe.deuterium.chat;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.junit.jupiter.api.Assertions.*;

class ChatPrivateDateTest {
    private static final ZoneId SHANGHAI = ZoneId.of("Asia/Shanghai");
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 28);
    private final ChatPresentation.PrivateDate calendar = new ChatPresentation.PrivateDate(SHANGHAI, TODAY);

    private ChatMessage message(String id, String sentAt, boolean historical) {
        JsonObject data = new JsonObject();
        data.addProperty("messageId", id);
        data.addProperty("content", "你好");
        if (sentAt != null) data.addProperty("sentAt", sentAt);
        return ChatMessage.fromJson(data, historical, "private", "one");
    }

    @Test void reconnectUsesServerSendTimeInsteadOfReceiptTime() {
        var old = message("a", "2026-12-16T09:30:00+08:00", false);
        assertEquals("12月16日 09:30", calendar.label(old.sentAt, false));
        assertEquals("12月16日", calendar.label(old.sentAt, true));
        var lastYear = message("b", "2025-11-02T07:40:00Z", true);
        assertEquals("2025年11月2日 15:40", calendar.label(lastYear.sentAt, false));
        assertEquals("2025年11月2日", calendar.label(lastYear.sentAt, true));
    }

    @Test void midnightChangesCachedLabelsAndUsesDeviceZone() {
        var sent = message("a", "2026-12-27T16:01:00Z", true).sentAt;
        assertEquals("今天 00:01", calendar.label(sent, false));
        assertEquals("00:01", calendar.label(sent, true));
        var tomorrow = new ChatPresentation.PrivateDate(SHANGHAI, TODAY.plusDays(1));
        assertEquals("昨天 00:01", tomorrow.label(sent, false));
        assertEquals("昨天", tomorrow.label(sent, true));
        assertEquals("昨天 16:01", new ChatPresentation.PrivateDate(ZoneId.of("UTC"), TODAY).label(sent, false));
        var newYear = new ChatPresentation.PrivateDate(SHANGHAI, LocalDate.of(2027, 1, 1));
        assertEquals("昨天 23:59", newYear.label(Instant.parse("2026-12-31T15:59:59Z"), false));
    }

    @Test void unknownDatesCannotBecomeNewMessages() {
        ChatStore store = new ChatStore(System::currentTimeMillis, m -> {});
        store.add(message("real", "2026-12-20T01:00:00Z", true));
        for (String value : new String[]{null, "", "bad", "+999999999-12-31T23:59:59Z"}) {
            var invalid = message("invalid-" + value, value, false);
            assertEquals("", calendar.label(invalid.sentAt, false));
            assertEquals("", calendar.label(invalid.sentAt, true));
            assertEquals(0, invalid.receivedAt);
            store.add(invalid);
        }
        assertEquals("real", store.inScope("private:one").getLast().id);
        assertTrue(store.liveHud().isEmpty());
    }
}
