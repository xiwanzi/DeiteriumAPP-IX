package cafe.deuterium.chat;

import com.atom.lib.font.FontId;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.skija.Paint;
import io.github.humbleui.types.RRect;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.HoverEvent;
import net.minecraft.network.chat.Style;
import java.util.*;

/**
 * Retained AtomLib Skija timeline renderer shared by World HUD and Full Chat.
 * Supports rich Minecraft Components (colors, ClickEvent, HoverEvent/SHOW_ITEM pills),
 * organic rounded speech bubbles, borderless system notices in Full Chat, media thumbnails,
 * smooth scrolling, and player-card click callbacks.
 */
final class ChatTimelineRenderer {
    static final ChatTimelineRenderer HUD = new ChatTimelineRenderer(true);

    interface PlayerClickHandler {
        void onPlayerClick(String playerRef, String playerName, float logicalX, float logicalY);
    }

    private record Span(String text, int color, Style style, boolean isItem, boolean isLink, float x, float width) {}
    private record WrappedLine(List<Span> spans, float width) {}
    private record Row(
        ChatMessage source,
        List<WrappedLine> lines,
        float height,
        float mediaW,
        float mediaH,
        float bodyW,
        float bodyH,
        boolean emojiOnly
    ) {}
    private record Hit(
        float x, float y, float width, float height,
        float avatarX, float avatarY, float avatarSize,
        float nameX, float nameY, float nameW, float nameH,
        float bubbleX, float bubbleY, float mediaX, float mediaY,
        ChatMessage message, Row row
    ) {}

    private final boolean hud;
    private final Map<String, Row> cache = new HashMap<>();
    private final List<Hit> hits = new ArrayList<>();
    private List<ChatMessage> source = List.of();
    private long revision = -1;
    private String scope = "";
    private String searchQuery = "";
    private String filterKind = "all";
    private int wrapWidth = -1;
    private float scroll, targetScroll, totalHeight;
    private ChatScrollbar bar;
    private float grabOffset = -1;
    private float dragY;
    private long previousFrame = System.nanoTime();
    private Style lastHoverStyle;
    private final ChatItemTooltip itemTooltip = new ChatItemTooltip();
    private float bubbleLeft, bubbleRight;
    private int lastHoverScreenX, lastHoverScreenY;

    ChatTimelineRenderer(boolean hud) { this.hud = hud; }

    void setFilter(String query, String kind) {
        String q = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        String k = kind == null ? "all" : kind;
        if (!q.equals(searchQuery) || !k.equals(filterKind)) {
            searchQuery = q;
            filterKind = k;
            revision = -1;
        }
    }

    void saveScroll() {
        if (!hud && !scope.isEmpty()) ChatStore.INSTANCE.scrolls.put(scope, targetScroll);
    }

    void resetScroll() {
        bar = null;
        endDrag(0);
        saveScroll();
        scroll = targetScroll = ChatStore.INSTANCE.scrolls.getOrDefault(ChatStore.INSTANCE.current, 0f);
        scope = "";
    }

    void followLatest() { targetScroll = 0; }
    boolean awayFromLatest() { return Math.max(scroll, targetScroll) > 1.5f; }
    void jumpToLatest() {
        endDrag(0);
        scroll = targetScroll = 0;
        if (!scope.isEmpty()) ChatStore.INSTANCE.scrolls.put(scope, 0f);
    }

    void scrollBy(double dy) {
        if (grabOffset >= 0) return;
        targetScroll = Math.clamp(targetScroll + (float) dy * 36f, 0f, Math.max(0f, totalHeight - 40f));
    }

    boolean beginDrag(float x, float y, int button) {
        if (button != 0 || bar == null || !bar.contains(x, y)) return false;
        grabOffset = bar.grab(scroll, y);
        clearHover();
        return drag(y, button);
    }

