package cafe.deuterium.chat;

import com.atom.lib.client.render.MinecraftRenderBridge;
import com.atom.lib.client.render.backdrop.BackdropStyle;
import com.atom.lib.geometry.Rect;
import io.github.humbleui.skija.*;
import io.github.humbleui.types.RRect;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;

/**
 * Clean low-saturation frosted glass backdrop powered by AtomLib's BackdropRenderer
 * (4-pass Gaussian blur + encoded-RGB maxLuminance clamping, zero muddy white highlights).
 */
final class ChatBackdrop {
    private static long lastFrameId;

    private ChatBackdrop() {}

    static long nextFrameId() {
        long now = System.nanoTime();
        if (now <= lastFrameId) now = lastFrameId + 1;
        lastFrameId = now;
        return now;
    }

    static float pixelsPerUnit() {
        var window = Minecraft.getInstance().getWindow();
        return (float) window.getWidth() / Math.max(1, window.getGuiScaledWidth());
    }

    /** Physical-framebuffer base density (100% independent of Minecraft's vanilla GUI scale). */
    static float physicalBaseDensity() {
        var window = Minecraft.getInstance().getWindow();
        return Math.max(1f, window.getHeight() / 1080f);
    }

    /** Full-chat directional left frosted curtain in physical pixels (independent of vanilla GUI scale). */
    static void drawFullCurtain(GuiGraphics g, float uiScale, float reveal) {
        var window = Minecraft.getInstance().getWindow();
        float physW = window.getWidth(), physH = window.getHeight();
        if (physW <= 0 || physH <= 0) return;
        float t = Math.clamp((uiScale - 1f) / 0.5f, 0f, 1f);
        float blurWidth = Math.min(physW, physW * (0.72f + t * 0.24f));
        float density = physicalBaseDensity();
        g.flush();
        var bridge = MinecraftRenderBridge.get();
        var outcome = bridge.drawBackdrop(
            new Rect(0, 0, blurWidth, physH),
            1f,
            new BackdropStyle(14f * density * Math.max(0.25f, reveal), 0f, Math.clamp(reveal, 0f, 1f), 0xE60E1012),
            nextFrameId(),
            0.62f
        );
        // Smooth directional low-saturation dark gradient directly in physical pixels
        bridge.drawFrame((canvas, borrowed) -> {
            int saved = canvas.save();
            try {
                float endX = physW * (0.90f + t * 0.12f);
                float a = Math.clamp(reveal, 0f, 1f);
                int c0 = alphaColor(outcome.drawn() ? 0xE6 : 0xF2, 0x0D0E10, a);
                int c1 = alphaColor(outcome.drawn() ? 0xDB : 0xEC, 0x0F1012, a);
                int c2 = alphaColor(outcome.drawn() ? 0xC2 : 0xD8, 0x111214, a);
                int c3 = alphaColor(outcome.drawn() ? 0x70 : 0x80, 0x121315, a);
                int c4 = 0x00121315;
                float p2 = 0.56f + t * 0.28f;
                float p3 = Math.min(0.95f, 0.72f + t * 0.20f);
                try (var shader = Shader.makeLinearGradient(0, 0, endX, 0, new int[]{c0, c1, c2, c3, c4}, new float[]{0f, 0.36f, p2, p3, 1f});
                     var paint = new Paint().setShader(shader)) {
                    canvas.drawRect(io.github.humbleui.types.Rect.makeXYWH(0, 0, physW, physH), paint);
                }
            } finally {
                canvas.restoreToCount(saved);
            }
        });
    }

    /** Clean dark frosted rounded surface for Quick Chat (T / /) and Brigadier CommandSuggestions — no glare. */
    static void drawQuickGlass(GuiGraphics g, float x, float y, float w, float h, float radius) {
        if (w <= 0 || h <= 0) return;
        g.flush();
        float ppu = pixelsPerUnit();
        var bridge = MinecraftRenderBridge.get();
        var outcome = bridge.drawBackdrop(
            new Rect(x, y, w, h),
            ppu,
            new BackdropStyle(10f, radius, 1f, 0xDC101215),
            nextFrameId(),
            0.72f
        );
        bridge.drawFrame((canvas, borrowed) -> {
            int saved = canvas.save();
            try {
                canvas.scale(ppu, ppu);
                int tint = outcome.drawn() ? 0xCC101215 : 0xE8101215;
                ChatAtomRuntime.fillRRect(canvas, x, y, w, h, radius, tint);
                ChatAtomRuntime.strokeRRect(canvas, x, y, w, h, radius, 0.75f, 0x14FFFFFF);
            } finally {
                canvas.restoreToCount(saved);
            }
        });
    }

    /** Fullscreen media viewer dark frosted scrim in physical pixels (independent of vanilla GUI scale). */
    static void drawMediaBackdrop(GuiGraphics g) {
        var window = Minecraft.getInstance().getWindow();
        float physW = window.getWidth(), physH = window.getHeight();
        if (physW <= 0 || physH <= 0) return;
        g.flush();
        MinecraftRenderBridge.get().drawBackdrop(
            new Rect(0, 0, physW, physH), 1f,
            new BackdropStyle(16f * physicalBaseDensity(), 0f, 1f, 0xEC0E1114),
            nextFrameId(), 0.50f
        );
    }

    private static int alphaColor(int baseAlpha, int rgb, float factor) {
        int a = Math.max(0, Math.min(255, Math.round(baseAlpha * factor)));
        return (a << 24) | (rgb & 0xFFFFFF);
    }

    static void close() {
        // BackdropRenderer lifecycle is owned by MinecraftRenderBridge; never close the shared bridge here.
    }
}
