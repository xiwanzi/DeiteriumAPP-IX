package cafe.deuterium.chat;

import io.github.humbleui.skija.*;
import io.github.humbleui.types.RRect;
import io.github.humbleui.types.Rect;

/** Crisp rounded Skija player avatar: uses durable 8x8 portrait when available, deterministic pixel face fallback otherwise. */
final class SkinFaceTexture {
    private static final int[][] PALETTES = {
        { 0xFF3B4A59, 0xFFF2D3B8, 0xFF2B5B84, 0xFF6CA6CD },
        { 0xFF5A4A46, 0xFFF8DFCC, 0xFF48A9A6, 0xFF73C7C3 },
        { 0xFF466B54, 0xFFEFD0B4, 0xFF2C4A38, 0xFF76B08A },
        { 0xFF694978, 0xFFF0D3BE, 0xFFA86BD1, 0xFFC48AF0 },
        { 0xFF8A3B3B, 0xFFEAC6AA, 0xFF2F3640, 0xFFD66853 },
        { 0xFF252B36, 0xFFF7DFCA, 0xFF4D7CE8, 0xFFEFE65C }
    };

    private SkinFaceTexture() {}

    static void draw(Canvas canvas, String name, float x, float y, float size, float radius, int alpha) {
        if (size <= 0) return;
        int saved = canvas.save();
        try {
            canvas.clipRRect(RRect.makeXYWH(x, y, size, size, radius), true);
            var entry = ChatAvatars.get(name);
            if (entry != null && entry.portrait != null) {
                try (var paint = new Paint().setAlpha(Math.clamp(alpha, 0, 255))) {
                    canvas.drawImageRect(entry.portrait,
                        Rect.makeXYWH(0, 0, entry.portrait.getWidth(), entry.portrait.getHeight()),
                        Rect.makeXYWH(x, y, size, size),
                        SamplingMode.DEFAULT, paint, true);
                }
                return;
            }
            // Deterministic crisp pixel-art face fallback when portrait hasn't loaded yet
            int hash = Math.abs((name == null ? "" : name).hashCode());
            int[] p = PALETTES[hash % PALETTES.length];
            float u = size / 8f;
            int a = Math.clamp(alpha, 0, 255);
            try (var paint = new Paint().setAntiAlias(false)) {
                rect(canvas, paint, x, y, size, size, mulAlpha(p[1], a));
                rect(canvas, paint, x, y, size, u * 2, mulAlpha(p[0], a));
                rect(canvas, paint, x, y + u * 2, u, u * 2, mulAlpha(p[0], a));
                rect(canvas, paint, x + u * 7, y + u * 2, u, u * 2, mulAlpha(p[0], a));
                rect(canvas, paint, x + u, y + u * 4, u, u, mulAlpha(0xFFFFFFFF, a));
                rect(canvas, paint, x + u * 2, y + u * 4, u, u, mulAlpha(p[2], a));
                rect(canvas, paint, x + u * 5, y + u * 4, u, u, mulAlpha(p[2], a));
                rect(canvas, paint, x + u * 6, y + u * 4, u, u, mulAlpha(0xFFFFFFFF, a));
                rect(canvas, paint, x + u * 3, y + u * 6, u * 2, u, mulAlpha(0xFFC98D7B, a));
                rect(canvas, paint, x, y + u * 7, size, u, mulAlpha(p[3], Math.round(a * 0.45f)));
            }
        } finally {
            canvas.restoreToCount(saved);
        }
    }

    private static void rect(Canvas c, Paint p, float x, float y, float w, float h, int color) {
        p.setColor(color);
        c.drawRect(Rect.makeXYWH(x, y, w, h), p);
    }

    private static int mulAlpha(int argb, int alpha) {
        int a = ((argb >>> 24) * alpha) / 255;
        return (a << 24) | (argb & 0xFFFFFF);
    }
}
