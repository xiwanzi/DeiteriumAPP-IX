package cafe.deuterium.chat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.util.HashSet;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class ChatAppearanceTest {
    @TempDir Path temp;

    @Test
    void curatedPaletteHasExactly24ColorsAcrossThreeGroups() {
        assertEquals(24, ChatAppearance.PRESETS.size());
        assertEquals(8, ChatAppearance.presetsInGroup("常用色").size());
        assertEquals(8, ChatAppearance.presetsInGroup("低饱和色").size());
        assertEquals(8, ChatAppearance.presetsInGroup("莫兰迪色系").size());
        var ids = new HashSet<String>();
        for (var p : ChatAppearance.PRESETS) {
            assertTrue(ids.add(p.id()), "Duplicate preset id: " + p.id());
            assertTrue(p.hex().matches("#[0-9A-F]{6}"));
            assertTrue(p.onColor() == 0xFF181B1A || p.onColor() == 0xFFF3F5F4);
        }
    }

    @Test
    void scaleSupports50StepsAndCompactSafetyClamp() {
        assertEquals(100, ChatAppearance.clampScale(80));
        assertEquals(123, ChatAppearance.clampScale(123));
        assertEquals(150, ChatAppearance.clampScale(180));

        assertEquals(1.5f, ChatAppearance.effectiveScale(150, 1440, 900), 0.001f);
        assertEquals(1.5f, ChatAppearance.effectiveScale(150, 1280, 720), 0.001f);
        // Ultra-narrow viewport clamps safely instead of collapsing layout
        assertTrue(ChatAppearance.effectiveScale(150, 800, 500) <= 800f / 720f + 0.001f);
        assertTrue(ChatAppearance.effectiveScale(150, 800, 500) >= 1f);
    }

    @Test
    void appearancePersistsAndHandlesCorruptFiles() throws Exception {
        Path file = temp.resolve("deuterium-chat/appearance.json");
        var missing = ChatAppearance.read(file);
        assertEquals(100, missing.scalePct());
        assertEquals("lemon", missing.accent().id());

        ChatAppearance.write(file, 137, "sage");
        var loaded = ChatAppearance.read(file);
        assertEquals(137, loaded.scalePct());
        assertEquals("sage", loaded.accent().id());

        Files.writeString(file, "not-json");
        var fallback = ChatAppearance.read(file);
        assertEquals(100, fallback.scalePct());
        assertEquals("lemon", fallback.accent().id());
    }

    @Test
    void friendStoreTracksMutualFriendsAndRequests() {
        var store = new ChatStore();
        store.setFriends(List.of(new ChatStore.Contact("private:c1", "Amiya", "player_amiya", true, 2)));
        store.setFriendRequests(
            List.of(new ChatStore.FriendRequest("req_1", "player_ody", "Odyssey", "Odyssey", "一起玩", "incoming", "")),
            List.of(new ChatStore.FriendRequest("req_2", "player_kes", "Kestrel", "Kestrel", "你好", "outgoing", ""))
        );
        assertTrue(store.isFriendByRef("player_amiya"));
        assertTrue(store.isFriendByName("Amiya"));
        assertFalse(store.isFriendByRef("player_ody"));
        assertNotNull(store.incomingFromRef("player_ody"));
        assertNotNull(store.outgoingToRef("player_kes"));
        assertEquals(2, store.totalFriendUnread());
    }
}