    boolean drag(float y, int button) {
        if (button != 0 || grabOffset < 0 || bar == null) return false;
        dragY = y;
        scroll = targetScroll = bar.scrollAt(y, grabOffset);
        return true;
    }

    boolean endDrag(int button) {
        if (button != 0 || grabOffset < 0) return false;
        grabOffset = -1;
        return true;
    }

    private float avatarSize() { return hud ? 24f : 34f; }
    private float indent() { return hud ? 32f : 46f; }
    private float bodyFontSize() { return hud ? 12.5f : 14.5f; }
    private float lineHeight() { return hud ? 18f : 22f; }
    private float headerHeight() { return hud ? 17f : 21f; }
    private float padX() { return hud ? 9f : 13f; }
    private float padY() { return hud ? 5f : 7f; }

    private static boolean isEmojiOnly(ChatMessage m) {
        String text = m.content.getString();
        return !m.system && m.media == null && !text.isBlank() && text.length() <= 6
            && text.codePoints().allMatch(c -> Character.isWhitespace(c) || c == 0xFE0F || c == 0x200D
                || Character.getType(c) == Character.OTHER_SYMBOL || Character.getType(c) == Character.MODIFIER_SYMBOL);
    }

    /** Renders the timeline into the current Skija canvas in logical coordinates. */
    void paint(Canvas canvas, float x, float y, float width, float height, float mouseLogicalX, float mouseLogicalY) {
        if (width <= 20 || height <= 20) {
            bar = null;
            endDrag(0);
            hits.clear();
            return;
        }
        var rt = ChatAtomRuntime.get();
        var store = ChatStore.INSTANCE;
        boolean quick = Minecraft.getInstance().screen instanceof ChatScreen;
        int avail = Math.max(60, Math.round(width - indent() - 8f));
        long storeRev = store.revision * 31L + ChatTitles.revision;

        if (revision != storeRev || (!hud && !scope.equals(store.current)) || wrapWidth != avail) {
            boolean sameScope = !hud && scope.equals(store.current) && wrapWidth == avail;
            float oldHeight = totalHeight;
            if (!sameScope && !hud) scroll = targetScroll = store.scrolls.getOrDefault(store.current, 0f);
            if (wrapWidth != avail) cache.clear();
            revision = storeRev;
            scope = hud ? "hud" : store.current;
            wrapWidth = avail;
            List<ChatMessage> raw = hud ? store.liveHud() : store.inScope(scope);
            source = hud ? raw : applyFilter(raw);
            Set<String> live = new HashSet<>();
            totalHeight = 0;
            for (var m : source) {
                live.add(m.id);
                totalHeight += row(rt, m, avail).height;
            }
            if (sameScope && targetScroll > 0.5f) {
                float delta = totalHeight - oldHeight;
                targetScroll += delta;
                scroll += delta;
            }
            cache.keySet().retainAll(live);
        }

        var calendar = !hud && scope.startsWith("private:") ? ChatPresentation.PrivateDate.now() : null;
        long now = System.nanoTime();
        float dt = Math.min(0.05f, (now - previousFrame) / 1e9f);
        previousFrame = now;
        if (!hud) {
            bar = ChatScrollbar.layout(x + width, y, height, totalHeight);
            if (bar == null) endDrag(0);
            else if (grabOffset >= 0) drag(dragY, 0);
        }
        targetScroll = Math.clamp(targetScroll, 0f, Math.max(0f, totalHeight - height));
        scroll = Math.clamp(scroll, 0f, Math.max(0f, totalHeight - height));
        scroll += (targetScroll - scroll) * (1f - (float) Math.exp(-22.0 * dt));
        if (Math.abs(scroll - targetScroll) < 0.05f) scroll = targetScroll;
        if (hud && !quick) scroll = targetScroll = 0;

        hits.clear();
        int saved = canvas.save();
        try {
            canvas.clipRect(Rect.makeXYWH(x, y, width, height));
            float cursor = y + height + scroll;
            int shown = 0;
            int maxHudRows = height < 320 ? 5 : 8;
            for (int i = source.size() - 1; i >= 0; i--) {
                var m = source.get(i);
                int alpha = hud && !quick ? ChatPresentation.hudAlpha(now / 1_000_000L - m.receivedAt) : 255;
                if (alpha < 18) continue;
                Row r = row(rt, m, avail);
                cursor -= r.height;
                if (cursor + r.height < y) break;
                if (cursor >= y + height) continue;
                if (hud && ++shown > maxHudRows) break;
                if (cursor < y && (hud || scroll < 0.5f)) break;
                Hit hit = drawRow(canvas, rt, m, r, x, cursor, width, alpha, mouseLogicalX, mouseLogicalY, calendar);
                hits.add(hit);
            }
            if (source.isEmpty() && !hud) {
                String empty = !searchQuery.isEmpty() || !"all".equals(filterKind)
                    ? "没有找到匹配的消息"
                    : (store.status.isEmpty() ? "暂无消息" : store.status);
                rt.drawText(canvas, empty, rt.uiFont(), 13.5f, ChatStyle.MUTED, x + 6f, y + 18f);
            }
            if (bar != null) {
                boolean hot = grabOffset >= 0 || bar.contains(mouseLogicalX, mouseLogicalY);
                float sw = hot ? 6f : 3.2f;
                int tint = grabOffset >= 0 ? ChatAppearance.accentArgb() : hot ? 0x96D2DCDA : 0x48D2DCDA;
                ChatAtomRuntime.fillRRect(canvas, bar.right() - sw - 1f, bar.thumbTop(scroll), sw, bar.thumbHeight(), sw / 2, tint);
            }
        } finally {
            canvas.restoreToCount(saved);
        }
    }

