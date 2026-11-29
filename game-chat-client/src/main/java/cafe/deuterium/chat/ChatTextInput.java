package cafe.deuterium.chat;

import com.atom.lib.controls.TextEditModel;
import com.atom.lib.layout.Constraints;
import com.atom.lib.text.TextLayout;
import com.atom.lib.text.TextRequest;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.skija.Paint;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import org.lwjgl.glfw.GLFW;

/**
 * Clean AtomLib Skija text input backed by AtomLib's grapheme-aware TextEditModel and TextService.
 * Supports CJK/Emoji surrogate pairs, selection, Ctrl+A/C/X/V/Z/Y, horizontal scroll, and accent focus rings.
 */
final class ChatTextInput {
    private final TextEditModel edit;
    private final int maxLength;
    private String placeholder;
    private float scrollX;
    private boolean focused, dragging;
    private char pendingHighSurrogate;
    private Rect lastBounds = Rect.makeXYWH(0, 0, 0, 0);
    private Rect lastInner = Rect.makeXYWH(0, 0, 0, 0);
    private TextLayout lastLayout;
    private Runnable onChange;
    private Runnable onSubmit;

    ChatTextInput(String initial, String placeholder, int maxLength) {
        this.edit = new TextEditModel(ChatAtomRuntime.sanitize(initial), false);
        this.placeholder = placeholder;
        this.maxLength = maxLength;
    }

    void onChange(Runnable r) { this.onChange = r; }
    void onSubmit(Runnable r) { this.onSubmit = r; }
    void placeholder(String p) { this.placeholder = p; }
    String value() { return edit.text(); }
    boolean focused() { return focused; }
    void focus(boolean value) {
        if (focused == value) return;
        focused = value;
        dragging = false;
        pendingHighSurrogate = 0;
    }

    void setValue(String value) {
        edit.reset(ChatAtomRuntime.sanitize(value));
        scrollX = 0;
    }

    void insert(String text) {
        String clean = ChatAtomRuntime.sanitize(text);
        if (clean.isEmpty()) return;
        String cur = edit.text();
        int selLen = edit.selectionEnd() - edit.selectionStart();
        if (cur.length() - selLen + clean.length() > maxLength) {
            int allow = Math.max(0, maxLength - (cur.length() - selLen));
            if (allow == 0) return;
            clean = clean.substring(0, allow);
        }
        try {
            if (edit.replaceSelection(clean) && onChange != null) onChange.run();
        } catch (IllegalArgumentException ignored) {}
    }

    void paint(Canvas canvas, float x, float y, float w, float h, float radius, float fontSize) {
        lastBounds = Rect.makeXYWH(x, y, w, h);
        float padX = 13f;
        lastInner = Rect.makeXYWH(x + padX, y, Math.max(4f, w - padX * 2f), h);

        int bg = focused ? 0x17F0F5F3 : 0x11F0F5F3;
        int border = focused ? ChatAppearance.accentRing() : 0x24DCE6E2;
        ChatAtomRuntime.fillRRect(canvas, x, y, w, h, radius, bg);
        ChatAtomRuntime.strokeRRect(canvas, x, y, w, h, radius, 1f, border);

        var rt = ChatAtomRuntime.get();
        String txt = edit.text();
        String measureStr = txt.isEmpty() ? " " : txt;
        lastLayout = rt.text().layout(
            new TextRequest(measureStr, rt.uiFont(), fontSize, ChatStyle.TEXT, 1, false),
            new Constraints(Constraints.Axis.undefined(), Constraints.Axis.undefined())
        );

        var line = lastLayout.lines().isEmpty() ? null : lastLayout.lines().getFirst();
        float caretX = (txt.isEmpty() || line == null) ? 0f : caretX(line, edit.caret());
        float innerW = lastInner.getWidth();
        scrollX = Math.max(0f, Math.max(caretX - innerW + 2f, Math.min(scrollX, caretX)));
        scrollX = Math.min(scrollX, Math.max(0f, lastLayout.size().width() - innerW + 2f));
        float textY = y + (h - (line != null ? line.height() : fontSize * 1.25f)) * 0.5f;

        int saved = canvas.save();
        try {
            canvas.clipRect(lastInner);
            if (txt.isEmpty()) {
                var ph = rt.layoutEllipsis(placeholder, rt.uiFont(), fontSize - 0.5f, 0xFF838E8C, innerW);
                rt.text().draw(canvas, ph, lastInner.getLeft(), y + (h - ph.size().height()) * 0.5f);
            } else {
                // Selection highlight
                if (edit.anchor() != edit.caret()) {
                    try (var p = new Paint().setColor(ChatAppearance.accent().withAlpha(0x55))) {
                        for (var sel : lastLayout.selection(edit.anchor(), edit.caret())) {
                            canvas.drawRect(Rect.makeXYWH(lastInner.getLeft() + sel.x() - scrollX, textY + sel.y(), sel.width(), sel.height()), p);
                        }
                    }
                }
                rt.text().draw(canvas, lastLayout, lastInner.getLeft() - scrollX, textY);
            }
            // Blinking caret
            if (focused && ((System.currentTimeMillis() / 520L) % 2L == 0L)) {
                float lh = line != null ? line.height() : fontSize * 1.2f;
                try (var p = new Paint().setColor(ChatStyle.TEXT)) {
                    canvas.drawRect(Rect.makeXYWH(lastInner.getLeft() + caretX - scrollX, textY + 1f, 1.3f, Math.max(10f, lh - 2f)), p);
                }
            }
        } finally {
            canvas.restoreToCount(saved);
        }
    }

