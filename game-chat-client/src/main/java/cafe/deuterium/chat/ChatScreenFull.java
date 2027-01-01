package cafe.deuterium.chat;

import com.atom.lib.client.render.MinecraftRenderBridge;
import com.atom.lib.client.render.item.ItemIconFrame;
import com.atom.lib.client.render.item.ItemIconRequest;
import com.atom.lib.client.render.item.MinecraftItemIcons;
import com.atom.lib.controls.ControlIcon;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.skija.Paint;
import io.github.humbleui.skija.Shader;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import org.lwjgl.glfw.GLFW;
import java.nio.file.Path;
import java.util.*;

/**
 * Full in-game chat screen built on AtomLib v0.7.0 (Skija + BackdropRenderer + MinecraftItemIcons).
 * Preserves Deuterium IX's airy left-curtain layout while adding Friends / Friend Requests
 * and the in-UI Display & Theme settings page (50-step 100%-150% UI scale + 24 curated colors).
 */
public final class ChatScreenFull extends Screen {
    private static final String[] NAV_IDS    = {"world", "nearby", "team", "friends"};
    private static final String[] NAV_LABELS = {"世界", "附近", "团队", "好友"};

    private record Zone(Rect rect, Runnable action) {}

    private final long openedNanos;
    private final ChatTimelineRenderer timeline = new ChatTimelineRenderer(false);
    private final ChatSubPages subPages;
    private static final int MESSAGE_LIMIT = 256;
    private final ChatTextInput draftInput = new ChatTextInput("", "输入消息… 支持 /指令、Ctrl+V 贴图", MESSAGE_LIMIT);
    private final ChatTextInput searchInput = new ChatTextInput("", "搜索当前频道消息或玩家…", 64);

    private final List<Zone> frameZones = new ArrayList<>();
    private String scope;
    private String lastNonSettingsScope = "world";
    private boolean searchOpen;
    private String filterKind = "all";
    private boolean enterHeld;
    private float indicatorY = -1f;
    private long lastFrameNanos = System.nanoTime();
    private float lastCanvasScale = 1f;
    private float lastPpu = 1f;
    private float lastLogicalW = 1f, lastLogicalH = 1f;
    private float lastBaseW = 1f, lastBaseH = 1f;
    private Rect timelineRect = Rect.makeXYWH(0, 0, 0, 0);
    private Rect subpageRect = Rect.makeXYWH(0, 0, 0, 0);
    private Rect pinnedRect = Rect.makeXYWH(0, 0, 0, 0);
    private float pinnedScroll, pinnedMaxScroll;

    public ChatScreenFull() { this(true); }

    ChatScreenFull(boolean sound) {
        super(Component.literal("通讯"));
        this.openedNanos = System.nanoTime() - (sound ? 0L : 180_000_000L);
        this.subPages = new ChatSubPages(this);
        String cur = ChatStore.INSTANCE.current;
        if ("inbox".equals(cur)) cur = "friends";
        this.scope = (cur == null || cur.isBlank()) ? "world" : cur;
        if (!"settings".equals(this.scope)) lastNonSettingsScope = this.scope;
        ChatStore.INSTANCE.current = this.scope;
        draftInput.setValue(ChatStore.INSTANCE.drafts.getOrDefault(this.scope, ""));
        draftInput.onChange(() -> ChatStore.INSTANCE.drafts.put(this.scope, draftInput.value()));
        draftInput.onSubmit(this::sendDraft);
        searchInput.onChange(() -> timeline.setFilter(searchInput.value(), filterKind));
        if (sound) ChatSounds.play("open");
    }

    @Override
    protected void init() {
        super.init();
        if (ChatClient.isChatScope(scope)) draftInput.focus(true);
    }

    void insertDraft(String str) {
        draftInput.focus(true);
        draftInput.insert(str);
    }

    void switchScope(String nextScope) {
        if ("inbox".equals(nextScope)) nextScope = "friends";
        boolean isRailChannel = "world".equals(nextScope) || "nearby".equals(nextScope) || "team".equals(nextScope) || "friends".equals(nextScope);
        ChatSounds.play(isRailChannel ? "tab" : ("settings".equals(nextScope) || "friend-requests".equals(nextScope) || "friend-add".equals(nextScope) ? "click" : "card"));
        if (!"settings".equals(nextScope)) lastNonSettingsScope = nextScope;
        if (ChatClient.isChatScope(scope)) timeline.saveScroll();
        scope = nextScope;
        ChatStore.INSTANCE.current = nextScope;
        subPages.batchSelectMode = false;
        subPages.closePopup();
        subPages.closePlayerCard();
        subPages.resetScroll();
        searchOpen = false;
        searchInput.setValue("");
        searchInput.focus(false);
        filterKind = "all";
        timeline.setFilter("", "all");
        timeline.resetScroll();
        if ("friend-add".equals(nextScope)) {
            draftInput.focus(false);
            subPages.openAddFriendPage();
            subPages.addSearchInput.focus(true);
        } else if (ChatClient.isChatScope(nextScope)) {
            draftInput.setValue(ChatStore.INSTANCE.drafts.getOrDefault(nextScope, ""));
            draftInput.focus(true);
            ChatClient.INSTANCE.loadScope(nextScope);
        } else {
            draftInput.focus(false);
            subPages.addSearchInput.focus(false);
            subPages.verifyNoteInput.focus(false);
        }
    }