    private List<ChatMessage> applyFilter(List<ChatMessage> list) {
        if (searchQuery.isEmpty() && "all".equals(filterKind)) return list;
        List<ChatMessage> out = new ArrayList<>();
        for (var m : list) {
            if ("media".equals(filterKind) && m.media == null) continue;
            if ("rich".equals(filterKind) && !m.system && !ChatLegacy.hasItem(m.content)) continue;
            if (!searchQuery.isEmpty()) {
                String plain = (ChatLegacy.display(m.content).getString() + " " + m.name).toLowerCase(Locale.ROOT);
                if (!plain.contains(searchQuery)) continue;
            }
            out.add(m);
        }
        return out;
    }

    private Row row(ChatAtomRuntime rt, ChatMessage m, int availWidth) {
        var existing = cache.get(m.id);
        if (existing != null && existing.source == m) return existing;

        boolean emoji = !hud && isEmojiOnly(m);
        float fontSize = emoji ? 28f : bodyFontSize();
        float lineH = emoji ? 36f : lineHeight();
        float maxTextW = Math.max(40f, availWidth - (emoji ? 0f : padX() * 2f));
        Component display = ChatLegacy.display(m.content);
        Component styled = m.system ? ChatStyle.systemBody(display) : ChatStyle.body(display);
        boolean onlyMedia = m.media != null && (m.content.getString().equals("[图片]") || m.content.getString().equals("[贴纸]") || m.content.getString().isBlank());
        List<WrappedLine> lines = onlyMedia ? List.of() : wrapComponent(rt, styled, fontSize, maxTextW, m.system ? 0xFFDCE2DF : 0xFFEFF1EE);

        float mw = 0, mh = 0;
        if (m.media != null) {
            boolean sticker = "sticker".equals(ChatMessage.str(m.media, "type"));
            float iw = m.media.has("width") ? Math.max(0f, m.media.get("width").getAsFloat()) : 0f;
            float ih = m.media.has("height") ? Math.max(0f, m.media.get("height").getAsFloat()) : 0f;
            if (iw <= 0f || ih <= 0f) {
                int[] dims = ChatClient.INSTANCE.media.cachedDimensions(m, false);
                if (dims != null) { iw = dims[0]; ih = dims[1]; }
                else { iw = 1f; ih = 1f; }
            }
            float[] fitted = fitMediaSize(sticker, hud, iw, ih, availWidth);
            mw = fitted[0];
            mh = fitted[1];
        }

        float textW = 0;
        for (var l : lines) textW = Math.max(textW, l.width);
        float textH = lines.size() * lineH;
        float vPad = (emoji || lines.isEmpty() || (m.system && !hud)) ? 0f : padY() * 2f;
        float hPad = (emoji || lines.isEmpty() || (m.system && !hud)) ? 0f : padX() * 2f;
        float gap = (textH > 0 && mh > 0) ? 7f : 0f;
        float bodyH = textH + vPad + mh + gap;
        float bodyW = Math.max(mw, textW + hPad);
        float replyH = m.reply.isEmpty() ? 0f : 19f;
        float statusH = (m.pending || !m.failure.isEmpty()) ? 16f : 0f;
        float rowGap = m.system ? (hud ? 7f : 6f) : (hud ? 9f : 12f);
        float totalH = (m.system ? 0f : headerHeight()) + replyH + bodyH + statusH + rowGap;

        Row built = new Row(m, lines, totalH, mw, mh, bodyW, bodyH, emoji);
        cache.put(m.id, built);
        return built;
    }