    private static float caretX(TextLayout.Line line, int offset) {
        float res = 0f;
        for (var c : line.carets()) {
            if (c.offset() > offset) break;
            res = c.x();
        }
        return res;
    }

    private int hitOffset(float lx, float ly) {
        if (lastLayout == null || edit.text().isEmpty()) return 0;
        float relX = lx - lastInner.getLeft() + scrollX;
        return Math.min(edit.text().length(), lastLayout.hitTest(relX, 4f));
    }

    boolean mouseClicked(float lx, float ly, int button) {
        boolean inside = lx >= lastBounds.getLeft() && lx <= lastBounds.getRight()
            && ly >= lastBounds.getTop() && ly <= lastBounds.getBottom();
        if (!inside) {
            focus(false);
            return false;
        }
        if (button != 0) return true;
        focus(true);
        dragging = true;
        int off = hitOffset(lx, ly);
        edit.select(off, off);
        return true;
    }

    boolean mouseDragged(float lx, float ly, int button) {
        if (!dragging || button != 0) return false;
        edit.select(edit.anchor(), hitOffset(lx, ly));
        return true;
    }

    void mouseReleased() { dragging = false; }

    boolean charTyped(char ch, int mods) {
        if (!focused) return false;
        boolean shortcut = (mods & (GLFW.GLFW_MOD_CONTROL | GLFW.GLFW_MOD_SUPER)) != 0 && (mods & GLFW.GLFW_MOD_ALT) == 0;
        if (shortcut) return false;
        if (Character.isHighSurrogate(ch)) { pendingHighSurrogate = ch; return true; }
        if (Character.isLowSurrogate(ch)) {
            char hi = pendingHighSurrogate;
            pendingHighSurrogate = 0;
            if (hi != 0) insert(new String(new char[]{hi, ch}));
            return true;
        }
        pendingHighSurrogate = 0;
        if (Character.isISOControl(ch)) return false;
        insert(String.valueOf(ch));
        return true;
    }

    boolean keyPressed(int key, int mods) {
        if (!focused) return false;
        boolean alt = (mods & GLFW.GLFW_MOD_ALT) != 0;
        boolean ctrl = ((mods & GLFW.GLFW_MOD_CONTROL) != 0 || (Minecraft.ON_OSX && (mods & GLFW.GLFW_MOD_SUPER) != 0)) && !alt;
        boolean shift = (mods & GLFW.GLFW_MOD_SHIFT) != 0;

        if (key == GLFW.GLFW_KEY_ENTER || key == GLFW.GLFW_KEY_KP_ENTER) {
            if (onSubmit != null) onSubmit.run();
            return true;
        }
        if (ctrl) {
            switch (key) {
                case GLFW.GLFW_KEY_A -> { edit.selectAll(); return true; }
                case GLFW.GLFW_KEY_C -> {
                    if (edit.selectionStart() != edit.selectionEnd()) Minecraft.getInstance().keyboardHandler.setClipboard(edit.selectedText());
                    return true;
                }
                case GLFW.GLFW_KEY_X -> {
                    if (edit.selectionStart() != edit.selectionEnd()) {
                        Minecraft.getInstance().keyboardHandler.setClipboard(edit.selectedText());
                        if (edit.replaceSelection("") && onChange != null) onChange.run();
                    }
                    return true;
                }
                case GLFW.GLFW_KEY_V -> {
                    String clip = Minecraft.getInstance().keyboardHandler.getClipboard();
                    if (clip != null && !clip.isEmpty()) insert(clip);
                    return true;
                }
                case GLFW.GLFW_KEY_Z -> {
                    boolean changed = shift ? edit.redo() : edit.undo();
                    if (changed && onChange != null) onChange.run();
                    return true;
                }
                case GLFW.GLFW_KEY_Y -> {
                    if (edit.redo() && onChange != null) onChange.run();
                    return true;
                }
                default -> {}
            }
        }
        switch (key) {
            case GLFW.GLFW_KEY_LEFT -> { edit.move(-1, shift); return true; }
            case GLFW.GLFW_KEY_RIGHT -> { edit.move(1, shift); return true; }
            case GLFW.GLFW_KEY_HOME -> { edit.moveTo(0, shift); return true; }
            case GLFW.GLFW_KEY_END -> { edit.moveTo(edit.text().length(), shift); return true; }
            case GLFW.GLFW_KEY_BACKSPACE -> { if (edit.backspace() && onChange != null) onChange.run(); return true; }
            case GLFW.GLFW_KEY_DELETE -> { if (edit.deleteForward() && onChange != null) onChange.run(); return true; }
            default -> { return false; }
        }
    }
}
