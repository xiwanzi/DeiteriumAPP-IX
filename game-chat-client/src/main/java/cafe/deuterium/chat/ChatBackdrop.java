package cafe.deuterium.chat;

import com.atom.lib.client.render.MinecraftRenderBridge;
import com.atom.lib.client.render.backdrop.BackdropStyle;
import com.atom.lib.geometry.Rect;
import io.github.humbleui.skija.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;

/**
 * Clean low-saturation frosted glass backdrop powered by AtomLib's BackdropRenderer
 * (4-pass Gaussian blur + encoded-RGB maxLuminance clamping + GPU feathered edge composite,
 * zero muddy white highlights and zero hard vertical blur seam).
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

    /**
     * Full-chat directional left frosted curtain in physical pixels (independent of vanilla GUI scale).
     * Captures a pure-GPU snapshot before blurring and composites the crisp frame back over the right
     * transition band with a smooth cubic alpha ramp so blur dissolves seamlessly to 0% with zero seam.
     */
    static void drawFullCurtain(GuiGraphics g, float uiScale, float reveal) {
        var window = Minecraft.getInstance().getWindow();
        float physW = window.getWidth(), physH = window.getHeight();
        if (physW <= 0 || physH <= 0) return;
        float t = Math.clamp((uiScale - 1f) / 0.5f, 0f, 1f);
        float fadeStart = physW * (0.44f + t * 0.20f);
        float fadeEnd = Math.min(physW, physW * (0.90f + t * 0.10f));
        float density = physicalBaseDensity();
        float a = Math.clamp(reveal, 0f, 1f);

        g.flush();
        var bridge = MinecraftRenderBridge.get();
        Image crispBeforeBlur = null;
        try {
            if (fadeEnd > fadeStart + 8f) {
                crispBeforeBlur = bridge.captureFrame();
            }
            var outcome = bridge.drawBackdrop(
                new Rect(0, 0, fadeEnd, physH),
                1f,
                new BackdropStyle(14f * density * Math.max(0.25f, a), 0f, a, 0xE60E1012),
                nextFrameId(),
                0.62f
            );
            final Image crisp = crispBeforeBlur;
            bridge.drawFrame((canvas, borrowed) -> {
                int saved = canvas.save();
                try {
                    // 1. Feather blur smoothly to 0% over [fadeStart, fadeEnd] by blending crisp GPU frame back in
                    if (outcome.drawn() && crisp != null && fadeEnd > fadeStart + 8f) {
                        int[] maskCols = {0x00FFFFFF, 0x2EFFFFFF, 0x8AFFFFFF, 0xD6FFFFFF, 0xF7FFFFFF, 0xFFFFFFFF};
                        float[] maskPos = {0f, 0.22f, 0.50f, 0.76f, 0.92f, 1f};
                        try (var imgShader = crisp.makeShader(FilterTileMode.CLAMP, FilterTileMode.CLAMP);
                             var maskShader = Shader.makeLinearGradient(fadeStart, 0, fadeEnd, 0, maskCols, maskPos);
                             var blended = Shader.makeBlend(BlendMode.MODULATE, imgShader, maskShader);
                             var paint = new Paint().setShader(blended)) {
                            canvas.drawRect(io.github.humbleui.types.Rect.makeXYWH(fadeStart, 0, fadeEnd - fadeStart, physH), paint);
                        }
                    }

                    // 2. Smooth multi-stop directional low-saturation dark scrim dissolving cleanly to 0% at fadeEnd
                    int c0 = alphaColor(outcome.drawn() ? 0xE0 : 0xF0, 0x0D0E10, a);
                    int c1 = alphaColor(outcome.drawn() ? 0xD6 : 0xEA, 0x0F1012, a);
                    int c2 = alphaColor(outcome.drawn() ? 0xB8 : 0xD4, 0x101113, a);
                    int c3 = alphaColor(outcome.drawn() ? 0x6B : 0x80, 0x111214, a);
                    int c4 = alphaColor(outcome.drawn() ? 0x24 : 0x2E, 0x121315, a);
                    int c5 = 0x00121315;
                    float p2 = Math.clamp((fadeStart + (fadeEnd - fadeStart) * 0.14f) / Math.max(1f, fadeEnd), 0.42f, 0.74f);
                    float p3 = Math.clamp((fadeStart + (fadeEnd - fadeStart) * 0.52f) / Math.max(1f, fadeEnd), p2 + 0.08f, 0.88f);
                    float p4 = Math.clamp((fadeStart + (fadeEnd - fadeStart) * 0.80f) / Math.max(1f, fadeEnd), p3 + 0.05f, 0.96f);
                    try (var shader = Shader.makeLinearGradient(0, 0, fadeEnd, 0,
                            new int[]{c0, c1, c2, c3, c4, c5},
                            new float[]{0f, 0.36f, p2, p3, p4, 1f});
                         var paint = new Paint().setShader(shader)) {
                        canvas.drawRect(io.github.humbleui.types.Rect.makeXYWH(0, 0, fadeEnd, physH), paint);
                    }
                } finally {
                    canvas.restoreToCount(saved);
                }
            });
        } finally {
            if (crispBeforeBlur != null) {
                try { crispBeforeBlur.close(); } catch (Exception ignored) {}
            }
        }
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
                int tint = outcome.drawn() ? 0xD2101215 : 0xEB101215;
                ChatAtomRuntime.fillRRect(canvas, x, y, w, h, radius, tint);
                ChatAtomRuntime.strokeRRect(canvas, x, y, w, h, radius, 0.75f, 0x16FFFFFF);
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
