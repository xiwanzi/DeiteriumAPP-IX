package cafe.deuterium.chat;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ChatScrollbarTest {
    @Test void noTrackForShortTimelines() {
        assertNull(ChatScrollbar.layout(820, 120, 400, 180));
        assertNull(ChatScrollbar.layout(820, 120, 400, 400));
        assertNull(ChatScrollbar.layout(820, 120, 20, 200));
    }

    @Test void grabsDoNotJumpWhenPressedOffCentre() {
        for (int content : new int[]{450, 1800, 90000}) {
            var bar = ChatScrollbar.layout(820, 120, 400, content);
            assertTrue(bar.contains(814, 150));
            assertFalse(bar.contains(795, 150));
            assertFalse(bar.contains(816, 102));
            for (float ratio : new float[]{0f, .22f, .6f, 1f}) {
                float scroll = ratio * bar.range();
                float y = bar.thumbTop(scroll) + bar.thumbHeight() * .8f;
                float offset = bar.grab(scroll, y);
                assertEquals(scroll, bar.scrollAt(y, offset), .03f);
                assertEquals(bar.range(), bar.scrollAt(-100, offset));
                assertEquals(0, bar.scrollAt(600, offset));
            }
        }
    }

    @Test void trackClickCentresTheThumb() {
        var bar = ChatScrollbar.layout(820, 120, 400, 2400);
        assertEquals(1000, bar.scrollAt(320, bar.grab(0, 320)), .001);
    }

    @Test void nativeTooltipStaysInsideAfterColorTooltipsAppliesItsShift() {
        for (int shift : new int[]{-300, -25, 0, 14, 440}) {
            var p = ChatItemTooltip.position(428, 267, 418, 258, 228, 230, shift);
            assertTrue(p.x >= 5 && p.x + 228 <= 423);
            assertTrue(p.y + shift >= 5 && p.y + shift + 230 <= 262);
        }
    }
}
