package cafe.deuterium.chat;

import com.atom.lib.controls.ControlIcon;
import com.google.gson.JsonObject;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.skija.Image;
import io.github.humbleui.skija.Paint;
import io.github.humbleui.skija.SamplingMode;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import java.time.Instant;
import java.util.*;

/**
 * Full-height subpages (好友 / 好友申请 / 添加好友 / 显示与主题) and floating popups
 * (Emoji/Stickers, Share Location/Item, Lightweight Player Card Popover) for ChatScreenFull.
 */
final class ChatSubPages {
    static final String[][] EMOJI = {
        {"😀","😂","🥹","😊","😍","😎","🥳","🤔","😭","😅","😴","😤","🤯","🫡","👍","👋","🙌","👏","🤝","💪","❤️","✨","🔥","🎉","🌿","🌸","⭐","💎"},
        {"⛏️","🪓","⚔️","🛡️","🏹","🧭","🗺️","💎","🪵","🪨","🔥","🌲","🌻","🍎","🥕","🍞","🐺","🐱","🐷","🐑","🐝","🏠","🏔️","🌅","🌙","☀️","🌧️","❄️"}
    };
    private static final int[] SCALE_PRESETS = {100, 110, 125, 140, 150};
    private static final String[] PALETTE_FILTERS = {"all", "常用色", "低饱和色", "莫兰迪色系"};
    private static final String[] PALETTE_LABELS  = {"全部", "常用色", "低饱和", "莫兰迪"};

    record ClickZone(Rect rect, Runnable action, Runnable rightClick) {}

    private final ChatScreenFull host;
    private final List<ClickZone> zones = new ArrayList<>();
    private final List<ClickZone> popupZones = new ArrayList<>();

    // Friends list state
    boolean batchSelectMode;
    final Set<String> batchSelected = new LinkedHashSet<>();

    // Friend Requests page state
    String reqFilter = "all"; // all | incoming | outgoing

    // Add Friend page state
    final ChatTextInput addSearchInput = new ChatTextInput("", "输入游戏 ID 查找玩家…", 32);
    final ChatTextInput verifyNoteInput = new ChatTextInput("", "填写验证留言（选填）…", 80);
    String verifyingRef = "";
    String verifyingName = "";
    private boolean searchedOnce;

    // Settings (显示与主题) state
    String paletteFilter = "all";
    boolean draggingScale;
    int previewScalePct = ChatAppearance.scalePct();
    private Rect scaleTrackRect = Rect.makeXYWH(0, 0, 0, 0);

    // Scroll state for subpages
    float subpageScroll, subpageMaxScroll;

    // Popups state
    String activePopup = ""; // "" | "emoji" | "share" | "location"
    int emojiTab = 0; // 0=个人, 1=贴纸, 2=常用, 3=冒险
    boolean managingStickers;
    Rect popupBounds = Rect.makeXYWH(0, 0, 0, 0);

    // Lightweight Player Card Popover
    String cardPlayerRef = "";
    String cardPlayerName = "";
    float cardAnchorX, cardAnchorY;
    Rect cardBounds = Rect.makeXYWH(0, 0, 0, 0);

    ChatSubPages(ChatScreenFull host) {
        this.host = host;
        addSearchInput.onSubmit(this::runDirectorySearch);
        verifyNoteInput.onSubmit(() -> {
            if (!verifyingRef.isEmpty()) submitVerification();
        });
    }

    void resetScroll() { subpageScroll = 0; }

    void openAddFriendPage() {
        verifyingRef = "";
        verifyingName = "";
        resetScroll();
        if (!searchedOnce) {
            searchedOnce = true;
            runDirectorySearch();
        }
    }

    void runDirectorySearch() {
        ChatClient.INSTANCE.searchDirectory(addSearchInput.value(), null);
    }

    void submitVerification() {
        if (verifyingRef.isEmpty()) return;
        String ref = verifyingRef, name = verifyingName, note = verifyNoteInput.value();
        verifyingRef = "";
        verifyingName = "";
        verifyNoteInput.focus(false);
        ChatClient.INSTANCE.sendFriendRequest(ref, name, note, null);
    }

    void openPlayerCard(String ref, String name, float anchorX, float anchorY) {
        if (name == null || name.isBlank()) return;
        String selfName = Minecraft.getInstance().getUser().getName();
        if (name.equalsIgnoreCase(selfName) || (!ChatStore.INSTANCE.selfRef.isEmpty() && ChatStore.INSTANCE.selfRef.equals(ref))) return;
        ChatSounds.play("card");
        cardPlayerRef = ref == null ? "" : ref;
        cardPlayerName = name;
        cardAnchorX = anchorX;
        cardAnchorY = anchorY;
    }

    void closePlayerCard() { cardPlayerRef = ""; cardPlayerName = ""; cardBounds = Rect.makeXYWH(0, 0, 0, 0); }
    boolean hasPlayerCard() { return !cardPlayerName.isEmpty(); }
    void closePopup() { activePopup = ""; managingStickers = false; popupBounds = Rect.makeXYWH(0, 0, 0, 0); }
    boolean hasPopup() { return !activePopup.isEmpty(); }

    void scrollBy(double dy) {
        subpageScroll = Math.clamp(subpageScroll - (float) dy * 32f, 0f, Math.max(0f, subpageMaxScroll));
    }

    void clearZones() { zones.clear(); popupZones.clear(); }

    private void addZone(Rect r, Runnable action) { zones.add(new ClickZone(r, action, null)); }
    private void addPopupZone(Rect r, Runnable action) { popupZones.add(new ClickZone(r, action, null)); }
    private void addPopupZone(Rect r, Runnable action, Runnable rightClick) { popupZones.add(new ClickZone(r, action, rightClick)); }

    private static boolean inside(Rect r, float x, float y) {
        return r != null && x >= r.getLeft() && x <= r.getRight() && y >= r.getTop() && y <= r.getBottom();
    }