    static float[] fitMediaSize(boolean sticker, boolean hud, float iw, float ih, float availWidth) {
        float w = Math.max(1f, iw);
        float h = Math.max(1f, ih);
        float maxW = Math.min(sticker ? (hud ? 88f : 112f) : (hud ? 168f : 224f), Math.max(24f, availWidth));
        float maxH = sticker ? (hud ? 88f : 112f) : (hud ? 102f : 138f);
        float scale = Math.min(maxW / w, maxH / h);
        return new float[]{Math.max(12f, w * scale), Math.max(12f, h * scale)};
    }

    private List<WrappedLine> wrapComponent(ChatAtomRuntime rt, Component component, float fontSize, float maxWidth, int defaultColor) {
        List<WrappedLine> lines = new ArrayList<>();
        List<Span> current = new ArrayList<>();
        float[] curX = { 0f };
        FontId font = rt.uiFont();

        component.visit((style, rawText) -> {
            String text = ChatAtomRuntime.sanitize(rawText);
            if (text.isEmpty()) return Optional.empty();
            int color = style.getColor() != null ? (0xFF000000 | style.getColor().getValue()) : defaultColor;
            boolean isItem = style.getHoverEvent() != null && style.getHoverEvent().getAction() == HoverEvent.Action.SHOW_ITEM;
            boolean isLink = style.getClickEvent() != null;
            if (isLink && style.getColor() == null) color = ChatAppearance.accentArgb();

            // Split on explicit newlines first
            String[] paragraphs = text.split("\n", -1);
            for (int pi = 0; pi < paragraphs.length; pi++) {
                if (pi > 0) {
                    lines.add(new WrappedLine(List.copyOf(current), curX[0]));
                    current.clear();
                    curX[0] = 0f;
                }
                String seg = paragraphs[pi];
                if (seg.isEmpty()) continue;

                // Keep [item] spans atomic so the pill never tears in half
                if (isItem) {
                    float w = Math.min(maxWidth - 2f, rt.layoutSingle(seg, font, fontSize, color).size().width() + 12f);
                    if (curX[0] > 0 && curX[0] + w > maxWidth) {
                        lines.add(new WrappedLine(List.copyOf(current), curX[0]));
                        current.clear();
                        curX[0] = 0f;
                    }
                    current.add(new Span(seg, color, style, true, isLink, curX[0], w));
                    curX[0] += w + 2f;
                    continue;
                }

                // Greedy codepoint-safe wrapping for normal text runs
                int pos = 0;
                while (pos < seg.length()) {
                    float remaining = Math.max(16f, maxWidth - curX[0]);
                    String rest = seg.substring(pos);
                    float fullW = rt.layoutSingle(rest, font, fontSize, color).size().width();
                    if (fullW <= remaining) {
                        current.add(new Span(rest, color, style, false, isLink, curX[0], fullW));
                        curX[0] += fullW;
                        break;
                    }
                    // Binary search fit length on codepoint boundaries
                    int lo = 1, hi = rest.length();
                    while (lo < hi) {
                        int mid = (lo + hi + 1) >>> 1;
                        if (mid < rest.length() && Character.isLowSurrogate(rest.charAt(mid))) mid++;
                        if (mid > hi) mid = hi;
                        float mw = rt.layoutSingle(rest.substring(0, mid), font, fontSize, color).size().width();
                        if (mw <= remaining) lo = mid; else hi = mid - 1;
                    }
                    int cut = lo;
                    if (cut < rest.length() && Character.isLowSurrogate(rest.charAt(cut))) cut++;
                    if (cut == 0) cut = Character.charCount(rest.codePointAt(0));
                    // If nothing fit on a partially filled line, wrap to next line first
                    if (curX[0] > 0 && rt.layoutSingle(rest.substring(0, cut), font, fontSize, color).size().width() > remaining) {
                        lines.add(new WrappedLine(List.copyOf(current), curX[0]));
                        current.clear();
                        curX[0] = 0f;
                        continue;
                    }
                    String piece = rest.substring(0, cut);
                    float pw = rt.layoutSingle(piece, font, fontSize, color).size().width();
                    current.add(new Span(piece, color, style, false, isLink, curX[0], pw));
                    curX[0] += pw;
                    pos += cut;
                    if (pos < seg.length()) {
                        lines.add(new WrappedLine(List.copyOf(current), curX[0]));
                        current.clear();
                        curX[0] = 0f;
                    }
                }
            }
            return Optional.empty();
        }, Style.EMPTY);

        if (!current.isEmpty()) lines.add(new WrappedLine(List.copyOf(current), curX[0]));
        if (lines.size() > 10) return lines.subList(0, 10);
        return lines;
    }

