package cafe.deuterium.chat.mixin;

import cafe.deuterium.chat.QuickChatHooks;
import com.mojang.brigadier.suggestion.Suggestion;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.CommandSuggestions;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.client.renderer.Rect2i;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import java.util.List;

/** Keep native Brigadier selection, scrolling and completion; lift cleanly above QuickChatBar and replace backing material. */
@Mixin(targets = "net.minecraft.client.gui.components.CommandSuggestions$SuggestionsList")
public abstract class CommandSuggestionsMixin {
    @Shadow @Final private Rect2i rect;

    @Inject(method = "<init>", at = @At("TAIL"))
    private void liftAboveQuickChat(CommandSuggestions outer, int x, int y, int width, List<Suggestion> suggestions, boolean narrateFirst, CallbackInfo ci) {
        if (Minecraft.getInstance().screen instanceof ChatScreen) {
            rect.setY(Math.max(4, rect.getY() - 13));
        }
    }

    @Inject(method = "render", at = @At("HEAD"))
    private void glass(GuiGraphics g, int x, int y, CallbackInfo ci) {
        QuickChatHooks.completionGlass(g, rect.getX(), rect.getY() - 1, rect.getWidth(), rect.getHeight() + 2);
    }

    @Redirect(method = "render", at = @At(value = "INVOKE", target = "Lnet/minecraft/client/gui/GuiGraphics;fill(IIIII)V"))
    private void quietBackground(GuiGraphics g, int x1, int y1, int x2, int y2, int color) {
        if (color == -1) g.fill(x1, y1, x2, y2, color);
    }
}