    // =========================================================================
    // 1. FRIENDS LIST VIEW (scope == "friends")
    // =========================================================================
    void paintFriendsView(Canvas c, float x, float y, float w, float h, float mx, float my) {
        var rt = ChatAtomRuntime.get();
        var friends = ChatStore.INSTANCE.friendList();
        var calendar = ChatPresentation.PrivateDate.now();
        float footerH = batchSelectMode ? 52f : 0f;
        float listH = Math.max(40f, h - footerH);

        float contentH = friends.isEmpty() ? 100f : friends.size() * 68f + 12f;
        subpageMaxScroll = Math.max(0f, contentH - listH);
        subpageScroll = Math.clamp(subpageScroll, 0f, subpageMaxScroll);

        int saved = c.save();
        try {
            c.clipRect(Rect.makeXYWH(x, y, w, listH));
            if (friends.isEmpty()) {
                ChatAtomRuntime.fillRRect(c, x, y + 12f, w - 6f, 84f, 14f, ChatStyle.CARD_BG);
                rt.drawTextCentered(c, "还没有好友，点击右上角「+ 添加好友」查找玩家", rt.uiFont(), 13.5f, ChatStyle.MUTED, x, y + 12f, w - 6f, 84f);
            } else {
                float cy = y + 10f - subpageScroll;
                float cardW = w - 8f;
                for (var f : friends) {
                    if (cy + 62f >= y && cy <= y + listH) {
                        Rect cardRect = Rect.makeXYWH(x, cy, cardW, 60f);
                        boolean checked = batchSelected.contains(f.id());
                        boolean hov = inside(cardRect, mx, my);
                        int bg = batchSelectMode && checked ? ChatAppearance.accent().withAlpha(0x1E) : (hov ? ChatStyle.CARD_HOVER : ChatStyle.CARD_BG);
                        ChatAtomRuntime.fillRRect(c, cardRect.getLeft(), cardRect.getTop(), cardRect.getWidth(), cardRect.getHeight(), 12f, bg);
                        if (batchSelectMode && checked) {
                            ChatAtomRuntime.strokeRRect(c, cardRect.getLeft(), cardRect.getTop(), cardRect.getWidth(), cardRect.getHeight(), 12f, 1f, ChatAppearance.accentRing());
                        }
                        // Avatar + diamond status indicator
                        SkinFaceTexture.draw(c, f.name(), x + 14f, cy + 12f, 36f, 9f, 255);
                        ChatAtomRuntime.drawStatusDiamond(c, x + 48f, cy + 46f, 6.6f, f.online());

                        // Name + Title + last message
                        var hist = ChatStore.INSTANCE.inScope(f.id());
                        String stamp = hist.isEmpty() ? "" : calendar.label(hist.getLast().sentAt, true);
                        float right = x + cardW - (!batchSelectMode && f.unread() > 0 ? 84f : 48f);
                        if (!stamp.isEmpty() && right > x + 102f) {
                            float sw = Math.min(right - x - 102f, rt.layoutSingle(stamp, rt.uiFont(), 11f, 0xFFADB7B5).size().width());
                            rt.drawTextEllipsis(c, stamp, rt.uiFont(), 11f, 0xFFADB7B5, right - sw, cy + 13f, sw);
                            right -= sw + 8f;
                        }
                        float nw = rt.drawTextEllipsis(c, f.name(), rt.uiFont(), 14.5f, ChatStyle.PINK, x + 62f, cy + 11f, right - x - 62f);
                        float titleX = x + 62f + nw + 7f;
                        if (right - titleX > 20f) {
                            String titleStr = ChatTitles.title(f.ref(), f.name()).getString();
                            rt.drawTextEllipsis(c, titleStr, rt.uiFont(), 11.5f, ChatStyle.TITLE, titleX, cy + 13.5f, right - titleX);
                        }
                        String preview = hist.isEmpty() ? "点击开始私聊"
                            : (hist.getLast().media != null ? ("sticker".equals(ChatMessage.str(hist.getLast().media, "type")) ? "[贴纸]" : "[图片]") : hist.getLast().content.getString());
                        rt.drawTextEllipsis(c, preview, rt.uiFont(), 12.5f, 0xFFA6B1AE, x + 62f, cy + 33f, Math.max(40f, cardW - 140f));

                        if (batchSelectMode) {
                            Rect chk = Rect.makeXYWH(x + cardW - 34f, cy + 20f, 20f, 20f);
                            if (checked) {
                                ChatAtomRuntime.fillRRect(c, chk.getLeft(), chk.getTop(), 20f, 20f, 6f, ChatAppearance.accentArgb());
                                ChatAtomRuntime.drawIconCheck(c, chk.getLeft() + 10f, chk.getTop() + 10f, 6f, ChatAppearance.accentOnArgb());
                            } else {
                                ChatAtomRuntime.strokeRRect(c, chk.getLeft(), chk.getTop(), 20f, 20f, 6f, 1.4f, 0x73BEC8C4);
                            }
                            var target = f;
                            addZone(cardRect, () -> {
                                ChatSounds.play("card");
                                if (!batchSelected.remove(target.id())) batchSelected.add(target.id());
                            });
                        } else {
                            if (f.unread() > 0) rt.drawUnreadBadge(c, x + cardW - 46f, cy + 21f, f.unread());
                            boolean isPinned = ChatStore.INSTANCE.pinned.contains(f.id());
                            Rect pinRect = Rect.makeXYWH(x + cardW - 38f, cy + 14f, 30f, 30f);
                            if (inside(pinRect, mx, my)) ChatAtomRuntime.fillRRect(c, pinRect.getLeft(), pinRect.getTop(), 30f, 30f, 15f, 0x15FFFFFF);
                            ChatAtomRuntime.drawIconPin(c, pinRect.getLeft() + 15f, pinRect.getTop() + 15f, 7f, isPinned ? ChatAppearance.accentArgb() : 0xFF74817D, isPinned);
                            var target = f;
                            addZone(pinRect, () -> {
                                ChatSounds.play("card");
                                if (!ChatStore.INSTANCE.pinned.remove(target.id())) ChatStore.INSTANCE.pinned.add(target.id());
                                ChatStore.INSTANCE.changed();
                                ChatClient.INSTANCE.savePins();
                            });
                            Rect openRect = Rect.makeXYWH(x, cy, cardW - 42f, 60f);
                            addZone(openRect, () -> ChatClient.INSTANCE.openFriendConversation(target, host::switchScope));
                        }
                    }
                    cy += 68f;
                }
            }
            paintScrollbar(c, x + w - 4f, y + 6f, listH - 12f, contentH, listH);
        } finally {
            c.restoreToCount(saved);
        }

        if (batchSelectMode) {
            float fy = y + listH;
            ChatAtomRuntime.fillRRect(c, x, fy, w, 1f, 0, ChatStyle.HAIRLINE);
            Rect applyRect = Rect.makeXYWH(x + w - 118f, fy + 10f, 114f, 36f);
            Rect cancelRect = Rect.makeXYWH(applyRect.getLeft() - 78f, fy + 10f, 68f, 36f);
            drawSoftBtn(c, rt, cancelRect, "取消", false, false, false, mx, my);
            rt.drawSendCapsule(c, applyRect.getLeft(), applyRect.getTop(), applyRect.getWidth(), applyRect.getHeight(), "应用", true, inside(applyRect, mx, my), false);
            addZone(cancelRect, () -> { ChatSounds.play("click"); batchSelectMode = false; });
            addZone(applyRect, () -> {
                ChatSounds.play("send");
                ChatStore.INSTANCE.pinned.clear();
                ChatStore.INSTANCE.pinned.addAll(batchSelected);
                batchSelectMode = false;
                ChatStore.INSTANCE.changed();
                ChatClient.INSTANCE.savePins();
            });
        }
    }

    // =========================================================================
    // 2. DEDICATED FULL-HEIGHT PAGE: 好友申请 (scope == "friend-requests")
    // =========================================================================
    void paintRequestsPage(Canvas c, float x, float y, float w, float h, float mx, float my) {
        var rt = ChatAtomRuntime.get();
        var inc = ChatStore.INSTANCE.incomingRequests;
        var out = ChatStore.INSTANCE.outgoingRequests;
        float cardW = w - 8f;

        float totalH = 12f;
        if ("all".equals(reqFilter) || "incoming".equals(reqFilter)) {
            totalH += 24f + (inc.isEmpty() ? 76f : inc.size() * 144f);
        }
        if ("all".equals(reqFilter) || "outgoing".equals(reqFilter)) {
            totalH += 30f + (out.isEmpty() ? 72f : out.size() * 134f);
        }
        subpageMaxScroll = Math.max(0f, totalH - h);
        subpageScroll = Math.clamp(subpageScroll, 0f, subpageMaxScroll);

        int saved = c.save();
        try {
            c.clipRect(Rect.makeXYWH(x, y, w, h));
            float cy = y + 12f - subpageScroll;

            if ("all".equals(reqFilter) || "incoming".equals(reqFilter)) {
                rt.drawText(c, "收到的好友申请", rt.uiFont(), 12f, ChatStyle.MUTED, x + 2f, cy);
                rt.drawText(c, inc.size() + " 条待处理", rt.uiFont(), 11.5f, ChatStyle.SUBTLE, x + cardW - 68f, cy);
                cy += 24f;
                if (inc.isEmpty()) {
                    ChatAtomRuntime.fillRRect(c, x, cy, cardW, 64f, 14f, ChatStyle.CARD_BG);
                    rt.drawTextCentered(c, "暂时没有新的好友申请", rt.uiFont(), 13f, ChatStyle.SUBTLE, x, cy, cardW, 64f);
                    cy += 76f;
                } else {
                    for (var r : inc) {
                        if (cy + 134f >= y && cy <= y + h) {
                            ChatAtomRuntime.fillRRect(c, x, cy, cardW, 132f, 14f, ChatStyle.CARD_BG);
                            SkinFaceTexture.draw(c, r.gameId(), x + 16f, cy + 14f, 40f, 10f, 255);
                            float nw = rt.drawText(c, r.gameId(), rt.uiFont(), 15f, ChatStyle.PINK, x + 68f, cy + 15f);
                            rt.drawTextEllipsis(c, ChatTitles.title(r.playerRef(), r.gameId()).getString(), rt.uiFont(), 11.5f, ChatStyle.TITLE, x + 68f + nw + 8f, cy + 17.5f, Math.max(20f, cardW - 140f - nw));
                            rt.drawText(c, "申请成为你的好友", rt.uiFont(), 11.5f, ChatStyle.MUTED, x + 68f, cy + 37f);

                            // Verification quote box
                            ChatAtomRuntime.fillRRect(c, x + 16f, cy + 62f, cardW - 32f, 30f, 9f, 0x0AFFFFFF);
                            String quote = r.message().isBlank() ? "你好，想加个好友一起玩！" : r.message();
                            rt.drawTextEllipsis(c, quote, rt.uiFont(), 12.8f, 0xFFDCE2DF, x + 28f, cy + 69f, cardW - 56f);

                            // Footer actions (squircle-capsule Approve / Reject pair)
                            rt.drawText(c, "同意后即可开启私聊", rt.uiFont(), 11.5f, ChatStyle.SUBTLE, x + 16f, cy + 104f);
                            Rect approveBtn = Rect.makeXYWH(x + cardW - 92f, cy + 94f, 76f, 30f);
                            Rect rejectBtn = Rect.makeXYWH(approveBtn.getLeft() - 84f, cy + 94f, 76f, 30f);
                            drawRequestActionBtn(c, rt, rejectBtn, "拒绝", false, mx, my);
                            drawRequestActionBtn(c, rt, approveBtn, "同意", true, mx, my);
                            var req = r;
                            addZone(rejectBtn, () -> ChatClient.INSTANCE.rejectFriendRequest(req.requestId(), req.gameId()));
                            addZone(approveBtn, () -> ChatClient.INSTANCE.approveFriendRequest(req.requestId(), req.gameId(), null));
                        }
                        cy += 144f;
                    }
                }
            }

            if ("all".equals(reqFilter) || "outgoing".equals(reqFilter)) {
                cy += 6f;
                rt.drawText(c, "我发出的申请", rt.uiFont(), 12f, ChatStyle.MUTED, x + 2f, cy);
                rt.drawText(c, out.size() + " 条等待验证", rt.uiFont(), 11.5f, ChatStyle.SUBTLE, x + cardW - 78f, cy);
                cy += 24f;
                if (out.isEmpty()) {
                    ChatAtomRuntime.fillRRect(c, x, cy, cardW, 60f, 14f, ChatStyle.CARD_BG);
                    rt.drawTextCentered(c, "没有等待对方验证的申请", rt.uiFont(), 13f, ChatStyle.SUBTLE, x, cy, cardW, 60f);
                } else {
                    for (var r : out) {
                        if (cy + 124f >= y && cy <= y + h) {
                            ChatAtomRuntime.fillRRect(c, x, cy, cardW, 122f, 14f, ChatStyle.CARD_BG);
                            SkinFaceTexture.draw(c, r.gameId(), x + 16f, cy + 14f, 38f, 10f, 255);
                            float nw = rt.drawText(c, r.gameId(), rt.uiFont(), 14.5f, ChatStyle.PINK, x + 66f, cy + 15f);
                            rt.drawTextEllipsis(c, ChatTitles.title(r.playerRef(), r.gameId()).getString(), rt.uiFont(), 11.5f, ChatStyle.TITLE, x + 66f + nw + 8f, cy + 17f, Math.max(20f, cardW - 140f - nw));
                            rt.drawText(c, "等待对方通过", rt.uiFont(), 11.5f, ChatAppearance.accentMuted(), x + 66f, cy + 36f);

                            ChatAtomRuntime.fillRRect(c, x + 16f, cy + 58f, cardW - 32f, 28f, 9f, 0x0AFFFFFF);
                            String quote = r.message().isBlank() ? "已发送好友申请" : r.message();
                            rt.drawTextEllipsis(c, quote, rt.uiFont(), 12.5f, 0xFFDCE2DF, x + 28f, cy + 64f, cardW - 56f);

                            rt.drawText(c, "对方同意后即可私聊", rt.uiFont(), 11.5f, ChatStyle.SUBTLE, x + 16f, cy + 96f);
                            Rect cancelBtn = Rect.makeXYWH(x + cardW - 102f, cy + 89f, 86f, 26f);
                            drawSoftBtn(c, rt, cancelBtn, "撤回申请", false, false, false, mx, my);
                            var req = r;
                            addZone(cancelBtn, () -> ChatClient.INSTANCE.cancelFriendRequest(req.requestId(), req.gameId()));
                        }
                        cy += 134f;
                    }
                }
            }
            paintScrollbar(c, x + w - 4f, y + 6f, h - 12f, totalH, h);
        } finally {
            c.restoreToCount(saved);
        }
    }