    private Hit drawRow(Canvas c, ChatAtomRuntime rt, ChatMessage m, Row r, float x, float y, float width, int alpha, float mx, float my,
                        ChatPresentation.PrivateDate calendar) {
        boolean hoveredRow = !hud && mx >= x && mx < x + width && my >= y && my < y + r.height;
        if (hoveredRow) {
            ChatAtomRuntime.fillRRect(c, x - 4f, y - 2f, width + 4f, r.height - 4f, 11f, 0x07FFFFFF);
        }

        float textX = x + (m.system ? 0f : indent());
        float cursor = y;
        float avSize = avatarSize();
        float nameX = textX, nameY = y, nameW = 0, nameH = headerHeight();

        if (!m.system) {
            SkinFaceTexture.draw(c, m.name, x, y + 1f, avSize, hud ? 6f : 8f, alpha);
            float nameSize = hud ? 12.2f : 14f;
            float metaSize = hud ? 10.5f : 11.8f;
            float rightEdge = x + width - 6f;
            // Keep the private timestamp clear of names, titles and the channel suffix.
            if (calendar != null) {
                String stamp = calendar.label(m.sentAt, false);
                float stampSize = metaSize - 0.5f;
                float available = rightEdge - textX - 36f;
                if (!stamp.isEmpty() && available > 0f) {
                    int color = mulAlpha(0xFF879291, alpha);
                    float stampWidth = Math.min(available, rt.layoutSingle(stamp, rt.uiFont(), stampSize, color).size().width());
                    rt.drawTextEllipsis(c, stamp, rt.uiFont(), stampSize, color, rightEdge - stampWidth, y + 3f, stampWidth);
                    rightEdge -= stampWidth + 8f;
                }
                nameW = rt.drawTextEllipsis(c, m.name, rt.uiFont(), nameSize, mulAlpha(ChatStyle.PINK, alpha), textX, y + 1f, rightEdge - textX);
            } else {
                nameW = rt.drawText(c, m.name, rt.uiFont(), nameSize, mulAlpha(ChatStyle.PINK, alpha), textX, y + 1f);
            }
            float nextX = textX + nameW + 7f;

            // Colored [Title]
            Component titleComp = ChatTitles.title(m);
            float titleW = drawSingleLineComponent(c, rt, titleComp, metaSize, nextX, y + 2.5f, rightEdge - nextX, alpha);
            if (titleW > 0) nextX += titleW + 7f;

            // Server suffix
            String suffixText = ChatPresentation.suffix(m.channel, m.server);
            if (!suffixText.isEmpty() && nextX + 24f < rightEdge) {
                String disp = hud && m.channel.equals("world") ? "[" + suffixText + "]" : suffixText;
                float sw = rt.drawText(c, disp, rt.uiFont(), metaSize, mulAlpha(Modes.tint(suffixText, 0xFF95A09F), alpha), nextX, y + 2.5f);
                nextX += sw + 8f;
            }

            if (calendar == null && nextX + 26f <= rightEdge) {
                boolean recent = m.receivedAt != 0 && System.nanoTime() / 1_000_000L - m.receivedAt < 60_000;
                if (m.channel.equals("private")) recent &= Math.abs(System.currentTimeMillis() - m.sentMillis) < 60_000;
                String timeStr = recent ? "刚刚" : m.time;
                rt.drawText(c, timeStr, rt.monoFont(), metaSize - 0.5f, mulAlpha(0xFF879291, alpha), nextX, y + 3f);
            }
            cursor += headerHeight();
        }

        if (!m.reply.isEmpty()) {
            ChatAtomRuntime.fillRRect(c, textX, cursor + 2f, 2f, 13f, 1f, mulAlpha(0x47D7E0DC, alpha));
            rt.drawTextEllipsis(c, m.reply, rt.uiFont(), 11.8f, mulAlpha(0xFFA2ACA9, alpha), textX + 8f, cursor + 1f, Math.max(40f, width - indent() - 16f));
            cursor += 19f;
        }

        float bubbleX = textX, bubbleY = cursor;
        float fontSize = r.emojiOnly ? 28f : bodyFontSize();
        float lineH = r.emojiOnly ? 36f : lineHeight();
        boolean drawBox = !r.lines.isEmpty() && (!r.emojiOnly) && (hud || !m.system);
        float hPad = drawBox ? padX() : 0f;
        float vPad = drawBox ? padY() : 0f;

        if (!r.lines.isEmpty()) {
            float maxLineW = 0;
            for (var l : r.lines) maxLineW = Math.max(maxLineW, l.width);
            float boxW = maxLineW + hPad * 2f;
            float boxH = r.lines.size() * lineH + vPad * 2f;

            if (drawBox) {
                if (hud && m.system) {
                    ChatAtomRuntime.fillRRect(c, textX, cursor, boxW, boxH, 9f, mulAlpha(0xDC16171B, alpha));
                } else if (hud) {
                    ChatAtomRuntime.fillRRect(c, textX, cursor, boxW, boxH, 9f, mulAlpha(0xAE0F131C, alpha));
                } else {
                    ChatAtomRuntime.drawSpeechBubble(c, textX, cursor, boxW, boxH, alpha);
                }
            }

            float ty = cursor + vPad;
            for (var line : r.lines) {
                float baselineOffset = (lineH - fontSize * 1.15f) * 0.5f;
                for (var span : line.spans) {
                    float sx = textX + hPad + span.x;
                    int col = mulAlpha(span.color, alpha);
                    if (span.isItem) {
                        // Generic neutral inline item pill — works cleanly for ANY vanilla or mod item!
                        ChatAtomRuntime.fillRRect(c, sx, ty + 1f, span.width, lineH - 2f, (lineH - 2f) * 0.5f, mulAlpha(0x18FFFFFF, alpha));
                        rt.drawTextEllipsis(c, span.text, rt.uiFont(), fontSize - 0.5f, col, sx + 6f, ty + baselineOffset, span.width - 12f);
                    } else {
                        rt.drawText(c, span.text, rt.uiFont(), fontSize, col, sx, ty + baselineOffset);
                        if (span.isLink) {
                            try (var p = new Paint().setAntiAlias(true).setColor(col).setStrokeWidth(1f)) {
                                c.drawLine(sx, ty + lineH - 2.5f, sx + span.width, ty + lineH - 2.5f, p);
                            }
                        }
                    }
                }
                ty += lineH;
            }
            cursor += boxH;
        }

        float mediaX = textX, mediaY = cursor;
        if (m.media != null) {
            if (!r.lines.isEmpty()) { cursor += 7f; mediaY = cursor; }
            boolean sticker = "sticker".equals(ChatMessage.str(m.media, "type"));
            ChatClient.INSTANCE.media.drawSkia(c, m, textX, cursor, r.mediaW, r.mediaH, sticker ? 8f : 11f, alpha, false, true);
            cursor += r.mediaH;
        }

        if (m.pending || !m.failure.isEmpty()) {
            rt.drawText(c, m.pending ? "发送中…" : m.failure, rt.uiFont(), 11f, mulAlpha(0xFFD7B4B8, alpha), textX, cursor + 3f);
        }

        return new Hit(x, y, width, r.height, x, y + 1f, avSize, nameX, nameY, nameW, nameH, bubbleX, bubbleY, mediaX, mediaY, m, r);
    }

