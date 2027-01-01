package cafe.deuterium.chat;

import io.github.humbleui.skija.BlendMode;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.skija.ColorFilter;
import io.github.humbleui.skija.Paint;
import io.github.humbleui.types.RRect;
import io.github.humbleui.types.Rect;
import java.util.Locale;

import static cafe.deuterium.chat.ChatAtomRuntime.fillRRect;
import static cafe.deuterium.chat.ChatAtomRuntime.strokeRRect;

/** Chat-only variant of the combat card, with both damage panels visible together. */
record GunCard(SharedGun gun, float titleHeight, float loreHeight, float height) {
    static final float WIDTH = 448;
    private static final float TITLE_WIDTH = 254, SILHOUETTE_WIDTH = 142;
    private static final float X = 18, INNER = WIDTH - 2 * X, HALF = (INNER - 8) / 2;
    private static final int GOLD = 0xffe6ce93, WHITE = 0xffedf2f7, MUTED = 0xffabb9c5;
    private static final int ORANGE = 0xffffb878, BLUE = 0xff87cbfa, RULE = 0x45a2b9cb;

    static GunCard layout(ChatAtomRuntime rt, SharedGun gun) {
        float title = rt.layoutWrapped(gun.title(), rt.uiFont(), 19.5f, gun.titleColor(), TITLE_WIDTH, 3).size().height();
        float lore = gun.description().isBlank() ? 0 :
                rt.layoutWrapped(gun.description(), rt.uiFont(), 14, MUTED, INNER, 5).size().height() + 12;
        float experience = gun.stats().containsKey("EXPERIENCE") ? 21 : 0;
        float footer = gun.pack().isBlank() ? 0 : 39;
        return new GunCard(gun, title, lore, 56 + title + lore + (gun.stats().isEmpty() ? 95 : 401 + experience + footer));
    }

    void paint(Canvas c, ChatAtomRuntime rt) {
        c.clipRRect(RRect.makeXYWH(0, 0, WIDTH, height, 10), true);
        fillRRect(c, 0, 0, WIDTH, height, 0, 0xed1b2026);
        strokeRRect(c, 0, 0, WIDTH, height, 10, 1.3f, 0x638d9ba4);
        paintContent(c, rt);
    }

