package cafe.deuterium.chat;

import com.atom.lib.client.render.MinecraftRenderBridge;
import com.atom.lib.client.render.backdrop.BackdropStyle;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.skija.Paint;
import io.github.humbleui.skija.PaintMode;
import io.github.humbleui.skija.PaintStrokeCap;
import io.github.humbleui.skija.PaintStrokeJoin;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.EditBox;
import org.lwjgl.glfw.GLFW;
import java.util.ArrayList;
import java.util.List;

/**
 * Upgraded Quick Chat bottom bar (T / /) rendered via AtomLib Skija:
 * - Current channel pill (世界 / 附近 / 团队 / 私聊 · 好友) with icon + chevron
 * - Clickable floating channel switcher popover above the pill (3 channels + recent friends)
 * - Tab quick-cycles channels when not typing a '/' command (preserving Brigadier autocomplete)
 * - Right-side shortcut hint + expand-to-full-chat button carrying over the typed draft
 */
final class QuickChatBar {
    private static final String[] CYCLE_SCOPES = {"world", "nearby", "team"};
    private static final String[] CYCLE_LABELS = {"世界", "附近", "团队"};
    private static final String[] CYCLE_META   = {"全服频道", "50m · 5 分钟过期", "队伍频道"};

    private record MenuZone(Rect rect, String scope, ChatStore.Contact friend) {}

    private static boolean menuOpen;
    private static Rect pillRect = Rect.makeXYWH(0, 0, 0, 0);
    private static Rect expandRect = Rect.makeXYWH(0, 0, 0, 0);
    private static Rect menuRect = Rect.makeXYWH(0, 0, 0, 0);
    private static final List<MenuZone> menuZones = new ArrayList<>();

    private QuickChatBar() {}

    static void onOpen(EditBox input) {
        menuOpen = false;
        ensureValidScope();
        layoutInput(input);
    }

    static void onClose() {
        ChatTimelineRenderer.HUD.clearHover();
        menuOpen = false;
        menuZones.clear();
    }

    static boolean isMenuOpen() { return menuOpen; }

    static String activeScope() {
        ensureValidScope();
        return ChatStore.INSTANCE.current;
    }

    private static void ensureValidScope() {
        if (!ChatClient.isChatScope(ChatStore.INSTANCE.current)) {
            ChatStore.INSTANCE.current = "world";
        }
    }

    private static String scopeLabel(String scope) {
        return switch (scope) {
            case "world"  -> "世界";
            case "nearby" -> "附近";
            case "team"   -> "团队";
            default -> {
                var c = ChatStore.INSTANCE.contacts.get(scope);
                String name = c != null && !c.name().isBlank() ? c.name() : "好友";
                if (name.length() > 8) name = name.substring(0, 7) + "…";
                yield "私聊 · " + name;
            }
        };
    }

    private static int pillBg(String scope, boolean hover) {
        return switch (scope) {
            case "nearby" -> hover ? 0x33DFC27E : 0x24DFC27E;
            case "team"   -> hover ? 0x338CCFB1 : 0x248CCFB1;
            case "world"  -> hover ? ChatAppearance.accent().withAlpha(0x36) : ChatAppearance.accentSoft();
            default       -> hover ? 0x33DFB5D4 : 0x24DFB5D4;
        };
    }

    private static int pillRing(String scope) {
        return switch (scope) {
            case "nearby" -> 0x57DFC27E;
            case "team"   -> 0x578CCFB1;
            case "world"  -> ChatAppearance.accentRing();
            default       -> 0x57DFB5D4;
        };
    }

    private static int pillFg(String scope) {
        return switch (scope) {
            case "nearby" -> 0xFFE4C986;
            case "team"   -> 0xFF96DAB9;
            case "world"  -> ChatAppearance.accentArgb();
            default       -> ChatStyle.PINK;
        };
    }

    private static float computePillWidth(String scope) {
        String lbl = scopeLabel(scope);
        float textW;
        try {
            var rt = ChatAtomRuntime.get();
            textW = rt.layoutSingle(lbl, rt.uiFont(), 7.8f, 0xFFFFFFFF).size().width();
        } catch (Exception ignored) {
            textW = lbl.length() * 7.5f;
        }
        return Math.clamp(textW + 25f, 42f, 98f);
    }

