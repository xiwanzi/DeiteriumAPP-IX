package cafe.deuterium.chat;

import cafe.deuterium.mmo.definition.WeaponTooltipView;
import cafe.deuterium.mmo.progression.WeaponItemData;
import com.deuteriumix.pvp.minecraft.PvpWeaponBalance;
import com.google.gson.Gson;
import com.tacz.guns.api.GunProperties;
import com.tacz.guns.api.TimelessAPI;
import com.tacz.guns.api.item.IGun;
import com.tacz.guns.api.item.attachment.AttachmentType;
import com.tacz.guns.api.item.gun.FireMode;
import com.tacz.guns.resource.modifier.AttachmentPropertyManager;
import com.tacz.guns.resource.modifier.custom.DamageModifier;
import com.tacz.guns.resource.pojo.data.attachment.Modifier;
import net.minecraft.ChatFormatting;
import net.minecraft.client.resources.language.I18n;
import net.minecraft.core.component.DataComponents;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.component.CustomData;
import net.neoforged.fml.ModList;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.HashMap;
import java.util.Map;

/** An immutable, display-only snapshot of the shared stack. Never look up the recipient's weapon. */
record SharedGun(String title, int titleColor, String category, String description, ResourceLocation silhouette,
                 String pack, Projection projection, String pvp, String source, String mode) {
    record Projection(Map<String, String> rows, int stage, float progress) {
        static final Projection MISSING = new Projection(Map.of(), 0, -1);
    }

    static SharedGun read(ItemStack stack) {
        return Tacz.read(stack);
    }

    Map<String, String> stats() { return projection.rows(); }
    String value(String field) { return stats().getOrDefault(field, "—"); }

    static String damage(double total, int pellets) {
        if (!Double.isFinite(total) || total < 0 || pellets < 1) return "—";
        return BigDecimal.valueOf(total / pellets).setScale(2, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
                + (pellets > 1 ? " × " + pellets : "");
    }

    // Isolate optional mod linkage. No gameplay mod is needed to read ordinary messages.
    private static final class Tacz {
        private static final ResourceLocation SLUG = ResourceLocation.parse("tacz:ammo_mod_slug");

        static SharedGun read(ItemStack stack) {
            var gun = IGun.getIGunOrNull(stack);
            if (gun == null) return null;
            var id = gun.getGunId(stack);
            var index = TimelessAPI.getCommonGunIndex(id).orElse(null);
            var image = TimelessAPI.getGunDisplay(stack).map(d -> d.getHUDTexture()).orElse(null);
            String lore = index == null ? null : index.getPojo().getTooltip();
            String description = lore == null || !I18n.exists(lore) ? "" : ChatFormatting.stripFormatting(I18n.get(lore));
            String category = index == null ? "" : index.getType();
            var projection = Projection.MISSING;
            if (ModList.get().isLoaded("deuterium_combat")) {
                try {
                    projection = Combat.projection(stack);
                } catch (RuntimeException | LinkageError e) {
                    LoggerFactory.getLogger(SharedGun.class).debug("Cannot read shared MMO projection for {}", id, e);
                }
            }
            Shot shot = new Shot("—", "暂无数据");
            try {
                boolean slug = SLUG.equals(gun.getAttachmentId(stack, AttachmentType.EXTENDED_MAG));
                var balanced = ModList.get().isLoaded("deuteriumpvp") ? Warzone.shot(stack, gun.getFireMode(stack), slug) : null;
                if (balanced != null) {
                    shot = balanced;
                } else {
                    // Same native base as unbalanced weapons in PvpWeaponBalance.apply, including legacy blueprints.
                    var tag = stack.getOrDefault(DataComponents.CUSTOM_DATA, CustomData.EMPTY);
                    var base = tag.contains("deuteriumpvp_base")
                            ? ResourceLocation.tryParse(tag.copyTag().getString("deuteriumpvp_base")) : id;
                    if (base != null) {
                        var data = TimelessAPI.getCommonGunIndex(base).orElseThrow().getGunData();
                        var copy = stack.copy();
                        if (!base.equals(id)) gun.setGunId(copy, base);
                        var curve = new DamageModifier().initCache(copy, data).getValue();
                        int count = slug ? 1 : Math.max(1, data.getBulletData().getBulletAmount());
                        shot = new Shot(damage(curve.getFirst().getDamage(), count), "原生近距");
                    }
                }
            } catch (RuntimeException | LinkageError e) {
                LoggerFactory.getLogger(SharedGun.class).debug("Cannot resolve shared PvP damage for {}", id, e);
            }
            var pack = com.tacz.guns.client.resource.ClientAssetsManager.INSTANCE.getPackInfo(id);
            String name = pack == null ? "" : pack.getName();
            if (name == null || name.isBlank()) name = "";
            else name = ChatFormatting.stripFormatting(I18n.get(name));
            String mode = switch (gun.getFireMode(stack)) {
                case AUTO -> "全自动";
                case SEMI -> "半自动";
                case BURST -> "点射";
                default -> "";
            };
            return new SharedGun(ChatLegacy.itemName(stack), titleColor(stack), category, description, image, name,
                    projection, shot.value, shot.source, mode);
        }

        private static int titleColor(ItemStack stack) {
            var title = stack.getHoverName();
            String text = title.getString();
            if (text.startsWith("§") && text.length() >= 2) {
                var code = ChatFormatting.getByCode(text.charAt(1));
                if (code != null && code.getColor() != null) return 0xff000000 | code.getColor();
            }
            var color = title.getStyle().getColor();
            return color == null ? 0xffedf2f7 : 0xff000000 | color.getValue();
        }
    }

    private record Shot(String value, String source) {}

    private static final class Warzone {
        static Shot shot(ItemStack stack, FireMode mode, boolean slug) {
            var family = PvpWeaponBalance.family(stack);
            if (family == null) return null;
            // Read only. Applying a firing cache here would register preview stacks in the live timing tables.
            var first = family.profile().bands().getFirst();
            double total = mode == FireMode.AUTO && first.autoDamage() != null ? first.autoDamage() : first.damage();
            var data = TimelessAPI.getCommonGunIndex(family.id()).orElseThrow().getGunData();
            int pellets = Math.max(1, data.getBulletData().getBulletAmount());
            if (slug && (family.id().getPath().equals("aa12") || family.id().getPath().equals("db_long"))) {
                var part = data.getExclusiveAttachments().get(Tacz.SLUG);
                if (part == null) part = TimelessAPI.getCommonAttachmentIndex(Tacz.SLUG).orElseThrow().getData();
                var modifier = part.getModifier().get(GunProperties.DAMAGE.name());
                if (modifier != null && modifier.getValue() instanceof Modifier m) total = AttachmentPropertyManager.eval(m, total);
                pellets = 1;
            }
            return new Shot(damage(total, pellets), slug ? "战区独头弹" : "战区近距");
        }
    }

    private static final class Combat {
        private static final Gson JSON = new Gson();

        static Projection projection(ItemStack stack) {
            // Chat snapshots can come from another node. Keep the sender's view frozen at send time.
            var tag = WeaponItemData.read(stack);
            String raw = tag.getString("view");
            if (raw.isBlank() || raw.length() > 32768 || tag.getString("viewSession").isBlank()
                    || tag.contains("rewardPreviewError")) return Projection.MISSING;
            var view = JSON.fromJson(raw, WeaponTooltipView.class);
            if (view == null || view.level() < 1 || view.cap() < view.level() || !Double.isFinite(view.damage())
                    || view.damage() < 0 || view.projectiles() < 1) return Projection.MISSING;
            var values = new HashMap<String, String>();
            for (var row : view.rows()) values.put(row.field().name(), row.value());
            int stage = view.ballistics() == null ? 0 : view.ballistics().stage();
            if (stage > 0) {
                String roman = switch (stage) {
                    case 1 -> "I";
                    case 2 -> "II";
                    case 3 -> "III";
                    case 4 -> "IV";
                    case 5 -> "V";
                    default -> Integer.toString(stage);
                };
                values.put("STAGE", "阶段 " + roman + "  ·  上限 R" + view.ballistics().maximumModRank());
            }
            float progress = -1;
            if (view.level() < view.cap()) {
                values.put("EXPERIENCE", String.format(java.util.Locale.ROOT, "%,d 经验", view.remaining()));
                long[] curve = tag.getLongArray("curve");
                int level = view.level();
                if (level < curve.length && curve[level - 1] >= 0 && curve[level] > curve[level - 1]) {
                    long span = curve[level] - curve[level - 1];
                    progress = Math.clamp(1f - (float) view.remaining() / span, 0f, 1f);
                } else if (level == 1) {
                    progress = 0;
                }
            }
            if (view.equipment() != null) {
                for (int i = 0; i < 3; i++) values.put("SLOT" + i, view.equipment().normal().get(i));
            }
            return new Projection(Map.copyOf(values), stage, progress);
        }
    }
}
