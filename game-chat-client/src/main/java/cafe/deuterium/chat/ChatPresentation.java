package cafe.deuterium.chat;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** Shared header policy; location is metadata, never embedded in message content. */
public final class ChatPresentation {
    public static final int ID_COLOR = 0xE5B3D9;
    public static final String TITLE = "溯行者";
    public static final double NEARBY_RADIUS = 50;
    public static final int BODY_PX=20,NAME_PX=18,DETAIL_PX=16,LINE_PX=28,HEADER_PX=28;
    private ChatPresentation() {}
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT);

    // Re-evaluate the calendar at paint time, even if the message list has not changed.
    record PrivateDate(ZoneId zone, LocalDate today) {
        static PrivateDate now() {
            ZoneId zone = ZoneId.systemDefault();
            return new PrivateDate(zone, LocalDate.now(zone));
        }

        String label(Instant sentAt, boolean contact) {
            if (!sentAt.isAfter(Instant.EPOCH)) return "";
            var local = sentAt.atZone(zone);
            LocalDate day = local.toLocalDate();
            if (day.equals(today)) return (contact ? "" : "今天 ") + CLOCK.format(local);
            String date = day.equals(today.minusDays(1)) ? "昨天"
                : (day.getYear() == today.getYear() ? "" : day.getYear() + "年")
                    + day.getMonthValue() + "月" + day.getDayOfMonth() + "日";
            return contact ? date : date + " " + CLOCK.format(local);
        }
    }

    public static String suffix(String channel, String server) {
        return switch (channel) {
            case "nearby" -> "附近";
            case "private" -> "私聊";
            case "team" -> "团队";
            default -> switch (server.toLowerCase(Locale.ROOT)) {
                case "amiya", "aamiya" -> "Amiya";
                case "login" -> "封锁区";
                case "odyssey" -> "残像区域";
                case "mek" -> "科研中心";
                default -> "";
            };
        };
    }
    public static int hudAlpha(long ageMillis) {
        if (ageMillis <= 8000) return 255;
        return (int)Math.clamp((10000-ageMillis)*255/2000,0,255);
    }
}