    /** Transparent body for the active ColorTooltips style. Its renderer owns all frame layers. */
    void paintContent(Canvas c, ChatAtomRuntime rt) {
        String category = switch (gun.category().toLowerCase(Locale.ROOT)) {
            case "rifle", "ar" -> "AR   突击步枪";
            case "smg" -> "SMG   冲锋枪";
            case "shotgun" -> "SG   霰弹枪";
            case "pistol" -> "HG   手枪";
            case "mg", "lmg" -> "MG   机枪";
            case "sniper", "sr" -> "SR   狙击步枪";
            case "dmr" -> "DMR   精确射手步枪";
            case "rpg", "launcher" -> "RL   发射器";
            case "special" -> "SP   特殊武器";
            default -> "枪械";
        };
        float badge = rt.layoutSingle(category, rt.uiFont(), 12, GOLD).size().width() + 18;
        fillRRect(c, X, 15, badge, 22, 4, 0x1ae6ce93);
        strokeRRect(c, X, 15, badge, 22, 4, 1, 0x67e6ce93);
        rt.drawTextCentered(c, category, rt.uiFont(), 12, GOLD, X, 15, badge, 22);
        var image = rt.gunImage(gun.silhouette());
        if (image != null) {
            // Centre the silhouette across the category and title together, including wrapped names.
            float fit = Math.min(SILHOUETTE_WIDTH / image.getWidth(), 43f / image.getHeight());
            float w = fit * image.getWidth(), h = fit * image.getHeight();
            float centerY = (15 + 41 + titleHeight) / 2 + 3;
            float centerX = WIDTH - X - SILHOUETTE_WIDTH / 2;
            try (var tint = ColorFilter.makeBlend(0xffc7d2da, BlendMode.SRC_IN);
                 var paint = new Paint().setColorFilter(tint).setAlpha(103)) {
                var src = Rect.makeXYWH(0, 0, image.getWidth(), image.getHeight());
                var dst = Rect.makeXYWH(centerX - w / 2, centerY - h / 2, w, h);
                c.drawImageRect(image, src, dst, io.github.humbleui.skija.SamplingMode.LINEAR, paint, true);
            }
        }
        rt.text().draw(c, rt.layoutWrapped(gun.title(), rt.uiFont(), 19.5f, gun.titleColor(), TITLE_WIDTH, 3), X, 41);
        if (loreHeight > 0) {
            rule(c, 46 + titleHeight);
            rt.text().draw(c, rt.layoutWrapped(gun.description(), rt.uiFont(), 14, MUTED, INNER, 5), X, 55 + titleHeight);
        }
        float y = 56 + titleHeight + loreHeight;
        rule(c, y);
        boolean ready = !gun.stats().isEmpty();
        if (ready) {
            rt.drawTextEllipsis(c, "等级  " + gun.value("LEVEL"), rt.uiFont(), 14, GOLD, X, y + 13, HALF);
            String stage = gun.stats().getOrDefault("STAGE", "");
            if (!stage.isEmpty()) {
                float sw = rt.layoutSingle(stage, rt.uiFont(), 13, GOLD).size().width() + 16;
                float sx = WIDTH - X - sw;
                fillRRect(c, sx, y + 11, sw, 22, 3, 0x1ae6ce93);
                rt.drawTextCentered(c, stage, rt.uiFont(), 13, GOLD, sx, y + 11, sw, 22);
                int lit = gun.projection().stage();
                for (int i = 0; i < 5; i++) {
                    int saved = c.save();
                    c.translate(sx - 51 + i * 10, y + 22);
                    c.rotate(45);
                    fillRRect(c, -3, -3, 6, 6, 0, i < lit ? GOLD : 0x38e6ce93);
                    c.restoreToCount(saved);
                }
            }
            y += 33;
            if (gun.stats().containsKey("EXPERIENCE")) {
                String xp = "距下一级  " + gun.value("EXPERIENCE");
                float track = INNER - rt.layoutSingle(xp, rt.uiFont(), 12.5f, GOLD).size().width() - 12;
                fillRRect(c, X, y + 11, track, 4, 2, 0x29e6ce93);
                float progress = gun.projection().progress();
                if (progress >= 0) fillRRect(c, X, y + 11, track * Math.max(.02f, progress), 4, 2, GOLD);
                right(c, rt, xp, WIDTH - X, y + 5, 12.5f, GOLD, INNER);
                y += 21;
            }
        }
        y += 12;
        damage(c, rt, X, y, "PVE 伤害", ready ? gun.value("DAMAGE") : "未附练度", ready ? gun.stats().getOrDefault("DAMAGE_TYPE","") : "", ORANGE);
        String scope = gun.mode().isBlank() ? gun.source() : gun.source() + " · " + gun.mode();
        damage(c, rt, X + HALF + 8, y, "PVP 伤害", gun.pvp(), scope, BLUE);
        if (!ready) return;
        y += 73;
        stat(c, rt, X, y, "暴击率", "CRITICAL", 0xfff0d26e);
        stat(c, rt, X + HALF + 8, y, "暴击伤害", "CRITICAL_DAMAGE", 0xffef95a2);
        stat(c, rt, X, y + 39, "穿甲值", "PENETRATION", 0xffc7aaee);
        stat(c, rt, X + HALF + 8, y + 39, "弱点倍率", "WEAK_POINT", BLUE);
        stat(c, rt, X, y + 78, "穿透值", "PIERCE", MUTED);
        stat(c, rt, X + HALF + 8, y + 78, "过穿伤害保留", "PIERCE_RETENTION", MUTED);
        y += 124;
        rule(c, y);
        rt.drawText(c, "模组构筑", rt.uiFont(), 13, MUTED, X, y + 11);
        int used = 0;
        for (String id : new String[]{"SLOT0", "SLOT1", "SLOT2", "SPECIAL", "CORE"}) {
            if (!emptySlot(gun.value(id))) used++;
        }
        right(c, rt, used + " / 5", WIDTH - X, y + 11, 13, MUTED, 64);
        float third = (INNER - 16) / 3;
        for (int i = 0; i < 3; i++) {
            slot(c, rt, X + i * (third + 8), y + 36, third, "普通  0" + (i + 1), "SLOT" + i, MUTED);
        }
        slot(c, rt, X, y + 92, 2 * third + 8, "特殊模组", "SPECIAL", 0xffc6adef);
        slot(c, rt, X + 2 * (third + 8), y + 92, third, "核心", "CORE", GOLD);
        if (!gun.pack().isBlank()) {
            rule(c, y + 154);
            rt.drawTextEllipsis(c, gun.pack(), rt.uiFont(), 13, 0xff8694a0, X, y + 165, INNER);
        }
    }

