package cafe.deuterium.core.items;

import cafe.deuterium.core.compat.EditorItemStack;
import cafe.deuterium.core.util.CoreFailure;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.lang.reflect.InvocationTargetException;
import org.bukkit.inventory.ItemStack;

/**
 * Reflectively bridges DeuteriumMMO's MmoItems v1 API when present on hybrid servers so
 * captured guns and MMO progression items always have personal instance UUIDs stripped into
 * pure reward templates before entering the immutable catalog or Protocol Pass definitions.
 */
final class MmoTemplateSanitizer {
    private MmoTemplateSanitizer() {}

    record Sanitized(ItemStack item, String templateSnbt, boolean mmo) {}

    static Sanitized sanitize(ItemStack original, int maxBytes) {
        ItemStack unit = original.clone();
        unit.setAmount(1);
        String snbt = toSnbt(unit);
        if (snbt.isBlank()) {
            return new Sanitized(unit, "", false);
        }
        Class<?> mmoApi = loadMmoItemsApi();
        if (mmoApi == null) {
            return new Sanitized(unit, snbt, false);
        }
        try {
            String contains = String.valueOf(mmoApi.getMethod("inspectSnbt", String.class).invoke(null, snbt));
            if (!"true".equalsIgnoreCase(contains)) {
                return new Sanitized(unit, snbt, false);
            }
            String templatedSnbt = String.valueOf(mmoApi.getMethod("templateSnbt", String.class).invoke(null, snbt));
            String itemId = unit.getType().getKey().toString();
            ItemStack clean = EditorItemStack.read(itemId, templatedSnbt, maxBytes);
            return new Sanitized(clean, templatedSnbt, true);
        } catch (InvocationTargetException failure) {
            Throwable cause = failure.getCause() == null ? failure : failure.getCause();
            throw new CoreFailure("MMO_TEMPLATE_FAILED", "MMO 物品模板化失败，请确认物品已初始化完成：" + cause.getMessage(), cause);
        } catch (ReflectiveOperationException | LinkageError ignored) {
            return new Sanitized(unit, snbt, false);
        }
    }

    private static Class<?> loadMmoItemsApi() {
        try {
            return Class.forName("cafe.deuterium.mmo.api.MmoItems");
        } catch (ClassNotFoundException | LinkageError ignored) {
            return null;
        }
    }

    private static String toSnbt(ItemStack unit) {
        try {
            byte[] compressed = unit.serializeAsBytes();
            Class<?> nbtIo = Class.forName("net.minecraft.nbt.NbtIo");
            Class<?> accounterClass = Class.forName("net.minecraft.nbt.NbtAccounter");
            Object accounter = accounterClass.getMethod("unlimitedHeap").invoke(null);
            Object tag = nbtIo.getMethod("readCompressed", InputStream.class, accounterClass)
                    .invoke(null, new ByteArrayInputStream(compressed), accounter);
            tag.getClass().getMethod("remove", String.class).invoke(tag, "DataVersion");
            return String.valueOf(tag);
        } catch (Throwable ignored) {
            return "";
        }
    }
}