    private void sendDraft() {
        String text = draftInput.value().strip();
        if (text.isEmpty()) return;
        if (ChatClient.INSTANCE.send(text)) {
            draftInput.setValue("");
            ChatStore.INSTANCE.drafts.put(scope, "");
            timeline.followLatest();
            ChatSounds.play("send");
        }
    }

    private void addZone(Rect r, Runnable action) { frameZones.add(new Zone(r, action)); }

    private static boolean inside(Rect r, float x, float y) {
        return r != null && x >= r.getLeft() && x <= r.getRight() && y >= r.getTop() && y <= r.getBottom();
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float partialTick) {
        var window = Minecraft.getInstance().getWindow();
        float physW = Math.max(1, window.getWidth());
        float physH = Math.max(1, window.getHeight());
        float ppu = ChatBackdrop.pixelsPerUnit();
        float baseDensity = ChatBackdrop.physicalBaseDensity();
        float baseW = physW / baseDensity;
        float baseH = physH / baseDensity;
        float uiScale = ChatAppearance.effectiveScale(baseW, baseH);
        float canvasScale = baseDensity * uiScale;
        float logicalW = physW / canvasScale;
        float logicalH = physH / canvasScale;
        float mx = (mouseX * ppu) / canvasScale;
        float my = (mouseY * ppu) / canvasScale;
        lastPpu = ppu;
        lastCanvasScale = canvasScale;
        lastBaseW = baseW;
        lastBaseH = baseH;
        lastLogicalW = logicalW;
        lastLogicalH = logicalH;

        float reveal = Math.clamp((System.nanoTime() - openedNanos) / 180_000_000f, 0f, 1f);
        ChatBackdrop.drawFullCurtain(graphics, uiScale, reveal);

        // Prepare real vanilla/mod ItemStack icon outside Skija pass when Share popup is open
        ItemIconFrame itemIconFrame = null;
        ControlIcon heldIcon = null;
        if ("share".equals(subPages.activePopup)) {
            try {
                var player = Minecraft.getInstance().player;
                ItemStack held = player == null ? ItemStack.EMPTY : player.getMainHandItem();
                ItemStack iconStack = held.isEmpty() ? Items.CHEST.getDefaultInstance() : held;
                int pxSize = MinecraftItemIcons.pixels(30f, canvasScale);
                itemIconFrame = MinecraftRenderBridge.get().itemIcons().prepare(
                    List.of(new ItemIconRequest("held", iconStack, pxSize)),
                    ChatBackdrop.nextFrameId()
                );
                heldIcon = itemIconFrame.icon("held");
            } catch (Exception ignored) {}
        }

        frameZones.clear();
        subPages.clearZones();
        final ControlIcon shareHeldIcon = heldIcon;

        long now = System.nanoTime();
        float dt = Math.min(0.05f, (now - lastFrameNanos) / 1e9f);
        lastFrameNanos = now;

        try {
            graphics.flush();
            MinecraftRenderBridge.get().drawFrame((canvas, borrowed) -> {
                int saved = canvas.save();
                try {
                    canvas.scale(canvasScale, canvasScale);
                    paintAll(canvas, logicalW, logicalH, mx, my, dt, shareHeldIcon);
                } finally {
                    canvas.restoreToCount(saved);
                }
            });
        } finally {
            if (itemIconFrame != null) itemIconFrame.close();
        }

        // Render native Minecraft HoverEvent tooltips (ItemStack lore, advancements, etc.) outside Skija pass
        if (ChatClient.isChatScope(scope) && !subPages.hasPopup() && !subPages.hasPlayerCard()) {
            timeline.updateHover(mx, my, mouseX, mouseY, canvasScale);
            timeline.renderTooltip(graphics);
        } else timeline.clearHover();
    }