    /** Repositions vanilla ChatScreen's EditBox neatly between the channel pill and the right expand button. */
    static void layoutInput(EditBox input) {
        layoutInput(input, computePillWidth(activeScope()));
    }

    private static void layoutInput(EditBox input, float pillW) {
        if (input == null) return;
        var mc = Minecraft.getInstance();
        int sw = mc.getWindow().getGuiScaledWidth();
        int sh = mc.getWindow().getGuiScaledHeight();
        float barX = 4f, barY = sh - 22f, barW = Math.max(120f, sw - 8f);
        float pillX = barX + 4f;
        float inputX = pillX + pillW + 10f;
        float expandW = 14f;
        float expandX = barX + barW - 4f - expandW;
        float hintReserve = barW >= 340f ? 90f : 4f;
        int boxW = Math.max(48, Math.round(expandX - hintReserve - inputX - 4f));
        input.setX(Math.round(inputX));
        input.setY(Math.round(barY + 5f));
        input.setWidth(boxW);
        input.setHeight(12);
    }

    /** Draws the clean dark frosted bar, current channel pill, separator, placeholder, hint, and expand button in a single GPU pass. */
    static void renderBar(GuiGraphics g, EditBox input, int mouseX, int mouseY) {
        var mc = Minecraft.getInstance();
        int sw = mc.getWindow().getGuiScaledWidth();
        int sh = mc.getWindow().getGuiScaledHeight();
        float barX = 4f, barY = sh - 22f, barW = Math.max(120f, sw - 8f), barH = 18f;

        String sc = activeScope();
        String lbl = scopeLabel(sc);
        float pillW = computePillWidth(sc);
        layoutInput(input, pillW);

        pillRect = Rect.makeXYWH(barX + 4f, barY + 2f, pillW, 14f);
        expandRect = Rect.makeXYWH(barX + barW - 18f, barY + 2f, 14f, 14f);
        String currentText = input != null ? input.getValue() : "";
        boolean isCmd = currentText.startsWith("/");
        if (isCmd && menuOpen) menuOpen = false;

        float ppu = ChatBackdrop.pixelsPerUnit();
        g.flush();
        var bridge = MinecraftRenderBridge.get();
        var outcome = bridge.drawBackdrop(
            new com.atom.lib.geometry.Rect(barX, barY, barW, barH),
            ppu,
            new BackdropStyle(10f, 6f, 1f, 0xDC101215),
            ChatBackdrop.nextFrameId(),
            0.72f
        );
        bridge.drawFrame((canvas, borrowed) -> {
            int saved = canvas.save();
            try {
                canvas.scale(ppu, ppu);
                var rt = ChatAtomRuntime.get();

                // 0. Dark frosted glass bar surface
                int tint = outcome.drawn() ? 0xD2101215 : 0xEB101215;
                ChatAtomRuntime.fillRRect(canvas, barX, barY, barW, barH, 6f, tint);
                ChatAtomRuntime.strokeRRect(canvas, barX, barY, barW, barH, 6f, 0.75f, 0x16FFFFFF);

                // 1. Current channel pill
                boolean pillHov = inside(pillRect, mouseX, mouseY);
                int fg = pillFg(sc);
                ChatAtomRuntime.fillRRect(canvas, pillRect.getLeft(), pillRect.getTop(), pillRect.getWidth(), pillRect.getHeight(), 4.5f, pillBg(sc, pillHov));
                ChatAtomRuntime.strokeRRect(canvas, pillRect.getLeft(), pillRect.getTop(), pillRect.getWidth(), pillRect.getHeight(), 4.5f, 0.75f, pillRing(sc));
                drawScopeIcon(canvas, sc, pillRect.getLeft() + 7.5f, pillRect.getTop() + pillRect.getHeight() * 0.5f, 4.0f, fg);
                var pillLayout = rt.layoutEllipsis(lbl, rt.uiFont(), 7.8f, fg, Math.max(16f, pillRect.getWidth() - 24f));
                rt.text().draw(canvas, pillLayout, pillRect.getLeft() + 14.2f, pillRect.getTop() + (pillRect.getHeight() - pillLayout.size().height()) * 0.5f);
                drawSmallChevron(canvas, pillRect.getRight() - 6.5f, pillRect.getTop() + pillRect.getHeight() * 0.5f, 2.3f, fg, menuOpen);

                // 2. Subtle vertical separator
                float sepX = pillRect.getRight() + 4.5f;
                ChatAtomRuntime.fillRRect(canvas, sepX, barY + 4.5f, 0.75f, 9f, 0f, 0x20FFFFFF);

                // 3 & 4. Unified placeholder & right-side shortcut hint on exact same horizontal centerline & color
                final int hintColor = 0xA89BA7A4;
                final float hintSize = 7.5f;
                if (currentText.isEmpty() && input != null) {
                    String ph = "发送消息到「" + lbl + "」…  输入 / 使用指令，Tab 切频道";
                    float phMax = Math.max(24f, input.getWidth() - 10f);
                    var phLayout = rt.layoutEllipsis(ph, rt.uiFont(), hintSize, hintColor, phMax);
                    rt.text().draw(canvas, phLayout, input.getX() + 7f, barY + (barH - phLayout.size().height()) * 0.5f);
                }

                if (barW >= 340f) {
                    String hint = isCmd ? "Tab 补全 · Enter 执行" : "Tab 切频道 · Enter 发送";
                    var hintLayout = rt.layoutSingle(hint, rt.uiFont(), hintSize, hintColor);
                    rt.text().draw(canvas, hintLayout, expandRect.getLeft() - hintLayout.size().width() - 6f, barY + (barH - hintLayout.size().height()) * 0.5f);
                }

                // 5. Expand-to-full-chat button
                boolean expHov = inside(expandRect, mouseX, mouseY);
                ChatAtomRuntime.fillRRect(canvas, expandRect.getLeft(), expandRect.getTop(), expandRect.getWidth(), expandRect.getHeight(), 4f, expHov ? 0x22FFFFFF : 0x0EFFFFFF);
                drawExpandIcon(canvas, expandRect.getLeft() + 7f, expandRect.getTop() + 7f, 3.5f, expHov ? 0xFFFFFFFF : 0xFFAAB6B3);
            } finally {
                canvas.restoreToCount(saved);
            }
        });
    }

