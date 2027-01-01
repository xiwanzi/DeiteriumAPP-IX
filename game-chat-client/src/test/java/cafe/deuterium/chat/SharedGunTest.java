package cafe.deuterium.chat;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class SharedGunTest {
    @Test void nativeGunComponentLeavesRoomForColorTooltipsFrame() {
        for (int[] screen : new int[][]{{854,480},{1280,720},{1494,1044},{1920,1080},{3840,2160}}) {
            for (int guiScale = 1; guiScale <= 4; guiScale++) {
                int w = Math.ceilDiv(screen[0], guiScale), h = Math.ceilDiv(screen[1], guiScale);
                for (float height : new float[]{192, 504, 630, 900}) {
                    float units = ChatItemTooltip.gunUnits(w, h, screen[1], height);
                    assertTrue(units > 0);
                    int tw = (int) Math.ceil(GunCard.WIDTH * units) + 6;
                    int th = (int) Math.ceil(height * units) + 6;
                    for (int shift : new int[]{-300, 0, 300}) {
                        var pos = ChatItemTooltip.position(w, h, w - 1, h - 1, tw, th, shift);
                        assertTrue(pos.x >= 4 && pos.x + tw <= w - 4);
                        assertTrue(pos.y + shift >= 4 && pos.y + shift + th <= h - 4);
                    }
                }
            }
        }
    }

    @Test void perPelletDamagePreservesTheTriggerTotalBeforeRounding() {
        assertEquals("12.8 × 10", SharedGun.damage(128, 10));
        assertEquals("13.8 × 10", SharedGun.damage(138, 10));
        assertEquals("103.5", SharedGun.damage(138 * .75, 1));
        assertEquals("9", SharedGun.damage(9, 1));
        assertEquals("—", SharedGun.damage(Double.NaN, 1));
        assertEquals("—", SharedGun.damage(100, 0));
    }

    @Test void everyCornerAndScrollExtremeStaysInsideTheFramebuffer() {
        for (int[] screen : new int[][]{{320,240},{854,480},{1280,720},{1493,1045},{1920,1080},{3840,2160},{3440,1440}}) {
            int w = screen[0], h = screen[1];
            for (float height : new float[]{192, 504, 630, 900}) {
                for (float dx : new float[]{0, .25f, .5f, .75f, 1}) {
                    for (float dy : new float[]{0, .5f, 1}) {
                        for (float scroll : new float[]{-10000, 0, 10000}) {
                            var p = ChatItemTooltip.place(448, height, w, h, dx*w, dy*h, scroll, dx*w - 60, dx*w + 60);
                            assertTrue(p.scale() > 0 && p.x() > 0 && p.y() > 0);
                            assertTrue(p.x() + 448*p.scale() < w);
                            assertTrue(p.y() + height*p.scale() < h);
                            if (w >= 1280 && dx == 0) assertTrue(p.x() > 60);
                            if (w >= 1280 && dx == 1) assertTrue(p.x() + 448*p.scale() < w - 60);
                        }
                    }
                }
            }
        }
    }
}