    private float drawSingleLineComponent(Canvas c, ChatAtomRuntime rt, Component comp, float size, float x, float y, float maxW, int alpha) {
        if (maxW < 18f) return 0;
        float[] cur = { 0f };
        comp.visit((style, text) -> {
            String s = ChatAtomRuntime.sanitize(text);
            if (s.isEmpty() || cur[0] >= maxW) return Optional.empty();
            int col = style.getColor() != null ? (0xFF000000 | style.getColor().getValue()) : ChatStyle.TITLE;
            float w = rt.drawTextEllipsis(c, s, rt.uiFont(), size, mulAlpha(col, alpha), x + cur[0], y, maxW - cur[0]);
            cur[0] += w;
            return Optional.empty();
        }, Style.EMPTY);
        return cur[0];
    }

    private Style styleAt(Hit h, float lx, float ly) {
        if (h.row.lines.isEmpty()) return null;
        boolean drawBox = (!h.row.emojiOnly) && (hud || !h.message.system);
        float hPad = drawBox ? padX() : 0f;
        float vPad = drawBox ? padY() : 0f;
        float lineH = h.row.emojiOnly ? 36f : lineHeight();
        float top = h.bubbleY + vPad;
        int lineIdx = (int) Math.floor((ly - top) / lineH);
        if (lineIdx < 0 || lineIdx >= h.row.lines.size()) return null;
        float relX = lx - (h.bubbleX + hPad);
        for (var span : h.row.lines.get(lineIdx).spans) {
            if (relX >= span.x && relX <= span.x + span.width) return span.style;
        }
        return null;
    }