    // =========================================================================
    // 3. DEDICATED FULL-HEIGHT PAGE: 添加好友 (scope == "friend-add")
    // =========================================================================
    void paintAddFriendPage(Canvas c, float x, float y, float w, float h, float mx, float my) {
        var rt = ChatAtomRuntime.get();
        float cardW = w - 8f;

        // Top search bar (fixed above scroll list)
        float searchY = y + 12f;
        float searchBtnW = 72f;
        addSearchInput.paint(c, x, searchY, cardW - searchBtnW - 10f, 38f, 19f, 13.5f);
        Rect searchBtn = Rect.makeXYWH(x + cardW - searchBtnW, searchY, searchBtnW, 38f);
        drawSoftBtn(c, rt, searchBtn, "查找", true, false, false, mx, my);
        addZone(searchBtn, () -> { ChatSounds.play("click"); runDirectorySearch(); });

        float listY = searchY + 48f;
        float listH = Math.max(40f, h - 60f);
        var players = ChatStore.INSTANCE.directoryResults;
        float totalH = 26f;
        for (var p : players) totalH += p.playerRef().equals(verifyingRef) ? 148f : 76f;
        if (players.isEmpty()) totalH = 96f;
        subpageMaxScroll = Math.max(0f, totalH - listH);
        subpageScroll = Math.clamp(subpageScroll, 0f, subpageMaxScroll);

        int saved = c.save();
        try {
            c.clipRect(Rect.makeXYWH(x, listY, w, listH));
            float cy = listY + 4f - subpageScroll;
            rt.drawText(c, addSearchInput.value().isBlank() ? "可添加的玩家 (" + players.size() + ")" : "查找结果 (" + players.size() + ")", rt.uiFont(), 12f, ChatStyle.MUTED, x + 2f, cy);
            cy += 22f;

            if (players.isEmpty()) {
                ChatAtomRuntime.fillRRect(c, x, cy, cardW, 68f, 14f, ChatStyle.CARD_BG);
                rt.drawTextCentered(c, "未找到匹配的玩家，请核对游戏 ID", rt.uiFont(), 13f, ChatStyle.SUBTLE, x, cy, cardW, 68f);
            } else {
                for (var p : players) {
                    boolean verifying = p.playerRef().equals(verifyingRef);
                    float cardH = verifying ? 138f : 66f;
                    if (cy + cardH >= listY && cy <= listY + listH) {
                        ChatAtomRuntime.fillRRect(c, x, cy, cardW, cardH, 14f, ChatStyle.CARD_BG);
                        SkinFaceTexture.draw(c, p.gameId(), x + 16f, cy + 14f, 38f, 10f, 255);
                        ChatAtomRuntime.drawStatusDiamond(c, x + 52f, cy + 50f, 6.6f, p.online());

                        float nw = rt.drawText(c, p.gameId(), rt.uiFont(), 15f, ChatStyle.PINK, x + 66f, cy + 14f);
                        rt.drawTextEllipsis(c, ChatTitles.title(p.playerRef(), p.gameId()).getString(), rt.uiFont(), 11.5f, ChatStyle.TITLE, x + 66f + nw + 8f, cy + 16.5f, Math.max(20f, cardW - 210f - nw));
                        String sub = p.online() ? "当前在线" : "当前离线";
                        rt.drawText(c, sub, rt.uiFont(), 11.5f, ChatStyle.MUTED, x + 66f, cy + 36f);

                        Rect actBtn = Rect.makeXYWH(x + cardW - 108f, cy + 19f, 92f, 28f);
                        var friend = ChatStore.INSTANCE.findFriendByRef(p.playerRef());
                        var inc = ChatStore.INSTANCE.incomingFromRef(p.playerRef());
                        var out = ChatStore.INSTANCE.outgoingToRef(p.playerRef());
                        if (friend != null) {
                            drawSoftBtn(c, rt, actBtn, "发起私聊", false, false, false, mx, my);
                            addZone(actBtn, () -> ChatClient.INSTANCE.openFriendConversation(friend, host::switchScope));
                        } else if (inc != null) {
                            drawSoftBtn(c, rt, actBtn, "同意申请", false, true, false, mx, my);
                            addZone(actBtn, () -> ChatClient.INSTANCE.approveFriendRequest(inc.requestId(), inc.gameId(), null));
                        } else if (out != null) {
                            ChatAtomRuntime.fillRRect(c, actBtn.getLeft(), actBtn.getTop(), actBtn.getWidth(), actBtn.getHeight(), 14f, 0x0CFFFFFF);
                            rt.drawTextCentered(c, "已发送申请", rt.uiFont(), 12f, ChatStyle.SUBTLE, actBtn.getLeft(), actBtn.getTop(), actBtn.getWidth(), actBtn.getHeight());
                        } else if (!verifying) {
                            drawSoftBtn(c, rt, actBtn, "申请好友", true, false, false, mx, my);
                            var target = p;
                            addZone(actBtn, () -> {
                                ChatSounds.play("card");
                                verifyingRef = target.playerRef();
                                verifyingName = target.gameId();
                                verifyNoteInput.setValue("我是 " + Minecraft.getInstance().getUser().getName() + "，加个好友一起玩！");
                                addSearchInput.focus(false);
                                verifyNoteInput.focus(true);
                            });
                        }

                        if (verifying) {
                            ChatAtomRuntime.fillRRect(c, x + 16f, cy + 62f, cardW - 32f, 1f, 0, ChatStyle.HAIRLINE);
                            verifyNoteInput.paint(c, x + 16f, cy + 70f, cardW - 32f, 32f, 9f, 12.5f);
                            Rect sendBtn = Rect.makeXYWH(x + cardW - 114f, cy + 107f, 98f, 25f);
                            Rect cancelBtn = Rect.makeXYWH(sendBtn.getLeft() - 62f, cy + 107f, 54f, 25f);
                            drawSoftBtn(c, rt, cancelBtn, "取消", false, false, false, mx, my);
                            drawSoftBtn(c, rt, sendBtn, "发送申请", false, true, false, mx, my);
                            addZone(cancelBtn, () -> { ChatSounds.play("click"); verifyingRef = ""; verifyingName = ""; verifyNoteInput.focus(false); });
                            addZone(sendBtn, this::submitVerification);
                        }
                    }
                    cy += cardH + 10f;
                }
            }
            paintScrollbar(c, x + w - 4f, listY + 4f, listH - 8f, totalH, listH);
        } finally {
            c.restoreToCount(saved);
        }
    }

