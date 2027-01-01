package cafe.deuterium.chat;

import com.atom.lib.AtomLibRuntime;
import com.atom.lib.RuntimeHandle;
import com.atom.lib.font.FontId;
import com.atom.lib.font.FontRegistry;
import com.atom.lib.font.FontSource;
import com.atom.lib.layout.Constraints;
import com.atom.lib.text.TextBreakPolicy;
import com.atom.lib.text.TextLayout;
import com.atom.lib.text.TextRequest;
import com.atom.lib.text.TextService;
import io.github.humbleui.skija.*;
import io.github.humbleui.types.RRect;
import io.github.humbleui.types.Rect;
import org.slf4j.LoggerFactory;
import java.io.IOException;
import java.io.InputStream;
import java.util.*;

/**
 * Render-thread owned AtomLib runtime, font registry, text layout service, cached built-in bitmaps,
 * and shared Skija vector drawing helpers for Deuterium IX Chat.
 */
final class ChatAtomRuntime {
    static final FontId FONT_UI    = new FontId("deuterium/harmony");
    static final FontId FONT_BRAND = new FontId("deuterium/brand");
    static final FontId FONT_MONO  = new FontId("deuterium/mono");

    private static ChatAtomRuntime instance;

    private final RuntimeHandle runtime;
    private final FontRegistry fonts;
    private final TextService text;
    private final Map<String, Image> resourceImages = new HashMap<>();
    private final Set<String> missingResources = new HashSet<>();
    private FontId uiFont = FontRegistry.DEFAULT_REGULAR;
    private FontId brandFont = FontRegistry.DEFAULT_BOLD;
    private FontId monoFont = FontRegistry.DEFAULT_REGULAR;

    private ChatAtomRuntime() {
        runtime = AtomLibRuntime.open("deuterium_chat");
        fonts = new FontRegistry(runtime);
        if (tryRegister(FONT_UI, "/assets/deuterium_chat/font/harmony.ttf")) uiFont = FONT_UI;
        if (tryRegister(FONT_BRAND, "/assets/deuterium_chat/font/brand.ttf")) brandFont = FONT_BRAND;
        else if (uiFont.equals(FONT_UI)) brandFont = FONT_UI;
        if (tryRegister(FONT_MONO, "/assets/deuterium_chat/font/geist.ttf")) monoFont = FONT_MONO;
        else if (uiFont.equals(FONT_UI)) monoFont = FONT_UI;
        fonts.registerDefaults();
        text = new TextService(fonts, 512, 524288, TextBreakPolicy.CJK_UI);
    }

    private boolean tryRegister(FontId id, String resourcePath) {
        try {
            FontSource source = () -> readResource(resourcePath);
            fonts.register(id, source);
            return true;
        } catch (RuntimeException e) {
            LoggerFactory.getLogger(ChatAtomRuntime.class).warn("Font {} unavailable ({}), using AtomLib default", resourcePath, e.getMessage());
            return false;
        }
    }

    private static byte[] readResource(String path) throws IOException {
        try (InputStream in = ChatAtomRuntime.class.getResourceAsStream(path)) {
            if (in == null) throw new IOException("Missing font resource: " + path);
            return in.readAllBytes();
        }
    }

    static ChatAtomRuntime get() {
        if (instance == null) instance = new ChatAtomRuntime();
        return instance;
    }

    static void releaseIfOpen() {
        ChatAtomRuntime current = instance;
        if (current == null) return;
        instance = null;
        current.close();
    }

    RuntimeHandle runtime() { return runtime; }
    FontRegistry fonts() { return fonts; }
    TextService text() { return text; }
    FontId uiFont() { return uiFont; }
    FontId brandFont() { return brandFont; }
    FontId monoFont() { return monoFont; }