    private void paintAll(Canvas c, float w, float h, float mx, float my, float dt, ControlIcon heldIcon) {
        var rt = ChatAtomRuntime.get();
        boolean compact = w < 860f || h < 540f;
        float topbarH = compact ? 54f : 68f;
        float bottomPad = compact ? 18f : 28f;
        float railW = compact ? 72f : 80f;
        float railX = 20f;
        float gap = compact ? 20f : 26f;
        float mainX = railX + railW + gap;
        float mainW = Math.min(compact ? 680f : 740f, Math.max(320f, w - mainX - 24f));
        float bodyY = topbarH;
        float bodyH = Math.max(200f, h - topbarH - bottomPad);

        // ---- Topbar: Brand + Esc chip + Close circle ----
        rt.drawBrandMark(c, 30f, (topbarH - 22f) * 0.5f);
        Rect closeBtn = Rect.makeXYWH(w - 64f, (topbarH - 34f) * 0.5f, 34f, 34f);
        Rect escChip = Rect.makeXYWH(closeBtn.getLeft() - 44f, (topbarH - 24f) * 0.5f, 34f, 24f);
        ChatAtomRuntime.fillRRect(c, escChip.getLeft(), escChip.getTop(), escChip.getWidth(), escChip.getHeight(), 6f, 0x8F141618);
        ChatAtomRuntime.strokeRRect(c, escChip.getLeft(), escChip.getTop(), escChip.getWidth(), escChip.getHeight(), 6f, 1f, 0x47EBEEEC);
        rt.drawTextCentered(c, "Esc", rt.monoFont(), 10.5f, 0xFFEFF1EC, escChip.getLeft(), escChip.getTop(), escChip.getWidth(), escChip.getHeight());
        ChatAtomRuntime.drawCloseCircle(c, closeBtn.getLeft() + 17f, closeBtn.getTop() + 17f, 17f, inside(closeBtn, mx, my), false);
        boolean closeHov = inside(closeBtn, mx, my);
        ChatAtomRuntime.drawFullRing(c, closeBtn.getLeft() + 17f, closeBtn.getTop() + 17f, 20.5f, 1.15f,
            closeHov ? ChatAppearance.accent().withAlpha(0xEA) : 0x52F2F5F3);
        addZone(closeBtn, this::onClose);

        // ---- Left Channel Rail ----
        paintRail(c, rt, railX, bodyY, railW, bodyH, compact, mx, my, dt);

        // ---- Center Main Column ----
        float headH = 48f;
        paintHeading(c, rt, mainX, bodyY, mainW, headH, mx, my);

        float contentY = bodyY + headH;
        float contentH = Math.max(120f, bodyH - headH);
        boolean isChat = ChatClient.isChatScope(scope);

        if (isChat) {
            float searchBarH = 0f;
            if (searchOpen) {
                searchBarH = 42f;
                paintSearchBar(c, rt, mainX, contentY + 6f, mainW, mx, my);
            }
            float composerH = 92f;
            float tlY = contentY + searchBarH + 6f;
            float tlH = Math.max(60f, contentH - searchBarH - composerH - 12f);
            timelineRect = Rect.makeXYWH(mainX, tlY, mainW, tlH);
            timeline.paint(c, mainX, tlY, mainW, tlH, mx, my);

            // Floating Jump-to-Latest pill when scrolled up
            if (timeline.awayFromLatest()) {
                Rect jumpR = Rect.makeXYWH(mainX + mainW - 106f, tlY + tlH - 36f, 90f, 28f);
                ChatAtomRuntime.fillRRect(c, jumpR.getLeft(), jumpR.getTop(), jumpR.getWidth(), jumpR.getHeight(), 14f, inside(jumpR, mx, my) ? 0xF2222628 : 0xE0181B1D);
                ChatAtomRuntime.strokeRRect(c, jumpR.getLeft(), jumpR.getTop(), jumpR.getWidth(), jumpR.getHeight(), 14f, 1f, ChatAppearance.accentRing());
                ChatAtomRuntime.drawDoubleChevronDown(c, jumpR.getLeft() + 17f, jumpR.getTop() + 14f, 5.5f, ChatAppearance.accentArgb());
                rt.drawTextCentered(c, "回到最新", rt.uiFont(), 11.5f, ChatAppearance.accentArgb(), jumpR.getLeft() + 22f, jumpR.getTop(), jumpR.getWidth() - 26f, jumpR.getHeight());
                addZone(jumpR, () -> { ChatSounds.play("capsule"); timeline.jumpToLatest(); draftInput.focus(true); });
            }

            // Composer
            float compY = bodyY + bodyH - composerH;
            paintComposer(c, rt, mainX, compY, mainW, composerH, mx, my);

            // Floating Popups (anchored above composer tools)
            subPages.paintPopup(c, mainX, compY - 6f, mx, my, heldIcon);
            subPages.paintPlayerCard(c, w, h, mx, my);
        } else {
            subpageRect = Rect.makeXYWH(mainX, contentY, mainW, contentH);
            switch (scope) {
                case "friends" -> subPages.paintFriendsView(c, mainX, contentY, mainW, contentH, mx, my);
                case "friend-requests" -> subPages.paintRequestsPage(c, mainX, contentY, mainW, contentH, mx, my);
                case "friend-add" -> subPages.paintAddFriendPage(c, mainX, contentY, mainW, contentH, mx, my);
                case "settings" -> subPages.paintSettingsPage(c, mainX, contentY, mainW, contentH, mx, my, lastBaseW, lastBaseH);
            }
        }
    }