    // =========================================================================
    // 4. DEDICATED FULL-HEIGHT PAGE: 显示与主题 (scope == "settings")
    //    Clean, natural player-facing copy — ZERO AI/dev jargon!
    // =========================================================================
    void paintSettingsPage(Canvas c, float x, float y, float w, float h, float mx, float my, float screenW, float screenH) {
        var rt = ChatAtomRuntime.get();
        float cardW = w - 8f;

        // Calculate total scrollable content height
        List<String> groups = "all".equals(paletteFilter) ? ChatAppearance.GROUPS : List.of(paletteFilter);
        float paletteH = 112f;
        for (String grp : groups) {
            int cnt = ChatAppearance.presetsInGroup(grp).size();
            int rows = (cnt + 3) / 4;
            paletteH += 24f + rows * 52f + 12f;
        }
        float scaleCardH = 154f;
        float totalH = 12f + scaleCardH + 14f + paletteH + 20f;
        subpageMaxScroll = Math.max(0f, totalH - h);
        subpageScroll = Math.clamp(subpageScroll, 0f, subpageMaxScroll);

        int saved = c.save();
        try {
            c.clipRect(Rect.makeXYWH(x, y, w, h));
            float cy = y + 12f - subpageScroll;

            // ---- Card 1: 界面大小 (100%–150%, 50-step slider with drag-preview + release-commit) ----
            ChatAtomRuntime.fillRRect(c, x, cy, cardW, scaleCardH, 15f, ChatStyle.CARD_BG);
            rt.drawText(c, "界面大小", rt.uiFont(), 15f, ChatStyle.TEXT, x + 18f, cy + 16f);
            rt.drawText(c, "调整聊天界面的整体显示比例（100%–150%）", rt.uiFont(), 12f, ChatStyle.MUTED, x + 18f, cy + 37f);

            int shownPct = draggingScale ? previewScalePct : ChatAppearance.scalePct();
            Rect pillRect = Rect.makeXYWH(x + cardW - 82f, cy + 18f, 64f, 28f);
            ChatAtomRuntime.fillRRect(c, pillRect.getLeft(), pillRect.getTop(), pillRect.getWidth(), pillRect.getHeight(), 14f, ChatAppearance.accentSoft());
            rt.drawTextCentered(c, shownPct + "%", rt.monoFont(), 13f, ChatAppearance.accentArgb(), pillRect.getLeft(), pillRect.getTop(), pillRect.getWidth(), pillRect.getHeight());

            if (draggingScale && previewScalePct != ChatAppearance.scalePct()) {
                Rect tagRect = Rect.makeXYWH(pillRect.getLeft() - 68f, cy + 21f, 60f, 22f);
                ChatAtomRuntime.fillRRect(c, tagRect.getLeft(), tagRect.getTop(), tagRect.getWidth(), tagRect.getHeight(), 11f, ChatAppearance.accentSoft());
                rt.drawTextCentered(c, "松手生效", rt.uiFont(), 10.5f, ChatAppearance.accentArgb(), tagRect.getLeft(), tagRect.getTop(), tagRect.getWidth(), tagRect.getHeight());
            }

            // Slider row: [-]  [========o----]  [+]
            float rowY = cy + 68f;
            Rect minusBtn = Rect.makeXYWH(x + 18f, rowY, 28f, 28f);
            Rect plusBtn  = Rect.makeXYWH(x + cardW - 46f, rowY, 28f, 28f);
            drawCircleNudge(c, rt, minusBtn, "−", shownPct > 100, mx, my);
            drawCircleNudge(c, rt, plusBtn, "+", shownPct < 150, mx, my);
            addZone(minusBtn, () -> { if (ChatAppearance.scalePct() > 100) { ChatSounds.play("click"); applyScale(ChatAppearance.scalePct() - 1); } });
            addZone(plusBtn, () -> { if (ChatAppearance.scalePct() < 150) { ChatSounds.play("click"); applyScale(ChatAppearance.scalePct() + 1); } });

            float trackX = minusBtn.getRight() + 12f;
            float trackW = Math.max(80f, plusBtn.getLeft() - 12f - trackX);
            float trackY = rowY + 11f;
            scaleTrackRect = Rect.makeXYWH(trackX - 8f, rowY - 2f, trackW + 16f, 32f);
            float frac = (shownPct - 100f) / 50f;
            ChatAtomRuntime.fillRRect(c, trackX, trackY, trackW, 6f, 3f, 0x22FFFFFF);
            if (frac > 0f) ChatAtomRuntime.fillRRect(c, trackX, trackY, Math.max(6f, trackW * frac), 6f, 3f, ChatAppearance.accentArgb());
            // Thumb
            float thumbX = trackX + trackW * frac;
            float thumbY = trackY + 3f;
            try (var p = new Paint().setAntiAlias(true).setColor(0xFFF4F6F4)) { c.drawCircle(thumbX, thumbY, 8.5f, p); }
            try (var p = new Paint().setAntiAlias(true).setMode(io.github.humbleui.skija.PaintMode.STROKE).setStrokeWidth(2.4f).setColor(ChatAppearance.accentArgb())) {
                c.drawCircle(thumbX, thumbY, 8.5f, p);
            }
            // Tick labels
            rt.drawText(c, "100%", rt.monoFont(), 10f, ChatStyle.SUBTLE, trackX, rowY + 23f);
            rt.drawText(c, "115%", rt.monoFont(), 10f, ChatStyle.SUBTLE, trackX + trackW * 0.30f - 12f, rowY + 23f);
            rt.drawText(c, "130%", rt.monoFont(), 10f, ChatStyle.SUBTLE, trackX + trackW * 0.60f - 12f, rowY + 23f);
            rt.drawText(c, "150%", rt.monoFont(), 10f, ChatStyle.SUBTLE, trackX + trackW - 26f, rowY + 23f);

            // Preset pills row
            float preY = cy + 114f;
            float px = x + 18f;
            for (int preset : SCALE_PRESETS) {
                String lbl = preset == 100 ? "100% 默认" : (preset + "%");
                float pw = preset == 100 ? 74f : 48f;
                Rect pr = Rect.makeXYWH(px, preY, pw, 26f);
                boolean act = shownPct == preset;
                boolean hov = inside(pr, mx, my);
                ChatAtomRuntime.fillRRect(c, pr.getLeft(), pr.getTop(), pw, 26f, 13f, act ? ChatAppearance.accentSoft() : (hov ? 0x1EFFFFFF : 0x0EFFFFFF));
                if (act) ChatAtomRuntime.strokeRRect(c, pr.getLeft(), pr.getTop(), pw, 26f, 13f, 1f, ChatAppearance.accentRing());
                rt.drawTextCentered(c, lbl, rt.monoFont(), 11f, act ? ChatAppearance.accentArgb() : ChatStyle.TEXT_SOFT, pr.getLeft(), pr.getTop(), pw, 26f);
                int target = preset;
                addZone(pr, () -> { ChatSounds.play("click"); applyScale(target); });
                px += pw + 6f;
            }
            int effPct = Math.round(ChatAppearance.effectiveScale(ChatAppearance.scalePct(), screenW, screenH) * 100f);
            String note = effPct < ChatAppearance.scalePct()
                ? ("当前窗口较窄，已自动适配为 " + effPct + "%")
                : "拖动滑块后松手生效";
            float noteW = rt.layoutSingle(note, rt.uiFont(), 11f, ChatStyle.SUBTLE).size().width();
            if (px + noteW < x + cardW - 14f) {
                rt.drawText(c, note, rt.uiFont(), 11f, ChatStyle.SUBTLE, x + cardW - 18f - noteW, preY + 6f);
            }

            cy += scaleCardH + 14f;

            // ---- Card 2: 主题颜色 (STRICTLY the 24 curated colors) ----
            ChatAtomRuntime.fillRRect(c, x, cy, cardW, paletteH, 15f, ChatStyle.CARD_BG);
            rt.drawText(c, "主题颜色", rt.uiFont(), 15f, ChatStyle.TEXT, x + 18f, cy + 16f);
            rt.drawText(c, "选择你喜欢的聊天界面配色", rt.uiFont(), 12f, ChatStyle.MUTED, x + 18f, cy + 37f);

            // Category filter pills (right-aligned)
            float fx = x + cardW - 18f;
            for (int i = PALETTE_FILTERS.length - 1; i >= 0; i--) {
                String fid = PALETTE_FILTERS[i];
                String flbl = PALETTE_LABELS[i];
                float fw = flbl.length() <= 2 ? 44f : 56f;
                fx -= fw;
                Rect fr = Rect.makeXYWH(fx, cy + 18f, fw, 25f);
                boolean act = paletteFilter.equals(fid);
                ChatAtomRuntime.fillRRect(c, fr.getLeft(), fr.getTop(), fw, 25f, 12.5f, act ? ChatAppearance.accentSoft() : (inside(fr, mx, my) ? 0x1AFFFFFF : 0x0DFFFFFF));
                rt.drawTextCentered(c, flbl, rt.uiFont(), 11.2f, act ? ChatAppearance.accentArgb() : ChatStyle.MUTED, fr.getLeft(), fr.getTop(), fw, 25f);
                addZone(fr, () -> { ChatSounds.play("subtab"); paletteFilter = fid; resetScroll(); });
                fx -= 5f;
            }

            // Live Accent Preview Strip
            float heroY = cy + 56f;
            float heroW = cardW - 36f;
            ChatAtomRuntime.fillRRect(c, x + 18f, heroY, heroW, 52f, 12f, 0x0BFFFFFF);
            var cur = ChatAppearance.accent();
            // Glowing swatch orb
            ChatAtomRuntime.fillRRect(c, x + 28f, heroY + 8f, 36f, 36f, 11f, cur.argb());
            ChatAtomRuntime.strokeRRect(c, x + 25f, heroY + 5f, 42f, 42f, 13f, 2.5f, cur.withAlpha(0x2A));
            ChatAtomRuntime.drawIconCheck(c, x + 46f, heroY + 26f, 7.5f, cur.onColor());
            rt.drawText(c, cur.name(), rt.uiFont(), 14.5f, ChatStyle.TEXT, x + 76f, heroY + 9f);
            float gw = rt.drawText(c, cur.group(), rt.uiFont(), 11f, ChatStyle.MUTED, x + 76f, heroY + 30f);
            Rect hexPill = Rect.makeXYWH(x + 76f + gw + 8f, heroY + 28f, 58f, 16f);
            ChatAtomRuntime.fillRRect(c, hexPill.getLeft(), hexPill.getTop(), 58f, 16f, 8f, ChatAppearance.accentSoft());
            rt.drawTextCentered(c, cur.hex(), rt.monoFont(), 10f, ChatAppearance.accentArgb(), hexPill.getLeft(), hexPill.getTop(), 58f, 16f);

            // Compact live preview chips on the right of hero banner
            float pvRight = x + 18f + heroW - 12f;
            rt.drawUnreadBadge(c, pvRight, heroY + 17f, 3);
            String playerTag = "@" + Minecraft.getInstance().getUser().getName();
            float tagW = Math.min(96f, rt.layoutSingle(playerTag, rt.uiFont(), 11f, cur.argb()).size().width() + 14f);
            Rect mentionPv = Rect.makeXYWH(pvRight - 26f - tagW, heroY + 15f, tagW, 22f);
            ChatAtomRuntime.fillRRect(c, mentionPv.getLeft(), mentionPv.getTop(), tagW, 22f, 11f, cur.withAlpha(0x1F));
            rt.drawTextCentered(c, playerTag, rt.uiFont(), 11f, cur.argb(), mentionPv.getLeft(), mentionPv.getTop(), tagW, 22f);
            Rect navPv = Rect.makeXYWH(mentionPv.getLeft() - 52f, heroY + 14f, 46f, 24f);
            ChatAtomRuntime.fillRRect(c, navPv.getLeft(), navPv.getTop(), 46f, 24f, 6f, cur.withAlpha(0x28));
            ChatAtomRuntime.fillRRect(c, navPv.getLeft(), navPv.getTop() + 4f, 2.2f, 16f, 1.1f, cur.argb());
            rt.drawTextCentered(c, "世界", rt.uiFont(), 11.2f, cur.argb(), navPv.getLeft() + 2f, navPv.getTop(), 44f, 24f);

            // Grouped 24-color tiles (4 columns)
            float gy = heroY + 64f;
            float gridGap = 8f;
            float tileW = (heroW - gridGap * 3f) / 4f;
            float tileH = 44f;
            for (String grp : groups) {
                String sub = switch (grp) {
                    case "常用色" -> "清晰醒目";
                    case "低饱和色" -> "轻盈耐看";
                    default -> "柔和灰调";
                };
                rt.drawText(c, grp, rt.uiFont(), 12.2f, ChatStyle.TEXT_SOFT, x + 20f, gy);
                float sw = rt.layoutSingle(sub, rt.uiFont(), 10.8f, ChatStyle.SUBTLE).size().width();
                rt.drawText(c, sub, rt.uiFont(), 10.8f, ChatStyle.SUBTLE, x + 18f + heroW - sw - 2f, gy + 1f);
                gy += 22f;

                var list = ChatAppearance.presetsInGroup(grp);
                for (int i = 0; i < list.size(); i++) {
                    var preset = list.get(i);
                    int col = i % 4, row = i / 4;
                    float tx = x + 18f + col * (tileW + gridGap);
                    float ty = gy + row * (tileH + gridGap);
                    Rect tr = Rect.makeXYWH(tx, ty, tileW, tileH);
                    boolean act = preset.id().equals(cur.id());
                    boolean hov = inside(tr, mx, my);
                    int bg = act ? preset.withAlpha(0x22) : (hov ? 0x17FFFFFF : 0x0BFFFFFF);
                    ChatAtomRuntime.fillRRect(c, tx, ty, tileW, tileH, 11f, bg);
                    if (act) ChatAtomRuntime.strokeRRect(c, tx, ty, tileW, tileH, 11f, 1.2f, preset.argb());

                    ChatAtomRuntime.fillRRect(c, tx + 9f, ty + 9f, 26f, 26f, 8.5f, preset.argb());
                    if (act) ChatAtomRuntime.drawIconCheck(c, tx + 22f, ty + 22f, 6f, preset.onColor());

                    rt.drawTextEllipsis(c, preset.name(), rt.uiFont(), 12f, ChatStyle.TEXT, tx + 43f, ty + 9f, Math.max(20f, tileW - 49f));
                    rt.drawText(c, preset.hex(), rt.monoFont(), 9.8f, act ? ChatAppearance.accentMuted() : ChatStyle.SUBTLE, tx + 43f, ty + 25f);

                    addZone(tr, () -> {
                        ChatSounds.play("capsule");
                        ChatAppearance.setAccent(preset.id());
                    });
                }
                int rows = (list.size() + 3) / 4;
                gy += rows * (tileH + gridGap) + 8f;
            }

            paintScrollbar(c, x + w - 4f, y + 6f, h - 12f, totalH, h);
        } finally {
            c.restoreToCount(saved);
        }
    }

