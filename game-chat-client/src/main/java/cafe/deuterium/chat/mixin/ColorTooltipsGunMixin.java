package cafe.deuterium.chat.mixin;

import cafe.deuterium.chat.ChatItemTooltip;
import com.llamalad7.mixinextras.injector.ModifyExpressionValue;
import com.llamalad7.mixinextras.sugar.Local;
import java.util.List;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.injection.At;

/** GunBody lays out its own title. A fixed 11/24-unit title strip cuts through that title at some GUI scales. */
@Pseudo
@Mixin(targets = "org.yanbwe.colortooltips.client.TooltipEventHandler", remap = false)
public abstract class ColorTooltipsGunMixin {
    @ModifyExpressionValue(
            method = "renderCustomTooltip(Lnet/minecraft/client/gui/GuiGraphics;Lnet/minecraft/client/gui/Font;"
                    + "Ljava/util/List;IILnet/minecraft/client/gui/screens/inventory/tooltip/ClientTooltipPositioner;"
                    + "Lnet/minecraft/world/item/ItemStack;Z)Z",
            at = @At(value = "INVOKE",
                    target = "Lorg/yanbwe/colortooltips/config/StyleDefinition$TitleBarConfig;isEnabled()Z"),
            require = 0, remap = false)
    private static boolean deuteriumChat$showTitleBar(boolean enabled, @Local(argsOnly = true) List<?> components) {
        return enabled && !ChatItemTooltip.ownsGunHeader(components);
    }
}
