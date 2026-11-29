package cafe.deuterium.chat;

import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.Style;
import java.util.Optional;

/** Shared low-saturation color tokens and rich-text normalization (zero LDLib2 dependency). */
final class ChatStyle {
    static final int TEXT       = 0xFFECEEEB;
    static final int TEXT_SOFT  = 0xFFCDD4D1;
    static final int MUTED      = 0xFF9BA5A3;
    static final int SUBTLE     = 0xFF788280;
    static final int PINK       = 0xFFDFB5D4;
    static final int TITLE      = 0xFFA7B0B4;
    static final int DANGER     = 0xFFE5A0A4;
    static final int SUCCESS    = 0xFF8CCFB1;
    static final int HAIRLINE   = 0x1FD7E0DE;
    static final int CARD_BG    = 0x0FF2F6F4;
    static final int CARD_HOVER = 0x1AF2F6F4;
    static final int BUBBLE_BG  = 0x12F4F8F6;

    private ChatStyle() {}

    static Component body(Component c) {
        var out = Component.empty().withStyle(s -> s.withFont(DeuteriumChat.id("harmony")));
        c.visit((style, text) -> {
            var font = style.getFont();
            if (font.equals(Style.DEFAULT_FONT) || font.equals(DeuteriumChat.id("harmony_regular")) || font.equals(DeuteriumChat.id("gilroy"))) {
                style = style.withFont(DeuteriumChat.id("harmony"));
            }
            out.append(Component.literal(text).setStyle(style));
            return Optional.empty();
        }, Style.EMPTY);
        return out;
    }

    static Component systemBody(Component component) {
        var result = Component.empty();
        component.visit((style, text) -> {
            var color = style.getColor();
            if (color != null) {
                int rgb = color.getValue(), r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
                // Keep bright semantic colors; lift only low-contrast segments against the dark frosted surface.
                double luminance = .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
                if (luminance < .24) {
                    for (int step = 1; step <= 20; step++) {
                        double mix = step / 20.0;
                        int nr = (int) Math.round(r + (255 - r) * mix);
                        int ng = (int) Math.round(g + (255 - g) * mix);
                        int nb = (int) Math.round(b + (255 - b) * mix);
                        if (.2126 * linear(nr) + .7152 * linear(ng) + .0722 * linear(nb) >= .35) {
                            style = style.withColor((nr << 16) | (ng << 8) | nb);
                            break;
                        }
                    }
                }
            }
            result.append(Component.literal(text).setStyle(style));
            return Optional.empty();
        }, Style.EMPTY);
        return body(result);
    }

    private static double linear(int channel) {
        double c = channel / 255.0;
        return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4);
    }

    static Component playerName(ChatMessage m) {
        return Component.literal(m.name).withStyle(s -> s.withColor(ChatPresentation.ID_COLOR).withFont(DeuteriumChat.id("harmony")));
    }

    static Component title() {
        return Component.literal("[溯行者]").withStyle(s -> s.withColor(0xA9B3B8).withFont(DeuteriumChat.id("harmony")));
    }
}
