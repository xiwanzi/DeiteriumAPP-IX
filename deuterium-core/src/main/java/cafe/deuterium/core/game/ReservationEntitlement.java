package cafe.deuterium.core.game;

import cafe.deuterium.core.util.CoreFailure;
import cafe.deuterium.core.util.Json;
import com.google.gson.JsonObject;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import net.luckperms.api.LuckPerms;
import net.luckperms.api.model.user.User;
import net.luckperms.api.node.Node;
import net.luckperms.api.util.Tristate;
import org.bukkit.Bukkit;

/** The backend cannot provide an arbitrary permission, expiry, track or season. */
final class ReservationEntitlement {
    static final String TYPE = "reservation.entitlement";
    private static final String PRINTSTREAM = "deuteriumpvp.blueprint.deuterium_ix.qbz_191_printstream";
    private static final String TITLE = "deuterium.title.thz";
    private static final String RATION = "deuterium.pass.season.s1_qicheng.ration";
    private static final String CUSTOM = "deuterium.pass.season.s1_qicheng.custom";

    private ReservationEntitlement() {}

    static JsonObject execute(String node, JsonObject input) throws Exception {
        String owner = "printstream_skin".equals(Json.string(input,"reward")) ? "login" : "amiya";
        if (!owner.equals(node) || System.currentTimeMillis() < ReservationArrivals.OPEN)
            throw new CoreFailure("COMMAND_NOT_ALLOWED","预约授权尚未启用。");
        LuckPerms lp = Bukkit.getServicesManager().load(LuckPerms.class);
        if (lp == null) throw new CoreFailure("STORAGE_UNAVAILABLE","权限服务尚未就绪。");
        return grant(lp,input);
    }

    static JsonObject grant(LuckPerms lp, JsonObject input) throws Exception {
        Json.fields(input, "orderId", "playerUuid", "reward");
        String order = Json.string(input,"orderId");
        String profile = Json.string(input,"playerUuid");
        String reward = Json.string(input,"reward");
        String permission = switch (reward) {
            case "pioneer" -> TITLE;
            case "printstream_skin" -> PRINTSTREAM;
            case "pass_ration" -> RATION;
            default -> throw CoreFailure.invalid("预约奖励类型无效。");
        };
        UUID id = UUID.fromString(profile);
        if (!id.toString().equals(profile) || !order.matches("rs_[a-f0-9]{32}"))
            throw CoreFailure.invalid("预约授权单无效。");
        var manager = lp.getUserManager();
        var owned = new AtomicBoolean(false);
        manager.modifyUser(id, user -> {
            // Check permanent ownership first, including a replay after an
            // interrupted journal write. Never replace a higher track.
            if (owns(user,permission)) { owned.set(true); return; }
            if (user.getCachedData().getPermissionData().checkPermission(permission) == Tristate.FALSE)
                throw new CoreFailure("ENTITLEMENT_DENIED","存在明确拒绝的权限节点，等待核对。");
            user.data().add(Node.builder(permission).value(true).build());
        }).get(8,TimeUnit.SECONDS);
        User confirmed = manager.loadUser(id).get(8,TimeUnit.SECONDS);
        if (!owns(confirmed,permission))
            throw new CoreFailure("RESULT_UNKNOWN","未查到持久权限回执。");
        lp.getMessagingService().ifPresent(service -> service.pushUserUpdate(confirmed));
        return Json.tree(Map.of("orderId",order,"playerUuid",profile,"reward",reward,
                "status",owned.get() ? "OWNED" : "GRANTED"));
    }

    static boolean owns(User user,String permission) {
        for (Node n : user.getNodes()) {
            if (!n.getValue() || n.hasExpiry() || !n.getContexts().isEmpty()) continue;
            if (n.getKey().equals(permission) || RATION.equals(permission) && n.getKey().equals(CUSTOM)) return true;
        }
        return false;
    }
}
