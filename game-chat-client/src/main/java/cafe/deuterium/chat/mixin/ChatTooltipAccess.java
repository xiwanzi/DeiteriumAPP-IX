package cafe.deuterium.chat.mixin;

import java.util.List;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.inventory.tooltip.ClientTooltipComponent;
import net.minecraft.client.gui.screens.inventory.tooltip.ClientTooltipPositioner;
import net.minecraft.world.item.ItemStack;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;
import org.spongepowered.asm.mixin.gen.Invoker;

/** Pass already gathered NeoForge components to the normal item renderer with a chat-specific positioner. */
@Mixin(GuiGraphics.class)
public interface ChatTooltipAccess {
    @Accessor("tooltipStack") ItemStack deuteriumChat$getStack();
    @Accessor("tooltipStack") void deuteriumChat$setStack(ItemStack stack);

    @Invoker("renderTooltipInternal")
    void deuteriumChat$drawTooltip(Font font, List<ClientTooltipComponent> components, int x, int y,
                                  ClientTooltipPositioner positioner);
}