    private void applyScale(int nextPct) {
        int clamped = ChatAppearance.clampScale(nextPct);
        previewScalePct = clamped;
        ChatAppearance.setScalePct(clamped);
    }

    private int scaleFromPointer(float lx) {
        float trackX = scaleTrackRect.getLeft() + 8f;
        float trackW = Math.max(1f, scaleTrackRect.getWidth() - 16f);
        float f = Math.clamp((lx - trackX) / trackW, 0f, 1f);
        return Math.round(100f + f * 50f);
    }

    // =========================================================================
    // 5. FLOATING POPUPS (Emoji/Sticker, Share, Player Card Popover)
    // =========================================================================
    void paintPopup(Canvas c, float anchorX, float anchorBottomY, float mx, float my, ControlIcon heldItemIcon) {
        if (activePopup.isEmpty()) return;
        var rt = ChatAtomRuntime.get();

        if ("emoji".equals(activePopup)) {
            float pw = 356f, ph = 316f;
            float px = anchorX, py = Math.max(46f, anchorBottomY - ph);
            popupBounds = Rect.makeXYWH(px, py, pw, ph);
            drawFrostedPopupSurface(c, rt, px, py, pw, ph, "表情", mx, my);

            String[] tabs = {"个人", "贴纸", "常用", "冒险"};
            float tabY = py + 39f;
            float dockW = tabs.length * 54f + 6f;
            ChatAtomRuntime.fillRRect(c, px + 16f, tabY, dockW, 28f, 14f, 0x0CFFFFFF);
            ChatAtomRuntime.strokeRRect(c, px + 16f, tabY, dockW, 28f, 14f, 0.8f, 0x0EFFFFFF);
            for (int i = 0; i < tabs.length; i++) {
                Rect tr = Rect.makeXYWH(px + 19f + i * 54f, tabY + 3f, 52f, 22f);
                boolean act = emojiTab == i;
                boolean hov = inside(tr, mx, my);
                if (act) {
                    ChatAtomRuntime.fillRRect(c, tr.getLeft(), tr.getTop(), tr.getWidth(), tr.getHeight(), 11f, ChatAppearance.accentSoft());
                    ChatAtomRuntime.strokeRRect(c, tr.getLeft(), tr.getTop(), tr.getWidth(), tr.getHeight(), 11f, 0.9f, ChatAppearance.accentRing());
                } else if (hov) {
                    ChatAtomRuntime.fillRRect(c, tr.getLeft(), tr.getTop(), tr.getWidth(), tr.getHeight(), 11f, 0x0EFFFFFF);
                }
                rt.drawTextCentered(c, tabs[i], rt.uiFont(), 12f, act ? ChatAppearance.accentArgb() : (hov ? ChatStyle.TEXT : 0xFF9DA7A4), tr.getLeft(), tr.getTop(), tr.getWidth(), tr.getHeight());
                int idx = i;
                addPopupZone(tr, () -> { ChatSounds.play("subtab"); emojiTab = idx; managingStickers = false; });
            }

            float bodyY = tabY + 36f;
            if (emojiTab >= 2) {
                int setIdx = emojiTab - 2;
                float cellSize = 44f, gap = 3f;
                for (int i = 0; i < EMOJI[setIdx].length; i++) {
                    int col = i % 7, row = i / 7;
                    float ex = px + 16f + col * (cellSize + gap);
                    float ey = bodyY + row * (cellSize + gap);
                    Rect er = Rect.makeXYWH(ex, ey, cellSize, cellSize);
                    if (inside(er, mx, my)) {
                        ChatAtomRuntime.fillRRect(c, ex, ey, cellSize, cellSize, 9f, ChatAppearance.accentSoft());
                        ChatAtomRuntime.strokeRRect(c, ex, ey, cellSize, cellSize, 9f, 1f, ChatAppearance.accentRing());
                    }
                    Image img = rt.resourceImage("/assets/deuterium_chat/textures/emoji/" + setIdx + "_" + i + ".png");
                    if (img != null) {
                        c.drawImageRect(img, Rect.makeXYWH(0, 0, img.getWidth(), img.getHeight()), Rect.makeXYWH(ex + 7f, ey + 7f, 30f, 30f), SamplingMode.LINEAR, null, true);
                    } else {
                        rt.drawTextCentered(c, EMOJI[setIdx][i], rt.uiFont(), 18f, ChatStyle.TEXT, ex, ey, cellSize, cellSize);
                    }
                    String val = EMOJI[setIdx][i];
                    addPopupZone(er, () -> { ChatSounds.play("emoji"); host.insertDraft(val); });
                }
            } else {
                var lib = ChatClient.INSTANCE.media.stickers();
                boolean personal = emojiTab == 0;
                float gridY = bodyY;
                if (personal) {
                    rt.drawText(c, Minecraft.getInstance().getUser().getName() + " · " + lib.size() + "/10", rt.uiFont(), 11.5f, 0xFFA2AEA9, px + 16f, bodyY + 4f);
                    Rect mgr = Rect.makeXYWH(px + pw - 68f, bodyY, 52f, 22f);
                    drawSoftBtn(c, rt, mgr, managingStickers ? "完成" : "管理", false, false, false, mx, my);
                    addPopupZone(mgr, () -> { ChatSounds.play("click"); managingStickers = !managingStickers; });
                    gridY = bodyY + 28f;
                }
                int count = personal ? lib.size() : 14;
                float tileSize = 74f, gap = 8f;
                int maxVisible = personal ? Math.min(count, 8) : Math.min(count, 8);
                for (int i = 0; i < maxVisible; i++) {
                    int col = i % 4, row = i / 4;
                    float tx = px + 16f + col * (tileSize + gap);
                    float ty = gridY + row * (tileSize + gap);
                    Rect tr = Rect.makeXYWH(tx, ty, tileSize, tileSize);
                    boolean tileHov = inside(tr, mx, my);
                    ChatAtomRuntime.fillRRect(c, tx, ty, tileSize, tileSize, 11f, tileHov ? 0x16FFFFFF : 0x09FFFFFF);
                    if (tileHov) ChatAtomRuntime.strokeRRect(c, tx, ty, tileSize, tileSize, 11f, 1f, ChatAppearance.accentRing());
                    int idx = i;
                    ChatMessage msg = personal
                        ? new ChatMessage("own_" + ChatMessage.str(lib.get(i).getAsJsonObject(), "mediaId"), "", "", "world", "", "", Component.empty(), lib.get(i).getAsJsonObject(), Instant.now(), true, false, "")
                        : builtinSticker(i + 1);
                    ChatClient.INSTANCE.media.drawSkia(c, msg, tx + 6f, ty + 6f, tileSize - 12f, tileSize - 12f, 8f, 255, false);
                    if (personal && managingStickers) {
                        ChatAtomRuntime.fillRRect(c, tx + tileSize - 20f, ty + 4f, 16f, 16f, 8f, 0xE0141618);
                        rt.drawTextCentered(c, "×", rt.uiFont(), 11f, 0xFFEFC1C3, tx + tileSize - 20f, ty + 4f, 16f, 16f);
                    }
                    addPopupZone(tr, () -> {
                        if (personal && managingStickers) {
                            ChatSounds.play("delete");
                            ChatClient.INSTANCE.media.removeSticker(ChatMessage.str(msg.media, "mediaId"));
                        } else {
                            if (personal) ChatClient.INSTANCE.media.sendSticker(msg.media);
                            else ChatClient.INSTANCE.media.builtIn(idx + 1);
                            closePopup();
                            ChatSounds.play("emoji");
                        }
                    }, () -> Minecraft.getInstance().setScreen(new MediaViewer(msg, host)));
                }
                if (personal && !managingStickers && lib.size() < 10 && lib.size() < 8) {
                    int i = lib.size();
                    float tx = px + 16f + (i % 4) * (tileSize + gap);
                    float ty = gridY + (i / 4) * (tileSize + gap);
                    Rect addR = Rect.makeXYWH(tx, ty, tileSize, tileSize);
                    ChatAtomRuntime.fillRRect(c, tx, ty, tileSize, tileSize, 10f, inside(addR, mx, my) ? 0x15FFFFFF : 0x07FFFFFF);
                    ChatAtomRuntime.strokeRRect(c, tx, ty, tileSize, tileSize, 10f, 1f, 0x47C8D2CE);
                    rt.drawTextCentered(c, "+", rt.uiFont(), 22f, 0xFFADB6B3, tx, ty, tileSize, tileSize);
                    addPopupZone(addR, () -> { ChatSounds.play("card"); ChatClient.INSTANCE.media.choose(true); });
                }
                rt.drawText(c, "左键发送 · 右键放大预览", rt.uiFont(), 11f, ChatStyle.SUBTLE, px + 16f, py + ph - 22f);
            }
        } else if ("share".equals(activePopup)) {
            float pw = 336f, ph = 192f;
            float px = anchorX, py = Math.max(46f, anchorBottomY - ph);
            popupBounds = Rect.makeXYWH(px, py, pw, ph);
            drawFrostedPopupSurface(c, rt, px, py, pw, ph, "分享", mx, my);

            boolean canItem = "world".equals(ChatStore.INSTANCE.current);
            float tileW = (pw - 44f) * 0.5f, tileH = 104f, ty = py + 48f;
            Rect locRect = Rect.makeXYWH(px + 16f, ty, tileW, tileH);
            Rect itemRect = Rect.makeXYWH(px + 28f + tileW, ty, tileW, tileH);

            ChatAtomRuntime.fillRRect(c, locRect.getLeft(), ty, tileW, tileH, 12f, inside(locRect, mx, my) ? 0x1CFFFFFF : 0x0EFFFFFF);
            ChatAtomRuntime.fillRRect(c, locRect.getLeft() + (tileW - 48f) * 0.5f, ty + 14f, 48f, 48f, 12f, 0xA6121416);
            ChatAtomRuntime.drawIconLocation(c, locRect.getLeft() + tileW * 0.5f, ty + 38f, 11f, 0xFFDDE2E0);
            rt.drawTextCentered(c, "当前位置", rt.uiFont(), 12.5f, 0xFFD7DCDA, locRect.getLeft(), ty + 70f, tileW, 20f);
            addPopupZone(locRect, () -> { ChatSounds.play("card"); activePopup = "location"; });

            int itemBg = !canItem ? 0x08FFFFFF : (inside(itemRect, mx, my) ? 0x1CFFFFFF : 0x0EFFFFFF);
            ChatAtomRuntime.fillRRect(c, itemRect.getLeft(), ty, tileW, tileH, 12f, itemBg);
            float wellX = itemRect.getLeft() + (tileW - 48f) * 0.5f;
            ChatAtomRuntime.fillRRect(c, wellX, ty + 14f, 48f, 48f, 12f, 0xA6121416);
            if (heldItemIcon != null) {
                heldItemIcon.paint(c, new com.atom.lib.geometry.Rect(wellX + 9f, ty + 23f, 30f, 30f), canItem ? 1f : 0.42f);
            }
            rt.drawTextCentered(c, "当前物品", rt.uiFont(), 12.5f, canItem ? 0xFFD7DCDA : ChatStyle.SUBTLE, itemRect.getLeft(), ty + 70f, tileW, 20f);
            if (canItem) {
                addPopupZone(itemRect, () -> {
                    if (ChatClient.INSTANCE.shareItem()) { ChatSounds.play("send"); closePopup(); }
                });
            }
            rt.drawText(c, canItem ? "将主手物品分享到世界频道" : "当前物品暂仅支持世界频道", rt.uiFont(), 11f, 0xFF9DA7A5, px + 16f, py + ph - 24f);
        } else if ("location".equals(activePopup)) {
            float pw = 340f, ph = 188f;
            float px = anchorX, py = Math.max(46f, anchorBottomY - ph);
            popupBounds = Rect.makeXYWH(px, py, pw, ph);
            drawFrostedPopupSurface(c, rt, px, py, pw, ph, "当前位置", mx, my);

            var mc = Minecraft.getInstance();
            String dim = mc.level == null ? "主世界" : switch (mc.level.dimension().location().getPath()) {
                case "overworld" -> "主世界";
                case "the_nether" -> "下界";
                case "the_end" -> "末地";
                default -> mc.level.dimension().location().getPath();
            };
            String coords = mc.player == null ? "正在读取位置…" : "X " + mc.player.getBlockX() + "   Y " + mc.player.getBlockY() + "   Z " + mc.player.getBlockZ();
            ChatAtomRuntime.fillRRect(c, px + 16f, py + 48f, pw - 32f, 54f, 11f, 0x0EFFFFFF);
            ChatAtomRuntime.drawIconLocation(c, px + 38f, py + 75f, 10f, ChatAppearance.accentArgb());
            LocationText.draw(rt, c, dim + (ChatStore.INSTANCE.server.isEmpty() ? "" : " · " + ChatPresentation.suffix("world", ChatStore.INSTANCE.server)), rt.uiFont(), 12.5f, ChatStyle.TEXT, px + 56f, py + 56f);
            rt.drawText(c, coords, rt.monoFont(), 13f, ChatStyle.TEXT_SOFT, px + 56f, py + 76f);
            rt.drawText(c, "发送一次，以服务器确认的位置为准。", rt.uiFont(), 11f, ChatStyle.MUTED, px + 16f, py + 112f);

            Rect backBtn = Rect.makeXYWH(px + 16f, py + ph - 46f, 64f, 32f);
            Rect sendBtn = Rect.makeXYWH(px + pw - 126f, py + ph - 48f, 108f, 34f);
            drawSoftBtn(c, rt, backBtn, "返回", false, false, false, mx, my);
            rt.drawSendCapsule(c, sendBtn.getLeft(), sendBtn.getTop(), sendBtn.getWidth(), sendBtn.getHeight(), "发送", true, inside(sendBtn, mx, my), false);
            addPopupZone(backBtn, () -> { ChatSounds.play("click"); activePopup = "share"; });
            addPopupZone(sendBtn, () -> { ChatClient.INSTANCE.shareLocation(); ChatSounds.play("send"); closePopup(); });
        }
    }