    /** Updates hover tooltip state for the current frame; call renderTooltip() after drawFrame finishes. */
    void updateHover(float logicalX, float logicalY, int screenMouseX, int screenMouseY, float canvasScale) {
        lastHoverStyle = null;
        if (grabOffset >= 0 || (bar != null && bar.contains(logicalX, logicalY))) return;
        lastHoverScreenX = screenMouseX;
        lastHoverScreenY = screenMouseY;
        for (var h : hits) {
            if (logicalX >= h.x && logicalX < h.x + h.width && logicalY >= h.y && logicalY < h.y + h.height) {
                Style s = styleAt(h, logicalX, logicalY);
                if (s != null && s.getHoverEvent() != null) {
                    lastHoverStyle = s;
                    bubbleLeft = h.bubbleX * canvasScale;
                    bubbleRight = (h.bubbleX + h.row.bodyW) * canvasScale;
                    return;
                }
            }
        }
    }

    void clearHover() {
        lastHoverStyle = null;
        itemTooltip.clear();
    }

    void renderTooltip(GuiGraphics g) {
        if (itemTooltip.render(g, lastHoverStyle, lastHoverScreenX, lastHoverScreenY, bubbleLeft, bubbleRight)) return;
        if (lastHoverStyle != null && lastHoverStyle.getHoverEvent() != null) {
            g.renderComponentHoverEffect(Minecraft.getInstance().font, lastHoverStyle, lastHoverScreenX, lastHoverScreenY);
        }
    }

