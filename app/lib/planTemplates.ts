// Starting points for the trade planner. A template sets the direction and says
// what to look for. It never picks a market or a price, so it can't be mistaken
// for a trade suggestion, and its advice is shown next to the boxes, never
// written into them as if the trader had said it.

export interface PlanTemplate {
  id: string;
  title: string;
  direction: "long" | "short";
  /** Which little chart to draw. */
  shape: "break" | "bounce";
  description: string;
  guide: { entry: string; stopLoss: string; takeProfit: string };
}

const TWICE_AS_FAR = "About twice as far away as your stop loss, so one win covers two losses.";

export const PLAN_TEMPLATES: PlanTemplate[] = [
  {
    id: "break-up",
    title: "Price breaks higher",
    direction: "long",
    shape: "break",
    description: "Price climbs past a high point that stopped it before. You buy, expecting it to keep rising.",
    guide: {
      entry: "Wait for price to climb above that high point and stay there. A quick poke above it isn't enough.",
      stopLoss: "A little below that high point. If price falls back under it, the idea was wrong.",
      takeProfit: TWICE_AS_FAR,
    },
  },
  {
    id: "bounce-up",
    title: "Price bounces back up",
    direction: "long",
    shape: "bounce",
    description: "Price drops to a low point where it turned around before. You buy once it starts to rise again.",
    guide: {
      entry: "Wait for price to reach that low point and start rising. Don't buy while it's still falling.",
      stopLoss: "A little below that low point. If price drops through it, there was no bounce.",
      takeProfit: "Near the last high point, if that's further away than your stop loss.",
    },
  },
  {
    id: "break-down",
    title: "Price breaks lower",
    direction: "short",
    shape: "break",
    description: "Price falls past a low point that held it up before. You sell, expecting it to keep falling.",
    guide: {
      entry: "Wait for price to fall below that low point and stay there. A quick dip below it isn't enough.",
      stopLoss: "A little above that low point. If price climbs back over it, the idea was wrong.",
      takeProfit: TWICE_AS_FAR,
    },
  },
  {
    id: "turn-down",
    title: "Price turns back down",
    direction: "short",
    shape: "bounce",
    description: "Price rises to a high point where it turned around before. You sell once it starts to fall again.",
    guide: {
      entry: "Wait for price to reach that high point and start falling. Don't sell while it's still rising.",
      stopLoss: "A little above that high point. If price climbs through it, it didn't turn.",
      takeProfit: "Near the last low point, if that's further away than your stop loss.",
    },
  },
];
