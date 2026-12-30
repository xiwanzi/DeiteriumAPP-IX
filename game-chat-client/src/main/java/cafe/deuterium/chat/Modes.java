package cafe.deuterium.chat;

import java.util.Locale;

/** Only map known network identities at display boundaries. Never rewrite messages or routing keys. */
public final class Modes {
    private Modes(){}
    public static final int MAIN=0xFFA8DCFF, DANGER=0xFFE0AEB2, BATTLE=0xFFDCB598, RESEARCH=0xFFC4B5DE;
    public static String label(String value) {
        if(value==null || value.isBlank())return "";
        String id=value.strip().toLowerCase(Locale.ROOT);
        if(id.indexOf('§')>=0)id=id.replaceAll("§[0-9a-fklmnorx]","").strip();
        if(id.startsWith("#")||id.startsWith("&#"))id=id.replaceFirst("^&?#[a-f0-9]{6}","").strip();
        if(id.startsWith("deuterium_")||id.startsWith("deuterium-"))id=id.substring(10);
        if(id.startsWith("amiya_")||id.startsWith("amiya-"))return "现世";
        if(id.startsWith("mek_")||id.startsWith("mek-"))return "科研";
        if(id.startsWith("odyssey_")||id.startsWith("odyssey-")||id.startsWith("pve_")||id.startsWith("pve-"))return "高危";
        if(id.startsWith("login_")||id.startsWith("login-")||id.startsWith("pvp_")||id.startsWith("pvp-"))return "战区";
        return switch(id){
            case "amiya","aamiya","xianshi","main","survival","现世","现世（主服）","主服","阿米娅" -> "现世";
            case "login","loading","zhanqu","pvp","warzone","battle","战区","封锁战区","封锁区" -> "战区";
            case "odyssey","jinyu","pve","dungeon","danger","高危","副本","危险区","禁域" -> "高危";
            case "mek","keyan","industry","industrial","tech","research","工业","科研" -> "科研";
            default -> "";
        };
    }
    public static int tint(String value,int normal) {
        return switch(label(value)) {
            case "战区" -> BATTLE;
            case "高危" -> DANGER;
            case "科研" -> RESEARCH;
            default -> normal;
        };
    }
}