    void paintPlayerCard(Canvas c, float logicalW, float logicalH, float mx, float my) {
        if (!hasPlayerCard()) return;
        var rt = ChatAtomRuntime.get();
        float cw = 264f, ch = 148f;
        float cx = Math.clamp(cardAnchorX + 12f, 14f, Math.max(14f, logicalW - cw - 14f));
        float cy = Math.clamp(cardAnchorY - 12f, 48f, Math.max(48f, logicalH - ch - 14f));
        cardBounds = Rect.makeXYWH(cx, cy, cw, ch);

        ChatAtomRuntime.fillRRect(c, cx, cy, cw, ch, 14f, 0xF0181B1D);
        ChatAtomRuntime.strokeRRect(c, cx, cy, cw, ch, 14f, 1f, 0x18FFFFFF);

        SkinFaceTexture.draw(c, cardPlayerName, cx + 16f, cy + 16f, 40f, 10f, 255);
        rt.drawTextEllipsis(c, cardPlayerName, rt.uiFont(), 15f, ChatStyle.PINK, cx + 66f, cy + 17f, cw - 104f);
        rt.drawTextEllipsis(c, ChatTitles.title(cardPlayerRef, cardPlayerName).getString(), rt.uiFont(), 11.5f, ChatStyle.TITLE, cx + 66f, cy + 38f, cw - 104f);

        Rect closeR = Rect.makeXYWH(cx + cw - 34f, cy + 12f, 24f, 24f);
        if (inside(closeR, mx, my)) ChatAtomRuntime.fillRRect(c, closeR.getLeft(), closeR.getTop(), 24f, 24f, 12f, 0x1AFFFFFF);
        rt.drawTextCentered(c, "×", rt.uiFont(), 14f, ChatStyle.MUTED, closeR.getLeft(), closeR.getTop(), 24f, 24f);
        addPopupZone(closeR, this::closePlayerCard);

        var friend = !cardPlayerRef.isEmpty() ? ChatStore.INSTANCE.findFriendByRef(cardPlayerRef) : ChatStore.INSTANCE.findFriendByName(cardPlayerName);
        if (friend == null) friend = ChatStore.INSTANCE.findFriendByName(cardPlayerName);
        var inc = !cardPlayerRef.isEmpty() ? ChatStore.INSTANCE.incomingFromRef(cardPlayerRef) : ChatStore.INSTANCE.incomingFromName(cardPlayerName);
        var out = !cardPlayerRef.isEmpty() ? ChatStore.INSTANCE.outgoingToRef(cardPlayerRef) : ChatStore.INSTANCE.outgoingToName(cardPlayerName);

        String desc = friend != null ? "互为好友 · 可直接开启私聊" : "成为好友后即可私聊，请先发送好友申请。";
        rt.drawTextEllipsis(c, desc, rt.uiFont(), 11.8f, 0xFFA5B0AD, cx + 16f, cy + 72f, cw - 32f);

        Rect act = Rect.makeXYWH(cx + 16f, cy + ch - 44f, cw - 32f, 30f);
        if (friend != null) {
            drawSoftBtn(c, rt, act, "发起私聊", true, false, false, mx, my);
            var f = friend;
            addPopupZone(act, () -> { closePlayerCard(); ChatClient.INSTANCE.openFriendConversation(f, host::switchScope); });
        } else if (inc != null) {
            drawSoftBtn(c, rt, act, "同意对方申请", false, true, false, mx, my);
            addPopupZone(act, () -> { closePlayerCard(); ChatClient.INSTANCE.approveFriendRequest(inc.requestId(), inc.gameId(), host::switchScope); });
        } else if (out != null) {
            ChatAtomRuntime.fillRRect(c, act.getLeft(), act.getTop(), act.getWidth(), act.getHeight(), 15f, 0x0EFFFFFF);
            rt.drawTextCentered(c, "已发送好友申请", rt.uiFont(), 12f, ChatStyle.SUBTLE, act.getLeft(), act.getTop(), act.getWidth(), act.getHeight());
        } else {
            drawSoftBtn(c, rt, act, "发送好友申请", false, true, false, mx, my);
            String targetRef = cardPlayerRef, targetName = cardPlayerName;
            addPopupZone(act, () -> {
                closePlayerCard();
                if (!targetRef.isEmpty() && targetRef.startsWith("player_")) {
                    ChatClient.INSTANCE.sendFriendRequest(targetRef, targetName, "", null);
                } else {
                    addSearchInput.setValue(targetName);
                    host.switchScope("friend-add");
                    runDirectorySearch();
                }
            });
        }
    }

