package cafe.deuterium.core.backup;

import org.bukkit.entity.Player;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.PlayerInventory;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.util.ArrayList;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PlayerInventoryImageTest {
    @Test
    void neverArchiveOrOverwriteAnIsolatedDungeonKit() {
        Player player = mock(Player.class);
        when(player.getScoreboardTags()).thenReturn(java.util.Set.of("deuterium_pve_isolated"));
        assertTrue(PlayerInventoryImage.isolated(player));
        assertThrows(cafe.deuterium.core.util.CoreFailure.class, () -> PlayerInventoryImage.capture(player));
        assertThrows(cafe.deuterium.core.util.CoreFailure.class,
                () -> PlayerInventoryImage.apply(player, new ItemStack[PlayerInventoryImage.SLOTS]));
        verify(player, never()).getInventory();
        verify(player, never()).getEnderChest();
        when(player.getScoreboardTags()).thenReturn(java.util.Set.of("quest"));
        assertDoesNotThrow(() -> PlayerInventoryImage.requireOriginal(player));
    }

    @Test
    void preservesLiveExternalSlotsAndSkipsHistoricalBackpacks() throws Exception {
        byte[] backpack = item("sophisticatedbackpacks:backpack");
        var empty = new PlayerInventoryImage.Slot(null, false);
        var captured = new ArrayList<>(Collections.nCopies(PlayerInventoryImage.SLOTS, empty));
        captured.set(1, new PlayerInventoryImage.Slot(backpack, true));
        var historical = PlayerInventoryImage.decode(PlayerInventoryImage.encode(captured));
        assertTrue(historical.get(1).external());

        Player player = mock(Player.class);
        PlayerInventory inventory = mock(PlayerInventory.class);
        Inventory ender = mock(Inventory.class);
        ItemStack liveBackpack = mock(ItemStack.class);
        ItemStack[] storage = new ItemStack[36];
        storage[0] = liveBackpack;
        when(player.getInventory()).thenReturn(inventory);
        when(player.getEnderChest()).thenReturn(ender);
        when(inventory.getStorageContents()).thenReturn(storage);
        when(inventory.getArmorContents()).thenReturn(new ItemStack[4]);
        when(ender.getContents()).thenReturn(new ItemStack[27]);

        var current = new ArrayList<>(Collections.nCopies(PlayerInventoryImage.SLOTS, empty));
        current.set(0, new PlayerInventoryImage.Slot(backpack, true));
        var plan = PlayerInventoryImage.plan(player, current, historical);
        assertSame(liveBackpack, plan.contents()[0]);
        assertNull(plan.contents()[1]);
        assertEquals(2, plan.skipped());
        assertTrue(plan.changed().isEmpty());
    }

    private static byte[] item(String id) throws Exception {
        ByteArrayOutputStream result = new ByteArrayOutputStream();
        try (DataOutputStream output = new DataOutputStream(result)) {
            output.writeByte(10);
            output.writeUTF("");
            output.writeByte(8);
            output.writeUTF("id");
            output.writeUTF(id);
            output.writeByte(0);
        }
        return result.toByteArray();
    }
}