    /** Compatibility helper for QuickChatHooks hover (converts vanilla GUI mouse coords to physical HUD logical coords). */
    void hover(GuiGraphics g, int mouseX, int mouseY) {
        float ppu = ChatBackdrop.pixelsPerUnit();
        float canvasScale = ChatBackdrop.physicalBaseDensity() * Math.min(ChatAppearance.uiScale(), 1.35f);
        updateHover((mouseX * ppu) / canvasScale, (mouseY * ppu) / canvasScale, mouseX, mouseY, canvasScale);
        renderTooltip(g);
    }

    boolean click(float logicalX, float logicalY, int button, PlayerClickHandler onPlayerClick) {
        if (button != 0) return false;
        for (var h : hits) {
            if (logicalX >= h.x && logicalX < h.x + h.width && logicalY >= h.y && logicalY < h.y + h.height) {
                if (!h.message.failure.isEmpty()) {
                    ChatClient.INSTANCE.media.retry(h.message.id);
                    return true;
                }
                if (h.message.media != null && logicalX >= h.mediaX && logicalX <= h.mediaX + h.row.mediaW
                    && logicalY >= h.mediaY && logicalY <= h.mediaY + h.row.mediaH) {
                    Minecraft.getInstance().setScreen(new MediaViewer(h.message, Minecraft.getInstance().screen));
                    return true;
                }
                if (!hud && !h.message.system && onPlayerClick != null) {
                    boolean hitAvatar = logicalX >= h.avatarX && logicalX <= h.avatarX + h.avatarSize
                        && logicalY >= h.avatarY && logicalY <= h.avatarY + h.avatarSize;
                    boolean hitName = logicalX >= h.nameX && logicalX <= h.nameX + h.nameW
                        && logicalY >= h.nameY && logicalY <= h.nameY + h.nameH;
                    if (hitAvatar || hitName) {
                        onPlayerClick.onPlayerClick(h.message.senderId, h.message.name, logicalX, logicalY);
                        return true;
                    }
                }
                Style s = styleAt(h, logicalX, logicalY);
                if (s != null && s.getClickEvent() != null) return ChatClient.INSTANCE.click(s);
            }
        }
        return false;
    }

    boolean clickHud(double screenX, double screenY, int button) {
        float ppu = ChatBackdrop.pixelsPerUnit();
        float canvasScale = ChatBackdrop.physicalBaseDensity() * Math.min(ChatAppearance.uiScale(), 1.35f);
        return click((float) ((screenX * ppu) / canvasScale), (float) ((screenY * ppu) / canvasScale), button, null);
    }

    private static int mulAlpha(int argb, int alpha) {
        int a = ((argb >>> 24) * Math.clamp(alpha, 0, 255)) / 255;
        return (a << 24) | (argb & 0xFFFFFF);
    }
}