    private void paintRail(Canvas c, ChatAtomRuntime rt, float x, float y, float w, float h, boolean compact, float mx, float my, float dt) {
        float itemH = compact ? 56f : 70f;
        float itemGap = 4f;
        String railScope = ("friend-requests".equals(scope) || "friend-add".equals(scope)) ? "friends" : scope;

        int activeIdx = -1;
        for (int i = 0; i < NAV_IDS.length; i++) if (NAV_IDS[i].equals(railScope)) activeIdx = i;

        if (activeIdx >= 0) {
            float targetY = y + activeIdx * (itemH + itemGap);
            if (indicatorY < 0f) indicatorY = targetY;
            else indicatorY += (targetY - indicatorY) * (1f - (float) Math.exp(-22.0 * dt));
            // Smooth accent selection gradient + left accent bar + right diamond pip
            try (var shader = Shader.makeLinearGradient(x, indicatorY, x + w, indicatorY,
                new int[]{ChatAppearance.accent().withAlpha(0x24), ChatAppearance.accent().withAlpha(0x03)});
                 var paint = new Paint().setAntiAlias(true).setShader(shader)) {
                c.drawRRect(io.github.humbleui.types.RRect.makeXYWH(x, indicatorY, w, itemH, 9f), paint);
            }
            ChatAtomRuntime.fillRRect(c, x, indicatorY + 12f, 2.6f, itemH - 24f, 1.3f, ChatAppearance.accentArgb());
            int dSave = c.save();
            float dcx = x + w - 8f, dcy = indicatorY + itemH * 0.5f;
            c.translate(dcx, dcy);
            c.rotate(45f);
            c.translate(-dcx, -dcy);
            ChatAtomRuntime.fillRRect(c, dcx - 2.5f, dcy - 2.5f, 5f, 5f, 0.5f, ChatAppearance.accentArgb());
            c.restoreToCount(dSave);
        }

        int friendUnread = ChatStore.INSTANCE.totalFriendUnread();
        int pendingReqs = ChatStore.INSTANCE.incomingRequests.size();

        for (int i = 0; i < NAV_IDS.length; i++) {
            String id = NAV_IDS[i];
            float iy = y + i * (itemH + itemGap);
            Rect r = Rect.makeXYWH(x, iy, w, itemH);
            boolean active = id.equals(railScope);
            boolean hov = inside(r, mx, my);
            if (!active && hov) ChatAtomRuntime.fillRRect(c, x, iy, w, itemH, 9f, 0x0CFFFFFF);

            int col = active ? ChatAppearance.accentArgb() : (hov ? ChatStyle.TEXT : ChatStyle.MUTED);
            float icx = x + w * 0.5f;
            float icy = iy + itemH * 0.37f;
            float ir = compact ? 9.5f : 11f;
            switch (id) {
                case "world"   -> ChatAtomRuntime.drawIconWorld(c, icx, icy, ir, col);
                case "nearby"  -> ChatAtomRuntime.drawIconNearby(c, icx, icy, ir, col);
                case "team"    -> ChatAtomRuntime.drawIconTeam(c, icx, icy, ir, col);
                case "friends" -> ChatAtomRuntime.drawIconFriends(c, icx, icy, ir, col);
            }
            rt.drawTextCentered(c, NAV_LABELS[i], rt.uiFont(), compact ? 11.5f : 12.5f, col, x, iy + itemH * 0.58f, w, itemH * 0.34f);

            if ("friends".equals(id)) {
                if (friendUnread > 0) rt.drawUnreadBadge(c, x + w - 5f, iy + 6f, friendUnread);
                if (pendingReqs > 0) {
                    ChatAtomRuntime.fillRRect(c, x + 8f, iy + 7f, 10f, 10f, 5f, 0xFF141618);
                    ChatAtomRuntime.fillRRect(c, x + 9.5f, iy + 8.5f, 7f, 7f, 3.5f, 0xFFE38B92);
                }
            }
            addZone(r, () -> switchScope(id));
        }

        // Divider + Scrollable Pinned Friends + Bottom-left Settings Trigger
        float channelsBottom = y + NAV_IDS.length * (itemH + itemGap);
        ChatAtomRuntime.fillRRect(c, x + 14f, channelsBottom + 7f, w - 28f, 1f, 0, ChatStyle.HAIRLINE);

        float footerH = 60f;
        float footerY = y + h - footerH;
        float pinTop = channelsBottom + 16f;
        float pinH = Math.max(0f, footerY - pinTop - 8f);
        pinnedRect = Rect.makeXYWH(x, pinTop, w, pinH);

        var pinnedFriends = ChatStore.INSTANCE.friendList().stream().filter(f -> ChatStore.INSTANCE.pinned.contains(f.id())).toList();
        float pinItemH = compact ? 56f : 64f;
        float pinContentH = pinnedFriends.size() * (pinItemH + 4f);
        pinnedMaxScroll = Math.max(0f, pinContentH - pinH);
        pinnedScroll = Math.clamp(pinnedScroll, 0f, pinnedMaxScroll);

        if (pinH > 20f) {
            int pSave = c.save();
            try {
                c.clipRect(pinnedRect);
                float py = pinTop - pinnedScroll;
                for (var f : pinnedFriends) {
                    if (py + pinItemH >= pinTop && py <= pinTop + pinH) {
                        Rect pr = Rect.makeXYWH(x, py, w, pinItemH);
                        boolean act = f.id().equals(scope);
                        if (act) {
                            ChatAtomRuntime.fillRRect(c, x, py, w, pinItemH, 9f, ChatAppearance.accent().withAlpha(0x22));
                            ChatAtomRuntime.fillRRect(c, x, py + 10f, 2.5f, pinItemH - 20f, 1.25f, ChatAppearance.accentArgb());
                        } else if (inside(pr, mx, my)) {
                            ChatAtomRuntime.fillRRect(c, x, py, w, pinItemH, 9f, 0x0DFFFFFF);
                        }
                        float avSize = compact ? 28f : 32f;
                        float avX = x + (w - avSize) * 0.5f;
                        float avY = py + 6f;
                        SkinFaceTexture.draw(c, f.name(), avX, avY, avSize, 8f, 255);
                        ChatAtomRuntime.drawStatusDiamond(c, avX + avSize - 2.5f, avY + avSize - 2.5f, 6.2f, f.online());
                        rt.drawTextCentered(c, f.name(), rt.uiFont(), 10.5f, ChatStyle.PINK, x + 2f, avY + avSize + 3f, w - 4f, 14f);
                        if (f.unread() > 0) rt.drawUnreadBadge(c, x + w - 4f, py + 4f, f.unread());
                        var target = f;
                        addZone(pr, () -> ChatClient.INSTANCE.openFriendConversation(target, this::switchScope));
                    }
                    py += pinItemH + 4f;
                }
            } finally {
                c.restoreToCount(pSave);
            }
        }

        // Bottom-left lightweight Appearance & Scale Settings button (icon + accent pip + %)
        boolean inSettings = "settings".equals(scope);
        Rect setBtn = Rect.makeXYWH(x + (w - 42f) * 0.5f, footerY + 2f, 42f, 42f);
        boolean setHov = inside(setBtn, mx, my);
        if (inSettings) {
            ChatAtomRuntime.fillRRect(c, setBtn.getLeft(), setBtn.getTop(), 42f, 42f, 12f, ChatAppearance.accentSoft());
            ChatAtomRuntime.strokeRRect(c, setBtn.getLeft(), setBtn.getTop(), 42f, 42f, 12f, 1f, ChatAppearance.accentRing());
        } else if (setHov) {
            ChatAtomRuntime.fillRRect(c, setBtn.getLeft(), setBtn.getTop(), 42f, 42f, 12f, 0x12FFFFFF);
        }
        ChatAtomRuntime.drawIconSliders(c, setBtn.getLeft() + 21f, setBtn.getTop() + 21f, 9.5f, inSettings ? ChatAppearance.accentArgb() : (setHov ? ChatStyle.TEXT : ChatStyle.MUTED));
        // Current theme color pip in bottom-right corner of the button
        ChatAtomRuntime.fillRRect(c, setBtn.getRight() - 13f, setBtn.getBottom() - 13f, 9f, 9f, 4.5f, 0xFF141618);
        ChatAtomRuntime.fillRRect(c, setBtn.getRight() - 11.5f, setBtn.getBottom() - 11.5f, 6f, 6f, 3f, ChatAppearance.accentArgb());
        rt.drawTextCentered(c, ChatAppearance.scaleLabel(), rt.monoFont(), 10.5f, inSettings ? ChatAppearance.accentArgb() : ChatStyle.MUTED, x, footerY + 46f, w, 14f);
        addZone(setBtn, () -> switchScope(inSettings ? lastNonSettingsScope : "settings"));
    }