    /** Sanitizes arbitrary Minecraft chat text for AtomLib's strict LTR plain-text TextRequest contract. */
    static String sanitize(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); ) {
            int cp = raw.codePointAt(i);
            int step = Character.charCount(cp);
            if (cp == '\t') {
                sb.append("  ");
            } else if (cp == '\n') {
                sb.append('\n');
            } else if (cp == '\r') {
                // Normalize CRLF by dropping CR
            } else if (cp >= 0xD800 && cp <= 0xDFFF) {
                // Skip unpaired surrogates
            } else if (Character.isISOControl(cp)) {
                // Skip unsupported control characters
            } else if ((cp >= 0x202A && cp <= 0x202E) || (cp >= 0x2066 && cp <= 0x2069)) {
                // Skip explicit bidi override controls
            } else {
                byte dir = Character.getDirectionality(cp);
                if (dir == Character.DIRECTIONALITY_RIGHT_TO_LEFT || dir == Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC) {
                    sb.append('?');
                } else {
                    sb.appendCodePoint(cp);
                }
            }
            i += step;
        }
        return sb.toString();
    }

    TextLayout layoutSingle(String value, FontId font, float size, int argb) {
        String single = sanitize(value).replace('\n', ' ');
        return text.layout(new TextRequest(single, font, Math.max(4f, size), argb, 1, false),
            new Constraints(Constraints.Axis.undefined(), Constraints.Axis.undefined()));
    }

    TextLayout layoutEllipsis(String value, FontId font, float size, int argb, float maxWidth) {
        String single = sanitize(value).replace('\n', ' ');
        return text.layout(new TextRequest(single, font, Math.max(4f, size), argb, 1, true),
            new Constraints(Constraints.Axis.atMost(Math.max(8f, maxWidth)), Constraints.Axis.undefined()));
    }

    TextLayout layoutWrapped(String value, FontId font, float size, int argb, float maxWidth, int maxLines) {
        return text.layout(new TextRequest(sanitize(value), font, Math.max(4f, size), argb, maxLines, maxLines < Integer.MAX_VALUE),
            new Constraints(Constraints.Axis.atMost(Math.max(12f, maxWidth)), Constraints.Axis.undefined()));
    }

    float drawText(Canvas canvas, String value, FontId font, float size, int argb, float x, float y) {
        if (value == null || value.isEmpty()) return 0;
        var layout = layoutSingle(value, font, size, argb);
        text.draw(canvas, layout, x, y);
        return layout.size().width();
    }

    void drawTextCentered(Canvas canvas, String value, FontId font, float size, int argb, float rx, float ry, float rw, float rh) {
        if (value == null || value.isEmpty()) return;
        var layout = layoutEllipsis(value, font, size, argb, Math.max(8f, rw - 4f));
        float tx = rx + (rw - layout.size().width()) * 0.5f;
        float ty = ry + (rh - layout.size().height()) * 0.5f;
        text.draw(canvas, layout, tx, ty);
    }

    float drawTextEllipsis(Canvas canvas, String value, FontId font, float size, int argb, float x, float y, float maxWidth) {
        if (value == null || value.isEmpty()) return 0;
        var layout = layoutEllipsis(value, font, size, argb, maxWidth);
        text.draw(canvas, layout, x, y);
        return layout.size().width();
    }

    Image gunImage(net.minecraft.resources.ResourceLocation location) {
        if (location == null) return null;
        String key = location.toString();
        if (missingResources.contains(key)) return null;
        var image = resourceImages.get(key);
        if (image != null) return image;
        try (var in = net.minecraft.client.Minecraft.getInstance().getResourceManager().open(location)) {
            image = Image.makeDeferredFromEncodedBytes(in.readAllBytes());
            resourceImages.put(key, image);
            return image;
        } catch (Exception e) {
            missingResources.add(key);
            return null;
        }
    }

    Image resourceImage(String classpathPath) {
        if (missingResources.contains(classpathPath)) return null;
        Image cached = resourceImages.get(classpathPath);
        if (cached != null) return cached;
        try (InputStream in = ChatAtomRuntime.class.getResourceAsStream(classpathPath)) {
            if (in == null) { missingResources.add(classpathPath); return null; }
            Image img = Image.makeDeferredFromEncodedBytes(in.readAllBytes());
            resourceImages.put(classpathPath, img);
            return img;
        } catch (Exception e) {
            missingResources.add(classpathPath);
            return null;
        }
    }

    // =========================================================================
    // Shared Skija Vector Surfaces & Controls (aligned to approved HTML prototype)
    // =========================================================================

    static void fillRRect(Canvas c, float x, float y, float w, float h, float r, int argb) {
        if (w <= 0 || h <= 0) return;
        try (var p = new Paint().setAntiAlias(true).setColor(argb)) {
            c.drawRRect(RRect.makeXYWH(x, y, w, h, r), p);
        }
    }

    static void strokeRRect(Canvas c, float x, float y, float w, float h, float r, float strokeWidth, int argb) {
        if (w <= 0 || h <= 0) return;
        try (var p = new Paint().setAntiAlias(true).setMode(PaintMode.STROKE).setStrokeWidth(strokeWidth).setColor(argb)) {
            c.drawRRect(RRect.makeXYWH(x + strokeWidth * 0.5f, y + strokeWidth * 0.5f, Math.max(0, w - strokeWidth), Math.max(0, h - strokeWidth), r), p);
        }
    }

    /** Organic rounded speech bubble (top-left subtle 3px corner, other 3 corners 13px), clean borderless low-sat fill. */
    static void drawSpeechBubble(Canvas c, float x, float y, float w, float h, int alpha) {
        if (w <= 0 || h <= 0) return;
        int a = Math.max(0, Math.min(255, Math.round(0x13 * (alpha / 255f))));
        try (var p = new Paint().setAntiAlias(true).setColor((a << 24) | 0xF4F8F6)) {
            c.drawRRect(RRect.makeComplexXYWH(x, y, w, h, new float[]{3, 3, 13, 13, 13, 13, 13, 13}), p);
        }
    }

    /** Clean borderless full-capsule send pill button with recessed double-ring halo (NO contour stripe texture). */
    void drawSendCapsule(Canvas c, float x, float y, float w, float h, String label, boolean enabled, boolean hovered, boolean pressed) {
        float r = h * 0.5f;
        int outerRing = !enabled ? 0x16FFFFFF : hovered ? 0x99FFFFFF : 0x5CF0F1EE;
        int gapRing   = !enabled ? 0x73181B1D : 0x8C181B1D;
        int fill      = !enabled ? 0xFF424646 : pressed ? 0xFFDCDEE0 : hovered ? 0xFFFFFFFF : 0xFFF0F1EE;
        int fg        = !enabled ? 0xFF8B9391 : 0xFF222725;
        strokeRRect(c, x - 3.2f, y - 3.2f, w + 6.4f, h + 6.4f, r + 3.2f, 1.2f, outerRing);
        strokeRRect(c, x - 2.0f, y - 2.0f, w + 4.0f, h + 4.0f, r + 2.0f, 2.0f, gapRing);
        fillRRect(c, x, y, w, h, r, fill);
        drawTextCentered(c, label, uiFont, 14.5f, fg, x, y, w, h);
    }

    /** Circular light close button aligned to window-close.png. */
    static void drawCloseCircle(Canvas c, float cx, float cy, float radius, boolean hovered, boolean pressed) {
        int bg = pressed ? 0xFFD9DDD9 : hovered ? 0xFFFFFFFF : 0xE6F2F4F1;
        try (var p = new Paint().setAntiAlias(true).setColor(bg)) {
            c.drawCircle(cx, cy, radius, p);
        }
        float d = radius * 0.34f;
        try (var p = new Paint().setAntiAlias(true).setMode(PaintMode.STROKE).setStrokeCap(PaintStrokeCap.ROUND).setStrokeWidth(2.0f).setColor(0xFF2A2E2E)) {
            c.drawLine(cx - d, cy - d, cx + d, cy + d, p);
            c.drawLine(cx + d, cy - d, cx - d, cy + d, p);
        }
    }

    /** Crisp Deuterium IX brand wordmark with live accent square dot. */
    void drawBrandMark(Canvas c, float x, float y) {
        float w1 = drawText(c, "Deuterium", brandFont, 19.5f, 0xFFEFF1EE, x, y);
        float w2 = drawText(c, "IX", brandFont, 18.5f, 0xFFEFF1EE, x + w1 + 5.5f, y + 0.5f);
        fillRRect(c, x + w1 + 5.5f + w2 + 3.5f, y + 13.5f, 4.2f, 4.2f, 1.0f, ChatAppearance.accentArgb());
    }

    /** Unread pill badge with accent fill and auto-contrast text. */
    void drawUnreadBadge(Canvas c, float rightX, float topY, int count) {
        String s = count > 99 ? "99+" : Integer.toString(count);
        var layout = layoutSingle(s, monoFont, 10.5f, ChatAppearance.accentOnArgb());
        float w = Math.max(18f, layout.size().width() + 10f);
        float h = 18f;
        float x = rightX - w;
        fillRRect(c, x - 1.5f, topY - 1.5f, w + 3f, h + 3f, (h + 3f) * 0.5f, 0xFF141618);
        fillRRect(c, x, topY, w, h, h * 0.5f, ChatAppearance.accentArgb());
        text.draw(c, layout, x + (w - layout.size().width()) * 0.5f, topY + (h - layout.size().height()) * 0.5f);
    }

    // ---- Crisp Vector Icons (resolution-independent at 100%..150% scale) ----

    static void drawIconWorld(Canvas c, float cx, float cy, float r, int color) {
        float sw = Math.max(0.70f, r * 0.142f);
        try (var p = stroke(sw, color)) {
            c.drawCircle(cx, cy, r, p);
            c.drawLine(cx - r, cy, cx + r, cy, p);
            c.drawOval(Rect.makeXYWH(cx - r * 0.48f, cy - r, r * 0.96f, r * 2), p);
        }
    }

    static void drawIconNearby(Canvas c, float cx, float cy, float r, int color) {
        float sw = Math.max(0.70f, r * 0.142f);
        try (var p = new Paint().setAntiAlias(true).setColor(color)) {
            c.drawCircle(cx, cy, Math.max(0.75f, r * 0.20f), p);
        }
        try (var p = stroke(sw, color)) {
            c.drawArc(cx - r * 0.58f, cy - r * 0.58f, cx + r * 0.58f, cy + r * 0.58f, -45, 90, false, p);
            c.drawArc(cx - r * 0.58f, cy - r * 0.58f, cx + r * 0.58f, cy + r * 0.58f, 135, 90, false, p);
            c.drawArc(cx - r, cy - r, cx + r, cy + r, -48, 96, false, p);
            c.drawArc(cx - r, cy - r, cx + r, cy + r, 132, 96, false, p);
        }
    }

    static void drawIconTeam(Canvas c, float cx, float cy, float r, int color) {
        float sw = Math.max(0.70f, r * 0.142f);
        try (var p = stroke(sw, color)) {
            c.drawCircle(cx - r * 0.22f, cy - r * 0.36f, r * 0.32f, p);
            c.drawArc(cx - r * 0.95f, cy + r * 0.12f, cx + r * 0.52f, cy + r * 1.15f, 180, 180, false, p);
            c.drawArc(cx + r * 0.08f, cy - r * 0.62f, cx + r * 0.68f, cy - r * 0.02f, -75, 150, false, p);
            c.drawArc(cx + r * 0.32f, cy + r * 0.16f, cx + r * 1.05f, cy + r * 1.05f, 240, 120, false, p);
        }
    }

    static void drawIconFriends(Canvas c, float cx, float cy, float r, int color) {
        float sw = Math.max(0.70f, r * 0.142f);
        String d = "M%.2f %.2f A%.2f %.2f 0 1 1 %.2f %.2f L%.2f %.2f Z".formatted(
            cx - r * 0.72f, cy + r * 0.56f, r, r, cx - r * 0.35f, cy + r * 0.88f, cx - r * 0.94f, cy + r * 0.92f);
        try (var p = stroke(sw, color); var path = Path.makeFromSVGString(d)) {
            c.drawPath(path, p);
        }
    }

    static void drawIconSliders(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(1.55f, color)) {
            float y1 = cy - r * 0.42f, y2 = cy + r * 0.42f;
            float k1 = cx + r * 0.28f, k2 = cx - r * 0.26f;
            c.drawLine(cx - r, y1, k1 - 2.6f, y1, p);
            c.drawLine(k1 + 2.6f, y1, cx + r, y1, p);
            c.drawCircle(k1, y1, 2.4f, p);
            c.drawLine(cx - r, y2, k2 - 2.6f, y2, p);
            c.drawLine(k2 + 2.6f, y2, cx + r, y2, p);
            c.drawCircle(k2, y2, 2.4f, p);
        }
    }

    static void drawIconBack(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(1.8f, color)) {
            c.drawLine(cx + r * 0.35f, cy - r * 0.72f, cx - r * 0.42f, cy, p);
            c.drawLine(cx - r * 0.42f, cy, cx + r * 0.35f, cy + r * 0.72f, p);
        }
    }

    static void drawIconEmoji(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(1.55f, color)) {
            c.drawCircle(cx, cy, r, p);
            c.drawArc(cx - r * 0.52f, cy - r * 0.25f, cx + r * 0.52f, cy + r * 0.58f, 20, 140, false, p);
        }
        try (var p = new Paint().setAntiAlias(true).setColor(color)) {
            c.drawCircle(cx - r * 0.34f, cy - r * 0.22f, 1.3f, p);
            c.drawCircle(cx + r * 0.34f, cy - r * 0.22f, 1.3f, p);
        }
    }

    static void drawIconImage(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(1.55f, color)) {
            c.drawRRect(RRect.makeXYWH(cx - r, cy - r * 0.82f, r * 2, r * 1.64f, 3f), p);
            c.drawCircle(cx - r * 0.42f, cy - r * 0.26f, r * 0.18f, p);
            c.drawLine(cx - r * 0.85f, cy + r * 0.66f, cx - r * 0.22f, cy + r * 0.08f, p);
            c.drawLine(cx - r * 0.22f, cy + r * 0.08f, cx + r * 0.12f, cy + r * 0.38f, p);
            c.drawLine(cx + r * 0.12f, cy + r * 0.38f, cx + r * 0.48f, cy - r * 0.06f, p);
            c.drawLine(cx + r * 0.48f, cy - r * 0.06f, cx + r * 0.92f, cy + r * 0.52f, p);
        }
    }

    static void drawIconPlusDisc(Canvas c, float cx, float cy, float r, boolean active) {
        int disc = active ? 0xFF3D4242 : 0xFFE3E6E2;
        int fg   = active ? ChatAppearance.accentArgb() : 0xFF2A2F30;
        try (var p = new Paint().setAntiAlias(true).setColor(disc)) { c.drawCircle(cx, cy, r, p); }
        int saved = c.save();
        if (active) { c.translate(cx, cy); c.rotate(45f); c.translate(-cx, -cy); }
        try (var p = stroke(1.85f, fg)) {
            float arm = r * 0.46f;
            c.drawLine(cx - arm, cy, cx + arm, cy, p);
            c.drawLine(cx, cy - arm, cx, cy + arm, p);
        } finally {
            c.restoreToCount(saved);
        }
    }

    static void drawIconSearch(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(1.55f, color)) {
            c.drawCircle(cx - r * 0.16f, cy - r * 0.16f, r * 0.62f, p);
            c.drawLine(cx + r * 0.28f, cy + r * 0.28f, cx + r * 0.88f, cy + r * 0.88f, p);
        }
    }

    static void drawIconPin(Canvas c, float cx, float cy, float r, int color, boolean filled) {
        String d = "M%.2f %.2f L%.2f %.2f L%.2f %.2f L%.2f %.2f L%.2f %.2f L%.2f %.2f Z".formatted(
            cx - r * 0.45f, cy - r * 0.78f,
            cx + r * 0.45f, cy - r * 0.78f,
            cx + r * 0.32f, cy - r * 0.08f,
            cx + r * 0.68f, cy + r * 0.28f,
            cx - r * 0.68f, cy + r * 0.28f,
            cx - r * 0.32f, cy - r * 0.08f);
        try (var p = stroke(1.45f, color); var path = Path.makeFromSVGString(d)) {
            if (filled) {
                try (var fp = new Paint().setAntiAlias(true).setColor(color)) { c.drawPath(path, fp); }
            }
            c.drawPath(path, p);
            c.drawLine(cx, cy + r * 0.28f, cx, cy + r * 0.9f, p);
        }
    }

    static void drawIconLocation(Canvas c, float cx, float cy, float r, int color) {
        String d = "M%.2f %.2f C%.2f %.2f %.2f %.2f %.2f %.2f C%.2f %.2f %.2f %.2f %.2f %.2f C%.2f %.2f %.2f %.2f %.2f %.2f Z".formatted(
            cx, cy + r * 0.95f,
            cx - r * 0.72f, cy + r * 0.30f, cx - r * 0.78f, cy - r * 0.20f, cx - r * 0.72f, cy - r * 0.36f,
            cx - r * 0.58f, cy - r * 0.88f, cx + r * 0.58f, cy - r * 0.88f, cx + r * 0.72f, cy - r * 0.36f,
            cx + r * 0.78f, cy - r * 0.20f, cx + r * 0.72f, cy + r * 0.30f, cx, cy + r * 0.95f);
        try (var p = stroke(1.6f, color); var path = Path.makeFromSVGString(d)) {
            c.drawPath(path, p);
            c.drawCircle(cx, cy - r * 0.22f, r * 0.24f, p);
        }
    }

    static void drawIconCheck(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(2.0f, color)) {
            c.drawLine(cx - r * 0.56f, cy + r * 0.04f, cx - r * 0.14f, cy + r * 0.48f, p);
            c.drawLine(cx - r * 0.14f, cy + r * 0.48f, cx + r * 0.62f, cy - r * 0.42f, p);
        }
    }

    static void drawIconCross(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(1.9f, color)) {
            float arm = r * 0.52f;
            c.drawLine(cx - arm, cy - arm, cx + arm, cy + arm, p);
            c.drawLine(cx + arm, cy - arm, cx - arm, cy + arm, p);
        }
    }

    static void drawDoubleChevronDown(Canvas c, float cx, float cy, float r, int color) {
        try (var p = stroke(1.75f, color)) {
            float w = r * 0.65f, dy = r * 0.36f;
            c.drawLine(cx - w, cy - dy - 1.2f, cx, cy - 1.2f, p);
            c.drawLine(cx, cy - 1.2f, cx + w, cy - dy - 1.2f, p);
            c.drawLine(cx - w, cy + 1.2f, cx, cy + dy + 1.2f, p);
            c.drawLine(cx, cy + dy + 1.2f, cx + w, cy + 1.2f, p);
        }
    }

    /** Clean complete 360-degree hairline ring (no broken gap that could look clipped). */
    static void drawFullRing(Canvas c, float cx, float cy, float radius, float width, int color) {
        try (var p = stroke(width, color)) {
            c.drawCircle(cx, cy, radius, p);
        }
    }

    /** 45-degree diamond status badge: filled mint = online, hollow muted gray = offline (echoes rail diamond). */
    static void drawStatusDiamond(Canvas c, float cx, float cy, float size, boolean online) {
        int saved = c.save();
        try {
            c.translate(cx, cy);
            c.rotate(45f);
            float outer = size + 3.2f;
            fillRRect(c, -outer * 0.5f, -outer * 0.5f, outer, outer, 2.2f, 0xFF131517);
            if (online) {
                fillRRect(c, -size * 0.5f, -size * 0.5f, size, size, 1.5f, ChatStyle.SUCCESS);
            } else {
                fillRRect(c, -size * 0.5f, -size * 0.5f, size, size, 1.5f, 0xFF171A1C);
                strokeRRect(c, -size * 0.5f, -size * 0.5f, size, size, 1.5f, 1.4f, 0xFF7C8785);
            }
        } finally {
            c.restoreToCount(saved);
        }
    }

    private static Paint stroke(float width, int argb) {
        return new Paint().setAntiAlias(true).setMode(PaintMode.STROKE).setStrokeCap(PaintStrokeCap.ROUND).setStrokeJoin(PaintStrokeJoin.ROUND).setStrokeWidth(width).setColor(argb);
    }

    private void close() {
        for (var img : resourceImages.values()) {
            try { img.close(); } catch (Exception ignored) {}
        }
        resourceImages.clear();
        missingResources.clear();
        try { text.close(); } finally {
            try { fonts.close(); } finally {
                runtime.close();
            }
        }
    }
}
