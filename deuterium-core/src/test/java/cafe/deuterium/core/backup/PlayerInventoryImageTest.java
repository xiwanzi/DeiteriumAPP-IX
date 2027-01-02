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

    @Test
    void expandedAndLegacySnapshotsRespectTheLastRow() throws Exception {
        var empty=new PlayerInventoryImage.Slot(null,false);
        var old=new ArrayList<>(Collections.nCopies(68,empty));
        var expanded=new ArrayList<>(Collections.nCopies(95,empty));
        var diamond=new PlayerInventoryImage.Slot(item("minecraft:diamond"),false);
        for(int i:new int[]{41,67,68,94})expanded.set(i,diamond);
        var restored=PlayerInventoryImage.decode(PlayerInventoryImage.encode(expanded));
        var legacy=PlayerInventoryImage.decode(PlayerInventoryImage.encode(old));
        assertEquals(68,legacy.size());
        assertEquals(95,restored.size());
        assertFalse(PlayerInventoryImage.unchanged(restored,legacy));
        assertTrue(PlayerInventoryImage.unchanged(restored,expanded));
        for(int i:new int[]{41,67,68,94})assertArrayEquals(diamond.bytes(),restored.get(i).bytes());
        Player player=mock(Player.class);
        PlayerInventory inv=mock(PlayerInventory.class);
        Inventory ender=mock(Inventory.class);
        when(player.getInventory()).thenReturn(inv);
        when(player.getEnderChest()).thenReturn(ender);
        when(inv.getStorageContents()).thenReturn(new ItemStack[36]);
        when(inv.getArmorContents()).thenReturn(new ItemStack[4]);
        when(ender.getContents()).thenReturn(new ItemStack[54]);
        when(ender.getSize()).thenReturn(54);
        var current=new ArrayList<>(Collections.nCopies(95,empty));
        assertThrows(cafe.deuterium.core.util.CoreFailure.class,()->PlayerInventoryImage.plan(player,restored,legacy));
        var compatible=PlayerInventoryImage.plan(player,current,legacy);
        assertEquals(95,compatible.contents().length);
        var last=mock(ItemStack.class);
        compatible.contents()[94]=last;
        PlayerInventoryImage.apply(player,compatible.contents());
        verify(ender).setContents(argThat(a->a.length==54 && a[53]==last));
        when(ender.getContents()).thenReturn(new ItemStack[27]);
        when(ender.getSize()).thenReturn(27);
        assertThrows(cafe.deuterium.core.util.CoreFailure.class,()->PlayerInventoryImage.plan(player,legacy,restored));
        assertThrows(cafe.deuterium.core.util.CoreFailure.class,()->PlayerInventoryImage.apply(player,compatible.contents()));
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