    private void paintHeading(Canvas c, ChatAtomRuntime rt, float x, float y, float w, float h, float mx, float my) {
        boolean isPriv = scope.startsWith("private:");
        boolean showBack = isPriv || "friend-requests".equals(scope) || "friend-add".equals(scope) || "settings".equals(scope);
        float titleX = x;
        if (showBack) {
            Rect backR = Rect.makeXYWH(x, y + 7f, 32f, 32f);
            boolean backHov = inside(backR, mx, my);
            ChatAtomRuntime.fillRRect(c, backR.getLeft(), backR.getTop(), 32f, 32f, 16f, backHov ? 0x1EFFFFFF : 0x0EFFFFFF);
            ChatAtomRuntime.drawFullRing(c, backR.getLeft() + 16f, backR.getTop() + 16f, 14.5f, 1.15f,
                backHov ? ChatAppearance.accentArgb() : 0x57EBF0EE);
            ChatAtomRuntime.drawIconBack(c, backR.getLeft() + 16f, backR.getTop() + 16f, 7f, backHov ? 0xFFFFFFFF : ChatStyle.TEXT);
            addZone(backR, () -> switchScope("settings".equals(scope) ? lastNonSettingsScope : "friends"));
            titleX += 42f;
        }

        String title, meta;
        int metaCol = ChatStyle.MUTED;
        if ("world".equals(scope)) {
            title = "世界";
            String srv = ChatPresentation.suffix("world", ChatStore.INSTANCE.server);
            metaCol = Modes.tint(srv, metaCol);
            meta = srv.isEmpty() ? "全服频道" : srv;
        } else if ("nearby".equals(scope)) {
            title = "附近";
            meta = "半径 50m · 5 分钟自动过期";
            metaCol = ChatAppearance.accentMuted();
        } else if ("team".equals(scope)) {
            title = "团队";
            meta = "队伍频道";
        } else if ("friends".equals(scope)) {
            title = "好友";
            var list = ChatStore.INSTANCE.friendList();
            long online = list.stream().filter(ChatStore.Contact::online).count();
            meta = online + "/" + list.size() + " 在线 · 仅好友可私聊";
        } else if ("friend-requests".equals(scope)) {
            title = "好友申请";
            meta = ChatStore.INSTANCE.incomingRequests.size() + " 条待处理 · " + ChatStore.INSTANCE.outgoingRequests.size() + " 条已发出";
        } else if ("friend-add".equals(scope)) {
            title = "添加好友";
            meta = "按游戏 ID 查找玩家";
        } else if ("settings".equals(scope)) {
            title = "显示与主题";
            meta = "界面大小与主题颜色";
        } else {
            var contact = ChatStore.INSTANCE.contacts.get(scope);
            title = contact != null ? contact.name() : "好友";
            meta = contact != null ? ChatTitles.title(contact.ref(), contact.name()).getString() : "";
        }

        float tw = rt.drawText(c, title, rt.uiFont(), isPriv ? 20.5f : 22f, isPriv ? ChatStyle.PINK : ChatStyle.TEXT, titleX, y + 9f);
        if (!meta.isEmpty()) {
            rt.drawTextEllipsis(c, meta, rt.uiFont(), 11.8f, metaCol, titleX + tw + 10f, y + 17f, Math.max(40f, w - (titleX - x) - tw - 230f));
        }

        // Right-aligned heading pill buttons
        float rx = x + w;
        if ("friends".equals(scope)) {
            if (subPages.batchSelectMode) {
                String info = "已选 " + subPages.batchSelected.size() + " 位固定到左侧";
                float iw = rt.layoutSingle(info, rt.uiFont(), 12f, ChatAppearance.accentArgb()).size().width();
                rt.drawText(c, info, rt.uiFont(), 12f, ChatAppearance.accentArgb(), rx - iw, y + 15f);
            } else {
                rx = drawHeaderPill(c, rt, rx, y + 9f, "批量固定", false, 0, mx, my, () -> {
                    ChatSounds.play("card");
                    subPages.batchSelectMode = true;
                    subPages.batchSelected.clear();
                    subPages.batchSelected.addAll(ChatStore.INSTANCE.pinned);
                });
                rx = drawHeaderPill(c, rt, rx - 6f, y + 9f, "+ 添加好友", false, 0, mx, my, () -> switchScope("friend-add"));
                drawHeaderPill(c, rt, rx - 6f, y + 9f, "好友申请", false, ChatStore.INSTANCE.incomingRequests.size(), mx, my, () -> switchScope("friend-requests"));
            }
        } else if ("friend-requests".equals(scope)) {
            String[] rfIds = {"outgoing", "incoming", "all"};
            String[] rfLbl = {"已发出", "收到的", "全部"};
            for (int i = 0; i < rfIds.length; i++) {
                String fid = rfIds[i];
                rx = drawHeaderPill(c, rt, rx, y + 9f, rfLbl[i], fid.equals(subPages.reqFilter), 0, mx, my, () -> {
                    ChatSounds.play("subtab");
                    subPages.reqFilter = fid;
                    subPages.resetScroll();
                }) - 6f;
            }
        } else if ("friend-add".equals(scope)) {
            drawHeaderPill(c, rt, rx, y + 9f, "好友申请", false, ChatStore.INSTANCE.incomingRequests.size(), mx, my, () -> switchScope("friend-requests"));
        } else if ("settings".equals(scope)) {
            boolean def = ChatAppearance.isDefault();
            Rect rr = Rect.makeXYWH(rx - 74f, y + 9f, 74f, 28f);
            ChatAtomRuntime.fillRRect(c, rr.getLeft(), rr.getTop(), 74f, 28f, 14f, def ? 0x08FFFFFF : (inside(rr, mx, my) ? 0x20FFFFFF : 0x10FFFFFF));
            rt.drawTextCentered(c, "恢复默认", rt.uiFont(), 12f, def ? 0x66D4DCDA : 0xFFD4DCDA, rr.getLeft(), rr.getTop(), 74f, 28f);
            if (!def) {
                addZone(rr, () -> {
                    ChatSounds.play("click");
                    ChatAppearance.reset();
                    subPages.previewScalePct = 100;
                });
            }
        } else {
            if (isPriv) {
                boolean pinned = ChatStore.INSTANCE.pinned.contains(scope);
                rx = drawHeaderPill(c, rt, rx, y + 9f, pinned ? "已固定" : "固定", pinned, 0, mx, my, () -> {
                    ChatSounds.play("card");
                    if (!ChatStore.INSTANCE.pinned.remove(scope)) ChatStore.INSTANCE.pinned.add(scope);
                    ChatStore.INSTANCE.changed();
                    ChatClient.INSTANCE.savePins();
                }) - 6f;
            }
            drawHeaderPill(c, rt, rx, y + 9f, "筛选", searchOpen, 0, mx, my, () -> {
                ChatSounds.play("click");
                searchOpen = !searchOpen;
                if (searchOpen) { draftInput.focus(false); searchInput.focus(true); }
                else { searchInput.setValue(""); searchInput.focus(false); filterKind = "all"; timeline.setFilter("", "all"); draftInput.focus(true); }
            });
        }

        // Bottom hairline divider
        ChatAtomRuntime.fillRRect(c, x, y + h - 1f, w, 1f, 0, 0x3DAFBAB8);
    }