    private static void rule(Canvas c, float y) {
        fillRRect(c, X, y, INNER, 1, 0, RULE);
    }

    private static void damage(Canvas c, ChatAtomRuntime rt, float x, float y, String label, String value, String note, int color) {
        fillRRect(c, x, y, HALF, 65, 5, color & 0x00ffffff | 0x19_000000);
        try (var p = new Paint().setColor(color).setAntiAlias(true).setStrokeWidth(1.35f)) {
            float cx = x + 17, cy = y + 17;
            c.drawCircle(cx, cy, 1.6f, p);
            p.setMode(io.github.humbleui.skija.PaintMode.STROKE);
            c.drawCircle(cx, cy, 5.2f, p);
            c.drawLine(cx, cy - 7, cx, cy - 4, p);
            c.drawLine(cx, cy + 7, cx, cy + 4, p);
            c.drawLine(cx - 7, cy, cx - 4, cy, p);
            c.drawLine(cx + 7, cy, cx + 4, cy, p);
        }
        rt.drawText(c, label, rt.uiFont(), 13, color, x + 30, y + 9);
        right(c, rt, note, x + HALF - 11, y + 10, 11.5f, color, 103);
        rt.drawTextEllipsis(c, value, rt.uiFont(), value.equals("未附练度") ? 16 : 23, color, x + 11, y + 29, HALF - 22);
    }

    private void slot(Canvas c, ChatAtomRuntime rt, float x, float y, float w, String label, String key, int color) {
        fillRRect(c, x, y, w, 49, 5, 0x0cffffff);
        rt.drawText(c, label, rt.uiFont(), 11, color, x + 10, y + 6);
        String val = gun.value(key);
        boolean empty = emptySlot(val);
        if (empty) val = key.startsWith("SLOT") ? "空槽" : "未装配";
        rt.drawTextEllipsis(c, val, rt.uiFont(), 13.5f, empty ? 0xff87939c : WHITE, x + 10, y + 23, w - 20);
    }

    private static boolean emptySlot(String value) {
        return value.isBlank() || "空".equals(value) || "未装备".equals(value) || "未装配".equals(value) || "—".equals(value);
    }

    private void stat(Canvas c, ChatAtomRuntime rt, float x, float y, String label, String key, int color) {
        fillRRect(c, x, y, HALF, 32, 4, color & 0x00ffffff | 0x10_000000);
        float labelW = rt.drawText(c, label, rt.uiFont(), 13, color, x + 11, y + 8);
        right(c, rt, gun.value(key), x + HALF - 11, y + 7, 14.5f, color, HALF - labelW - 25);
    }

    private static void right(Canvas c, ChatAtomRuntime rt, String s, float x, float y, float size, int color, float maxW) {
        if (s.isEmpty()) return;
        var line = rt.layoutEllipsis(s, rt.uiFont(), size, color, maxW);
        rt.text().draw(c, line, x - line.size().width(), y);
    }
}