    /** Renders the floating channel switcher popover above the pill (called at tail of ChatScreen.render). */
    static void renderOverlay(GuiGraphics g, int mouseX, int mouseY) {
        menuZones.clear();
        if (!menuOpen) {
            menuRect = Rect.makeXYWH(0, 0, 0, 0);
            return;
        }
        var friends = ChatStore.INSTANCE.friendList();
        int shownFriends = Math.min(3, friends.size());
        float mw = 136f;
        float rowH = 17f;
        float mh = 20f + CYCLE_SCOPES.length * rowH + (shownFriends > 0 ? 18f + shownFriends * rowH : 0f) + 6f;
        float mx0 = Math.max(4f, pillRect.getLeft());
        float my0 = Math.max(8f, pillRect.getTop() - mh - 6f);
        menuRect = Rect.makeXYWH(mx0, my0, mw, mh);

        float ppu = ChatBackdrop.pixelsPerUnit();
        g.flush();
        var bridge = MinecraftRenderBridge.get();
        var outcome = bridge.drawBackdrop(
            new com.atom.lib.geometry.Rect(mx0, my0, mw, mh),
            ppu,
            new BackdropStyle(12f, 7f, 1f, 0xEE14171A),
            ChatBackdrop.nextFrameId(),
            0.70f
        );

        String cur = activeScope();
        bridge.drawFrame((canvas, borrowed) -> {
            int saved = canvas.save();
            try {
                canvas.scale(ppu, ppu);
                var rt = ChatAtomRuntime.get();
                int bg = outcome.drawn() ? 0xE614171A : 0xF414171A;
                ChatAtomRuntime.fillRRect(canvas, mx0, my0, mw, mh, 7f, bg);
                ChatAtomRuntime.strokeRRect(canvas, mx0, my0, mw, mh, 7f, 0.75f, 0x1AFFFFFF);

                // Downward pointer caret pointing to pill center
                float caretX = Math.clamp(pillRect.getLeft() + pillRect.getWidth() * 0.5f, mx0 + 12f, mx0 + mw - 12f);
                int cSave = canvas.save();
                try {
                    canvas.translate(caretX, my0 + mh);
                    canvas.rotate(45f);
                    ChatAtomRuntime.fillRRect(canvas, -3.5f, -3.5f, 7f, 7f, 1.2f, bg);
                } finally {
                    canvas.restoreToCount(cSave);
                }

                float cy = my0 + 8f;
                rt.drawText(canvas, "切换发言频道", rt.uiFont(), 6.8f, ChatStyle.SUBTLE, mx0 + 7f, cy);
                rt.drawText(canvas, "Tab", rt.monoFont(), 6.5f, ChatStyle.SUBTLE, mx0 + mw - 19f, cy + 0.3f);
                cy += 12f;

                for (int i = 0; i < CYCLE_SCOPES.length; i++) {
                    String sc = CYCLE_SCOPES[i];
                    Rect r = Rect.makeXYWH(mx0 + 4f, cy, mw - 8f, rowH - 1f);
                    boolean act = sc.equals(cur);
                    boolean hov = inside(r, mouseX, mouseY);
                    if (act) ChatAtomRuntime.fillRRect(canvas, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 5f, ChatAppearance.accentSoft());
                    else if (hov) ChatAtomRuntime.fillRRect(canvas, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 5f, 0x12FFFFFF);
                    int col = act ? ChatAppearance.accentArgb() : (hov ? 0xFFFFFFFF : 0xFFDCE2DF);
                    drawScopeIcon(canvas, sc, r.getLeft() + 8.5f, r.getTop() + r.getHeight() * 0.5f, 4.0f, col);
                    var lblL = rt.layoutSingle(CYCLE_LABELS[i], rt.uiFont(), 7.8f, col);
                    rt.text().draw(canvas, lblL, r.getLeft() + 16.5f, r.getTop() + (r.getHeight() - lblL.size().height()) * 0.5f);
                    var metaL = rt.layoutSingle(CYCLE_META[i], rt.uiFont(), 6.5f, act ? ChatAppearance.accentMuted() : ChatStyle.SUBTLE);
                    rt.text().draw(canvas, metaL, r.getRight() - metaL.size().width() - 6f, r.getTop() + (r.getHeight() - metaL.size().height()) * 0.5f);
                    menuZones.add(new MenuZone(r, sc, null));
                    cy += rowH;
                }

                if (shownFriends > 0) {
                    cy += 2f;
                    ChatAtomRuntime.fillRRect(canvas, mx0 + 8f, cy, mw - 16f, 0.75f, 0f, ChatStyle.HAIRLINE);
                    cy += 4f;
                    rt.drawText(canvas, "好友私聊", rt.uiFont(), 6.8f, ChatStyle.SUBTLE, mx0 + 7f, cy);
                    cy += 11f;
                    for (int i = 0; i < shownFriends; i++) {
                        var f = friends.get(i);
                        Rect r = Rect.makeXYWH(mx0 + 4f, cy, mw - 8f, rowH - 1f);
                        boolean act = f.id().equals(cur);
                        boolean hov = inside(r, mouseX, mouseY);
                        if (act) ChatAtomRuntime.fillRRect(canvas, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 5f, ChatAppearance.accentSoft());
                        else if (hov) ChatAtomRuntime.fillRRect(canvas, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 5f, 0x12FFFFFF);
                        ChatAtomRuntime.drawStatusDiamond(canvas, r.getLeft() + 8.5f, r.getTop() + r.getHeight() * 0.5f, 4.2f, f.online());
                        int col = act ? ChatAppearance.accentArgb() : ChatStyle.PINK;
                        var nameL = rt.layoutEllipsis(f.name(), rt.uiFont(), 7.8f, col, r.getWidth() - 42f);
                        rt.text().draw(canvas, nameL, r.getLeft() + 16.5f, r.getTop() + (r.getHeight() - nameL.size().height()) * 0.5f);
                        String st = f.online() ? "在线" : "离线";
                        var stL = rt.layoutSingle(st, rt.uiFont(), 6.5f, ChatStyle.SUBTLE);
                        rt.text().draw(canvas, stL, r.getRight() - stL.size().width() - 6f, r.getTop() + (r.getHeight() - stL.size().height()) * 0.5f);
                        menuZones.add(new MenuZone(r, f.id(), f));
                        cy += rowH;
                    }
                }
            } finally {
                canvas.restoreToCount(saved);
            }
        });
    }

