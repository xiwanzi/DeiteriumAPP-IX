package cafe.deuterium.core.game;

import cafe.deuterium.core.util.Json;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.luckperms.api.LuckPerms;
import net.luckperms.api.cacheddata.CachedPermissionData;
import net.luckperms.api.util.Tristate;
import org.bukkit.Bukkit;
import org.bukkit.entity.Player;

/** Uses LP's contextual cached result, so Bukkit's implicit OP default cannot unlock titles. */
final class TitlePermissions {
    /** Resolve the whole catalog against one loaded LP context on the Bukkit thread. */
    static JsonObject snapshot(Player player, JsonObject catalog, long sequence) {
        try {
            var api = Bukkit.getServicesManager().load(LuckPerms.class);
            if (api != null && api.getUserManager().isLoaded(player.getUniqueId())) {
                var adapter = api.getPlayerAdapter(Player.class);
                var user = adapter.getUser(player);
                if (user != null && player.getUniqueId().equals(user.getUniqueId())) {
                    return snapshot(adapter.getPermissionData(player), catalog, sequence);
                }
            }
        } catch (RuntimeException | LinkageError unavailable) {
            // Never turn a missing provider or partial read into a revocation.
        }
        return snapshot((CachedPermissionData)null, catalog, sequence);
    }

    static JsonObject snapshot(CachedPermissionData data, JsonObject catalog, long sequence) {
        var result = new JsonObject();
        var granted = new JsonArray();
        var denied = new JsonArray();
        for (var raw : catalog.getAsJsonArray("items")) {
            var title = raw.getAsJsonObject();
            String id = Json.string(title, "id");
            if (id.equals("title_default")) {
                granted.add(id);
                continue;
            }
            if (data == null) continue;
            Tristate value = data.checkPermission("deuterium.title." + Json.string(title, "internalId"));
            if (value == Tristate.TRUE) granted.add(id);
            else if (value == Tristate.FALSE) denied.add(id);
        }
        result.addProperty("ready", data != null);
        result.addProperty("sequence", sequence);
        result.add("granted", granted);
        result.add("denied", denied);
        return result;
    }

    static boolean allowed(Player player,String internalId){
        LuckPerms api=Bukkit.getServicesManager().load(LuckPerms.class);
        return api!=null&&api.getPlayerAdapter(Player.class).getPermissionData(player)
            .checkPermission("deuterium.title."+internalId).asBoolean();
    }
}