    private float drawHeaderPill(Canvas c, ChatAtomRuntime rt, float rightX, float y, String label, boolean active, int count, float mx, float my, Runnable onClick) {
        float textW = rt.layoutSingle(label, rt.uiFont(), 12f, ChatStyle.TEXT).size().width();
        float badgeW = count > 0 ? 22f : 0f;
        float pw = textW + 24f + badgeW;
        Rect r = Rect.makeXYWH(rightX - pw, y, pw, 28f);
        boolean hov = inside(r, mx, my);
        int bg = active ? ChatAppearance.accentSoft() : (hov ? 0x1FFFFFFF : 0x10FFFFFF);
        ChatAtomRuntime.fillRRect(c, r.getLeft(), y, pw, 28f, 14f, bg);
        if (active) ChatAtomRuntime.strokeRRect(c, r.getLeft(), y, pw, 28f, 14f, 1f, ChatAppearance.accentRing());
        rt.drawText(c, label, rt.uiFont(), 12f, active ? ChatAppearance.accentArgb() : (hov ? 0xFFFFFFFF : 0xFFD4DCDA), r.getLeft() + 12f, y + 6.5f);
        if (count > 0) {
            Rect br = Rect.makeXYWH(r.getRight() - 24f, y + 6f, 16f, 16f);
            ChatAtomRuntime.fillRRect(c, br.getLeft(), br.getTop(), 16f, 16f, 8f, 0xFFDF8890);
            rt.drawTextCentered(c, Integer.toString(count), rt.monoFont(), 9.8f, 0xFF191516, br.getLeft(), br.getTop(), 16f, 16f);
        }
        addZone(r, onClick);
        return r.getLeft();
    }