    private void drawRequestActionBtn(Canvas c, ChatAtomRuntime rt, Rect r, String label, boolean approve, float mx, float my) {
        boolean hov = inside(r, mx, my);
        int bg, border, iconCol, textCol;
        if (approve) {
            bg = hov ? 0x4092D6B4 : 0x2692D6B4;
            border = hov ? 0x9E9ADBBA : 0x5C9ADBBA;
            iconCol = 0xFF96DFBA;
            textCol = hov ? 0xFFD8F7E7 : 0xFFB4E9CE;
        } else {
            bg = hov ? 0x29E89CA6 : 0x0EFFFFFF;
            border = hov ? 0x61E89CA6 : 0x2EE8A6AE;
            iconCol = 0xFFE89CA6;
            textCol = hov ? 0xFFF5D2D6 : 0xFFE5B4BA;
        }
        ChatAtomRuntime.fillRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 11f, bg);
        ChatAtomRuntime.strokeRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), 11f, 1f, border);
        float icx = r.getLeft() + 20f, icy = r.getTop() + r.getHeight() * 0.5f;
        if (approve) ChatAtomRuntime.drawIconCheck(c, icx, icy, 6.2f, iconCol);
        else ChatAtomRuntime.drawIconCross(c, icx, icy, 6.0f, iconCol);
        rt.drawTextCentered(c, label, rt.uiFont(), 12.2f, textCol, r.getLeft() + 26f, r.getTop(), r.getWidth() - 32f, r.getHeight());
    }

    private void drawFrostedPopupSurface(Canvas c, ChatAtomRuntime rt, float x, float y, float w, float h, String title, float mx, float my) {
        ChatAtomRuntime.fillRRect(c, x, y, w, h, 14f, 0xEB181B1D);
        ChatAtomRuntime.strokeRRect(c, x, y, w, h, 14f, 1f, 0x16FFFFFF);
        // Bottom anchor pointer caret aligned to trigger button
        float caretX = "share".equals(activePopup) || "location".equals(activePopup) ? x + 84f : x + 22f;
        int saved = c.save();
        try {
            c.translate(caretX, y + h);
            c.rotate(45f);
            ChatAtomRuntime.fillRRect(c, -5.5f, -5.5f, 11f, 11f, 2f, 0xEB181B1D);
        } finally {
            c.restoreToCount(saved);
        }
        ChatAtomRuntime.fillRRect(c, x + 20f, y, 26f, 2f, 1f, ChatAppearance.accentArgb());
        rt.drawText(c, title, rt.uiFont(), 14f, ChatStyle.TEXT, x + 16f, y + 13f);
        Rect closeR = Rect.makeXYWH(x + w - 38f, y + 10f, 24f, 24f);
        if (inside(closeR, mx, my)) ChatAtomRuntime.fillRRect(c, closeR.getLeft(), closeR.getTop(), 24f, 24f, 12f, 0x1AFFFFFF);
        rt.drawTextCentered(c, "×", rt.uiFont(), 14f, ChatStyle.MUTED, closeR.getLeft(), closeR.getTop(), 24f, 24f);
        addPopupZone(closeR, this::closePopup);
    }

    private void drawSoftBtn(Canvas c, ChatAtomRuntime rt, Rect r, String label, boolean primary, boolean accent, boolean danger, float mx, float my) {
        boolean hov = inside(r, mx, my);
        int bg, fg;
        if (accent) {
            bg = hov ? ChatAppearance.accent().withAlpha(0xFF) : ChatAppearance.accent().withAlpha(0xE8);
            fg = ChatAppearance.accentOnArgb();
        } else if (primary) {
            bg = hov ? 0xFFFFFFFF : 0xFFEDEEEB;
            fg = 0xFF1E2221;
        } else if (danger) {
            bg = hov ? 0x38E5A0A4 : 0x20E5A0A4;
            fg = 0xFFECC0C3;
        } else {
            bg = hov ? 0x26FFFFFF : 0x14FFFFFF;
            fg = ChatStyle.TEXT;
        }
        ChatAtomRuntime.fillRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), r.getHeight() * 0.5f, bg);
        rt.drawTextCentered(c, label, rt.uiFont(), 12f, fg, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight());
    }

    private void drawCircleNudge(Canvas c, ChatAtomRuntime rt, Rect r, String glyph, boolean enabled, float mx, float my) {
        boolean hov = enabled && inside(r, mx, my);
        int bg = !enabled ? 0x08FFFFFF : (hov ? 0x24FFFFFF : 0x12FFFFFF);
        int fg = !enabled ? 0x55CDD4D1 : ChatStyle.TEXT;
        ChatAtomRuntime.fillRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), r.getHeight() * 0.5f, bg);
        rt.drawTextCentered(c, glyph, rt.monoFont(), 15f, fg, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight());
    }

    private void paintScrollbar(Canvas c, float x, float y, float h, float contentH, float viewH) {
        if (contentH <= viewH + 4f) return;
        float thumbH = Math.max(24f, h * (viewH / contentH));
        float frac = Math.clamp(subpageScroll / Math.max(1f, contentH - viewH), 0f, 1f);
        ChatAtomRuntime.fillRRect(c, x, y + frac * (h - thumbH), 3.2f, thumbH, 1.6f, 0x36D2DCDA);
    }

    private static ChatMessage builtinSticker(int index) {
        var media = new JsonObject();
        media.addProperty("builtin", index);
        media.addProperty("mediaId", "builtin_" + index);
        media.addProperty("width", 256);
        media.addProperty("height", 256);
        media.addProperty("type", "sticker");
        return new ChatMessage("builtin_" + index, "", "", "world", "", "", Component.empty(), media, Instant.now(), true, false, "");
    }

    // =========================================================================
    // INPUT ROUTING
    // =========================================================================
    boolean mouseClicked(String scope, float lx, float ly, int button) {
        if (hasPlayerCard()) {
            if (inside(cardBounds, lx, ly)) {
                for (int i = popupZones.size() - 1; i >= 0; i--) {
                    var z = popupZones.get(i);
                    if (inside(z.rect, lx, ly)) {
                        if (button == 0 && z.action != null) { z.action.run(); return true; }
                    }
                }
                return true;
            }
            closePlayerCard();
            return true;
        }
        if (hasPopup()) {
            if (inside(popupBounds, lx, ly)) {
                for (int i = popupZones.size() - 1; i >= 0; i--) {
                    var z = popupZones.get(i);
                    if (inside(z.rect, lx, ly)) {
                        if (button == 1 && z.rightClick != null) { z.rightClick.run(); return true; }
                        if (button == 0 && z.action != null) { z.action.run(); return true; }
                    }
                }
                return true;
            }
            closePopup();
            return false;
        }
        if ("friend-add".equals(scope)) {
            if (addSearchInput.mouseClicked(lx, ly, button)) { verifyNoteInput.focus(false); return true; }
            if (!verifyingRef.isEmpty() && verifyNoteInput.mouseClicked(lx, ly, button)) { addSearchInput.focus(false); return true; }
        }
        if ("settings".equals(scope) && button == 0 && inside(scaleTrackRect, lx, ly)) {
            draggingScale = true;
            previewScalePct = scaleFromPointer(lx);
            return true;
        }
        if (button == 0) {
            for (int i = zones.size() - 1; i >= 0; i--) {
                var z = zones.get(i);
                if (inside(z.rect, lx, ly) && z.action != null) {
                    z.action.run();
                    return true;
                }
            }
        }
        return false;
    }

    boolean mouseDragged(String scope, float lx, float ly, int button) {
        if ("settings".equals(scope) && draggingScale && button == 0) {
            previewScalePct = scaleFromPointer(lx);
            return true;
        }
        if ("friend-add".equals(scope)) {
            if (addSearchInput.mouseDragged(lx, ly, button)) return true;
            if (verifyNoteInput.mouseDragged(lx, ly, button)) return true;
        }
        return false;
    }

    boolean mouseReleased(int button) {
        addSearchInput.mouseReleased();
        verifyNoteInput.mouseReleased();
        if (draggingScale && button == 0) {
            draggingScale = false;
            ChatSounds.play("click");
            applyScale(previewScalePct);
            return true;
        }
        return false;
    }

    boolean charTyped(String scope, char c, int mods) {
        if ("friend-add".equals(scope)) {
            if (addSearchInput.charTyped(c, mods)) return true;
            if (verifyNoteInput.charTyped(c, mods)) return true;
        }
        return false;
    }

    boolean keyPressed(String scope, int key, int mods) {
        if ("friend-add".equals(scope)) {
            if (addSearchInput.keyPressed(key, mods)) return true;
            if (verifyNoteInput.keyPressed(key, mods)) return true;
        }
        return false;
    }
}