    static boolean mouseClicked(double mouseX, double mouseY, int button, EditBox input) {
        if (button != 0) return false;
        float mx = (float) mouseX, my = (float) mouseY;

        if (menuOpen) {
            for (var z : menuZones) {
                if (inside(z.rect, mx, my)) {
                    ChatSounds.play("subtab");
                    menuOpen = false;
                    if (z.friend != null) {
                        ChatClient.INSTANCE.openFriendConversation(z.friend, sc -> {
                            ChatStore.INSTANCE.current = sc;
                            ChatStore.INSTANCE.changed();
                            layoutInput(input);
                        });
                    } else {
                        ChatStore.INSTANCE.current = z.scope;
                        ChatStore.INSTANCE.changed();
                        layoutInput(input);
                    }
                    if (input != null) input.setFocused(true);
                    return true;
                }
            }
            if (!inside(pillRect, mx, my) && !inside(menuRect, mx, my)) {
                menuOpen = false;
                ChatSounds.play("quick_close");
                return true;
            }
        }

        if (inside(pillRect, mx, my)) {
            menuOpen = !menuOpen;
            ChatSounds.play(menuOpen ? "panel" : "quick_close");
            if (input != null) input.setFocused(true);
            return true;
        }

        if (inside(expandRect, mx, my)) {
            menuOpen = false;
            String sc = activeScope();
            if (input != null && !input.getValue().isEmpty()) {
                ChatStore.INSTANCE.drafts.put(sc, input.getValue());
            }
            Minecraft.getInstance().setScreen(new ChatScreenFull());
            return true;
        }
        return false;
    }