    private void paintSearchBar(Canvas c, ChatAtomRuntime rt, float x, float y, float w, float mx, float my) {
        float chipsW = 196f;
        searchInput.paint(c, x, y, Math.max(120f, w - chipsW - 10f), 30f, 15f, 12.5f);
        String[] fIds = {"all", "media", "rich"};
        String[] fLbl = {"全部", "图片/贴纸", "物品/系统"};
        float cx = x + w - chipsW;
        for (int i = 0; i < fIds.length; i++) {
            String fid = fIds[i];
            float cw = i == 0 ? 44f : 72f;
            Rect cr = Rect.makeXYWH(cx, y + 1f, cw, 28f);
            boolean act = fid.equals(filterKind);
            ChatAtomRuntime.fillRRect(c, cr.getLeft(), cr.getTop(), cw, 28f, 14f, act ? ChatAppearance.accentSoft() : (inside(cr, mx, my) ? 0x1AFFFFFF : 0x0DFFFFFF));
            rt.drawTextCentered(c, fLbl[i], rt.uiFont(), 11.2f, act ? ChatAppearance.accentArgb() : ChatStyle.MUTED, cr.getLeft(), cr.getTop(), cw, 28f);
            addZone(cr, () -> { ChatSounds.play("click"); filterKind = fid; timeline.setFilter(searchInput.value(), filterKind); });
            cx += cw + 4f;
        }
    }

    private void paintComposer(Canvas c, ChatAtomRuntime rt, float x, float y, float w, float h, float mx, float my) {
        // Row 1: Tool buttons (Emoji, Image, Share+) + Character counter
        float toolY = y + 4f;
        Rect emojiR = Rect.makeXYWH(x, toolY, 32f, 32f);
        Rect imageR = Rect.makeXYWH(x + 40f, toolY, 32f, 32f);
        Rect shareR = Rect.makeXYWH(x + 80f, toolY, 32f, 32f);

        boolean emojiAct = "emoji".equals(subPages.activePopup);
        boolean shareAct = "share".equals(subPages.activePopup) || "location".equals(subPages.activePopup);
        drawToolBg(c, emojiR, emojiAct, inside(emojiR, mx, my));
        ChatAtomRuntime.drawIconEmoji(c, emojiR.getLeft() + 16f, emojiR.getTop() + 16f, 9.5f, emojiAct ? ChatAppearance.accentArgb() : 0xFFABB5B2);
        addZone(emojiR, () -> togglePopup("emoji"));

        drawToolBg(c, imageR, false, inside(imageR, mx, my));
        ChatAtomRuntime.drawIconImage(c, imageR.getLeft() + 16f, imageR.getTop() + 16f, 9.5f, inside(imageR, mx, my) ? ChatStyle.TEXT : 0xFFABB5B2);
        addZone(imageR, () -> { ChatSounds.play("panel"); subPages.closePopup(); ChatClient.INSTANCE.media.choose(false); });

        drawToolBg(c, shareR, shareAct, inside(shareR, mx, my));
        ChatAtomRuntime.drawIconPlusDisc(c, shareR.getLeft() + 16f, shareR.getTop() + 16f, 10.5f, shareAct);
        addZone(shareR, () -> togglePopup("share"));

        int len = draftInput.value().length();
        if (len >= 200) {
            String countStr = len + " / " + MESSAGE_LIMIT;
            int countCol = len >= MESSAGE_LIMIT ? ChatStyle.DANGER : ChatAppearance.accentArgb();
            float cw = rt.layoutSingle(countStr, rt.monoFont(), 11f, countCol).size().width();
            rt.drawText(c, countStr, rt.monoFont(), 11f, countCol, x + w - cw - 4f, toolY + 9f);
        }

        // Row 2: Draft input + Clean borderless capsule Send pill
        float inputY = y + 44f;
        float sendW = 132f;
        float inputH = 44f;
        draftInput.paint(c, x, inputY, Math.max(120f, w - sendW - 14f), inputH, 14f, 14.5f);

        Rect sendR = Rect.makeXYWH(x + w - sendW, inputY, sendW, inputH);
        boolean canSend = !draftInput.value().isBlank() && len <= MESSAGE_LIMIT;
        rt.drawSendCapsule(c, sendR.getLeft(), sendR.getTop(), sendW, inputH, "发送", canSend, canSend && inside(sendR, mx, my), false);
        if (canSend) addZone(sendR, this::sendDraft);
    }

