package cafe.deuterium.core.backup;

import cafe.deuterium.core.items.NbtLimits;
import cafe.deuterium.core.util.CoreFailure;
import org.bukkit.Bukkit;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import java.io.*;
import java.util.*;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

final class PlayerInventoryImage {
    static final int SLOTS = 68; // DBI1: 41 carried + 27 ender
    static final int EXPANDED = 95; // DBI2: 41 carried + 54 ender
    private static final int MAGIC_V2 = 0x44424932;
    private static boolean valid(int size) { return size==SLOTS || size==EXPANDED; }
    static final int MAX_BYTES = 8 * 1024 * 1024;
    private static final int MAGIC = 0x44424931;
    private static final String EXTERNAL_NAMESPACE = "sophisticatedbackpacks";

    record Slot(byte[] bytes, boolean external) {}
    record Plan(ItemStack[] contents, List<ItemStack> changed, int skipped) {}

    private PlayerInventoryImage() {}

    // The PVE authority owns the temporary kit until the original inventory has been put back.
    static boolean isolated(Player player) {
        return player.getScoreboardTags().contains("deuterium_pve_isolated");
    }

    static void requireOriginal(Player player) {
        if (isolated(player)) throw new CoreFailure("PLAYER_DATA_UNAVAILABLE", "副本临时背包尚未还原，请稍后重试。");
    }

    static List<Slot> capture(Player player) {
        requireOriginal(player);
        if (!Bukkit.isPrimaryThread()) throw new IllegalStateException("player snapshot requires the game thread");
        List<Slot> slots = new ArrayList<>(SLOTS);
        int total = 0;
        for (ItemStack stack : contents(player)) {
            if (stack == null || stack.getType().isAir() || stack.getAmount() <= 0) {
                slots.add(new Slot(null, false));
                continue;
            }
            byte[] bytes = stack.serializeAsBytes();
            total = Math.addExact(total, bytes.length);
            if (total > MAX_BYTES) throw CoreFailure.invalid("玩家背包快照超出大小限制。");
            slots.add(new Slot(bytes, external(bytes)));
        }
        return List.copyOf(slots);
    }

    static byte[] encode(List<Slot> slots) throws IOException {
        if (!valid(slots.size())) throw new IOException("invalid player snapshot shape");
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (DataOutputStream output = new DataOutputStream(new GZIPOutputStream(bytes))) {
            output.writeInt(slots.size()==SLOTS ? MAGIC : MAGIC_V2);
            for (Slot slot : slots) {
                byte[] value = slot.bytes();
                output.writeInt(value == null ? 0 : value.length);
                if (value != null) output.write(value);
            }
        }
        if (bytes.size() > MAX_BYTES) throw new IOException("snapshot exceeds storage limit");
        return bytes.toByteArray();
    }

    static List<Slot> decode(byte[] archive) throws IOException {
        if (archive.length == 0 || archive.length > MAX_BYTES) throw new IOException("invalid snapshot size");
        List<Slot> slots = new ArrayList<>(SLOTS);
        int left = MAX_BYTES;
        try (DataInputStream input = new DataInputStream(new GZIPInputStream(new ByteArrayInputStream(archive)))) {
            int count = switch(input.readInt()){
                case MAGIC -> SLOTS;
                case MAGIC_V2 -> EXPANDED;
                default -> throw new IOException("unsupported player inventory format");
            };
            for (int slot = 0; slot < count; slot++) {
                int length = input.readInt();
                if (length < 0 || length > left) throw new IOException("invalid slot size");
                left -= length;
                byte[] bytes = length == 0 ? null : input.readNBytes(length);
                if (bytes != null && bytes.length != length) throw new EOFException("short inventory snapshot");
                slots.add(new Slot(bytes, bytes != null && external(bytes)));
            }
            if (input.read() != -1) throw new IOException("unexpected snapshot content");
        }
        return List.copyOf(slots);
    }

    static boolean unchanged(List<Slot> left, List<Slot> right) {
        if (!valid(left.size()) || left.size()!=right.size()) return false;
        for (int i = 0; i < left.size(); i++) {
            if (!Arrays.equals(left.get(i).bytes(), right.get(i).bytes())) return false;
        }
        return true;
    }

    static final String LEGACY_BLOCK = "旧备份只包含末影箱前 27 格。后 27 格有物品，已停止恢复。";

    static boolean unsafeLegacyRestore(List<Slot> current, List<Slot> historic) {
        return current.size() == EXPANDED && historic.size() == SLOTS
                && current.subList(SLOTS, EXPANDED).stream().anyMatch(slot -> slot.bytes() != null);
    }

    static Plan plan(Player player, List<Slot> current, List<Slot> historic) {
        ItemStack[] applied = contents(player);
        List<ItemStack> changed = new ArrayList<>();
        int skipped = 0;
        if (applied.length!=current.size() || !valid(historic.size()) || historic.size()>current.size())
            throw CoreFailure.invalid("末影箱容量与备份不匹配，未写入。");
        // A pre-expansion snapshot cannot account for items later moved to the new rows.
        for(int i=historic.size();i<current.size();i++)
            if(current.get(i).bytes()!=null || applied[i]!=null && !applied[i].getType().isAir())
                throw CoreFailure.invalid(LEGACY_BLOCK);
        for (int i = 0; i < historic.size(); i++) {
            Slot incoming = historic.get(i);
            if (incoming.external() || current.get(i).external()) {
                skipped++;
                continue;
            }
            if (Arrays.equals(current.get(i).bytes(), incoming.bytes())) continue;
            applied[i] = incoming.bytes() == null ? null : ItemStack.deserializeBytes(incoming.bytes());
            if (applied[i] != null) changed.add(applied[i]);
        }
        return new Plan(applied, changed, skipped);
    }

    static void apply(Player player, ItemStack[] slots) {
        requireOriginal(player);
        if(!valid(slots.length) || player.getEnderChest().getSize()!=slots.length-41)
            throw CoreFailure.invalid("末影箱容量已变化，未写入。");
        player.getInventory().setStorageContents(Arrays.copyOfRange(slots, 0, 36));
        player.getInventory().setArmorContents(Arrays.copyOfRange(slots, 36, 40));
        player.getInventory().setItemInOffHand(slots[40]);
        player.getEnderChest().setContents(Arrays.copyOfRange(slots, 41, slots.length));
    }

    private static ItemStack[] contents(Player player) {
        requireOriginal(player);
        var chest=player.getEnderChest().getContents();
        if(!valid(chest.length+41))throw CoreFailure.invalid("不支持的末影箱容量。");
        ItemStack[] all = new ItemStack[41+chest.length];
        System.arraycopy(player.getInventory().getStorageContents(), 0, all, 0, 36);
        System.arraycopy(player.getInventory().getArmorContents(), 0, all, 36, 4);
        all[40] = player.getInventory().getItemInOffHand();
        System.arraycopy(chest, 0, all, 41, chest.length);
        return all;
    }

    private static boolean external(byte[] data) {
        NbtLimits.Info info = NbtLimits.inspectPlayerSnapshot(data, MAX_BYTES);
        return info.itemId().startsWith(EXTERNAL_NAMESPACE + ":") || info.requiredMods().contains(EXTERNAL_NAMESPACE);
    }
}