    static boolean keyPressed(int key, EditBox input) {
        if (key == GLFW.GLFW_KEY_ESCAPE && menuOpen) {
            menuOpen = false;
            ChatSounds.play("quick_close");
            return true;
        }
        if (key == GLFW.GLFW_KEY_TAB && input != null && !input.getValue().startsWith("/")) {
            String cur = activeScope();
            int idx = -1;
            for (int i = 0; i < CYCLE_SCOPES.length; i++) if (CYCLE_SCOPES[i].equals(cur)) idx = i;
            ChatStore.INSTANCE.current = CYCLE_SCOPES[(idx + 1) % CYCLE_SCOPES.length];
            ChatStore.INSTANCE.changed();
            ChatSounds.play("subtab");
            layoutInput(input);
            return true;
        }
        return false;
    }

    private static void drawScopeIcon(Canvas c, String scope, float cx, float cy, float r, int color) {
        switch (scope) {
            case "world"  -> ChatAtomRuntime.drawIconWorld(c, cx, cy, r, color);
            case "nearby" -> ChatAtomRuntime.drawIconNearby(c, cx, cy, r, color);
            case "team"   -> ChatAtomRuntime.drawIconTeam(c, cx, cy, r, color);
            default       -> ChatAtomRuntime.drawIconFriends(c, cx, cy, r, color);
        }
    }

    private static void drawSmallChevron(Canvas c, float cx, float cy, float r, int color, boolean up) {
        try (var p = new Paint().setAntiAlias(true).setMode(PaintMode.STROKE).setStrokeCap(PaintStrokeCap.ROUND).setStrokeJoin(PaintStrokeJoin.ROUND).setStrokeWidth(0.90f).setColor(color)) {
            float dy = up ? -r * 0.45f : r * 0.45f;
            c.drawLine(cx - r, cy - dy, cx, cy + dy, p);
            c.drawLine(cx, cy + dy, cx + r, cy - dy, p);
        }
    }

    private static void drawExpandIcon(Canvas c, float cx, float cy, float r, int color) {
        try (var p = new Paint().setAntiAlias(true).setMode(PaintMode.STROKE).setStrokeCap(PaintStrokeCap.ROUND).setStrokeJoin(PaintStrokeJoin.ROUND).setStrokeWidth(0.95f).setColor(color)) {
            // Top-right corner + diagonal
            c.drawLine(cx + 0.5f, cy - r, cx + r, cy - r, p);
            c.drawLine(cx + r, cy - r, cx + r, cy - 0.5f, p);
            c.drawLine(cx + r, cy - r, cx + 0.8f, cy - 0.8f, p);
            // Bottom-left corner + diagonal
            c.drawLine(cx - 0.5f, cy + r, cx - r, cy + r, p);
            c.drawLine(cx - r, cy + r, cx - r, cy + 0.5f, p);
            c.drawLine(cx - r, cy + r, cx - 0.8f, cy + 0.8f, p);
        }
    }

    private static boolean inside(Rect r, float x, float y) {
        return r != null && x >= r.getLeft() && x <= r.getRight() && y >= r.getTop() && y <= r.getBottom();
    }
}