    private void drawToolBg(Canvas c, Rect r, boolean active, boolean hovered) {
        if (active) {
            ChatAtomRuntime.fillRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 16f, ChatAppearance.accentSoft());
            ChatAtomRuntime.strokeRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 16f, 1f, ChatAppearance.accentRing());
        } else if (hovered) {
            ChatAtomRuntime.fillRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 16f, 0x15FFFFFF);
        }
    }

    private void togglePopup(String name) {
        boolean same = name.equals(subPages.activePopup) || ("share".equals(name) && "location".equals(subPages.activePopup));
        subPages.closePopup();
        subPages.closePlayerCard();
        if (same) { ChatSounds.play("close"); return; }
        ChatSounds.play("panel");
        subPages.activePopup = name;
    }

    // =========================================================================
    // INPUT EVENTS (Coordinates converted smoothly by current effective UI scale)
    // =========================================================================
    private float toLogicalX(double screenX) { return (float) ((screenX * lastPpu) / Math.max(0.01f, lastCanvasScale)); }
    private float toLogicalY(double screenY) { return (float) ((screenY * lastPpu) / Math.max(0.01f, lastCanvasScale)); }

    @Override
    public boolean mouseClicked(double x, double y, int button) {
        float lx = toLogicalX(x);
        float ly = toLogicalY(y);

        // 1. Popups / Player card have highest priority
        if (subPages.hasPlayerCard() || subPages.hasPopup()) {
            if (subPages.mouseClicked(scope, lx, ly, button)) return true;
        }
        // 2. Text inputs in Chat view
        if (ChatClient.isChatScope(scope)) {
            if (timeline.beginDrag(lx, ly, button)) return true;
            if (searchOpen && searchInput.mouseClicked(lx, ly, button)) { draftInput.focus(false); return true; }
            if (draftInput.mouseClicked(lx, ly, button)) { searchInput.focus(false); return true; }
        }
        // 3. Subpages (Friends / Requests / Add Friend / Settings)
        if (!ChatClient.isChatScope(scope) && subPages.mouseClicked(scope, lx, ly, button)) return true;
        // 4. Main shell buttons (Rail, Heading, Composer tools, Send, Close)
        if (button == 0) {
            for (int i = frameZones.size() - 1; i >= 0; i--) {
                var z = frameZones.get(i);
                if (inside(z.rect, lx, ly)) { z.action.run(); return true; }
            }
        }
        // 5. Timeline clicks (player avatar/name -> player card, media -> viewer, links, retry)
        if (ChatClient.isChatScope(scope) && inside(timelineRect, lx, ly)) {
            if (timeline.click(lx, ly, button, subPages::openPlayerCard)) return true;
        }
        return super.mouseClicked(x, y, button);
    }

    @Override
    public boolean mouseDragged(double x, double y, int button, double dx, double dy) {
        float lx = toLogicalX(x);
        float ly = toLogicalY(y);
        if (ChatClient.isChatScope(scope)) {
            if (timeline.drag(ly, button)) return true;
            if (draftInput.mouseDragged(lx, ly, button)) return true;
            if (searchOpen && searchInput.mouseDragged(lx, ly, button)) return true;
        } else if (subPages.mouseDragged(scope, lx, ly, button)) {
            return true;
        }
        return super.mouseDragged(x, y, button, dx, dy);
    }

    @Override
    public boolean mouseReleased(double x, double y, int button) {
        if (timeline.endDrag(button)) return true;
        draftInput.mouseReleased();
        searchInput.mouseReleased();
        if (subPages.mouseReleased(button)) return true;
        return super.mouseReleased(x, y, button);
    }

    @Override
    public boolean mouseScrolled(double x, double y, double dx, double dy) {
        float lx = toLogicalX(x);
        float ly = toLogicalY(y);
        if (inside(pinnedRect, lx, ly)) {
            pinnedScroll = Math.clamp(pinnedScroll - (float) dy * 28f, 0f, Math.max(0f, pinnedMaxScroll));
            return true;
        }
        if (ChatClient.isChatScope(scope)) {
            timeline.scrollBy(dy);
            return true;
        }
        if (inside(subpageRect, lx, ly)) {
            subPages.scrollBy(dy);
            return true;
        }
        return super.mouseScrolled(x, y, dx, dy);
    }

    @Override
    public boolean charTyped(char codePoint, int modifiers) {
        if (ChatClient.isChatScope(scope)) {
            if (searchOpen && searchInput.charTyped(codePoint, modifiers)) return true;
            if (draftInput.charTyped(codePoint, modifiers)) return true;
        } else if (subPages.charTyped(scope, codePoint, modifiers)) {
            return true;
        }
        return super.charTyped(codePoint, modifiers);
    }

    @Override
    public boolean keyPressed(int key, int scan, int mods) {
        if (key == GLFW.GLFW_KEY_ESCAPE) {
            if (subPages.hasPlayerCard()) { subPages.closePlayerCard(); return true; }
            if (subPages.hasPopup()) { ChatSounds.play("close"); subPages.closePopup(); return true; }
            onClose();
            return true;
        }
        if (ChatClient.isChatScope(scope) && isPaste(key) && !searchInput.focused() && ChatClient.INSTANCE.media.pasteImage()) {
            return true;
        }
        if (ChatClient.isChatScope(scope)) {
            if (searchOpen && searchInput.keyPressed(key, mods)) return true;
            if (key == GLFW.GLFW_KEY_ENTER || key == GLFW.GLFW_KEY_KP_ENTER) {
                if (enterHeld) return true;
                enterHeld = true;
                if (!draftInput.focused()) draftInput.focus(true);
                else sendDraft();
                return true;
            }
            if (draftInput.keyPressed(key, mods)) return true;
        } else if (subPages.keyPressed(scope, key, mods)) {
            return true;
        }
        return super.keyPressed(key, scan, mods);
    }

    @Override
    public boolean keyReleased(int key, int scan, int mods) {
        if ((key == GLFW.GLFW_KEY_ENTER || key == GLFW.GLFW_KEY_KP_ENTER) && enterHeld) {
            enterHeld = false;
            return true;
        }
        return super.keyReleased(key, scan, mods);
    }

    @Override
    public void onFilesDrop(List<Path> paths) {
        if (paths.size() == 1) ChatClient.INSTANCE.media.preview(paths.getFirst());
        else ChatClient.INSTANCE.notice("请一次选择一张图片");
    }

    @Override
    public boolean isPauseScreen() { return false; }

    @Override
    public void onClose() {
        ChatSounds.play("close");
        super.onClose();
    }

    @Override
    public void removed() {
        timeline.endDrag(0);
        timeline.clearHover();
        timeline.saveScroll();
        super.removed();
    }
}
