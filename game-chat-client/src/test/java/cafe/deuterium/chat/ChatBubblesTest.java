package cafe.deuterium.chat;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.network.chat.Component;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class ChatBubblesTest {
    private static final long NOW = 100_000;
    private static final UUID ALICE = new UUID(1, 1);
    private final ChatStore store = new ChatStore(() -> NOW, m -> {});
    private final ChatBubbles feed = store.bubbles;

    private ChatMessage message(String id, String sender, String channel, long age, boolean history,
                                boolean system, String text, JsonObject media) {
        return new ChatMessage(id, sender, "Alice", channel, "amiya", "conv", Component.literal(text),
                media, Instant.ofEpochMilli(NOW - age), history, system, "");
    }

    private ChatMessage world(String id, long age) {
        return message(id, ALICE.toString(), "world", age, false, false, id, null);
    }

    @Test void ignoresHistoryNoticesBlankStaleFailedAndUnconfirmedMessages() {
        store.add(message("history", ALICE.toString(), "private", 1, true, false, "hello", null));
        store.add(message("notice", ALICE.toString(), "world", 1, false, true, "hello", null));
        store.add(world(" ", 0));
        store.add(world("delayed", ChatBubbles.LIFETIME));
        var pending = world("local", 1);
        pending.pending = true;
        store.add(pending);
        var failed = world("failed", 2);
        failed.failure = "retry";
        store.add(failed);
        assertTrue(feed.isEmpty());
        var accepted = world("accepted", 0);
        store.replace(pending.id, accepted);
        assertSame(accepted, feed.get(ALICE).latest);
    }

    @Test void serverIdentityCanArriveAfterPrivateMediaWithoutUsingDisplayName() {
        var media = JsonParser.parseString("{\"type\":\"image\",\"mediaId\":\"m1\"}").getAsJsonObject();
        var photo = message("picture", "ref", "private", 0, false, false, "", media);
        store.add(photo);
        store.add(message("unknown", "different", "private", 0, false, false, "same name", null));
        assertTrue(feed.isEmpty());
        store.applyNames(JsonParser.parseString("[{\"sequence\":1,\"uuid\":\"" + ALICE +
                "\",\"gameId\":\"Alice\",\"playerRef\":\"ref\"}]").getAsJsonArray());
        assertSame(photo, feed.get(ALICE).latest);
        assertNull(feed.get(ALICE).previous);
        var sticker = message("sticker", "ref", "team", 0, false, false, "[贴纸]", media);
        store.add(sticker);
        assertSame(sticker, feed.get(ALICE).latest);
        assertSame(photo, feed.get(ALICE).previous);
        store.clear();
        assertTrue(feed.isEmpty());
    }

    @Test void lateOrDuplicateDeliveriesCannotDisplaceNewestOrExtendLifetime() {
        var recent = world("latest", 0);
        store.add(recent);
        store.add(world("older", 500));
        store.add(world("too old", 900));
        store.add(world("latest", 0));
        store.replace("latest", world("latest", 0));
        assertSame(recent, feed.get(ALICE).latest);
        assertEquals("older", feed.get(ALICE).previous.id);
        feed.expire(recent.receivedAt + ChatBubbles.LIFETIME - 1);
        assertFalse(feed.isEmpty());
        feed.expire(recent.receivedAt + ChatBubbles.LIFETIME);
        assertTrue(feed.isEmpty());
    }

    @Test void boundsActiveSendersDuringBurst() {
        for (int i = 1; i <= ChatBubbles.MAX_SENDERS + 1; i++) {
            store.add(message("m" + i, new UUID(1, i).toString(), "nearby", 1, false, false, "气泡", null));
        }
        assertNull(feed.get(ALICE));
        assertNotNull(feed.get(new UUID(1, ChatBubbles.MAX_SENDERS + 1)));
    }
}
