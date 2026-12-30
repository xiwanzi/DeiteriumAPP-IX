package cafe.deuterium.core.game;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.UUID;
import net.luckperms.api.LuckPerms;
import net.luckperms.api.cacheddata.CachedPermissionData;
import net.luckperms.api.model.user.User;
import net.luckperms.api.model.user.UserManager;
import net.luckperms.api.platform.PlayerAdapter;
import net.luckperms.api.util.Tristate;
import org.bukkit.Bukkit;
import org.bukkit.entity.Player;
import org.bukkit.plugin.ServicesManager;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TitleSnapshotTest {
    final JsonObject catalog=JsonParser.parseString("""
        {"items":[
        {"id":"title_default","internalId":"default"},
        {"id":"ttl_p","internalId":"pioneer"},
        {"id":"ttl_q","internalId":"other"}]}
        """).getAsJsonObject();

    @Test void loadedContextDistinguishesExplicitDenialAndMissing() {
        var data=mock(CachedPermissionData.class);
        when(data.checkPermission("deuterium.title.pioneer")).thenReturn(Tristate.TRUE);
        when(data.checkPermission("deuterium.title.other")).thenReturn(Tristate.FALSE,Tristate.UNDEFINED);
        var a=TitlePermissions.snapshot(data,catalog,10);
        assertTrue(a.get("ready").getAsBoolean());
        assertEquals(10,a.get("sequence").getAsLong());
        assertEquals("[\"title_default\",\"ttl_p\"]",a.get("granted").toString());
        assertEquals("[\"ttl_q\"]",a.get("denied").toString());
        var b=TitlePermissions.snapshot(data,catalog,11);
        assertEquals("[]",b.get("denied").toString());
        verify(data,never()).checkPermission("deuterium.title.default");
    }
    @Test void missingOrPartialContextIsNotAnAuthoritativeRevocation() {
        try (var bukkit=mockStatic(Bukkit.class)) {
            var services=mock(ServicesManager.class);
            var api=mock(LuckPerms.class);
            var player=mock(Player.class);
            var user=mock(User.class);
            var users=mock(UserManager.class);
            var data=mock(CachedPermissionData.class);
            var id=UUID.randomUUID();
            when(player.getUniqueId()).thenReturn(id);
            when(player.isOp()).thenReturn(true);
            when(user.getUniqueId()).thenReturn(id);
            bukkit.when(Bukkit::getServicesManager).thenReturn(services);
            assertFalse(TitlePermissions.snapshot(player,catalog,1).get("ready").getAsBoolean());
            when(services.load(LuckPerms.class)).thenReturn(api);
            when(api.getUserManager()).thenReturn(users);
            assertFalse(TitlePermissions.snapshot(player,catalog,2).get("ready").getAsBoolean());
            when(users.isLoaded(id)).thenReturn(true);
            @SuppressWarnings("unchecked") PlayerAdapter<Player> adapter=mock(PlayerAdapter.class);
            when(api.getPlayerAdapter(Player.class)).thenReturn(adapter);
            when(adapter.getUser(player)).thenReturn(user);
            when(adapter.getPermissionData(player)).thenReturn(data);
            when(data.checkPermission("deuterium.title.pioneer")).thenReturn(Tristate.TRUE);
            when(data.checkPermission("deuterium.title.other")).thenThrow(new IllegalStateException("not ready"));
            var partial=TitlePermissions.snapshot(player,catalog,3);
            assertFalse(partial.get("ready").getAsBoolean());
            assertEquals("[\"title_default\"]",partial.get("granted").toString());
            assertEquals("[]",partial.get("denied").toString());
            when(user.getUniqueId()).thenReturn(UUID.randomUUID());
            assertFalse(TitlePermissions.snapshot(player,catalog,4).get("ready").getAsBoolean());
            verify(player,never()).hasPermission(anyString());
        }
    }
}
